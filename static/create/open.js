// Opening any pack zip in the pack creator: read it, check it the way the client would, and say
// what it holds and how it opens (as a design, or as files and Lua). Also adding a design on top
// of a Lua pack, and writing an opened pack back out with its own manifest kept. No DOM here.

import { readZip } from "./unzip.js";
import { readToml } from "./toml.js";
import { writeZip, byteOrder } from "./zip.js";
import { sha256Hex, fileProblems } from "./core.js";
import { fieldProblems, sheetProblems, tomlString, LIMITS } from "./manifest.js";
import { readWave } from "./sounds.js";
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

/**
 * Reads a pack zip. Returns { ok: false, message } when it isn't a readable zip at all;
 * otherwise a report: { ok, checks: [{ ok, text }], meta, manifestText, files, sheets, size,
 * unpacked, kind: "design" | "lua" | "files", design, designProblem, mainLines, sounds }.
 * `ok` says whether the client would load the pack; each failed check says why in its text.
 */
export async function openPack(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const zip = await readZip(u8);
  if (!zip.ok) return { ok: false, message: zip.message };
  const checks = [];
  const check = (ok, text) => { checks.push({ ok, text }); return ok; };

  const manifestEntry = zip.files.find((f) => f.path === "manifest.toml");
  const files = zip.files.filter((f) => f.path !== "manifest.toml");
  const report = {
    ok: false, checks, bytes: u8, size: u8.length, files, meta: null, manifest: null, manifestText: "",
    sheets: [], unpacked: files.reduce((n, f) => n + f.data.length, 0), kind: "files",
    design: null, designProblem: null, mainLines: 0, sounds: [],
  };
  if (!manifestEntry) {
    check(false, "manifest.toml is missing: every pack has one at the top of its zip.");
    return report;
  }
  report.manifestText = dec.decode(manifestEntry.data);
  const toml = readToml(report.manifestText);
  if (!toml.ok) {
    check(false, `manifest.toml line ${toml.line}: ${toml.message}.`);
    return report;
  }
  const m = toml.value;
  report.manifest = m;
  const str = (v) => (typeof v === "string" ? v : "");
  const meta = {
    pack_id: str(m.pack_id), version: str(m.version), name: str(m.name), description: str(m.description),
    authors: Array.isArray(m.authors) ? m.authors.filter((a) => typeof a === "string") : [],
    license: str(m.license), homepage: str(m.homepage), api_version: m.api_version, cosmetic: m.cosmetic === true,
  };
  report.meta = meta;

  // The manifest's fields.
  const fieldText = fieldProblems(meta).map((p) => p.message);
  if (!API_VERSIONS.includes(meta.api_version))
    fieldText.push(`api_version ${JSON.stringify(meta.api_version ?? null)} is not one the client knows (${API_VERSIONS.join(" or ")}).`);
  check(!fieldText.length, fieldText.length ? fieldText.join(" ") : "Manifest: every field within the pack format");

  // [files]: every file listed, every listed file there, every hash right.
  const listed = m.files && typeof m.files === "object" && !Array.isArray(m.files) ? m.files : null;
  const hashText = [];
  if (!listed) hashText.push("manifest.toml has no [files] table.");
  else {
    for (const f of files) {
      const want = listed[f.path];
      if (want === undefined) hashText.push(`${f.path} is in the pack but not listed in [files].`);
      else if (typeof want !== "string" || !/^[0-9a-f]{64}$/.test(want)) hashText.push(`[files] entry ${f.path} is not a SHA-256.`);
      else if ((await sha256Hex(f.data)) !== want) hashText.push(`${f.path} does not match its hash in [files].`);
    }
    for (const p of Object.keys(listed)) if (!files.some((f) => f.path === p)) hashText.push(`${p} is listed in [files] but missing.`);
  }
  check(!hashText.length, hashText.length ? hashText.join(" ") : "Files and their SHA-256 match [files]");

  // Paths, sizes and counts.
  const limitText = fileProblems(files).map((p) => p.message);
  if (u8.length > LIMITS.zip) limitText.push(`The pack is ${u8.length} bytes; packs may be at most 4 MiB (4194304 bytes).`);
  check(!limitText.length, limitText.length ? limitText.join(" ")
    : `Limits: ${kib(u8.length)} of 4 MiB, ${files.length + 1} of ${LIMITS.files} files`);

  // Ship sheets.
  const sheets = Array.isArray(m.ship_sheet) ? m.ship_sheet : [];
  report.sheets = sheets.map((s) => ({ id: s.id, asset: s.asset }));
  if (sheets.length) {
    const p = sheetProblems(report.sheets, files.map((f) => f.path)).map((x) => x.message);
    check(!p.length, p.length ? p.join(" ") : `Ship sheets: ${sheets.length}, each a PNG in the pack`);
  }

  // Sounds, as the client's decoder reads them.
  for (const f of files) {
    if (!/\.(wav|wa2)$/.test(f.path)) continue;
    const w = readWave(f.data);
    report.sounds.push({ path: f.path, ok: w.ok, message: w.ok ? "" : w.message, seconds: w.ok ? w.seconds : 0 });
  }
  if (report.sounds.length) {
    const bad = report.sounds.filter((s) => !s.ok);
    check(!bad.length, bad.length ? bad.map((s) => `${s.path}: ${s.message}`).join(" ")
      : `Sounds: ${report.sounds.length} WAV, all within the sound limits`);
  }

  report.ok = checks.every((c) => c.ok);

  // How it opens (not a client check: a pack with a broken design still loads and runs).
  const main = files.find((f) => f.path === MAIN_PATH);
  report.mainLines = main ? dec.decode(main.data).split("\n").length : 0;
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
export function addDesignOnTop(files, runtimeText, design = BLANK_DESIGN) {
  if (files.some((f) => f.path === DESIGN_PATH)) return files;
  const out = files.filter((f) => f.path !== RUNTIME_PATH);
  const main = out.find((f) => f.path === MAIN_PATH);
  const tail = ON_TOP_LINES.join("\n") + "\n";
  const mainText = main ? dec.decode(main.data).replace(/\n*$/, "\n\n") + tail : tail;
  return [
    ...out.filter((f) => f.path !== MAIN_PATH),
    { path: MAIN_PATH, data: enc.encode(mainText) },
    { path: DESIGN_PATH, data: enc.encode(writeDesign(design)) },
    { path: RUNTIME_PATH, data: enc.encode(runtimeText) },
  ];
}

/**
 * manifest.toml with top-level keys set (values are written as TOML: strings quoted, numbers
 * as they are) and [files] written afresh from `hashes` ([[path, sha256], ...] in byte order).
 * Every other line of the author's manifest is kept as it was.
 */
export function rewriteManifest(text, set, hashes) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  // Drop the old [files] table: from its header to the next header (or the end).
  const out = [];
  let inFiles = false;
  let firstHeader = -1;
  for (const line of lines) {
    const header = /^\s*\[/.test(line);
    if (header) inFiles = /^\s*\[\s*files\s*\]\s*(#.*)?$/.test(line);
    if (inFiles) continue;
    if (header && firstHeader < 0) firstHeader = out.length;
    out.push(line);
  }
  const top = firstHeader < 0 ? out.length : firstHeader;
  const value = (v) => (typeof v === "string" ? tomlString(v) : String(v));
  for (const [key, v] of Object.entries(set)) {
    const re = new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=`);
    const at = out.slice(0, top).findIndex((l) => re.test(l));
    if (at >= 0) out[at] = `${key} = ${value(v)}`;
    else out.splice(top, 0, `${key} = ${value(v)}`);
  }
  while (out.length && out[out.length - 1].trim() === "") out.pop();
  out.push("", "[files]", ...hashes.map(([p, h]) => `${tomlString(p)} = "${h}"`), "");
  return out.join("\n");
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
  return writeZip([{ path: "manifest.toml", data: enc.encode(manifest) }, ...sorted]);
}
