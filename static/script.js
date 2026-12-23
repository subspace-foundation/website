/* The Scripts tab's checks and wording (script-editor.js draws it): an arena's own Lua scripts
   (zone-link 0.27.0, "Owner scripts"). An arena keeps up to 8 scripts, `game` first, each at most
   64 KiB of source; the zone compiles a script before keeping it. The script ops are
   list_arena_scripts, get_arena_script, set_arena_script, remove_arena_script,
   set_arena_script_enabled, arena_script_log and wipe_arena_script_data. Text from a zone (log lines,
   compile messages, sources) is only ever set as textContent. */

/* ------------------------------------------------------------ pure parts */

/** The most one script's source may be, in bytes (64 KiB). */
export const SCRIPT_MAX = 65536;

/** The most scripts one arena keeps. */
export const SCRIPTS_MAX = 8;

/** A script name: `game`, or 1–32 of a–z, 0–9, _ and - starting with a letter. */
export const SCRIPT_NAME = /^[a-z][a-z0-9_-]{0,31}$/;

/** The script ops a zone lists in zone_info when it has owner scripts (zone-link 0.27.0). */
export const SCRIPT_OPS = Object.freeze(["list_arena_scripts", "get_arena_script", "set_arena_script", "remove_arena_script", "set_arena_script_enabled", "arena_script_log", "wipe_arena_script_data"]);

/** The note for a zone whose operator has not turned owner scripts on. */
export const SCRIPTS_OFF_NOTE = "This zone doesn't let owners do this: its operator has not turned on arena scripts from the site.";

/** The note for a zone too old to know the script ops. */
export const NO_SCRIPT_OPS_NOTE = "This zone doesn't run arena scripts through the site.";

/** Whether the zone knows the script ops: its zone_info lists list_arena_scripts. */
export const zoneHasScripts = (info) => !!(info && Array.isArray(info.ops) && info.ops.includes("list_arena_scripts"));

/** Whether owner scripts are on for the zone (zone_info's `arenas`): `owner_scripts` "on" and
    "scripts" among the `owner_writes`. */
export function ownerScripts(policy) {
  if (!policy || policy.owner_scripts !== "on") return false;
  return Array.isArray(policy.owner_writes) && policy.owner_writes.includes("scripts");
}

/** A script's source size in bytes, as the zone counts it (UTF-8). */
export const sourceBytes = (text) => new TextEncoder().encode(String(text ?? "")).length;

/** What is wrong with a script name typed for a new script, or "". `have`: the names the arena has. */
export function nameProblem(name, have = []) {
  const n = String(name ?? "").trim().toLowerCase();
  if (!n) return "Give the script a name, like greeting.";
  if (!SCRIPT_NAME.test(n)) return "A script name is 1 to 32 letters a–z, digits, _ and -, starting with a letter.";
  if (have.includes(n)) return `The arena already has a script called ${n}. Open it from the list.`;
  if (have.length >= SCRIPTS_MAX) return `An arena keeps at most ${SCRIPTS_MAX} scripts. Remove one first.`;
  return "";
}

/** What is wrong with a script's source, as the zone checks it before compiling, or "". */
export function scriptProblem(text) {
  const s = String(text ?? "");
  const bytes = sourceBytes(s);
  if (bytes > SCRIPT_MAX) return `The script is ${bytes} bytes; the most is 64 KiB (${SCRIPT_MAX} bytes).`;
  if (s.includes("\u0000")) return "The script has a zero byte in it. Scripts are plain text.";
  if (s.charCodeAt(0) === 0x1b) return "That is a compiled chunk. Scripts are Lua source text only.";
  return "";
}

/** A script's state in words. */
export function stateWords(state) {
  switch (state) {
    case "running": return "Running";
    case "stopped": return "Not running now (the arena isn't)";
    case "failed": return "Failed: see the log";
    case "disabled": return "Off";
    case "off": return "Off for the whole zone";
    default: return "";
  }
}

/** "1.2 KiB" for a size in bytes, "800 bytes" below 1 KiB. */
export function sizeWords(n) {
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return n === 1 ? "1 byte" : `${n} bytes`;
  return `${(n / 1024).toFixed(1).replace(/\.0$/, "")} KiB`;
}

/** A compile result in words: the first error the zone reported, or a plain note when it sent none. */
export function compileWords(errors) {
  const list = (Array.isArray(errors) ? errors : []).filter((e) => e && typeof e.message === "string");
  if (!list.length) return "The script didn't compile.";
  const [first] = list;
  const where = Number.isInteger(first.line) ? ` line ${first.line}:` : "";
  return `The script didn't compile:${where} ${first.message}`;
}

/** The sentence for a refused script op: the zone's refusals in plain words, the rest as
    `fallback(r)` says them. `read`: the op only read. */
export function scriptRefusal(r, fallback, { read = false } = {}) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  const zcode = r && r.error && r.error.code === "zone_error" ? err.zone_code : "";
  const d = err.detail || {};
  switch (zcode) {
    case "forbidden": if (read) return "The zone doesn't let you see this arena's scripts.";
      return "The zone doesn't let you change this arena's scripts. Only its owner can, while the zone's operator has scripts on.";
    case "wrong_state": return "The arena is not open now, so its scripts can't be changed.";
    case "limit_reached":
      if (d.limit === "per_minute") return "That is a lot of changes in a minute. Wait a moment and try again.";
      if (d.limit === "scripts") return `An arena keeps at most ${SCRIPTS_MAX} scripts. Remove one first.`;
      return "The zone has reached one of its limits for this.";
    case "too_large": return "The script is larger than the zone takes (64 KiB).";
    case "compile_failed": return compileWords(d.errors);
    case "no_such_script": return "The arena has no script of that name any more. The list has been brought up to date.";
    case "bad_request": return "The zone did not accept that. Check the script's name and text.";
    default: return fallback(r);
  }
}

/** "14:05 UTC" for a log line's time, or "" when it has none. */
export function logTime(at) {
  if (!Number.isFinite(at)) return "";
  const d = new Date(at * 1000);
  const p = (x) => String(x).padStart(2, "0");
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

/** One script log line in words: "14:05 UTC  game: the round began." */
export function scriptLogWords(e) {
  if (!e || typeof e.line !== "string") return "";
  const at = logTime(e.at);
  const who = typeof e.script === "string" && e.script ? `${e.script}: ` : "";
  return `${at ? `${at}  ` : ""}${who}${e.line}`;
}
