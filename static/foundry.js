/* The Foundry (/foundry/): game modes accounts share from their Armory, for anyone to browse.
   site.js imports this module on the page that has [data-foundry]; nothing else loads it.

   Browsing is public (site-service docs/api.md, "Foundry"): a gallery of shared game modes, newest
   share first, a filter by feature, and pages. Each card can show its settings, in the game mode
   wizard's own words, from the site's /features/features.json. Signed in, a card can be kept (a copy
   in your Armory, which then goes to an arena of yours through the wizard) and reported; signed out,
   those two ask you to sign in. An address with #item=<fid> shows that one item first, as My Armory
   links to it. Text from the service is only ever set as textContent.

   For a site admin (GET /api/me says "admin": true) it loads foundry-staff.js, the staff tools:
   a Reports tab and Take down. Nobody else downloads that module.

   Shared files (maps, tilesets, graphics and banners, website#145) have a kind filter of their own:
   each card shows a preview drawn from the file's bytes (/api/foundry/{fid}/file), and can be kept
   or downloaded. Graphics are also offered by what they draw, as the Dare zone's Foundry and Armory
   group them (website#334): Ships, Weapons, Items, Effects, Map art, and Screen and HUD, by the stock
   sheet each one replaces. The service lists graphics as one kind, so a group's page is filled from
   as many of its pages as it takes (at most SCAN_PAGES at a time).

   Name effects (website#334, from the Dare zone's plan for them) are a kind of their own: nobody
   uploads them, the Name Effects pack draws them. Their cards come from NAME_EFFECTS, not the
   service; each plays its effect's 3 seconds of the site's own clip of the pack in game
   (static/shots/name-fx, recorded as docs/recording-shots.md says), with the pack's version and
   credits from /packs/packs.json, and Add to my zone leads to the pack's page.

   Graphics and name effects use the Dare zone's card (website#573): the picture on top, then the
   name and what it is ("Bombs · by Lyra"). A graphic is drawn by sprites.js, Dare's icon helper: its
   first frame, playing as the game plays it while the pointer is on the card, and a click on it
   shows the whole sheet bigger. The filters are Dare's two menus: a Category, then, for graphics, a
   Kind with each sheet by its name; both are kept in the address (?group= and ?kind=), so a
   filtered view can be linked. A kept file says so in place of its keep button. */

import { api, PATHS, dateWords } from "./account.js";
import { pilotHref } from "./mentions.js";
import { foundry, armoryMessage, REPORT_REASONS, REPORT_NOTE_CHARS } from "./armory-api.js";
import { modePicture, modeSteps, modeSummary, fillFrom } from "./mode-wizard.js";
import { ownerFields } from "./zone-owner-features.js";
import { modeHref } from "./armory.js";
import { previewBox, previewQueue, standardTileset, fileWords, saveName, editorHref } from "./armory-files.js";
import { kindOf, SHEETS, hasCard } from "./sheet-preview.js";
import { isEditorMode, editorWords, EDITOR_FEATURE } from "./gamemode-armory.js";
import { iconCanvas, iconFrom } from "./sprites.js";

export const FOUNDRY_PATH = "/foundry/";
/** The service's page size (site-service docs/api.md, the Foundry's per_page): a group's page holds as many. */
export const PER_PAGE = 24;
export const FEATURES_JSON = "/features/features.json";
/** The feature ids the service takes in ?feature= (spec feature-bundle). */
const FEATURE_ID = /^[a-z0-9._-]{1,64}$/;
/** The service's Foundry ids are base64url. */
const FID = /^[A-Za-z0-9_-]{1,64}$/;

/** The Name Effects pack, and its clip: one name wearing each effect for NAME_FX_SECONDS, in
    NAME_EFFECTS' order (docs/recording-shots.md). */
export const NAME_FX_PACK = "foundation.name-fx";
export const NAME_FX_CLIP = "/static/shots/name-fx.mp4";
/** Its poster: a still of it (a flames frame), shown until a card's clip plays, or instead of it. */
export const NAME_FX_POSTER = "/static/shots/name-fx.jpg";
export const NAME_FX_SECONDS = 3;
export const PACKS_JSON = "/packs/packs.json";
/** How long before its end an effect starts over: timeupdate comes about every 250 ms, so without
    this margin a card would show a moment of the next effect. */
export const NAME_FX_MARGIN = 0.3;
/** The flames art is PixelLab output, which the project offers under CC BY 4.0 with this credit
    (ASSET_POLICY.md, PixelLab; the pack's examples/name-fx.ART.md). */
export const CC_BY = Object.freeze({ name: "CC BY 4.0", href: "https://creativecommons.org/licenses/by/4.0/" });
export const PIXELLAB_CREDIT = '"SubSpace Foundation", made with PixelLab';
/** The pack's effects, as `?nameeffect` names them, in the clip's order. `art`: art credited and
    licensed apart from the pack ({ what, credit, licence }). */
export const NAME_EFFECTS = Object.freeze([
  { id: "flames", name: "Flames", art: Object.freeze({ what: "The flames art", credit: PIXELLAB_CREDIT, licence: CC_BY }) },
  { id: "electric", name: "Electric arcs" },
  { id: "frost", name: "Frost" },
  { id: "orbit", name: "Stars and a comet in orbit" },
  { id: "sparkles", name: "Sparkles" },
  { id: "smoke", name: "Smoke" },
].map((e, i) => Object.freeze({ ...e, start: i * NAME_FX_SECONDS, end: (i + 1) * NAME_FX_SECONDS })));
/** The view value of the Name effects kind. */
export const NAME_FX_VIEW = "namefx";

/** Whether a clip `duration` (seconds) is the one NAME_EFFECTS' spans were cut for. */
export const clipFits = (duration) => Number.isFinite(duration) && Math.abs(duration - NAME_EFFECTS[NAME_EFFECTS.length - 1].end) < 0.25;

/** A name effect card's line: the pack, its version, who made it and its licence, from packs.json's
    entry (`pack`); just the pack's name without one. */
export function packWords(pack) {
  if (!pack || typeof pack !== "object") return "From the Name Effects pack";
  const authors = Array.isArray(pack.authors) ? pack.authors.filter((a) => typeof a === "string") : [];
  return [`${pack.name || "Name Effects"} ${pack.version || ""}`.trim(), authors.length ? `by ${authors.join(", ")}` : "", pack.license || ""]
    .filter(Boolean).join(" · ");
}

/** What a card's keep button says, by kind, as the Dare zone's Foundry says it: where the copy goes.
    Every copy goes to the Armory; game modes, maps and tilesets have their own part of it. */
export const KEEP_WORDS = Object.freeze({ mode: "Add to my game modes", map: "Add to my maps", tileset: "Add to my tilesets" });
export const keepWords = (kind) => KEEP_WORDS[kind] || "Add to my Armory";
/** Whether the Foundry has a card for shared item `x` (sheet-preview.js): Everything (website#641)
    leaves out the kinds it has none for, rather than drawing them as game modes. */
export { hasCard };

/** The pack's page on this site. */
export const packHref = (id) => `/packs/${encodeURIComponent(id)}/`;

/** Graphics by what they draw, as the Dare zone groups its sheets (GameGraphics.cs): each stock
    sheet is in exactly one group. `trail`, which Dare's list lacks, is an effect. */
export const GRAPHIC_GROUPS = Object.freeze([
  { id: "ships", many: "Ships", sheets: ["ships", "ship1", "ship2", "ship3", "ship4", "ship5", "ship6", "ship7", "ship8"] },
  { id: "weapons", many: "Weapons", sheets: ["bullets", "bombs", "mines", "shrapnel", "repel", "rocket"] },
  { id: "items", many: "Items", sheets: ["prizes", "powerb", "flag", "goal"] },
  { id: "effects", many: "Effects", sheets: ["explode0", "explode1", "explode2", "empburst", "warp", "warppnt", "exhaust", "shield", "super", "trail"] },
  { id: "mapart", many: "Map art", sheets: ["over1", "over2", "over3", "over4", "over5", "wall"] },
  { id: "hud", many: "Screen and HUD", sheets: ["gradient", "hlthbar", "engyfont", "icons", "icondoor", "tallfont", "colors"] },
  // A graphic on a sheet no group lists (a sheet newer than this page, or none) lands here, so
  // every graphic is in some group: as Dare's graphics fall back to a group of their own.
  { id: "other", many: "Other graphics", sheets: [] },
].map((g) => Object.freeze({ ...g, sheets: Object.freeze(g.sheets) })));
/** The group a graphic's sheet is in: "other" for a sheet no group lists, or none. */
export const OTHER_GROUP = GRAPHIC_GROUPS[GRAPHIC_GROUPS.length - 1];
export const groupOfSheet = (sheet) => GRAPHIC_GROUPS.find((g) => g.sheets.includes(sheet)) || OTHER_GROUP;
/** Service pages read at most to fill one page of a group. */
export const SCAN_PAGES = 5;

/** Each stock sheet by name, as the Dare zone's Armory and Foundry say them (GameGraphics.cs);
    `ships`, the whole fleet on one sheet, and `trail`, which Dare's list lacks, added. */
export const SHEET_LABELS = Object.freeze({
  ships: "All ships", ship1: "Warbird", ship2: "Javelin", ship3: "Spider", ship4: "Leviathan",
  ship5: "Terrier", ship6: "Weasel", ship7: "Lancaster", ship8: "Shark",
  bullets: "Bullets", bombs: "Bombs", mines: "Mines", shrapnel: "Shrapnel", repel: "Repel", rocket: "Rocket",
  prizes: "Greens", powerb: "Powerball", flag: "Flag", goal: "Goal",
  explode0: "Bullet hit", explode1: "Explosion", explode2: "Big explosion", empburst: "EMP burst", warp: "Warp",
  warppnt: "Warp point", exhaust: "Exhaust", shield: "Shield", super: "Super", trail: "Trails",
  over1: "Small asteroid", over2: "Large asteroid", over3: "Small asteroid 2", over4: "Space station",
  over5: "Wormhole", wall: "Bricks",
  gradient: "Gradient", hlthbar: "Energy bar", engyfont: "Energy digits", icons: "Item icons",
  icondoor: "Item counts", tallfont: "Text font", colors: "UI colours",
});
/** A graphic's sheet in words; the sheet's own name for one the list doesn't have. */
export const sheetLabel = (sheet) => SHEET_LABELS[sheet] || (sheet ? String(sheet) : "Graphic");

/** The Category menu's value as the address writes it (?group=): a graphic group by its id, All
    graphics as "graphics", any other kind by its own value. */
export function groupParam(value) {
  const v = String(value || "");
  if (v.startsWith("graphic:")) return v.slice("graphic:".length);
  return v === "graphic" ? "graphics" : v;
}
/** The Category menu's value for every kind at once (website#641): what a pilot profile's "See all
    in the Foundry" opens, all of that pilot's work. The service lists every kind without ?kind=. */
export const ALL_VIEW = "all";
/** The pilot an address's ?by= names (website#641), as the service takes a maker (3 to 19
    characters on one line), or "": the listing keeps only what that pilot made. */
export function pilotOf(name) {
  const s = String(name ?? "").trim();
  const n = [...s].length;
  return n >= 3 && n <= 19 && !/[\u0000-\u001f\u007f]/.test(s) ? s : "";
}
/** The Category menu's value an address's ?group= names; game modes for anything else, or
    Everything when the address names a pilot (`by`) and no group. */
export function valueOfGroup(param, by = "") {
  const p = String(param || "");
  if (p === "graphics") return "graphic";
  if (GRAPHIC_GROUPS.some((g) => g.id === p)) return `graphic:${p}`;
  if (["map", "tileset", "banner", NAME_FX_VIEW, ALL_VIEW, "mode"].includes(p)) return p;
  return by ? ALL_VIEW : "mode";
}
/** The sheet of view `v` that `sheet` names, if it is one of the view's: "" otherwise. */
export function sheetOf(v, sheet) {
  const s = String(sheet || "");
  if (!v || v.kind !== "graphic" || !SHEETS.some((x) => x.name === s)) return "";
  return !v.group || v.group.sheets.includes(s) ? s : "";
}
/** The listing's orders (site-service#72): newest share first, or the most kept first. */
export const SORTS = Object.freeze(["new", "kept"]);
/** A sort the listing takes, "new" for anything else. */
export const sortOf = (s) => (SORTS.includes(s) ? s : "new");
/** The service's limits on a search: words, a word's characters, and all of it. */
export const SEARCH_WORDS = 8;
export const SEARCH_WORD_CHARS = 32;
export const SEARCH_CHARS = 200;
/** `s` with A to Z lowercased and nothing else: the service compares names and words that way. */
export const asciiLower = (s) => String(s).replace(/[A-Z]/g, (c) => c.toLowerCase());
/** A search's words as the service reads them: split at anything but a letter, digit or mark,
    each once (ASCII case aside). */
export function searchWords(text) {
  const out = [];
  for (const w of String(text || "").split(/[^\p{L}\p{N}\p{M}]+/u)) {
    if (w && !out.some((x) => asciiLower(x) === asciiLower(w))) out.push(w);
  }
  return out;
}
/** What is wrong with search `text` for the service, or "" when it takes it. */
export function searchProblem(text) {
  const t = String(text || "");
  const words = searchWords(t);
  if ([...t].length > SEARCH_CHARS) return `A search can be ${SEARCH_CHARS} characters at most.`;
  if (words.length > SEARCH_WORDS) return `Search for ${SEARCH_WORDS} words at most.`;
  if (words.some((w) => [...w].length > SEARCH_WORD_CHARS)) return `A word searched for can be ${SEARCH_WORD_CHARS} letters at most.`;
  return "";
}
/** The filters an address's query asks for: { value, sheet, by, search, sort }. A search the
    service wouldn't take is left out. */
export function filtersOf(search) {
  let q;
  try { q = new URLSearchParams(String(search || "")); } catch { q = new URLSearchParams(); }
  const by = pilotOf(q.get("by"));
  const value = valueOfGroup(q.get("group"), by);
  const words = String(q.get("q") || "").trim();
  return { value, sheet: sheetOf(viewOf(value), q.get("kind")), by, search: searchProblem(words) ? "" : words, sort: sortOf(q.get("sort")) };
}
/** The address's query for the filters, keeping any other part of `base` (the address's query):
    "" for game modes with no kind, no pilot, no search, newest first and nothing else. With a pilot
    (`by`), Everything is the view the address needn't name. */
export function searchOf(value, sheet, base = "", by = "", search = "", sort = "new") {
  let q;
  try { q = new URLSearchParams(String(base || "")); } catch { q = new URLSearchParams(); }
  q.delete("group");
  q.delete("kind");
  q.delete("by");
  q.delete("q");
  q.delete("sort");
  if (by) q.set("by", by);
  if (value && value !== (by ? ALL_VIEW : "mode")) q.set("group", groupParam(value));
  if (sheet) q.set("kind", sheet);
  if (search) q.set("q", search);
  if (sortOf(sort) !== "new") q.set("sort", sortOf(sort));
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** What the kind filter's value shows: { kind } for the service's ?kind=, and the group, if any.
    "graphic:ships" → { kind: "graphic", group }; an unknown value → game modes. */
export function viewOf(value) {
  const v = String(value || "");
  if (v === NAME_FX_VIEW || v === ALL_VIEW) return { kind: v, group: null };
  if (v.startsWith("graphic:")) {
    const group = GRAPHIC_GROUPS.find((g) => `graphic:${g.id}` === v);
    return group ? { kind: "graphic", group } : { kind: "mode", group: null };
  }
  return { kind: kindOf(v) ? v : "mode", group: null };
}

/** One page of a group: reads the service's graphic pages from `from` until `per` items of the group
    are found, the pages run out, or SCAN_PAGES were read. `list(page)` is the service's listing.
    `sheet`, if given, keeps only that sheet's graphics; `group` null takes every group.
    Returns { ok, items, next } (`next`: the service page to read on from, or null), or the failed
    answer. */
export async function groupPage(list, group, from, per, sheet = "") {
  const items = [];
  let p = from;
  const fits = (x) => (!group || groupOfSheet(x.sheet) === group) && (!sheet || x.sheet === sheet);
  for (let n = 0; n < SCAN_PAGES; n++) {
    const r = await list(p);
    if (!r.ok || !r.data || !Array.isArray(r.data.items)) return r;
    for (const x of r.data.items) if (x && typeof x.fid === "string" && fits(x)) items.push(x);
    if (!r.data.next) return { ok: true, items, next: null };
    p = r.data.next;
    if (items.length >= per) break;
  }
  return { ok: true, items, next: p };
}

/** The item an address names: "#item=<fid>" → "<fid>", or "". */
export function itemOf(hash) {
  let p;
  try { p = new URLSearchParams(String(hash || "").replace(/^#/, "")); } catch { return ""; }
  return FID.test(p.get("item") || "") ? p.get("item") : "";
}

/** A card's line under its name: who made it, for which feature, and when it was shared. */
export function sharedWords(item, entry) {
  const f = item.feature || {};
  const what = entry && entry.name ? `${entry.name} ${f.version || ""}`.trim() : `${f.id || ""} ${f.version || ""}`.trim();
  const made = isEditorMode(item) ? "made in the game mode editor" : what && `for ${what}`;
  return [`Made by ${item.made_by}`, made, item.shared_at ? `shared ${dateWords(item.shared_at)}` : ""].filter(Boolean).join(" · ");
}

/** A kept value in words, for a feature the site doesn't know. */
function rawWords(v) {
  if (Array.isArray(v)) return v.map((x) => (Array.isArray(x) ? `(${x.join(", ")})` : String(x))).join(", ");
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v);
}

/** A shared mode's settings in words: { lead, parts: [{ title, lines }], placed }. With the
    feature's entry from features.json (`entry`), as the wizard's Review says them; without it,
    each setting as it is kept. */
export function settingsWords(mode, entry) {
  // a game mode editor mode, in the editor's words (website#576)
  if (isEditorMode(mode)) {
    const w = editorWords(mode.settings);
    return { lead: w.summary, parts: w.ships.length ? [{ title: "Ships", lines: w.ships }] : [], placed: "" };
  }
  const placed =mode.placed && mode.placed.settings && Object.keys(mode.placed.settings).length
    ? "Its map settings were placed on its maker's arena map. On an arena with another map, the wizard asks for those places again."
    : "";
  const of = entry ? ownerFields(entry, entry.version) : null;
  if (of && of.fields.length) {
    const { now, dropped } = fillFrom(mode, of.fields, { mapSha: mode.placed ? String(mode.placed.map_sha256 || "") : "" });
    const steps = modeSteps(of.fields);
    const sum = modeSummary(entry, steps, now);
    const name = entry.name || entry.id;
    const lead = sum.changed === 0 ? `Every setting at ${name}'s own values.`
      : `${sum.changed} ${sum.changed === 1 ? "setting" : "settings"} changed from ${name}'s own values.`;
    const parts = sum.parts.slice();
    const all = { ...(mode.settings || {}), ...(mode.placed && mode.placed.settings ? mode.placed.settings : {}) };
    if (dropped.length) parts.push({ title: "Also", lines: dropped.map((k) => `${k}: ${rawWords(all[k])}`) });
    return { lead, parts, placed };
  }
  const lines = (src) => Object.entries(src || {}).map(([k, v]) => `${k}: ${rawWords(v)}`);
  const parts = [{ title: "Settings", lines: lines(mode.settings) }];
  if (mode.placed && mode.placed.settings) parts.push({ title: "On the map", lines: lines(mode.placed.settings) });
  return { lead: "", parts: parts.filter((p) => p.lines.length), placed };
}

export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-foundry]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const client = foundry(fetchImpl);
  const call = (path, opts) => api(path, opts, fetchImpl);
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  /** Who made a shared item, linked to their profile as Dare's Foundry links it (website#639), the
      name in a <bdi>. `made_by` is the Foundation pilot name the item was shared under. */
  const pilotLink = (name) => {
    const a = el("a", "fd-by");
    a.href = pilotHref(name);
    a.append(el("bdi", "", name));
    return a;
  };
  /** A card's line, from sharedWords or fileWords (which start "Made by <name>"), with the name linked. */
  const madeByLine = (text, name) => {
    const p = el("p", "fd-meta");
    const lead = `Made by ${name}`;
    if (!name || !text.startsWith(lead)) p.textContent = text;
    else p.append("Made by ", pilotLink(name), text.slice(lead.length));
    return p;
  };
  const say = (node, text, kind = "err") => {
    if (!node) return;
    node.textContent = text || "";
    node.dataset.kind = text ? kind : "";
  };
  const button = (words, cls = "btn btn-secondary btn-sm") => {
    const b = el("button", cls, words);
    b.type = "button";
    return b;
  };

  const state = $("#foundry-state");
  const home = $("#foundry-home");
  const msg = $("#fd-msg");
  const list = $("#fd-list");
  const empty = $("#fd-empty");
  const pick = $("#fd-feature");
  const pageWords = $("#fd-page-words");
  const newer = $("#fd-newer");
  const older = $("#fd-older");
  const one = $("#fd-one");
  const kindPick = $("#fd-kind");
  const sheetPick = $("#fd-sheet");
  const sheetField = $("#fd-sheet-field");
  const zoomBox = $("#fd-zoom");
  const featureField = $("#fd-feature-field");
  const listHead = $("#fd-modes-h");
  const byLine = $("#fd-byline");
  // search, sort and the Pilot menu (website#334): shown once the service says it has them
  const findRow = $("#fd-find");
  const searchForm = $("#fd-search");
  const searchBox = $("#fd-q");
  const sortPick = $("#fd-sort");
  const pilotPick = $("#fd-pilot");
  let finding = false;
  /** The pilots list's failed read (not a 404), read again with the next change; null once read,
      or once a read answers 404 (website#665). */
  let pilotsLost = null;
  let pilotsReading = false;
  const queue = previewQueue(3);
  const tileset = standardTileset(fetchImpl);
  /** Saves `file` ({ name, bytes }) on the visitor's computer. */
  const download = env.download || ((file) => {
    const url = URL.createObjectURL(new Blob([file.bytes], { type: "application/octet-stream" }));
    const a = doc.createElement("a");
    a.href = url;
    a.download = file.name;
    doc.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const oneList = $("#fd-item");

  const host = env.window || globalThis;
  const reduce = env.reduce ?? (host.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  /** Calls fn(true or false) as `node` comes on or goes off screen; returns a stop function. */
  const watch = env.watch || ((node, fn) => {
    if (!host.IntersectionObserver) { fn(true); return () => {}; }
    const o = new host.IntersectionObserver((es) => es.forEach((e) => fn(e.isIntersecting)), { threshold: 0.4 });
    o.observe(node);
    return () => o.disconnect();
  });
  /** The cards' watches, stopped (and their clips paused) when the list is replaced. */
  let watching = [];
  const stopWatching = () => { for (const stop of watching) stop(); watching = []; };
  /** packs.json's entry for the Name Effects pack, read once (null if the list has none); a read
      that failed isn't kept, so the next showing of the kind reads again. */
  let namePack;
  const readNamePack = () => (namePack ??= fetchImpl(PACKS_JSON, { credentials: "same-origin" })
    .then((x) => (x.ok ? x.json() : Promise.reject(new Error("packs.json"))))
    .then((d) => (d && Array.isArray(d.packs) ? d.packs.find((x) => x && x.pack_id === NAME_FX_PACK) || null : null))
    .catch(() => { namePack = undefined; return null; }));

  /** features.json's entries, by id. */
  const catalogue = new Map();
  /** null: not signed in; else the account's pilot names. */
  let signedIn = null;
  /** Where Add to an arena goes: the account's first zone (zones you run first), or null. */
  let zone = null;
  let page = 1;
  let feature = "";
  let kind = "mode";
  /** The graphic group shown, if any; with one, `starts[page - 1]` is the service page it begins at. */
  let group = null;
  /** The graphic sheet shown (the Kind menu), or "". */
  let sheet = "";
  /** The pilot whose work is shown (the address's ?by=, website#641), or "" for everyone's. */
  let by = "";
  /** The words searched for (website#334), as typed, and the order. */
  let search = "";
  let sort = "new";
  /** The Category and Kind shown before a Pilot menu pick switched to Everything ({ kindValue,
      sheet }), or null: Everyone and Show everyone's go back to them. A Category picked since
      clears it (website#665). */
  let from = null;
  let starts = [1];
  /** Counts showPage's reads: an answer is shown only if no later read began meanwhile. */
  let reads = 0;
  /** The read of a page turn still in flight (its count in `reads`), or 0. */
  let turning = 0;
  /** The staff tools, for an admin: { itemTools(li, item, note) }; else null. */
  let staff = null;

  /** Says, in `note`, that `what` needs an account, with a link to sign in and come back. */
  function askSignIn(note, what) {
    note.dataset.kind = "info";
    const a = el("a", "link", "Sign in");
    a.href = `${PATHS.signIn}?next=${encodeURIComponent(FOUNDRY_PATH)}`;
    note.replaceChildren(`${what} needs an account. `, a, " or ");
    const b = el("a", "link", "create one");
    b.href = PATHS.signUp;
    note.append(b, ".");
  }
  const signedOutNow = (r) => r && r.error && r.error.code === "not_signed_in";
  /** Whether focus is still where a disabled `btn` left it (on it, or dropped to the page), so giving
      it back takes nothing the player moved focus to while the keep was pending (website#588). */
  const focusLost = (btn) => { const a = doc.activeElement; return !a || a === btn || a === doc.body; };

  /** A name effect's card: its 3 seconds of the pack's clip, playing while on screen (still, at the
      effect, for reduced motion), the pack's version and credits, and Add to my zone. */
  function fxCard(item) {
    const fx = item.effect;
    const li = el("li", "fd-card fd-fxcard");
    li.dataset.effect = fx.id;
    const top = el("div", "fd-top");
    const box = el("div", "fd-fx");
    const v = el("video");
    v.muted = true;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    v.setAttribute("preload", "none");
    v.setAttribute("poster", NAME_FX_POSTER);
    v.setAttribute("aria-label", `Name effect: ${fx.name}, on a pilot's name in game`);
    let loaded = false;
    /** The clip isn't the one the spans were cut for: the card keeps the poster, still. */
    let still = false;
    const load = () => { if (!loaded) { loaded = true; v.setAttribute("src", NAME_FX_CLIP); v.load?.(); } };
    const inSpan = () => v.currentTime >= fx.start && v.currentTime < fx.end - NAME_FX_MARGIN;
    const play = () => { if (!reduce && !still) { if (!inSpan()) v.currentTime = fx.start; v.play?.()?.catch?.(() => {}); } };
    v.addEventListener("loadedmetadata", () => {
      if (!clipFits(v.duration)) {
        still = true;
        v.pause?.();
        v.removeAttribute?.("src");
        v.load?.();
        li.dataset.still = "";
        return;
      }
      v.currentTime = reduce ? fx.start + NAME_FX_SECONDS / 2 : fx.start;
    });
    v.addEventListener("timeupdate", () => { if (!reduce && !still && !inSpan()) v.currentTime = fx.start; });
    v.addEventListener("ended", play);
    box.append(v);
    watching.push(watch(box, (on) => {
      if (on) { if (!still) load(); play(); } else v.pause?.();
    }) || (() => {}));
    watching.push(() => v.pause?.());
    const words = el("div", "fd-body");
    words.append(el("h3", "fd-name", fx.name), el("p", "fd-meta", packWords(item.pack)));
    if (fx.art) {
      const art = el("p", "fd-meta", `${fx.art.what}: ${fx.art.credit}, under `);
      const lic = el("a", "link", fx.art.licence.name);
      lic.href = fx.art.licence.href;
      lic.setAttribute("rel", "license");
      art.append(lic, " (not the pack's licence).");
      words.append(art);
    }
    li.className = "fd-card fd-fxcard fd-artcard";
    top.className = "fd-art fd-art-fx";
    top.append(box);
    const acts = el("div", "fd-acts");
    const add = el("a", "btn btn-primary btn-sm", "Add to my zone");
    add.href = packHref(NAME_FX_PACK);
    acts.append(add);
    li.append(top, words, acts);
    return li;
  }

  /** A graphic's picture (sprites.js): its first frame, playing while the pointer is on the card
      `li`; a click shows the whole sheet bigger. */
  function graphicArt(item, li) {
    const label = `${sheetLabel(item.sheet)}: ${item.name}`;
    const c = iconCanvas(doc, 104, label, host.devicePixelRatio);
    // the button is what a screen reader reads, so it carries the picture's words
    c.setAttribute("aria-hidden", "true");
    const zoom = button("", "fd-zoomer");
    zoom.setAttribute("title", "Show it bigger");
    zoom.setAttribute("aria-label", `${label}. Show it bigger`);
    zoom.append(c);
    let sheetPic = null;
    const undrawable = () => {
      zoom.disabled = true;
      zoom.removeAttribute?.("title");
      zoom.setAttribute("aria-label", `${label} (couldn't be drawn)`);
      zoom.replaceChildren(el("span", "fd-nopreview", "Can't preview this file."));
    };
    queue(async () => {
      const r = await client.fileBytes(item.fid);
      if (!r || !r.ok) { undrawable(); return; }
      sheetPic = await iconFrom(doc, c, r.bytes, item.sheet, { target: li, still: reduce, decodePng: env.decodePng });
      if (!sheetPic) undrawable();
    });
    zoom.addEventListener("click", () => showZoom(item, sheetPic));
    return zoom;
  }

  /** The zoom view: the whole sheet, at the largest whole size that fits. */
  function showZoom(item, pic) {
    if (!zoomBox || !pic) return;
    const s = Math.max(1, Math.floor(Math.min(640 / pic.width, 480 / pic.height)));
    const big = doc.createElement("canvas");
    big.className = "fd-zoomed";
    big.width = pic.width * s;
    big.height = pic.height * s;
    big.setAttribute("role", "img");
    big.setAttribute("aria-label", `${item.name}, the whole ${sheetLabel(item.sheet).toLowerCase()} sheet`);
    const g = big.getContext && big.getContext("2d");
    if (g) { g.imageSmoothingEnabled = false; g.drawImage(pic, 0, 0, big.width, big.height); }
    $("#fd-zoom-title").textContent = `${item.name} · ${sheetLabel(item.sheet)}`;
    $("#fd-zoom-art").replaceChildren(big);
    zoomBox.showModal?.();
  }

  /** What a kept file's card says in place of its keep button, as Dare's Foundry: a way to it. */
  function haveNote() {
    const a = el("a", "fd-have", "✓ In your Armory");
    a.href = "/armory/";
    return a;
  }

  function card(item) {
    if (item.kind === NAME_FX_VIEW) return fxCard(item);
    if (item.kind && item.kind !== "mode" && kindOf(item.kind)) return fileCard(item);
    const li = el("li", "fd-card");
    li.dataset.fid = item.fid;
    const entry = item.feature ? catalogue.get(item.feature.id) : null;
    const top = el("div", "fd-top");
    const img = el("img", "fd-pic");
    img.setAttribute("src", modePicture(item.feature ? item.feature.id : ""));
    img.setAttribute("alt", "");
    img.setAttribute("width", "96");
    img.setAttribute("height", "54");
    const words = el("div");
    words.append(el("h3", "fd-name", item.name), madeByLine(sharedWords(item, entry), item.made_by));
    top.append(img, words);
    li.append(top);
    const badges = el("p", "fd-badges");
    if (item.mine) badges.append(el("span", "fd-badge", "Yours"));
    const keptBadge = () => el("span", "fd-badge", "In your Armory");
    if (item.kept) badges.append(keptBadge());
    if (badges.children.length) li.append(badges);
    const acts = el("div", "fd-acts");
    const extra = el("div", "fd-extra");
    const note = el("p", "formmsg fd-note");
    note.setAttribute("role", "status");
    li.append(acts, extra, note);
    /** What a kept mode shows in place of its keep button: Add to an arena where the account has a
        zone, else See My Armory. */
    const keptParts = () => {
      if (zone) {
        const add = el("a", "btn btn-primary btn-sm", isEditorMode(item) ? "Open in the game mode editor" : "Add to an arena");
        add.href = modeHref(zone.zone_id, { id: item.kept, feature: item.feature });
        return [add];
      }
      const a = el("a", "btn btn-primary btn-sm", "See My Armory");
      a.href = "/armory/";
      return [a];
    };

    const see = button("See the settings");
    see.setAttribute("aria-expanded", "false");
    see.addEventListener("click", async () => {
      if (see.getAttribute("aria-expanded") === "true") {
        extra.replaceChildren();
        see.setAttribute("aria-expanded", "false");
        see.textContent = "See the settings";
        return;
      }
      see.disabled = true;
      const r = await client.get(item.fid);
      see.disabled = false;
      if (!r.ok || !r.data || !r.data.mode) { say(note, armoryMessage(r)); return; }
      extra.replaceChildren(details(r.data.mode, entry));
      see.setAttribute("aria-expanded", "true");
      see.textContent = "Hide the settings";
    });

    if (item.kept) {
      acts.append(...keptParts(), see);
    } else if (!item.mine) {
      const keep = button(keepWords("mode"), "btn btn-primary btn-sm");
      keep.addEventListener("click", async () => {
        if (!signedIn) { askSignIn(note, "Keeping a copy"); return; }
        // a browser may drop focus from a disabled button: give it back if it had it (website#588)
        const hadFocus = doc.activeElement === keep;
        keep.disabled = true;
        const r = await client.keep(item.fid);
        keep.disabled = false;
        // focus the player moved while the keep was pending stays where they put it (website#590)
        const ours = focusLost(keep);
        if (hadFocus && ours) keep.focus?.();
        if (signedOutNow(r)) { signedIn = null; askSignIn(note, "Keeping a copy"); return; }
        if (!r.ok) { say(note, armoryMessage(r)); return; }
        item.kept = r.data && r.data.id ? r.data.id : true;
        // only the keep button changes, so an open "See the settings" stays open (website#580)
        // the badge row goes above the buttons; a card with no badge yet gets the row there, its own
        // parts moved into place, not made again
        const shown = Array.from(li.children).includes(badges);
        badges.append(keptBadge());
        // nothing that stays is moved: a browser drops focus from a node taken out, even if it goes
        // straight back, so focus the player put on Report or the report form stays there (website#590)
        if (!shown) li.insertBefore(badges, acts);
        const parts = keptParts();
        keep.replaceWith(...parts);
        // the button that had focus is gone: focus goes to what took its place, unless it was moved
        if (ours) parts[0].focus?.();
        say(note, "");
        say(msg, `Kept a copy of ${item.name}: it's in your Armory now.`, "ok");
      });
      acts.append(keep, see);
    } else {
      acts.append(see);
    }
    if (!item.mine) {
      const rep = button("Report", "btn btn-text btn-sm");
      rep.addEventListener("click", () => {
        if (!signedIn) { askSignIn(note, "Reporting"); return; }
        extra.replaceChildren(reportForm(item, extra, note));
        see.setAttribute("aria-expanded", "false");
        see.textContent = "See the settings";
      });
      acts.append(rep);
    }
    return li;
  }

  /** A shared file's card: its preview, its keep button (or a way to it once kept), Download, Report. */
  function fileCard(item) {
    const graphic = item.kind === "graphic";
    const li = el("li", graphic ? "fd-card fd-filecard fd-artcard" : "fd-card fd-filecard");
    li.dataset.fid = item.fid;
    if (graphic) {
      // Dare's card: the picture on top, then the name and what it is
      const art = el("div", "fd-art");
      art.append(graphicArt(item, li));
      const words = el("div", "fd-body");
      const meta = el("p", "fd-meta");
      meta.append(el("span", "fd-kind", sheetLabel(item.sheet)));
      if (item.made_by) meta.append(" · by ", pilotLink(item.made_by));
      if (item.shared_at) meta.append(` · shared ${dateWords(item.shared_at)}`);
      words.append(el("h3", "fd-name", item.name), meta);
      li.append(art, words);
    } else {
      const top = el("div", "fd-top");
      const pv = previewBox(doc, item, () => client.fileBytes(item.fid), { queue, tileset, decodePng: env.decodePng });
      const words = el("div");
      words.append(el("h3", "fd-name", item.name), madeByLine(fileWords(item, { shared: true }), item.made_by));
      top.append(pv, words);
      li.append(top);
    }
    const badges = el("p", "fd-badges");
    if (item.mine) badges.append(el("span", "fd-badge", "Yours"));
    if (badges.children.length) li.append(badges);
    const acts = el("div", "fd-acts");
    const extra = el("div", "fd-extra");
    const note = el("p", "formmsg fd-note");
    note.setAttribute("role", "status");
    li.append(acts, extra, note);
    const k = kindOf(item.kind);
    /** What a kept file shows in place of its keep button: the note, and for a map the editor. */
    const keptParts = () => {
      const parts = [haveNote()];
      if (item.kind === "map" && typeof item.kept === "string") {
        const ed = el("a", "btn btn-primary btn-sm", "Open in the map editor");
        ed.href = editorHref(item.kept);
        parts.push(ed);
      }
      return parts;
    };
    if (item.kept) {
      acts.append(...keptParts());
    } else if (!item.mine) {
      const keep = button(keepWords(item.kind), "btn btn-primary btn-sm");
      keep.addEventListener("click", async () => {
        if (!signedIn) { askSignIn(note, "Keeping a copy"); return; }
        // a browser may drop focus from a disabled button: give it back if it had it (website#588)
        const hadFocus = doc.activeElement === keep;
        keep.disabled = true;
        const r = await client.keep(item.fid);
        keep.disabled = false;
        // focus the player moved while the keep was pending stays where they put it (website#590)
        const ours = focusLost(keep);
        if (hadFocus && ours) keep.focus?.();
        if (signedOutNow(r)) { signedIn = null; askSignIn(note, "Keeping a copy"); return; }
        if (!r.ok) { say(note, armoryMessage({ ...r, file: true })); return; }
        item.kept = r.data && r.data.id ? r.data.id : true;
        // only the keep button changes, so the card (and its picture's play) stays as it is
        const parts = keptParts();
        // only the keep button is swapped: Download and Report aren't moved, so focus on them stays
        keep.replaceWith(...parts);
        // the button that had focus is gone: focus goes to the note in its place (website#574),
        // unless the player moved it while the keep was pending (website#590)
        if (ours) parts[0].focus?.();
        say(note, "");
        say(msg, `Kept a copy of ${item.name}: it's in your Armory's ${k.many.toLowerCase()} now.`, "ok");
      });
      acts.append(keep);
    }
    const dl = button("Download");
    dl.addEventListener("click", async () => {
      dl.disabled = true;
      const r = await client.fileBytes(item.fid);
      dl.disabled = false;
      if (!r.ok) { say(note, armoryMessage({ ...r, file: true })); return; }
      download({ name: saveName(item), bytes: r.bytes });
      say(note, "");
    });
    acts.append(dl);
    if (!item.mine) {
      const rep = button("Report", "btn btn-text btn-sm");
      rep.addEventListener("click", () => {
        if (!signedIn) { askSignIn(note, "Reporting"); return; }
        extra.replaceChildren(reportForm(item, extra, note));
      });
      acts.append(rep);
    }
    return li;
  }

  /** A mode's settings, in words. */
  function details(mode, entry) {
    const box = el("div", "fd-details");
    const w = settingsWords(mode, entry);
    if (w.lead) box.append(el("p", "", w.lead));
    for (const p of w.parts) {
      box.append(el("h4", "", p.title));
      const ul = el("ul");
      for (const l of p.lines) ul.append(el("li", "", l));
      box.append(ul);
    }
    if (!w.parts.length) box.append(el("p", "", "Every setting at the mode's own values."));
    if (w.placed) box.append(el("p", "hint", w.placed));
    return box;
  }

  /** The report form: a reason and an optional note. */
  function reportForm(item, extra, note) {
    const form = el("form", "acct-form fd-report");
    form.setAttribute("novalidate", "");
    const rid = `fd-rp-${item.fid}`;
    const rl = el("label", "", `Why should ${item.name} go?`);
    rl.setAttribute("for", rid);
    const reason = el("select", "select");
    reason.id = rid;
    const none = el("option", "", "Pick a reason");
    none.value = "";
    reason.append(none);
    for (const x of REPORT_REASONS) { const o = el("option", "", x.words); o.value = x.id; reason.append(o); }
    const sw = el("span", "select-wrap");
    sw.append(reason);
    const nl = el("label", "", "Anything staff should know (optional)");
    nl.setAttribute("for", `${rid}-note`);
    const text = el("textarea", "input");
    text.id = `${rid}-note`;
    text.setAttribute("maxlength", String(REPORT_NOTE_CHARS));
    text.setAttribute("rows", "3");
    const sendB = el("button", "btn btn-primary btn-sm", "Send the report");
    sendB.type = "submit";
    const cancel = button("Cancel", "btn btn-text btn-sm");
    cancel.addEventListener("click", () => extra.replaceChildren());
    const row = el("div", "fd-acts");
    row.append(sendB, cancel);
    const f1 = el("div", "field");
    f1.append(rl, sw);
    const f2 = el("div", "field");
    f2.append(nl, text);
    form.append(f1, f2, el("p", "hint", "Staff read every report. Three reports from different players hide it until they look."), row);
    form.addEventListener("submit", async (e) => {
      e.preventDefault?.();
      if (!reason.value) { say(note, "Pick a reason for the report."); return; }
      const words = text.value.trim();
      if ([...words].length > REPORT_NOTE_CHARS) { say(note, `The note can be ${REPORT_NOTE_CHARS} characters at most.`); return; }
      sendB.disabled = true;
      const r = await client.report(item.fid, reason.value, words);
      sendB.disabled = false;
      if (signedOutNow(r)) { signedIn = null; askSignIn(note, "Reporting"); return; }
      if (!r.ok) { say(note, armoryMessage(r)); return; }
      extra.replaceChildren();
      say(note, "Reported. Thank you: staff will look at it.", "ok");
    });
    return form;
  }

  /** The view shown: what the filters say, as showPage reads it. */
  const shownView = () => ({ kind, group, sheet, feature, kindValue, by, search, sort, from, starts });
  /** The view a filter change asked for while it is still being read, or null: a second change made
      meanwhile builds on it, not on the view still shown (website#456). */
  let asked = null;
  const latestView = () => asked || shownView();
  /** The filter's value for the kind shown, put back if another kind's first read fails. */
  let kindValue = "mode";

  /** Shows page `to` of `change` (the view a filter change asks for) or of the view shown. Nothing
      changes until that page is read: `page`, and a new view's kind, group, feature, heading and
      filters, only once it is shown (website#450). A failed read leaves the page shown, its Newer and Older,
      and the filters as they were, and says what went wrong, so trying again works. */
  async function showPage(to = page, change = null) {
    const view = change || shownView();
    // a pilots list that couldn't be read stays said until it is read (website#665)
    say(msg, pilotsLost ? pilotsWords(pilotsLost) : "");
    let items, next;
    const seq = ++reads;
    asked = change; // a page turn reads the view shown, and takes over from a change being read
    const failed = (r) => {
      asked = null;
      turning = 0;
      if (kindPick) kindPick.value = kindValue;
      fillSheets(shownView());
      fillBy(shownView());
      // the search shown, back in the box, unless other words were typed there meanwhile
      fillFind(shownView(), view.search !== search && String(searchBox?.value ?? "").trim() === view.search);
      pick.value = feature;
      say(state, armoryMessage(r));
      return false;
    };
    const st = view.starts;
    if (view.group || (view.kind === "graphic" && view.sheet)) {
      const r = await groupPage((p) => client.list({ kind: "graphic", page: p, madeBy: view.by, search: view.search, sort: view.sort }), view.group, st[to - 1] || 1, PER_PAGE, view.sheet);
      if (seq !== reads) return true; // a later read (another view, page or click) began meanwhile
      if (!r.ok) return failed(r);
      items = r.items;
      next = r.next;
      st[to] = next;
    } else if (view.kind === NAME_FX_VIEW) {
      const pack = await readNamePack();
      if (seq !== reads) return true;
      items = NAME_EFFECTS.map((effect) => ({ kind: NAME_FX_VIEW, effect, pack }));
      next = null;
    } else {
      // Everything: the service lists every kind when it is given none
      const r = await client.list({ kind: view.kind === ALL_VIEW ? "" : view.kind, feature: view.feature, page: to, madeBy: view.by, search: view.search, sort: view.sort });
      if (seq !== reads) return true;
      if (!r.ok || !r.data || !Array.isArray(r.data.items)) return failed(r);
      items = r.data.items.filter((x) => x && typeof x.fid === "string" && hasCard(x));
      next = r.data.next;
    }
    asked = null;
    ({ kind, group, sheet, feature, kindValue, by, search, sort, from, starts } = view);
    // the filters say what is shown, also when a page turn took over from a change being read
    if (kindPick) kindPick.value = kindValue;
    fillSheets(view);
    fillBy(view);
    fillFind(view);
    pick.value = feature;
    writeAddress();
    const k = kindOf(kind);
    if (featureField) featureField.hidden = !!k || kind === NAME_FX_VIEW || kind === ALL_VIEW;
    if (listHead) listHead.textContent = kind === NAME_FX_VIEW ? "Name effects" : kind === ALL_VIEW ? "Everything" : sheet ? sheetLabel(sheet) : group ? group.many : k ? (kind === "graphic" ? "All graphics" : k.many) : "Game modes";
    page = to;
    turning = 0;
    say(state, "");
    stopWatching();
    list.replaceChildren(...items.map(card));
    empty.hidden = items.length > 0;
    const many = sheet ? sheetLabel(sheet) : group ? group.many : "";
    const who = by && kind !== NAME_FX_VIEW ? ` by ${by}` : "";
    const searched = search && kind !== NAME_FX_VIEW;
    // A page can be empty with more after it: a group's page, or one of Everything made only of kinds
    // the Foundry has no card for (hasCard). It says so, not that nothing is shared.
    empty.textContent = next ? (many ? `No ${many.toLowerCase()} on this page: Older reads on.` : "Nothing to show on this page: Older reads on.")
      : searched ? `Nothing shared${who} matches “${search}”. Try fewer words, or the start of a word.`
      : many ? `No ${many.toLowerCase()} shared${who} yet.`
      : k ? `No ${k.many.toLowerCase()} shared${who} yet.` : kind === "mode" && feature ? `Nothing shared${who} for this game yet.` : `Nothing shared${who} here yet.`;
    newer.hidden = page <= 1;
    older.hidden = !next;
    pageWords.textContent = page > 1 || next ? `Page ${page}` : "";
    return true;
  }

  async function showOne(fid) {
    one.hidden = true;
    if (!fid) return;
    const r = await client.get(fid);
    if (!r.ok || !r.data) { say(msg, armoryMessage(r)); return; }
    // a kind the Foundry has no card for (a map object, a level file) is said, not drawn as a game mode
    if (!hasCard(r.data)) { say(msg, `${r.data.name || "This item"} is a kind of file the Foundry has no card for yet.`, "info"); return; }
    const li = card(r.data);
    if (staff) staff.itemTools(li, r.data);
    oneList.replaceChildren(li);
    one.hidden = false;
  }

  pick.addEventListener("change", () => {
    showPage(1, { ...latestView(), feature: FEATURE_ID.test(pick.value) ? pick.value : "", starts: [1] });
    retryPilots();
  });
  if (kindPick) kindPick.addEventListener("change", () => {
    const v = viewOf(kindPick.value);
    showPage(1, { ...latestView(), kind: v.kind, group: v.group, sheet: "", kindValue: kindPick.value, from: null, starts: [1] });
    retryPilots();
  });
  if (sheetPick) sheetPick.addEventListener("change", () => {
    const base = latestView();
    showPage(1, { ...base, sheet: sheetOf(base, sheetPick.value), starts: [1] });
    retryPilots();
  });

  /** The Kind menu for view `v`: each sheet of its group by name (every group's, in sections, for
      All graphics), hidden where there is no choice to make. */
  function fillSheets(v) {
    if (!sheetPick) return;
    const option = (parent, s) => { const o = el("option", "", sheetLabel(s)); o.value = s; parent.append(o); };
    const any = el("option", "", v.group ? `Any of ${v.group.many.toLowerCase()}` : "Any graphic");
    any.value = "";
    sheetPick.replaceChildren(any);
    if (v.kind === "graphic") {
      if (v.group) for (const s of v.group.sheets) option(sheetPick, s);
      else {
        for (const g of GRAPHIC_GROUPS) {
          if (!g.sheets.length) continue;
          const og = el("optgroup");
          og.setAttribute("label", g.many);
          for (const s of g.sheets) option(og, s);
          sheetPick.append(og);
        }
      }
    }
    sheetPick.value = v.sheet || "";
    if (sheetField) sheetField.hidden = v.kind !== "graphic" || (!!v.group && v.group.sheets.length < 2);
  }

  /** Search, sort and the Pilot menu (website#334) for view `v`: hidden for name effects (the Name
      Effects pack's, not a pilot's), and until the service says it has them. The box is the
      visitor's: it is set only when `box` says so (a failed search put back), so words typed and
      not yet searched for stay through another filter's change. The Pilot menu
      keeps a pilot it doesn't list (one named in the address) while that pilot is shown. */
  function fillFind(v, box = false) {
    if (!findRow) return;
    findRow.hidden = !finding || v.kind === NAME_FX_VIEW;
    if (searchBox && box) searchBox.value = v.search;
    if (sortPick) sortPick.value = sortOf(v.sort);
    if (pilotPick) {
      const want = asciiLower(v.by || "");
      for (const x of [...pilotPick.children]) if (x.dataset.added && asciiLower(x.value) !== want) x.remove();
      let o = [...pilotPick.children].find((x) => asciiLower(x.value) === want);
      if (want && !o) { o = el("option", "", v.by); o.value = v.by; o.dataset.added = "1"; pilotPick.append(o); }
      pilotPick.value = want ? o.value : "";
    }
  }
  /** What a failed pilots read says. */
  const pilotsWords = (r) => `The Pilot menu couldn't be filled. ${armoryMessage(r)} It is tried again with your next search or pick.`;
  /** Reads the pilots list again after a failed read (website#334), with any filter change or page
      turn. Its words go once the list is read. A 404 says the service has no pilots list after all
      (the first read failed otherwise, for an older service behind a proxy that was restarting, say):
      the row goes, with its words and the words in the box, and a search or order being shown goes
      too, so the list and the address match what the row no longer offers (website#665). */
  async function retryPilots() {
    if (!pilotsLost || pilotsReading) return;
    pilotsReading = true;
    const r = await client.pilots();
    pilotsReading = false;
    if (!r.ok && r.status === 404) {
      const words = pilotsWords(pilotsLost);
      pilotsLost = null;
      finding = false;
      if (searchBox) searchBox.value = "";
      if (msg.textContent === words) say(msg, "");
      const v = latestView();
      if (v.search || sortOf(v.sort) !== "new") showPage(1, { ...v, search: "", sort: "new", starts: [1] });
      else fillFind(v);
      return;
    }
    if (r.ok && r.data && Array.isArray(r.data.pilots)) {
      const words = pilotsWords(pilotsLost);
      pilotsLost = null;
      fillPilots(r.data.pilots);
      fillFind(latestView());
      if (msg.textContent === words) say(msg, "");
      return;
    }
    pilotsLost = r;
    say(msg, pilotsWords(r));
  }
  /** The Pilot menu: everyone who shared, with how many each (site-service#72). */
  function fillPilots(list) {
    if (!pilotPick) return;
    const every = el("option", "", "Everyone");
    every.value = "";
    pilotPick.replaceChildren(every);
    for (const p of list) {
      if (!p || typeof p.name !== "string" || !pilotOf(p.name)) continue;
      const o = el("option", "", Number.isInteger(p.count) ? `${p.name} (${p.count})` : p.name);
      o.value = p.name;
      pilotPick.append(o);
    }
  }
  searchForm?.addEventListener("submit", (e) => {
    e.preventDefault?.();
    const words = String(searchBox?.value || "").trim();
    const problem = searchProblem(words);
    if (problem) { say(msg, problem); return; }
    showPage(1, { ...latestView(), search: words, starts: [1] });
    retryPilots();
  });
  // the box emptied (its clear button, or every word deleted): everything again, as an empty search
  searchBox?.addEventListener("input", () => {
    if (String(searchBox.value || "").trim() || !latestView().search) return;
    showPage(1, { ...latestView(), search: "", starts: [1] });
    retryPilots();
  });
  sortPick?.addEventListener("change", () => {
    showPage(1, { ...latestView(), sort: sortOf(sortPick.value), starts: [1] });
    retryPilots();
  });
  /** Everyone's work, from view `base`: the Category and Kind a Pilot menu pick left, or the ones
      shown (so Everything picked itself stays). The menu's Everyone and Show everyone's both. */
  function everyone(base) {
    const back = base.from || { kindValue: base.kindValue, sheet: base.sheet };
    const v = viewOf(back.kindValue);
    return { ...base, by: "", kindValue: back.kindValue, kind: v.kind, group: v.group, sheet: sheetOf(v, back.sheet), from: null, starts: [1] };
  }
  // A pilot picked shows all their work, as ?by= does: Everything, remembering the Category and Kind
  // it left for Everyone.
  pilotPick?.addEventListener("change", () => {
    const base = latestView();
    const name = pilotOf(pilotPick.value);
    if (!name) { showPage(1, everyone(base)); retryPilots(); return; }
    const was = base.from || { kindValue: base.kindValue, sheet: base.sheet };
    const v = viewOf(ALL_VIEW);
    showPage(1, { ...base, by: name, kindValue: ALL_VIEW, kind: v.kind, group: v.group, sheet: "", from: was, starts: [1] });
    retryPilots();
  });

  /** The line that says whose work is shown (website#641), with a way back to everyone's; hidden
      for everyone's, and for name effects, which come with the Name Effects pack, not from pilots. */
  function fillBy(v) {
    if (!byLine) return;
    byLine.hidden = !v.by || v.kind === NAME_FX_VIEW;
    if (byLine.hidden) { byLine.replaceChildren(); return; }
    const all = button("Show everyone's", "btn btn-text btn-sm");
    // The button goes with the line: focus moves to the Category menu, not to the page's body. A read
    // that fails rebuilds the line, so focus goes to its new button, to try again. Either only while
    // focus is still lost: a pilot who moved on during the read keeps their place (website#590).
    all.addEventListener("click", async () => {
      const reading = showPage(1, everyone(latestView()));
      retryPilots();
      await reading;
      if (!focusLost(all)) return;
      if (byLine.hidden) kindPick?.focus?.();
      else byLine.querySelector("button")?.focus?.();
    });
    const words = el("span");
    words.append("Only what ", pilotLink(v.by), " shared.");
    byLine.replaceChildren(words, all);
  }

  /** Puts the filters in the address (?by=, ?group= and ?kind=), keeping its other parts and #item=. */
  function writeAddress() {
    const h = env.history || globalThis.history;
    if (!h || !h.replaceState || typeof loc.pathname !== "string") return;
    const want = loc.pathname + searchOf(kindValue, sheet, loc.search, by, search, sort) + (loc.hash || "");
    if (want !== loc.pathname + (loc.search || "") + (loc.hash || "")) h.replaceState(null, "", want);
  }
  /** A page turn: ignored while the last one is still being read. */
  const turn = (to) => { if (turning && turning === reads) return; showPage(to); turning = reads; retryPilots(); };
  newer.addEventListener("click", () => { if (page > 1) turn(page - 1); });
  // In a group, Older needs to know where the next page starts (the shown page's read records it).
  older.addEventListener("click", () => { if (group && starts[page] == null) return; turn(page + 1); });

  if (zoomBox) {
    $("#fd-zoom-close")?.addEventListener("click", () => zoomBox.close?.());
    // a click on the backdrop closes it; one on the dialog's own padding (also the dialog) doesn't
    zoomBox.addEventListener("click", (e) => {
      if (!e || e.target !== zoomBox || !zoomBox.getBoundingClientRect) return;
      const r = zoomBox.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) zoomBox.close?.();
    });
  }

  // the view the address asks for (?by=, ?group= and ?kind=)
  {
    const f = filtersOf(loc.search);
    const v = viewOf(f.value);
    ({ kind, group } = v);
    kindValue = f.value;
    sheet = f.sheet;
    by = f.by;
    search = f.search;
    sort = f.sort;
    if (searchBox) searchBox.value = search;
    if (kindPick) kindPick.value = kindValue;
    fillSheets(shownView());
  }

  async function load() {
    say(state, "Reading the Foundry…", "info");
    const [cat, me, pilots] = await Promise.all([
      fetchImpl(FEATURES_JSON, { credentials: "same-origin" }).then((x) => (x.ok ? x.json() : null)).catch(() => null),
      call("/api/me"),
      client.pilots(),
    ]);
    // a service with search, sort and the pilots list (site-service#72); an older one answers 404,
    // and the page goes on without them. Any other failure is this read's: the row stays, with the
    // address's search and order, and the list is read again with the next search or pick.
    const listed = pilots.ok && pilots.data && Array.isArray(pilots.data.pilots);
    finding = listed || (!pilots.ok && pilots.status !== 404);
    if (listed) fillPilots(pilots.data.pilots);
    else if (finding) pilotsLost = pilots;
    else { search = ""; sort = "new"; if (searchBox) searchBox.value = ""; }
    for (const e of cat && Array.isArray(cat.features) ? cat.features : []) if (e && typeof e.id === "string") catalogue.set(e.id, e);
    // The filter: the features owners can add, by name.
    const modes = [...catalogue.values()].filter((e) => e.owner).sort((a, b) => String(a.name || a.id).localeCompare(String(b.name || b.id)));
    for (const e of modes) { const o = el("option", "", e.name || e.id); o.value = e.id; pick.append(o); }
    // and the modes made in the game mode editor: no bundle, so not in the catalogue (website#658)
    if (!catalogue.has(EDITOR_FEATURE.id)) { const o = el("option", "", "Made in the game mode editor"); o.value = EDITOR_FEATURE.id; pick.append(o); }
    if (me.ok && me.data) {
      const a = me.data.account || me.data;
      signedIn = Array.isArray(a.names) ? a.names.map((n) => n && n.name).filter(Boolean) : [];
      const zs = await call("/api/me/zones");
      const list2 = zs.ok && zs.data && Array.isArray(zs.data.zones) ? zs.data.zones.filter((z) => z && z.zone_id) : [];
      zone = list2.find((z) => z.owner) || list2[0] || null;
      if (a.admin === true) staff = await loadStaff();
    }
    home.hidden = false;
    if (!(await showPage())) return;
    if (pilotsLost) say(msg, pilotsWords(pilotsLost));
    await showOne(itemOf(loc.hash));
  }
  /** The staff tools' module, mounted on the page; null if it can't be loaded. */
  async function loadStaff() {
    try {
      const m = await (env.importStaff || (() => import("./foundry-staff.js")))();
      return m.mount(root, { fetch: fetchImpl, doc, onTakenDown: (fid) => {
        for (const li of [...list.children, ...oneList.children]) if (li.dataset.fid === fid) li.remove?.();
        if (!oneList.children.length) one.hidden = true;
      } });
    } catch {
      return null;
    }
  }
  (env.window || globalThis).addEventListener?.("hashchange", () => showOne(itemOf(loc.hash)));
  load();
  return { reload: load };
}
