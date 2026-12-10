/* The Armory's client: an account's own collection on the site service, under /api/me/armory
   (site-service docs/api.md, "Armory"). It keeps game modes, as the game mode wizard makes them: a
   foundation.mode/1 object. My Armory (armory.js), the wizard (mode-wizard.js) and the Foundry
   (foundry.js) use it. The Foundry (docs/api.md, "Foundry") is what accounts share from their
   Armory for everyone to browse, under /api/foundry; sharing is /api/me/armory/{id}/share.

   The pure parts check a mode file in the browser by the service's own rules, so a bad file is
   refused with its reason before it is sent; the service checks it again. */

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
export const LIMITS = Object.freeze({ modes: 100, mode_bytes: 16384, name_chars: 48 });

const FEATURE_ID = /^[a-z0-9._-]{1,64}$/;
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const KEY = /^[!-~]{1,64}$/;
const SHA = /^[0-9a-f]{64}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const MEMBERS = new Set(["format", "name", "made_by", "feature", "settings", "placed"]);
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
    return "The file doesn't say which feature the mode is for.";
  }
  if (!FEATURE_ID.test(f.id)) return `"${f.id.slice(0, 64)}" is not a feature id.`;
  if (!VERSION.test(f.version)) return `"${f.version.slice(0, 32)}" is not a feature version (like 1.2.0).`;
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
    case "armory_full": return "Your Armory is full: it keeps 100 game modes. Delete one to keep another.";
    case "too_large": return "That game mode is too large to keep: 16 KB at most.";
    case "no_such_item": return "That game mode is no longer in your Armory. Reload the page to see what is.";
    case "invalid_item": return r.error.message ? `The service refused the game mode: ${r.error.message}` : "The service refused the game mode.";
    case "taken_down": return "Staff took this game mode down from the Foundry, so it can't be shared again.";
    case "shared_full": return "You share 100 items already, the most at once. Stop sharing one to share another.";
    case "share_limit": return "You've shared 20 times in the last day, the most allowed. Try again tomorrow.";
    case "not_shared": return "That game mode isn't in the Foundry any more.";
    case "own_item": return "That one is yours already.";
    case "already_kept": return "You kept a copy of this one already: it's in your Armory.";
    case "already_reported": return "You reported this one already. Staff will look at it.";
    case "invalid_report": return r.error.message ? `The report was refused: ${r.error.message}` : "Pick a reason for the report.";
    default: return messageFor(r);
  }
}

/** The client: each call answers as account.js's api does ({ ok, status, data, error }). */
export function armory(fetchImpl = globalThis.fetch) {
  const call = (path, opts) => api(path, opts, fetchImpl);
  const at = (id) => `${ARMORY}/${encodeURIComponent(id)}`;
  return {
    list: () => call(`${ARMORY}?kind=mode`),
    get: (id) => call(at(id)),
    save: (mode) => call(ARMORY, { method: "POST", body: mode }),
    replace: (id, mode) => call(at(id), { method: "PUT", body: mode }),
    remove: (id) => call(at(id), { method: "DELETE" }),
    /** Shares the item in the Foundry, or shares it again (the snapshot is replaced). */
    share: (id) => call(`${at(id)}/share`, { method: "POST" }),
    unshare: (id) => call(`${at(id)}/share`, { method: "DELETE" }),
  };
}

/** The Foundry's client: browsing is public; keep and report need an account session. */
export function foundry(fetchImpl = globalThis.fetch) {
  const call = (path, opts) => api(path, opts, fetchImpl);
  const at = (fid) => `${FOUNDRY}/${encodeURIComponent(fid)}`;
  return {
    /** A page of shared game modes, newest share first: { items, page, next, per_page }. */
    list: ({ feature = "", page = 1 } = {}) => {
      const q = new URLSearchParams({ kind: "mode" });
      if (feature) q.set("feature", feature);
      if (page > 1) q.set("page", String(page));
      return call(`${FOUNDRY}?${q}`);
    },
    get: (fid) => call(at(fid)),
    keep: (fid) => call(`${at(fid)}/keep`, { method: "POST" }),
    report: (fid, reason, note = "") => call(`${at(fid)}/report`, { method: "POST", body: note ? { reason, note } : { reason } }),
  };
}
