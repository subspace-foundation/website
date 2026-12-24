// Pack manifests: the spec's field and path rules (pack-format page), with its exact messages,
// and a TOML writer for the fields the creator sets. Pure functions, used by the page and tests.

export const API_VERSION = 1; // the script API the creator writes packs for
export const LIMITS = {
  zip: 4194304, // too_large
  unpacked: 16777216, // too_large_unpacked
  files: 256, // too_many_files, counting manifest.toml
  script: 262144, // script_too_large
  path: 128,
};

const PACK_ID = /^[a-z0-9._-]{1,64}$/;
const VERSION_PART = /^(0|[1-9][0-9]*)$/;
const COMPONENT = /^[a-z0-9._-]+$/;
const DESCRIPTION_MAX = 280;
const TYPES = {
  scripts: ["lua"],
  sounds: ["wav", "wa2", "ogg"], // ogg: Ogg Vorbis, for api_version 2 or later (needs_api_2)
  assets: ["png", "bmp", "bm2", "wav", "wa2", "json", "txt"],
};

// A pack that holds a sheet of the Classic community tilesets can't claim them (website#263): its
// licence says what they are, in the field's 64 characters.
export const CLASSIC_LICENCE = "Classic community tileset: rights unverified, no licence granted";

const chars = (s) => [...s].length; // the spec counts Unicode characters
const problem = (code, where, message) => ({ code, where, message });

export function validVersion(v) {
  const parts = v.split(".");
  return parts.length === 3 && parts.every((p) => VERSION_PART.test(p) && Number(p) <= 65535);
}

/**
 * Every problem with the creator's fields, in the spec's field order. `meta` has pack_id,
 * version, name, description, authors (array), and optionally license and homepage ("" = unset).
 */
export function fieldProblems(meta) {
  const out = [];
  const text = (f, v, lo, hi, required) => {
    if (v === "" || v == null) {
      if (required) out.push(problem("missing_field", f, `manifest.toml is missing the required field "${f}".`));
      return;
    }
    if (chars(v) < lo || chars(v) > hi) out.push(problem("bad_length", f, `${f} must be ${lo} to ${hi} characters long.`));
  };
  if (!meta.pack_id) out.push(problem("missing_field", "pack_id", 'manifest.toml is missing the required field "pack_id".'));
  else if (!PACK_ID.test(meta.pack_id))
    out.push(problem("invalid_pack_id", "pack_id",
      `pack_id "${meta.pack_id}" is not a valid pack id: use lowercase letters, digits, ".", "_" or "-" (at most 64).`));
  if (!meta.version) out.push(problem("missing_field", "version", 'manifest.toml is missing the required field "version".'));
  else if (!validVersion(meta.version))
    out.push(problem("invalid_version", "version",
      `version "${meta.version}" is not a version like "1.0.0" (each part at most 65535).`));
  text("name", meta.name, 1, 64, true);
  text("description", meta.description, 1, DESCRIPTION_MAX, true);
  const authors = meta.authors || [];
  if (authors.length > 16) out.push(problem("too_many", "authors", "authors may list at most 16 entries."));
  if (authors.some((a) => chars(a) < 1 || chars(a) > 64))
    out.push(problem("bad_length", "authors", "each of authors must be 1 to 64 characters long."));
  text("license", meta.license, 1, 64, false);
  if (meta.homepage) {
    if (chars(meta.homepage) > 256) out.push(problem("bad_length", "homepage", "homepage must be 1 to 256 characters long."));
    else if (!/^https?:\/\//.test(meta.homepage))
      out.push(problem("bad_homepage", "homepage", "homepage must be a web address starting with https:// or http://."));
  }
  return out;
}

/**
 * The Classic community sheets a pack holds (website#263), in the collection's order: those whose art is
 * one of `files`. `sheets` [{ id, name, credit, sha256 }], `files` the pack's files each with its
 * recorded `sha256`; a sheet or a file with no hash is never matched.
 */
export function classicHeld(sheets, files) {
  const hashes = new Set((files || []).map((f) => f && f.sha256).filter(Boolean));
  return (sheets || []).filter((s) => s && s.sha256 && hashes.has(s.sha256));
}

/**
 * The Details fields for a pack holding Classic community sheets (website#263): the sheets' credit in
 * the description, and a licence that can't claim the tiles. `credits` are the held sheets' credits, the
 * same credit said once; with none, `meta` comes back as it was. The credit goes in whole and the
 * pack's own words give up the room it needs; where the credits alone don't fit, the description is left
 * over long for fieldProblems to name rather than cut.
 */
export function classicFields(meta, credits = []) {
  const credit = [...new Set(credits.filter(Boolean))].join(" ");
  if (!credit) return meta;
  const own = meta.description || "";
  let mine = own;
  if (chars(own) + chars(credit) + 1 > DESCRIPTION_MAX) {
    const room = DESCRIPTION_MAX - chars(credit) - 1;
    const cut = own.slice(0, Math.max(0, room));
    const at = cut.lastIndexOf(" ");
    mine = (at > 0 ? cut.slice(0, at) : cut).trim();
  }
  return { ...meta, description: mine ? `${mine} ${credit}` : credit, license: CLASSIC_LICENCE };
}

/** The spec's problem with one pack path, or null. Directory entries are never written. */
export function pathProblem(p) {
  const comps = p.split("/");
  if (new TextEncoder().encode(p).length > LIMITS.path || comps.some((c) => !COMPONENT.test(c) || c === "." || c === ".."))
    return problem("unsafe_path", p,
      `${p} is not a valid pack path: use relative paths with "/" and only lowercase letters, digits, ".", "_" and "-".`);
  if (p === "manifest.toml") return null;
  const top = comps[0];
  if (comps.length < 2 || !(top in TYPES))
    return problem("unexpected_path", p, `${p} is outside manifest.toml, scripts/, assets/ and sounds/.`);
  const name = comps[comps.length - 1];
  const dot = name.lastIndexOf(".");
  const ext = dot < 0 ? "" : name.slice(dot + 1);
  if (!TYPES[top].includes(ext)) return problem("file_type", p, `${p} has a file type packs may not contain.`);
  return null;
}

/**
 * Problems with [[ship_sheet]] entries ([{ id, asset, skin_ships? }]) against the pack's file paths.
 * The spec loads a pack with a bad sheet but never uses the sheet, so the creator refuses to write
 * one. `skin_ships` (ship-visual, "Ship sheets") is a non-empty list of distinct ships 0-7: the
 * ships that may wear the sheet as a skin, which is how a stock-sized sheet is drawn at all.
 */
export function sheetProblems(sheets, paths) {
  const out = [];
  const seen = new Set();
  for (const s of sheets) {
    const where = `ship_sheet ${s.id}`;
    if (!Number.isInteger(s.id) || s.id < 1 || s.id > 65535)
      out.push(problem("bad_ship_sheet", "ship_sheet", `Ship sheet id ${s.id} must be a whole number from 1 to 65535.`));
    else if (seen.has(s.id))
      out.push(problem("bad_ship_sheet", where, `Ship sheet id ${s.id} is used twice; ids must be unique in the pack.`));
    seen.add(s.id);
    if (typeof s.asset !== "string" || !/^assets\/.+\.png$/.test(s.asset) || pathProblem(s.asset))
      out.push(problem("bad_ship_sheet", where, `Ship sheet ${s.id}'s asset must be a PNG under assets/.`));
    else if (!paths.includes(s.asset))
      out.push(problem("bad_ship_sheet", where, `Ship sheet ${s.id}'s asset ${s.asset} is not in the pack.`));
    if (s.skin_ships !== undefined) {
      const k = s.skin_ships;
      if (!Array.isArray(k) || !k.length || k.some((n) => !Number.isInteger(n) || n < 0 || n > 7) || new Set(k).size !== k.length)
        out.push(problem("bad_ship_sheet", where, `Ship sheet ${s.id}'s skin_ships must list different ships, each 0 (Warbird) to 7 (Shark).`));
    }
  }
  return out;
}

/** A file name made safe for a pack path: lower case, spaces to "-", other characters dropped. */
export function safeName(name) {
  const s = name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9._-]/g, "");
  return s.replace(/^\.+/, "") || "file";
}

/** A TOML basic string. */
export function tomlString(s) {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\r") out += "\\r";
    else if (c < 0x20 || c === 0x7f) out += "\\u" + c.toString(16).padStart(4, "0");
    else out += ch;
  }
  return out + '"';
}

/**
 * manifest.toml for `meta`, the `[[ship_sheet]]` tables in `sheets` ([{ id, asset, skin_ships? }])
 * and the `[files]` table `files` ([[path, sha256], ...], already in byte order).
 */
export function writeManifest(meta, files, sheets = []) {
  const lines = [
    "# Made with the Open SubSpace pack creator. Every field is described on the",
    "# pack-format page of the extension spec; `oss-pack validate` checks them all.",
    `pack_id = ${tomlString(meta.pack_id)}`,
    `version = ${tomlString(meta.version)}`,
    `api_version = ${meta.api_version || API_VERSION}`,
    `name = ${tomlString(meta.name)}`,
    `description = ${tomlString(meta.description)}`,
    `authors = [${(meta.authors || []).map(tomlString).join(", ")}]`,
  ];
  if (meta.license) lines.push(`license = ${tomlString(meta.license)}`);
  if (meta.homepage) lines.push(`homepage = ${tomlString(meta.homepage)}`);
  for (const s of sheets) {
    lines.push("", "[[ship_sheet]]", `id = ${s.id}`, `asset = ${tomlString(s.asset)}`);
    if (s.skin_ships?.length) lines.push(`skin_ships = [${s.skin_ships.join(", ")}]`);
  }
  lines.push("", "[files]");
  for (const [p, h] of files) lines.push(`${tomlString(p)} = ${tomlString(h)}`);
  return lines.join("\n") + "\n";
}

/**
 * The Details fields the creators edit, in the order they're shown, with v1's labels, hints and
 * placeholders. `max` is the input's length limit; fieldProblems has the spec's rules.
 */
export const DETAILS = [
  { key: "name", label: "Name", required: true, max: 64, placeholder: "Kill Counter" },
  { key: "pack_id", label: "Pack id", required: true, max: 64, mono: true, placeholder: "myzone.kill-counter",
    hint: 'Lowercase letters, digits, ".", "_" and "-". Prefix it with your zone or name so it stays unique.' },
  { key: "version", label: "Version", required: true, max: 32, mono: true,
    hint: "Raise it for every change you publish: a zone names a pack by its exact bytes." },
  { key: "description", label: "Description", required: true, max: 280, lines: 3,
    placeholder: "What the pack does, in a sentence or two." },
  { key: "authors", label: "Authors", placeholder: "Separate several with commas" },
  { key: "license", label: "Licence", max: 64, mono: true, placeholder: "MIT", hint: "An SPDX id such as MIT or GPL-2.0-or-later." },
  { key: "homepage", label: "Homepage", max: 256, mono: true, placeholder: "https://" },
];

/** The authors box's text as a list: comma separated, trimmed, empty entries dropped. */
export const authorsFrom = (text) => text.split(",").map((a) => a.trim()).filter(Boolean);

/** A pack id made from a name: lower case, spaces to "-", other characters dropped, at most 64. */
export function idFromName(name) {
  const s = name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").trim().replace(/\s+/g, "-")
    .replace(/[^a-z0-9._-]/g, "").replace(/-+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  return s.slice(0, 64).replace(/[-.]+$/, "") || "my-design";
}

/** `id`, or id-2, id-3... until it isn't in `taken` (a Set), still at most 64 characters. */
export function freeId(id, taken) {
  if (!taken.has(id)) return id;
  for (let n = 2; ; n++) {
    const tail = `-${n}`;
    const out = id.slice(0, 64 - tail.length) + tail;
    if (!taken.has(out)) return out;
  }
}

/**
 * The manifest keys to set so a pack opened with `meta` gets the Details `next`: only the keys
 * that changed, with an emptied licence or homepage as null (the key is removed).
 */
export function detailsSet(meta, next) {
  const set = {};
  for (const { key } of DETAILS) {
    const was = key === "authors" ? meta.authors || [] : meta[key] || "";
    const now = key === "authors" ? next.authors || [] : next[key] || "";
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    set[key] = now === "" ? null : now;
  }
  return set;
}
