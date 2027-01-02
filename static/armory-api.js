/* The Armory's client: an account's own collection on the site service, under /api/me/armory
   (site-service docs/api.md, "Armory"). It keeps game modes, as the game mode wizard makes them: a
   foundation.mode/1 object. My Armory (armory.js), the wizard (mode-wizard.js) and the Foundry
   (foundry.js) use it. The Foundry (docs/api.md, "Foundry") is what accounts share from their
   Armory for everyone to browse, under /api/foundry; sharing is /api/me/armory/{id}/share.

   The pure parts check a mode file in the browser by the service's own rules, so a bad file is
   refused with its reason before it is sent; the service checks it again.

   The Armory and the Foundry also keep files (website#145, docs/api.md "Armory files"): maps,
   tilesets, graphics and banners, uploaded raw to /api/me/armory/files. sheet-preview.js says what
   a file is before it is sent. A file's bytes are read on the site's own origin, from
   /api/me/armory/{id}/file and /api/foundry/{fid}/file, for previews and the map editor: /a/ is on
   the uploads host, which a page can't read. */

import { api, messageFor } from "./account.js";

export const ARMORY = "/api/me/armory";
export const FOUNDRY = "/api/foundry";
/** A report's reasons, as the service takes them, with what the form says. */
export const REPORT_REASONS = Object.freeze([
  { id: "spam", words: "Spam or advertising" },
  { id: "offensive", words: "Offensive" },
  { id: "not_theirs", words: "Not the sharer's own work" },
  { id: "broken", words: "It doesn't work" },
  { id: "other", words: "Something else" },
]);
/** The longest note a report may carry, in characters. */
export const REPORT_NOTE_CHARS = 280;
export const MODE_FORMAT = "foundation.mode/1";
/** The service's limits (it says them in every list answer; these are the defaults until it does). */
export const LIMITS = Object.freeze({ modes: 100, mode_bytes: 16384, name_chars: 48, files: 300, file_bytes: 200 * 1024 * 1024 });
/** The kinds of file the Armory keeps (sheet-preview.js FILE_KINDS has their words and limits). */
export const FILE_KIND_IDS = Object.freeze(["map", "tileset", "graphic", "banner"]);

const FEATURE_ID = /^[a-z0-9._-]{1,64}$/;
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const KEY = /^[!-~]{1,64}$/;
const SHA = /^[0-9a-f]{64}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const MEMBERS = new Set(["format", "name", "made_by", "feature", "settings", "placed", "graphics"]);
/** The most graphics slots a mode picks for, as the service keeps them. */
export const GRAPHICS_MAX = 8;
const SLOT_ID = /^[a-z0-9_-]{1,32}$/;
const PICK_ID = /^[A-Za-z0-9_-]{1,64}$/;
const chars = (s) => [...s].length;

/** How many numbers a setting's value holds, or -1 when it isn't a value a mode may keep: a
    string, a number, true or false, or a list of numbers or of lists of numbers. */
function numbers(v) {
  if (typeof v === "string" || typeof v === "boolean") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? 0 : -1;
  if (!Array.isArray(v)) return -1;
  let n = 0;
  for (const x of v) {
    if (typeof x === "number" && Number.isFinite(x)) n++;
    else if (Array.isArray(x) && x.every((y) => typeof y === "number" && Number.isFinite(y))) n += x.length;
    else return -1;
  }
  return n;
}

function settingsProblem(s, where) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return `${where} must be an object of settings.`;
  const keys = Object.keys(s);
  if (keys.length > 200) return `${where} has ${keys.length} settings; a mode keeps at most 200.`;
  for (const k of keys) {
    if (!KEY.test(k)) return `${where}: "${k.slice(0, 64)}" is not a setting name (1 to 64 printable characters, no spaces).`;
    const n = numbers(s[k]);
    if (n < 0) return `${where}: ${k} is not a value a mode can keep (text, a number, true or false, or a list of numbers).`;
    if (n > 512) return `${where}: ${k} has ${n} numbers; at most 512.`;
  }
  return "";
}

/** What is wrong with `mode` as a foundation.mode/1 game mode, or "" when the service would take
    its shape. `text`: the file's text, for its size. `limits`: the service's, when it said them. */
export function modeProblem(mode, { text = "", limits = LIMITS } = {}) {
  const max = limits.mode_bytes || LIMITS.mode_bytes;
  if (text && new TextEncoder().encode(text).length > max) return `The file is larger than ${Math.round(max / 1024)} KB, the most a game mode may be.`;
  if (!mode || typeof mode !== "object" || Array.isArray(mode)) return "This is not a game mode file.";
  if (mode.format !== MODE_FORMAT) return `This is not a game mode file: its format is not ${MODE_FORMAT}.`;
  const extra = Object.keys(mode).filter((k) => !MEMBERS.has(k));
  if (extra.length) return `The file has ${extra.map((k) => `"${k.slice(0, 32)}"`).join(", ")}, which a game mode may not have.`;
  const nameMax = limits.name_chars || LIMITS.name_chars;
  if (typeof mode.name !== "string" || !mode.name.trim()) return "The mode has no name.";
  if (chars(mode.name.trim()) > nameMax) return `The mode's name is longer than ${nameMax} characters.`;
  if (CONTROL.test(mode.name)) return "The mode's name has characters a name may not have.";
  if (typeof mode.made_by !== "string" || !mode.made_by) return "The file doesn't say who made the mode.";
  const f = mode.feature;
  if (!f || typeof f !== "object" || Array.isArray(f) || typeof f.id !== "string" || typeof f.version !== "string" || Object.keys(f).length !== 2) {
    return "The file doesn't say which bundle the mode is for.";
  }
  if (!FEATURE_ID.test(f.id)) return `"${f.id.slice(0, 64)}" is not a bundle id.`;
  if (!VERSION.test(f.version)) return `"${f.version.slice(0, 32)}" is not a bundle version (like 1.2.0).`;
  const sp = settingsProblem(mode.settings, "settings");
  if (sp) return sp;
  if (mode.placed !== undefined) {
    const p = mode.placed;
    if (!p || typeof p !== "object" || Array.isArray(p)) return "placed must be an object.";
    if (Object.keys(p).some((k) => k !== "map_sha256" && k !== "settings")) return "placed may hold only map_sha256 and settings.";
    if (typeof p.map_sha256 !== "string" || !SHA.test(p.map_sha256)) return "placed.map_sha256 must be a map's SHA-256 in lower-case hex.";
    const pp = settingsProblem(p.settings, "placed.settings");
    if (pp) return pp;
  }
  if (mode.graphics !== undefined) return graphicsProblem(mode.graphics);
  return "";
}

/** What is wrong with a mode's graphics picks, or "": the service's rule (site-service
    docs/api.md, "Armory"). By slot id (1 to 32 of a-z, 0-9, _ and -), at most GRAPHICS_MAX; a pick
    is { from: "stock" }, or { from: "mine" | "foundry", id, name? } with an Armory or Foundry id
    and a name of at most 48 characters, and nothing else. */
export function graphicsProblem(g) {
  if (!g || typeof g !== "object" || Array.isArray(g)) return "graphics must be an object: a pick for each slot.";
  const slots = Object.keys(g);
  if (slots.length > GRAPHICS_MAX) return `graphics picks for ${slots.length} slots; at most ${GRAPHICS_MAX}.`;
  for (const slot of slots) {
    if (!SLOT_ID.test(slot)) return `"${slot.slice(0, 32)}" is not a graphics slot (1 to 32 of a-z, 0-9, _ and -).`;
    const p = g[slot];
    if (!p || typeof p !== "object" || Array.isArray(p)) return `The pick for ${slot} must be an object.`;
    if (p.from === "stock") {
      if (Object.keys(p).length !== 1) return `A stock pick (${slot}) holds only "from".`;
      continue;
    }
    if (p.from !== "mine" && p.from !== "foundry") return `The pick for ${slot} must say where it is from: stock, mine or foundry.`;
    if (Object.keys(p).some((k) => k !== "from" && k !== "id" && k !== "name")) return `The pick for ${slot} may hold only from, id and name.`;
    if (typeof p.id !== "string" || !PICK_ID.test(p.id)) return `The pick for ${slot} names its file by an id of 1 to 64 of A-Z, a-z, 0-9, _ and -.`;
    if (p.name !== undefined && (typeof p.name !== "string" || chars(p.name) > LIMITS.name_chars || CONTROL.test(p.name))) {
      return `The name in the pick for ${slot} must be text of at most ${LIMITS.name_chars} characters.`;
    }
  }
  return "";
}

/** A mode file's text read: { mode } or { problem }. `names`: the account's pilot names. A mode
    made by someone else is kept as made by the account's first name, since the service keeps only
    the account's own names; `madeBy` then says whose it was. */
export function readModeFile(text, { names = [], limits = LIMITS } = {}) {
  let mode;
  try { mode = JSON.parse(text); } catch { return { problem: "This file isn't JSON, so it can't be a game mode file." }; }
  const problem = modeProblem(mode, { text, limits });
  if (problem) return { problem };
  const own = names.find((n) => n.toLowerCase() === mode.made_by.toLowerCase());
  if (own || !names.length) return { mode: { ...mode, name: mode.name.trim(), made_by: own || mode.made_by } };
  return { mode: { ...mode, name: mode.name.trim(), made_by: names[0] }, madeBy: mode.made_by };
}

/** The file a mode downloads as: { name, text }. */
export function modeFile(mode) {
  const slug = String(mode.name || "mode").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "mode";
  return { name: `${slug}.mode.json`, text: `${JSON.stringify(mode, null, 2)}\n` };
}

/** The sentence for an Armory answer that failed. */
export function armoryMessage(r) {
  const code = r && r.error ? r.error.code : "";
  switch (code) {
    case "armory_full": return r.file
      ? "Your Armory is full for files: it keeps 300 files of up to 200 MB in all. Delete one to keep another."
      : "Your Armory is full: it keeps 100 game modes. Delete one to keep another.";
    case "wrong_kind": case "which_sheet": case "invalid_file":
      return r.error.message ? `The service refused the file: ${r.error.message}` : "The service refused the file.";
    case "limit_reached": return "The site is out of room for files just now. Try again later.";
    // a file upload where the site has no uploads host set up (site-service: "This site does not take uploads.")
    case "not_found": return r.file ? "This site isn't taking files yet, so nothing was added." : messageFor(r);
    case "too_large": return r.file ? "That file is too large to keep." : "That game mode is too large to keep: 16 KB at most.";
    case "no_such_item": return `That ${r.file ? "file" : "game mode"} is no longer in your Armory. Reload the page to see what is.`;
    case "invalid_item": return r.error.message ? `The service refused the game mode: ${r.error.message}` : "The service refused the game mode.";
    case "taken_down": return `Staff took this ${r.file ? "file" : "game mode"} down from the Foundry, so it can't be shared again.`;
    case "shared_full": return "You share 100 items already, the most at once. Stop sharing one to share another.";
    case "share_limit": return "You've shared 20 times in the last day, the most allowed. Try again tomorrow.";
    case "not_shared": return `That ${r.file ? "file" : "game mode"} isn't in the Foundry any more.`;
    case "own_item": return "That one is yours already.";
    case "already_kept": return "You kept a copy of this one already: it's in your Armory.";
    case "already_reported": return "You reported this one already. Staff will look at it.";
    case "invalid_report": return r.error.message ? `The report was refused: ${r.error.message}` : "Pick a reason for the report.";
    default: return messageFor(r);
  }
}

/** A file's bytes from a same-origin route: { ok, bytes } or, failed, as api() answers. */
async function bytesOf(fetchImpl, path) {
  let res;
  try { res = await fetchImpl(path, { method: "GET", credentials: "same-origin" }); } catch { return { ok: false, status: 0, error: { code: "network", message: "" } }; }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    const e = data && data.error && typeof data.error === "object" ? data.error : {};
    return { ok: false, status: res.status, error: { code: typeof e.code === "string" ? e.code : "unknown", message: typeof e.message === "string" ? e.message : "" } };
  }
  try { return { ok: true, status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) }; } catch { return { ok: false, status: 0, error: { code: "network", message: "" } }; }
}

/** The client: each call answers as account.js's api does ({ ok, status, data, error }). */
export function armory(fetchImpl = globalThis.fetch) {
  const call = (path, opts) => api(path, opts, fetchImpl);
  const at = (id) => `${ARMORY}/${encodeURIComponent(id)}`;
  return {
    list: () => call(`${ARMORY}?kind=mode`),
    /** Every item, files and modes, last changed first. */
    listAll: () => call(ARMORY),
    /** Keeps `bytes` as a file of `kind`, called `name`, credited to `madeBy`; `sheet` names a
        graphic's stock sheet where its size fits several. The body is the raw file. */
    uploadFile: async (kind, bytes, { name, madeBy, sheet = "" }) => {
      const q = new URLSearchParams({ kind, name, made_by: madeBy });
      if (sheet) q.set("sheet", sheet);
      let res;
      try {
        res = await fetchImpl(`${ARMORY}/files?${q}`, { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "Content-Type": "application/octet-stream" }, body: bytes });
      } catch { return { ok: false, status: 0, data: null, error: { code: "network", message: "" } }; }
      let data = null;
      try { data = await res.json(); } catch { data = null; }
      if (res.ok) return { ok: true, status: res.status, data, error: null };
      const e = data && data.error && typeof data.error === "object" ? data.error : {};
      return { ok: false, status: res.status, data, error: { code: typeof e.code === "string" ? e.code : (res.status >= 500 ? "internal" : "unknown"), message: typeof e.message === "string" ? e.message : "" } };
    },
    /** Renames an item of any kind; a shared snapshot keeps its old name until shared again. */
    rename: (id, name) => call(at(id), { method: "PATCH", body: { name } }),
    /** A file item's bytes: { ok, bytes }. */
    fileBytes: (id) => bytesOf(fetchImpl, `${at(id)}/file`),
    get: (id) => call(at(id)),
    save: (mode) => call(ARMORY, { method: "POST", body: mode }),
    replace: (id, mode) => call(at(id), { method: "PUT", body: mode }),
    remove: (id) => call(at(id), { method: "DELETE" }),
    /** Shares the item in the Foundry, or shares it again (the snapshot is replaced). */
    share: (id) => call(`${at(id)}/share`, { method: "POST" }),
    unshare: (id) => call(`${at(id)}/share`, { method: "DELETE" }),
    /** What the account wears: { slots, patches, cells, rules } (site-service "Wearing Armory items"). */
    wearing: () => call(`${ARMORY}/slots`),
    /** Wears item `item` (an id, or null to empty the slot) on `slot` for `ship`. */
    wear: (slot, ship, item) => call(`${ARMORY}/slots`, { method: "PUT", body: { slot, ship, item } }),
    /** Wears a single-icon item over the icons sheet, or takes it off. */
    wearOver: (id) => call(`${at(id)}/wear`, { method: "POST" }),
    takeOff: (id) => call(`${at(id)}/off`, { method: "POST" }),
    sets: () => call(`${ARMORY}/sets`),
    newSet: (name) => call(`${ARMORY}/sets`, { method: "POST", body: { name } }),
    renameSet: (id, name) => call(`${ARMORY}/sets/${encodeURIComponent(id)}`, { method: "PATCH", body: { name } }),
    removeSet: (id) => call(`${ARMORY}/sets/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Puts `item` at the end of set `id` (out of any other), or with `inSet` false takes it out. */
    setItem: (id, item, inSet) => call(`${ARMORY}/sets/${encodeURIComponent(id)}/items`, { method: "PUT", body: { item, in: inSet } }),
    /** Wears set `id`: `ships` maps a ship item's id to its ship (0 leaves it out); `preview` only says what it would do. */
    applySet: (id, { ships = {}, preview = false } = {}) => call(`${ARMORY}/sets/${encodeURIComponent(id)}/apply`, { method: "POST", body: { ships, preview } }),
  };
}

/** The Foundry's client: browsing is public; keep and report need an account session. */
export function foundry(fetchImpl = globalThis.fetch) {
  const call = (path, opts) => api(path, opts, fetchImpl);
  const at = (fid) => `${FOUNDRY}/${encodeURIComponent(fid)}`;
  return {
    /** A page of shared items of `kind` (a game mode, or a kind of file; "" for every kind), newest
        share first: { items, page, next, per_page }. `feature` filters game modes; `madeBy`, a
        pilot name, keeps only that pilot's work (website#641); `search`, words, keeps what has a
        word starting with each in its name or its maker's; `sort` "kept" puts the most kept first
        (website#334, site-service#72). */
    list: ({ kind = "mode", feature = "", page = 1, madeBy = "", search = "", sort = "" } = {}) => {
      const q = new URLSearchParams();
      if (kind) q.set("kind", kind);
      if (feature && kind === "mode") q.set("feature", feature);
      if (madeBy) q.set("made_by", madeBy);
      if (search) q.set("q", search);
      if (sort && sort !== "new") q.set("sort", sort);
      if (page > 1) q.set("page", String(page));
      const s = q.toString(); // not q.size: Safari before 17 has no size, and it would drop the query
      return call(s ? `${FOUNDRY}?${s}` : FOUNDRY);
    },
    /** Everyone who shared something, A to Z, with how many items each: { pilots: [{ name, count }] }
        (site-service#72). A service without it answers 404. */
    pilots: () => call(`${FOUNDRY}/pilots`),
    get: (fid) => call(at(fid)),
    /** A shared file's bytes: { ok, bytes }. */
    fileBytes: (fid) => bytesOf(fetchImpl, `${at(fid)}/file`),
    keep: (fid) => call(`${at(fid)}/keep`, { method: "POST" }),
    report: (fid, reason, note = "") => call(`${at(fid)}/report`, { method: "POST", body: note ? { reason, note } : { reason } }),
  };
}
