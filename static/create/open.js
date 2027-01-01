// Opening any pack zip in the pack creator: read it, check it the way the client would, and say
// what it holds and how it opens (as a design, or as files and Lua). Also adding a design on top
// of a Lua pack, and writing an opened pack back out with its own manifest kept. No DOM here.

import { centralDirectory, readEntry } from "./unzip.js";
import { readToml, TomlFloat } from "./toml.js";
import { loadLook, lookToml, TABLES } from "./look.js";
import { writeZip, byteOrder } from "./zip.js";
import { sha256Hex } from "./core.js";
import { fieldProblems, pathProblem, sheetProblems, tomlString, LIMITS } from "./manifest.js";
import { readWave, readOgg, packSoundProblem, packSoundNote, luaSoundCalls } from "./sounds.js";
import { readDesign, writeDesign, DESIGN_PATH, RUNTIME_PATH, MAIN_PATH, DESIGN_FORMAT, RUNTIME_VERSION } from "./design.js";

const enc = new TextEncoder();
const dec = new TextDecoder();
export const API_VERSIONS = [1, 2]; // what the current client accepts (pack-format 0.3)

/** The lines "add a design on top" puts at the end of a pack's main.lua, each marked. */
export const ON_TOP_LINES = [
  "-- The pack creator's design, drawn beside this file's own hooks.  -- designer",
  "local design = require('designer.runtime').load('designer.design')  -- designer",
  "design.install({ beside = true })  -- designer",
];

export const BLANK_DESIGN = Object.freeze({ format: DESIGN_FORMAT, runtime: RUNTIME_VERSION, elements: [], counters: [], rules: [] });

function kib(n) {
  return n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KiB`;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The client's archive rules (pack-format "Archive checks"), in its order and words.
const MAX_FILES = 256;
const OGG = /^sounds\/.+\.ogg$/;

/**
 * The client's problem with where an archive path sits and its type (its characters are
 * checked before), or null. A directory only has to sit under scripts/, assets/ or sounds/.
 */
function archivePathProblem(name, isDir) {
  if (isDir) {
    return ["scripts", "assets", "sounds"].includes(name.split("/")[0]) ? null
      : `${name} is outside manifest.toml, scripts/, assets/ and sounds/.`;
  }
  const p = pathProblem(name);
  if (!p || (p.code === "file_type" && OGG.test(name))) return null; // Ogg is checked with the manifest (API 2)
  return p.message;
}

/** The archive checks the client makes before it reads the manifest: { ok, message, files }. */
async function archive(u8) {
  const fail = (message) => ({ ok: false, message });
  if (u8.length > LIMITS.zip) return fail(`The pack is ${u8.length} bytes; packs may be at most 4 MiB (4194304 bytes).`);
  const entries = centralDirectory(u8);
  if (!entries) return fail("The pack is not a readable zip archive.");
  const count = entries.filter((e) => !e.dir).length;
  if (count > MAX_FILES) return fail(`The pack has ${count} files; packs may have at most 256.`);
  const seen = new Set();
  for (const e of entries) {
    if ((e.method !== 0 && e.method !== 8) || e.flags & 1)
      return fail(`${e.name} is encrypted or uses a compression method other than stored or deflate.`);
    if (((e.external >>> 16) & 0xf000) === 0xa000) return fail(`${e.name} is a symbolic link; packs may not contain links.`);
    const path = e.dir ? e.name.slice(0, -1) : e.name;
    const valid = /^[a-z0-9._-]+(\/[a-z0-9._-]+)*$/.test(path) && path.split("/").every((c) => c !== "." && c !== "..")
      && new TextEncoder().encode(path).length <= LIMITS.path;
    if (!valid) return fail(`${e.name} is not a valid pack path: use relative paths with "/" and only lowercase letters, digits, ".", "_" and "-".`);
    if (seen.has(e.name)) return fail(`${e.name} appears more than once in the pack.`);
    seen.add(e.name);
    const problem = archivePathProblem(e.name, e.dir);
    if (problem) return fail(problem);
    if (!e.dir && e.name.startsWith("scripts/") && e.size > LIMITS.script)
      return fail(`${e.name} is ${e.size} bytes; scripts may be at most 256 KiB (262144 bytes).`);
  }
  const unpacked = entries.filter((e) => !e.dir).reduce((n, e) => n + e.size, 0);
  if (unpacked > LIMITS.unpacked)
    return fail(`The pack unpacks to ${unpacked} bytes; packs may unpack to at most 16 MiB (16777216 bytes).`);
  if (!entries.some((e) => e.name === "manifest.toml")) return fail("The pack has no manifest.toml at its root.");
  const files = [];
  let manifest = null;
  for (const e of entries.filter((x) => !x.dir)) {
    const data = await readEntry(u8, e);
    if (!data) return fail(`${e.name} is damaged: its contents do not match the zip directory.`);
    if (e.name === "manifest.toml") manifest = data;
    else files.push({ path: e.name, data });
  }
  return { ok: true, files, manifest, unpacked };
}

/**
 * Reads a pack zip. When the client would refuse it before reading its manifest (not a zip, too
 * big, a bad path, a damaged entry, no manifest, a manifest that isn't TOML) it returns
 * { ok: false, message } with the client's own words. Otherwise a report: { ok, checks:
 * [{ ok, text, note? }] (a `note` passes: the game loads the pack, but something won't work as meant), meta, manifest, manifestText, files, sheets, size, unpacked, kind: "design" |
 * "lua" | "files", design, designProblem, mainLines, mainIsText, sounds, luaSounds }. `luaSounds` is
 * the oss.sound and oss.music calls in the pack's own scripts (sounds.js luaSoundCalls), each with
 * `missing` true when it names a file the pack hasn't got. `ok` says whether the client
 * would load it; each failed check says why in the client's words.
 */
export async function openPack(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const a = await archive(u8);
  if (!a.ok) return a;
  let manifestText;
  try { manifestText = new TextDecoder("utf-8", { fatal: true }).decode(a.manifest); }
  catch { return { ok: false, message: "manifest.toml is not valid TOML. It isn't UTF-8 text." }; }
  const toml = readToml(manifestText);
  if (!toml.ok) return { ok: false, message: `manifest.toml is not valid TOML. Line ${toml.line}: ${toml.message}.` };
  const files = a.files;
  const checks = [];
  const check = (ok, text) => { checks.push({ ok, text }); return ok; };
  // Something the game loads the pack with, but that won't work as meant: said, not failed.
  const note = (text) => { checks.push({ ok: true, note: true, text }); };
  const report = {
    ok: false, checks, bytes: u8, size: u8.length, files, meta: null, manifest: toml.value, manifestText,
    sheets: [], unpacked: a.unpacked, kind: "files", design: null, designProblem: null, mainLines: 0, mainIsText: true, sounds: [], luaSounds: [],
  };
  const m = toml.value;
  const str = (v) => (typeof v === "string" ? v : "");
  const meta = {
    pack_id: str(m.pack_id), version: str(m.version), name: str(m.name), description: str(m.description),
    authors: Array.isArray(m.authors) ? m.authors.filter((x) => typeof x === "string") : [],
    license: str(m.license), homepage: str(m.homepage), api_version: m.api_version, cosmetic: m.cosmetic === true,
    entry: typeof m.entry === "string" ? m.entry : null,
  };
  report.meta = meta;

  // The manifest's fields.
  const fieldText = fieldProblems(meta).map((p) => p.message);
  if (m.api_version === undefined) fieldText.push('manifest.toml is missing the required field "api_version".');
  else if (!Number.isInteger(m.api_version)) fieldText.push("api_version must be a whole number.");
  else if (!API_VERSIONS.includes(m.api_version))
    fieldText.push(`This pack needs script API ${m.api_version}, but this client supports API ${Math.max(...API_VERSIONS)}.`);
  if (m.entry !== undefined && (typeof m.entry !== "string" || !/^scripts\/.+\.lua$/.test(m.entry) || pathProblem(m.entry)))
    fieldText.push(`entry "${m.entry}" must be a .lua file under scripts/.`);
  check(!fieldText.length, fieldText.length ? fieldText.join(" ") : "Manifest: every field within the pack format");

  // [files]: every file listed, every listed file there, every hash right; Ogg needs API 2.
  const listed = m.files && typeof m.files === "object" && !Array.isArray(m.files) ? m.files : null;
  const hashText = [];
  for (const f of files) {
    if (OGG.test(f.path) && !(Number(m.api_version) >= 2)) hashText.push(`${f.path} is Ogg Vorbis audio, which needs api_version 2 or later.`);
  }
  if (!listed) hashText.push(m.files === undefined ? "manifest.toml has no [files] table; run the pack tool to fill it." : "files must be a table.");
  else {
    for (const [p, h] of Object.entries(listed)) {
      if (pathProblem(p) && !OGG.test(p)) hashText.push(`[files] lists "${p}", which is not a valid pack path.`);
      else if (typeof h !== "string" || !/^[0-9a-f]{64}$/.test(h)) hashText.push(`[files] entry "${p}" must be a 64-character lowercase SHA-256.`);
    }
    for (const f of files) {
      const want = listed[f.path];
      if (want === undefined) hashText.push(`${f.path} is in the pack but not listed in [files].`);
      else if (typeof want === "string" && /^[0-9a-f]{64}$/.test(want) && (await sha256Hex(f.data)) !== want)
        hashText.push(`${f.path} does not match its hash in [files].`);
    }
    for (const p of Object.keys(listed)) if (!files.some((f) => f.path === p)) hashText.push(`${p} is listed in [files] but missing from the pack.`);
  }
  if (meta.entry && !files.some((f) => f.path === meta.entry)) hashText.push(`${meta.entry} is listed as entry but missing from the pack.`);
  check(!hashText.length, hashText.length ? hashText.join(" ") : "Files and their SHA-256 match [files]");

  // Sizes and counts (the client refused anything over them above; this says how close it is).
  check(true, `Limits: ${kib(u8.length)} of 4 MiB, ${files.length + 1} of ${LIMITS.files} files`);

  // Ship sheets.
  const sheets = Array.isArray(m.ship_sheet) ? m.ship_sheet : [];
  report.sheets = sheets.map((s) => ({ id: s.id, asset: s.asset }));
  if (sheets.length) {
    const p = sheetProblems(report.sheets, files.map((f) => f.path)).map((x) => x.message);
    check(!p.length, p.length ? p.join(" ") : `Ship sheets: ${sheets.length}, each a PNG in the pack`);
  }

  // The look (pack-format, "look"): its [[setting]] and [[variant]] rows, floats kept apart from
  // whole numbers as the spec's checks need, read as the client reads them. A table with a problem
  // is left out by the game, which still loads the pack: said, not failed.
  const exact = readToml(manifestText, { floats: true }).value;
  const setting = exact.setting ?? null, variant = exact.variant ?? null;
  report.look = { setting, variant, ...loadLook(setting, variant, files.map((f) => f.path)) };
  if (setting !== null || variant !== null) {
    const { settings, variants, problems } = report.look;
    for (const p of problems) {
      note(`Look: ${p.message} ${p.code.startsWith("variant_") ? "As it is, the game loads the pack without its variants." : "As it is, the game loads the pack without its look settings."}`);
    }
    if (!problems.length) {
      const sets = new Set(variants.map((v) => v.set)).size;
      const parts = [settings.length && plural(settings.length, "setting"), variants.length && `${plural(variants.length, "variant")} in ${plural(sets, "set")}`];
      check(true, `Look: ${parts.filter(Boolean).join(", ")}, each within the pack format`);
    }
  }

  // Sounds, read as the client reads them (a WAV's header and data, an Ogg Vorbis file's
  // identification header and last page). One the client's decoder can't read fails, as before. The
  // pack format's sound limits are said apart, as a note: the game still loads a pack with a sound
  // outside them, and only that sound plays nothing (outside the channels or sample rate) or is cut
  // off at 10 seconds when played as a sound.
  let wavs = 0, oggs = 0;
  const outside = [];
  for (const f of files) {
    const ogg = OGG.test(f.path);
    if (!ogg && !/\.(wav|wa2)$/.test(f.path)) continue;
    if (ogg) oggs++; else wavs++;
    const w = ogg ? readOgg(f.data) : readWave(f.data);
    const problem = w.ok ? packSoundProblem(w) : null;
    report.sounds.push({ path: f.path, ok: w.ok, plays: w.ok && !problem, message: w.ok ? problem || "" : w.message, seconds: w.ok ? w.seconds : 0 });
    if (problem) outside.push(`${f.path}: ${problem} As it is, it plays nothing.`);
    else if (w.ok && packSoundNote(w)) outside.push(`${f.path}: ${packSoundNote(w)}`);
  }
  if (report.sounds.length) {
    const bad = report.sounds.filter((s) => !s.ok);
    const kinds = [wavs && `${wavs} WAV`, oggs && `${oggs} Ogg Vorbis`].filter(Boolean).join(" and ");
    check(!bad.length, bad.length ? bad.map((s) => `${s.path}: ${s.message}`).join(" ") : `Sounds: ${kinds}, each one the client reads`);
    if (outside.length) note(`Sound limits: ${outside.join(" ")}`);
    else if (!bad.length) {
      // An .ogg whose last page gives no length can't be said to be within 10 seconds.
      const timed = report.sounds.every((s) => s.seconds !== null);
      check(true, `Sound limits: every sound within the pack format's ${timed ? "channels, sample rates and 10 seconds" : "channels and sample rates"}`);
    }
  }
  const paths = new Set(files.map((f) => f.path));
  report.luaSounds = luaSoundCalls(files).map((c) => ({ ...c, missing: !!c.asset && !paths.has(c.asset) }));

  report.ok = checks.every((c) => c.ok);

  // How it opens (not a client check: a pack with a broken design still loads and runs).
  const main = files.find((f) => f.path === MAIN_PATH);
  report.mainLines = main ? dec.decode(main.data).split("\n").length : 0;
  report.mainIsText = !main || utf8(main.data);
  const designFile = files.find((f) => f.path === DESIGN_PATH);
  if (designFile) {
    const d = readDesign(dec.decode(designFile.data));
    if (d.ok) { report.design = d.design; report.kind = "design"; }
    else report.designProblem = `${DESIGN_PATH} line ${d.line}: ${d.message}`;
  }
  if (report.kind !== "design" && files.some((f) => f.path.startsWith("scripts/"))) report.kind = "lua";
  return report;
}

/** A pack id of your own for someone else's pack: `<prefix>.<the last part of theirs>`. */
export function ownPackId(packId, prefix = "myzone") {
  const tail = String(packId || "pack").split(".").pop() || "pack";
  return `${prefix}.${tail}`.slice(0, 64);
}

/**
 * The files with a design added on top: scripts/designer/ (the design and the runtime) and the
 * ON_TOP_LINES at the end of main.lua, or a new main.lua when there is none. A pack that
 * already has a design is returned unchanged.
 */
function utf8(bytes) {
  try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); return true; } catch { return false; }
}

export function addDesignOnTop(files, runtimeText, design = BLANK_DESIGN) {
  if (files.some((f) => f.path === DESIGN_PATH)) return files;
  const out = files.filter((f) => f.path !== RUNTIME_PATH);
  const main = out.find((f) => f.path === MAIN_PATH);
  const tail = ON_TOP_LINES.join("\n") + "\n";
  let mainText = tail;
  if (main) {
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(main.data); }
    catch { throw new Error(`${MAIN_PATH} isn't UTF-8 text, so a design can't be added to it.`); }
    const lines = text.replace(/\n*$/, "").split("\n");
    // A chunk may end with a top-level return, perhaps over several lines ("return {" ... "}"): the
    // design's lines go before it, or Lua won't load the file. Top-level means at column 0.
    const ret = lines.findLastIndex((l) => /^return\b/.test(l));
    if (ret >= 0) {
      lines.splice(ret, 0, ...ON_TOP_LINES, "");
      mainText = lines.join("\n") + "\n";
    } else {
      mainText = lines.join("\n") + "\n\n" + tail;
    }
  }
  return [
    ...out.filter((f) => f.path !== MAIN_PATH),
    { path: MAIN_PATH, data: enc.encode(mainText) },
    { path: DESIGN_PATH, data: enc.encode(writeDesign(design)) },
    { path: RUNTIME_PATH, data: enc.encode(runtimeText) },
  ];
}

/**
 * How many lines the `key = value` at out[at] spans: strings (basic, literal and the multi-line
 * kinds) and brackets are followed until the value closes, without going past `end`.
 */
function valueLines(out, at, end) {
  let depth = 0;
  let quote = null; // the string's opening quotes while inside one
  for (let i = at; i < end; i++) {
    const line = out[i];
    let j = i === at ? line.indexOf("=") + 1 : 0;
    for (; j < line.length; j++) {
      const c = line[j];
      if (quote) {
        if (quote.length === 1 && c === "\\" && quote === '"') j++;
        else if (quote.length === 3 && c === "\\" && quote === '"""') j++;
        else if (line.startsWith(quote, j)) { j += quote.length - 1; quote = null; }
      } else if (c === "#") break;
      else if (c === '"' || c === "'") {
        quote = line.startsWith(c.repeat(3), j) ? c.repeat(3) : c;
        j += quote.length - 1;
      } else if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") depth--;
    }
    if (quote && quote.length === 1) quote = null; // a one-line string can't run on
    if (!quote && depth <= 0) return i - at + 1;
  }
  return end - at;
}

// A table header's first key ("setting" in [[setting]] and [setting.show_if]), unquoted.
const HEADER = /^\s*\[\[?\s*("[^"\n]*"|'[^'\n]*'|[A-Za-z0-9_-]+)/;
const KEY_LINE = /^\s*("[^"\n]*"|'[^'\n]*'|[A-Za-z0-9_-]+)\s*[.=]/;
const unquote = (k) => k.replace(/^(["'])(.*)\1$/, "$2");

/**
 * manifest.toml with top-level keys set (values are written as TOML: strings quoted, arrays of
 * strings on one line, numbers as they are; null removes the key) and [files] written afresh
 * from `hashes` ([[path, sha256], ...] in byte order). `set.variant`, `set.setting` and
 * `set.ship_sheet`, when given, are the pack's [[variant]], [[setting]] and [[ship_sheet]] rows
 * (look.js TABLES): the old tables of each one given go, wherever and however they were written,
 * and these are written before [files], in that order; null or [] leaves none. Comments inside the old tables go with them (the Look tab says so).
 * Every other line of the author's manifest is kept as it was.
 */
export function rewriteManifest(text, set, hashes) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const topSet = Object.fromEntries(Object.entries(set).filter(([k]) => !TABLES.includes(k)));
  const looks = TABLES.filter((t) => t in set); // the tables written afresh
  const goes = (k) => k === "files" || looks.includes(k);
  // Drop the old [files] table and, for each look table set, the old one: each key's
  // value is followed to its end (valueLines), so a line of a multi-line value that starts with
  // "[" is never taken for a header.
  const out = [];
  let dropping = false; // inside a table that goes
  let lead = []; // comments and blank lines at the end of a table that goes: they may head the next
  let firstHeader = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\[/.test(line)) {
      const first = unquote(HEADER.exec(line)?.[1] ?? "");
      dropping = goes(first);
      if (!dropping) {
        if (firstHeader < 0) firstHeader = out.length;
        out.push(...lead, line);
      }
      lead = [];
      continue;
    }
    const key = KEY_LINE.exec(line);
    const n = key ? valueLines(lines, i, lines.length) : 1;
    // A top-level `files = {...}` or `files.x = ...` goes as [files] does: the files are written afresh.
    const topKey = key && firstHeader < 0 && !dropping ? unquote(key[1]) : null;
    const topGoes = topKey !== null && goes(topKey);
    if (dropping) {
      // A comment that a key of the dropped table follows is that table's; one a kept header follows, the next's.
      if (!key && /^\s*(#.*)?$/.test(line)) lead.push(line);
      else lead = [];
    } else if (!topGoes) out.push(...lines.slice(i, i + n));
    i += n - 1;
  }
  let top = firstHeader < 0 ? out.length : firstHeader;
  const value = (v) => (typeof v === "string" ? tomlString(v) : Array.isArray(v) ? `[${v.map(value).join(", ")}]` : String(v));
  for (const [key, v] of Object.entries(topSet)) {
    const re = new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=`);
    const at = out.slice(0, top).findIndex((l) => re.test(l));
    if (at >= 0) {
      // The old value may run over several lines (an array, a """ string): replace all of them.
      const n = valueLines(out, at, top);
      if (v === null) out.splice(at, n);
      else out.splice(at, n, `${key} = ${value(v)}`);
      top -= v === null ? n : n - 1;
    } else if (v !== null) {
      out.splice(top, 0, `${key} = ${value(v)}`);
      top++;
    }
  }
  while (out.length && out[out.length - 1].trim() === "") out.pop();
  for (const t of looks) if (set[t]?.length) out.push(...lookToml(t, set[t]).split("\n"));
  out.push("", "[files]", ...hashes.map(([p, h]) => `${tomlString(p)} = "${h}"`), "");
  return out.join("\n");
}

// Two TOML values the same, a float apart from a whole number of the same value.
function sameToml(a, b) {
  if (a instanceof TomlFloat || b instanceof TomlFloat) return a instanceof TomlFloat && b instanceof TomlFloat && Object.is(+a, +b);
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameToml(x, b[i]));
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return ka.length === kb.length && ka.every((k) => sameToml(a[k], b[k]));
  }
  return Object.is(a, b);
}

/**
 * Why `written` doesn't say what the manifest `text` says with `set` and `hashes` applied, or ""
 * when it does: every key the author wrote reads back the same.
 */
export function rewriteProblem(text, set, hashes, written) {
  const was = readToml(text, { floats: true });
  const now = readToml(written, { floats: true });
  if (!was.ok) return `it doesn't read as TOML now (line ${was.line}: ${was.message})`;
  if (!now.ok) return `it would not read as TOML (line ${now.line}: ${now.message})`;
  // A number that isn't whole is written as a float, so it reads back as one.
  const asWritten = (v) => (typeof v === "number" && !Number.isInteger(v) ? new TomlFloat(v)
    : Array.isArray(v) ? v.map(asWritten)
    : v && typeof v === "object" && !(v instanceof TomlFloat) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, asWritten(x)]))
    : v);
  const want = { ...was.value, files: Object.fromEntries(hashes) };
  for (const [k, v] of Object.entries(set)) {
    if (v === null || (TABLES.includes(k) && !v.length)) delete want[k];
    else want[k] = asWritten(v);
  }
  const keys = new Set([...Object.keys(want), ...Object.keys(now.value)]);
  const differs = [...keys].find((k) => !sameToml(want[k], now.value[k]));
  return differs ? `its "${differs}" would not read back as it was` : "";
}

/**
 * The opened pack as a zip to download. Unchanged (same files, nothing set), it is the very
 * bytes that were opened. Otherwise the manifest keeps everything the author wrote, with
 * `set` applied (pack_id, version, api_version...) and [files] hashed afresh.
 */
export async function packBytes(report, { files = report.files, set = {} } = {}) {
  const same = files === report.files && Object.entries(set).every(([k, v]) => report.manifest?.[k] === v);
  if (same) return report.bytes;
  const sorted = [...files].sort((a, b) => byteOrder(a.path, b.path));
  const hashes = [];
  for (const f of sorted) hashes.push([f.path, await sha256Hex(f.data)]);
  const manifest = rewriteManifest(report.manifestText, set, hashes);
  // Never lose what the author wrote: a manifest that doesn't read back is not written.
  const problem = rewriteProblem(report.manifestText, set, hashes, manifest);
  if (problem) throw new Error(`manifest.toml can't be rewritten safely: ${problem}, so the pack is left as it was`);
  return writeZip([{ path: "manifest.toml", data: enc.encode(manifest) }, ...sorted]);
}
