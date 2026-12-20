/* My zones → an arena's editors → Scripts: the arena's own Lua scripts, changed on its page on My
   arenas (spec zone-link, "Arena scripts"). script-editor.js shows this part beside the Settings
   and Controls, for the arena's owner, when the zone's operator has turned it on: zone_info's
   `arenas` lists "scripts" in `owner_writes` and `owner_scripts` is "on". Otherwise the part says
   the zone doesn't let owners do this. Changes are set_arena_scripts (the zone compiles the script
   and answers the result) and wipe_arena_data (the script's saved data); arena_scripts reads what
   the arena has. Text from a zone (log lines) is only ever set as textContent. */

/* ------------------------------------------------------------ pure parts */

/** The most a script may be, in bytes (256 KiB). */
export const SCRIPT_MAX = 262144;

/** The note for an arena whose zone does not let its owners change the scripts. */
export const SCRIPTS_OFF_NOTE = "This zone doesn't let owners do this: its operator has not turned on the arena scripts from the site.";

/** Whether the zone lets its arena owners change the scripts (zone_info's `arenas`): `owner_scripts`
    "on" and "scripts" among the `owner_writes`. */
export function ownerScripts(policy) {
  if (!policy || policy.owner_scripts !== "on") return false;
  return Array.isArray(policy.owner_writes) && policy.owner_writes.includes("scripts");
}

/** What is wrong with a script's text, as the zone checks it, or "". An empty script is fine: it
    just means the arena runs none. */
export function scriptProblem(text, bytes = new TextEncoder().encode(String(text ?? "")).length) {
  if (bytes > SCRIPT_MAX) return `The script is ${bytes} bytes; the most is 256 KiB (${SCRIPT_MAX} bytes).`;
  return "";
}

/** A compile result in words: the errors the zone reported, or a plain note when it sent none. */
export function compileWords(errors) {
  const list = (Array.isArray(errors) ? errors : []).filter((e) => e && typeof e.message === "string");
  if (!list.length) return "The script didn't compile.";
  const [first, ...rest] = list;
  const where = Number.isInteger(first.line) ? ` line ${first.line}` : "";
  if (rest.length) return `The script didn't compile:${where} ${first.message} (and ${rest.length} more).`;
  return `The script didn't compile:${where} ${first.message}.`;
}

/** The sentence for a refused scripts op: each of the zone's refusals in plain words, the rest as
    `fallback(r)` says them. */
export function scriptRefusal(r, fallback) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  const zcode = r && r.error && r.error.code === "zone_error" ? err.zone_code : "";
  const d = err.detail || {};
  switch (zcode) {
    case "forbidden": return "The zone doesn't let you change this arena's scripts.";
    case "wrong_state": return "The arena is not open now, so its scripts can't be changed.";
    case "limit_reached":
      if (d.limit === "per_minute") return "That is a lot of changes in a minute. Wait a moment and try again.";
      return "The script is larger than the zone takes.";
    case "compile_failed": return compileWords(d.errors);
    case "no_data": return "The arena's scripts have no saved data to wipe.";
    default: return fallback(r);
  }
}

/** "14:05 UTC" for a log event's time, or "" when it has none. */
export function logTime(at) {
  if (!Number.isFinite(at)) return "";
  const d = new Date(at * 1000);
  const p = (x) => String(x).padStart(2, "0");
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

/** One script log event as a line: "14:05 UTC  the script ran." */
export function scriptLogWords(e) {
  const at = e && Number.isFinite(e.at) ? logTime(e.at) : "";
  const line = e && typeof e.line === "string" ? e.line : "";
  return at ? `${at}  ${line}` : line;
}
