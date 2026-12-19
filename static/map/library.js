// The map editor's Your maps, arena picker and Put on (website#324), ported from the Foundation zone's
// map editor (its library panel: Save to my maps, Open, Rename, Delete, Add a .lvl, and the copy a
// Download keeps). There, maps were kept by the zone; here they are Armory file items of kind "map"
// (site-service /api/me/armory), so the same maps show on My Armory and the account page.
// Put on sends the map to an arena the account owns: an upload, then the zone's set_arena_map, as the
// arena page's Map part does (arena-map.js). Names from the service or a zone are set as textContent.

import { api } from "../account.js";
import { armoryMessage } from "../armory-api.js";
import { classicArts, classicSheetIn, CLASSIC_UPLOAD_WORDS } from "../uploads.js";

/** The longest name an Armory item takes. */
export const NAME_MAX = 48;

/** The maps among an Armory listing, most recently changed first: [{ id, name, size, updated_at }]. */
export function mapsOf(r) {
  const items = r && r.ok && r.data && Array.isArray(r.data.items) ? r.data.items : [];
  return items.filter((it) => it && it.kind === "map" && typeof it.id === "string" && typeof it.name === "string")
    .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
}

/** The Name field as the map's name in Your maps: no path, no ".lvl", no control characters, at most
    NAME_MAX long; "map" when nothing is left. */
export function itemName(text) {
  let t = String(text == null ? "" : text).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  t = t.replace(/^.*[\\/]/, "").replace(/\.lvl$/i, "").trim();
  return t.slice(0, NAME_MAX).trim() || "map";
}

/** The zone and arena an address names (/create/map/?zone=<id>&arena=<name>), or null. */
export function arenaOf(search) {
  let q;
  try { q = new URLSearchParams(search); } catch { return null; }
  const zone = q.get("zone") || "", arena = q.get("arena") || "";
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(zone) || !arena || arena.length > 64 || /[\u0000-\u001f]/.test(arena)) return null;
  return { zone, arena };
}

/** The editor's address for an arena's map: what the arena page's Map tab links to. `back`: the page
    to go back to after Put on (the game mode wizard's), as returnOf reads it. */
export const editorHref = (zone, arena, back = "") => `/create/map/?${new URLSearchParams({ zone, arena, ...(returnPath(back) ? { return: back } : {}) })}`;

/** A page of this site that "Back to the wizard" may go to: My arenas, with its hash. Anything else
    (another site, a protocol, //host) is not one. */
function returnPath(v) {
  const t = String(v || "");
  return t.length <= 512 && /^\/my-arenas\/(#[^\s\\]*)?$/.test(t) ? t : "";
}
/** The page `?return=` names to go back to, or "" (website#240). */
export function returnOf(search) {
  try { return returnPath(new URLSearchParams(search).get("return")); } catch { return ""; }
}

/** An arena in the picker as a value, and back: "" is "None: just a map". */
export const pickValue = (a) => (a ? `${a.zoneId}\n${a.arena}` : "");
export const pickedOf = (value, arenas) => (value ? arenas.find((a) => pickValue(a) === value) || null : null);

/** The line under the title for the arena being edited, or "". `opened`: the arena's map the editor
    holds unchanged; `draft`: the map differs from the arena's (the Draft tag, as on the zone's editor). */
export function editingWords(a, opened = "", draft = false) {
  if (!a) return "";
  const head = `Editing the map for ${a.arena} in ${a.zone}.`;
  if (draft) return `${head} Draft: ${a.arena} keeps its map until you Put this one on.`;
  return `${head}${opened ? ` Its current map, ${opened}, is open.` : ""}`;
}

/** The arena's own page on My arenas, at its Map tab (my-arenas.js arenaHash): the editor's way back. */
export const arenaPageHref = (a) => `/my-arenas/#${new URLSearchParams({ zone: a.zoneId, arena: a.arena, tab: "map" })}`;

/** The Put on button's words and whether it can be pressed: { text, disabled, why }. As Publish on the
    zone's editor, it is off while the map is the arena's own (`draft` false: nothing to put on). */
export function putOnState(a, takes, draft = true) {
  if (takes === false) return { text: a ? `Put on ${a.arena}` : "Put on an arena", disabled: true, why: NO_FILES };
  if (!a) return { text: "Put on an arena", disabled: true, why: "Pick one of your arenas above to put the map on it." };
  if (!draft) return { text: `Put on ${a.arena}`, disabled: true, why: `${a.arena} has this map already: change it first.` };
  return { text: `Put on ${a.arena}`, disabled: false, why: `Sends the map to ${a.arena} in ${a.zone}.` };
}

/** Save to my maps: on only while the map has changes Your maps doesn't hold (`seq`, the editor's
    change count, against `libSeq`, the count when they last matched) or a Name it isn't kept under
    (`renamed`), and where the site takes files: { disabled, lit, title }. */
const SAVE_CHANGES = "Keep this map in Your maps";
const SAVE_NAME = "Keep this map in Your maps under its new name";
const SAVED = "No unsaved changes";
export function saveState(seq, libSeq, takes, renamed = false) {
  if (takes === false) return { disabled: true, lit: false, title: NO_FILES };
  if (seq !== libSeq) return { disabled: false, lit: true, title: SAVE_CHANGES };
  if (renamed) return { disabled: false, lit: true, title: SAVE_NAME };
  return { disabled: true, lit: false, title: SAVED };
}

/** What the page says up front when the site takes no files. */
export const NO_FILES = "This site isn't taking files yet, so Save to my maps and Put on are off. Download still works.";

/** Whether the site takes files: false when its uploads answer 404 not_found (no uploads host set
    up), true when they answer, null when it can't be told (signed out, offline). */
export async function takesFiles(fetchImpl) {
  const r = await api("/api/me/uploads", {}, fetchImpl);
  if (r.ok) return true;
  if (r.status === 404 && r.error && r.error.code === "not_found") return false;
  return null;
}

/** The account's first pilot name, which an Armory file is credited to (as My Armory does), or "". */
export async function pilotName(fetchImpl) {
  const r = await api("/api/me", {}, fetchImpl);
  const names = r.ok && r.data && Array.isArray(r.data.names) ? r.data.names : [];
  const n = names.find((x) => x && typeof x.name === "string");
  return n ? n.name : "";
}

/** Keeps `bytes` in Your maps as `name`. `replaces`: the item the map was opened from or last saved
    as, removed once the new copy is kept, since the Armory has no way to swap a file's bytes (the
    decision on website#324). A map that carries a Classic community sheet can't be kept (website#263):
    it is refused here, with the code the words map to. Answers { ok, item, removed } or
    { ok: false, r }. */
export async function saveMap(client, bytes, name, madeBy, replaces = "", fetchImpl = globalThis.fetch) {
  const held = await classicSheetIn(bytes, await classicArts(fetchImpl)).catch(() => null);
  if (held) return { ok: false, r: { ok: false, status: 0, data: null, error: { code: "classic_tiles", message: "" } } };
  const r = await client.uploadFile("map", bytes, { name, madeBy });
  if (!r.ok) return { ok: false, r };
  const item = r.data || {};
  let removed = true;
  if (replaces && replaces !== item.id) removed = (await client.remove(replaces)).ok;
  return { ok: true, item, removed };
}

/** The words for a Your maps call that failed. */
export const libraryWords = (r) => (r && r.error && r.error.code === "classic_tiles" ? CLASSIC_UPLOAD_WORDS : armoryMessage({ ...r, file: true }));

/** Puts a map's bytes on arena `a` through the site: an upload, a check that the site kept the very
    bytes sent, then the zone's set_arena_map with their hash and size. `deps` { upload, sha256Hex,
    sameUpload, ops }. Answers { ok, pending, map } or { ok: false, stage: "upload" | "zone", r }. */
export async function putOnArena(deps, a, file, bytes) {
  const up = await deps.upload("map", bytes);
  if (!up.ok) return { ok: false, stage: "upload", r: up };
  const sha256 = await deps.sha256Hex(bytes);
  if (!deps.sameUpload(up.data, sha256, bytes.length)) return { ok: false, stage: "upload", r: { ok: false, status: 0, error: { code: "mismatch", message: "" } } };
  const r = await deps.ops(a.zoneId, "set_arena_map", { name: a.arena, file, url: up.data.url, sha256, size: bytes.length });
  if (!r.ok) return { ok: false, stage: "zone", r };
  const done = r.data && r.data.ok ? r.data.ok : {};
  return { ok: true, pending: Boolean(done.pending), map: done.map && typeof done.map.name === "string" ? done.map : null };
}

/** Put on for an arena that plays the zone's own map, shared with the zone's other arenas (website#240). */
export const ownCopyWords = (a) => `${a.arena} plays ${a.zone}'s own map, which the zone's other arenas share. Put on gives ${a.arena} a map of its own, this one; the other arenas keep theirs.`;

/** What Put on did, in a sentence. */
export function putWords(a, res, words) {
  if (!res.ok) {
    if (res.r && res.r.error && res.r.error.code === "mismatch") return "The site kept a different file from the one sent, so the zone was not asked. Try again.";
    return `${a.arena} kept its map: ${words(res)}`;
  }
  const name = res.map ? res.map.name : "the map";
  return res.pending ? `${name} is pending until ${a.arena} is empty, then it goes in.` : `${a.arena} now uses ${name}.`;
}

/** Base64 (get_map's map data) to bytes, or null. */
export function fromBase64(b64) {
  if (typeof b64 !== "string") return null;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** "21 KB", "512 bytes". */
export function sizeWords(n) {
  if (!Number.isFinite(n) || n < 0) return "";
  return n < 1024 ? `${n} byte${n === 1 ? "" : "s"}` : `${Math.round(n / 1024)} KB`;
}

/** When an item was saved, short: "saved 11:52" today, "saved 3 Dec" before. */
export function savedWords(unix, now = new Date()) {
  if (!Number.isFinite(unix)) return "";
  const d = new Date(unix * 1000);
  const today = d.toDateString() === now.toDateString();
  return today
    ? `saved ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
    : `saved ${d.getDate()} ${d.toLocaleString("en", { month: "short" })}`;
}

/** Fills `list` (a <ul>) with Your maps. `on`: { open(m), rename(m), remove(m) }; `current` the id of
    the map being edited. `state`: "ok", "off" (no files on this site), "out" (signed out) or "error". */
export function renderMaps(doc, list, maps, { current = "", on, state = "ok", now = new Date() } = {}) {
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const items = [];
  for (const m of state === "ok" ? maps : []) {
    const li = el("li", m.id === current ? "libmap on" : "libmap");
    li.append(el("span", "libname", m.name));
    li.append(el("span", "libmeta", [sizeWords(m.size), savedWords(m.updated_at, now), m.id === current ? "open now" : ""].filter(Boolean).join(" · ")));
    const acts = el("span", "libacts");
    for (const [word, act, label] of [["Open", on.open, `Open ${m.name}`], ["Rename", on.rename, `Rename ${m.name}`], ["Remove", on.remove, `Remove ${m.name} from your maps`]]) {
      const b = el("button", "link", word);
      b.type = "button";
      b.setAttribute("aria-label", label);
      b.addEventListener("click", () => act(m));
      acts.append(b);
    }
    if (m.id === current) acts.children[0].setAttribute("aria-current", "true");
    li.append(acts);
    items.push(li);
  }
  if (!items.length) {
    items.push(el("li", "libmap dim", {
      ok: "None yet. Add a .lvl, or Save to my maps.",
      off: "This site isn't taking files yet, so no maps can be kept here.",
      out: "Sign in to keep maps here.",
      error: "Your maps couldn't be read. Reload the page to try again.",
    }[state] || ""));
  }
  list.replaceChildren(...items);
}
