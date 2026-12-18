// The LVZ studio's parts that need no page (studio.js): Your LVZ (the Armory's lvz items), the
// arena's level files as arena_content gives them, the Open menu, and names. Node tests use it as is.

/** The largest .lvz an arena takes, and the most the site uploads or the Armory keeps: 5 MiB
    (site-service "Owner uploads" and the Armory's lvz kind). */
export const LVZ_MAX = 5 * 1024 * 1024;

const SHA = /^[0-9a-f]{64}$/;

/** The most a file chosen from disk may be (an .lvz opened, or an image or file added), and all the
    files chosen at once together: lvz.js's own limits for reading an .lvz, checked before anything
    is read. */
export const PICK_MAX = 16 * 1024 * 1024, PICK_TOTAL_MAX = 64 * 1024 * 1024;

/** Why files chosen from disk (File objects, or anything with name and size) are too large to
    read, or "" when they aren't. */
export function tooBig(files) {
  const list = [...(files || [])];
  const one = list.find((f) => f.size > PICK_MAX);
  if (one) return `${one.name} is ${kb(one.size)}; a file chosen here must be 16 MB or smaller.`;
  const all = list.reduce((n, f) => n + f.size, 0);
  if (all > PICK_TOTAL_MAX) return `Those files come to ${kb(all)}; choose 64 MB or less at once.`;
  return "";
}

export const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

/** The file name an arena keeps an .lvz under, as Dare's server made it: letters, digits, . _ - ;
    at most 28 before ".lvz". The zone link takes the same (a name ending .lvz). */
export function arenaSafe(n) {
  const s = String(n).replace(/^.*[\\/]/, "").replace(/\.lvz$/i, "").replace(/[^A-Za-z0-9._-]/g, "_").replace(/^[._]+|[._]+$/g, "").slice(0, 28);
  return (s || "graphics") + ".lvz";
}

/** Your LVZ: the lvz items of an Armory listing (api()'s answer), last changed first, as
    [{ id, name, size, sha256 }]; [] for any answer that isn't a listing. */
export function lvzItems(r) {
  const items = r && r.ok && r.data && Array.isArray(r.data.items) ? r.data.items : [];
  return items.filter((x) => x && x.kind === "lvz" && typeof x.id === "string" && typeof x.name === "string")
    .map((x) => ({ id: x.id, name: x.name, size: Number.isFinite(x.size) ? x.size : 0, sha256: typeof x.sha256 === "string" ? x.sha256.toLowerCase() : "" }));
}

/** The arena's level files from an arena_content answer (`ok`): [{ name, size, sha256 }], the .lvz
    files only; the map as { name, size, sha256 } or null. */
export function arenaFiles(content) {
  const c = content && typeof content === "object" ? content : {};
  const files = (Array.isArray(c.files) ? c.files : []).filter((f) => f && typeof f.name === "string" && /\.lvz$/i.test(f.name))
    .map((f) => ({ name: f.name, size: Number.isFinite(f.size) ? f.size : 0, sha256: typeof f.sha256 === "string" ? f.sha256.toLowerCase() : "" }));
  const m = c.map && typeof c.map === "object" && typeof c.map.sha256 === "string" ? { name: String(c.map.name || ""), size: c.map.size, sha256: c.map.sha256.toLowerCase() } : null;
  return { files, map: m };
}

/** The Armory item holding these very bytes (by SHA-256), or null. The zone link names an arena's
    files and their hashes but doesn't send them, so the site can open one only when a copy is kept. */
export function keptCopy(file, items) {
  const h = file && typeof file.sha256 === "string" ? file.sha256.toLowerCase() : "";
  if (!SHA.test(h)) return null;
  return (items || []).find((x) => x && x.sha256 === h) || null;
}

/** The Open menu: [[group label, [[value, text]]]], groups with nothing left out. `arena` is the
    picked arena's name or ""; `files` its .lvz files (arenaFiles); `items` Your LVZ (lvzItems). */
export function openGroups({ arena = "", files = [], items = [] } = {}) {
  const groups = [];
  if (arena && files.length) {
    groups.push([`On ${arena}`, files.map((f) => ["arena:" + f.name, keptCopy(f, items) ? f.name : `${f.name} (no copy kept here)`])]);
  }
  if (items.length) groups.push(["Your LVZ", items.map((x) => ["lib:" + x.id, `${x.name} · ${kb(x.size)}`])]);
  return groups;
}

/** The arena picker's choices from arena-send.js myArenas: [[value, text]], value the index. */
export const arenaChoices = (arenas) => (arenas || []).map((a, i) => [String(i), `${a.arena} · ${a.zone}`]);
/** The arena picker's one choice for an arena picked up front ({ zoneId, zone, arena }). */
export const fixedArena = (place) => ["here", `${place.arena} · ${place.zone || place.zoneId}`];
