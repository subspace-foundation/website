/* My arenas (/my-arenas/): every arena a signed-in player may change, in all their linked zones, and
   one page per arena with tabs. site.js imports this module on the page that has [data-my-arenas].

   The list asks each linked zone that allows arenas (scope `arenas`) list_my_arenas (the player's
   own arenas, and since zone-link 0.10.0 those they help with as a co-moderator, `helping`) and
   list_arenas (an arena with `may_edit` that is neither is one they may change as the zone's staff;
   for a player whose zone-wide group has `zonelink_arenas`, every arena it lists, website#471).
   An arena's page (#zone=<id>&arena=<name>&tab=<tab>) shows the editors My zones has had, one part
   per tab, with the same code: zone-owner.js (settings, controls, and the bundles with the game mode
   wizard), arena-map.js, arena-look.js and zone-bots.js, and an owner names co-moderators with
   zone-arenas.js's part, whose Start an arena form is on the list. The zone decides every change; the page
   only shows the role the zone's lists give and says plainly what a role can't do.
   Every call is an op the site relays (site-service docs/api.md). Text from a zone (arena, zone,
   player and file names) is only ever set as textContent, and a join link is followed only when it
   is an http or https address.
   The studios open in place, on asking: the LVZ studio on Look, on this arena (lvz/studio.js with
   `place`), and Tile Studio on Map and spawns, on the arena's own tileset (the BM header of the map
   get_map sent). Each is loaded, with its stylesheet, only when opened.
   The Scripts tab (script-editor.js, zone-link 0.27.0) holds the arena's own Lua scripts: its owner
   and staff change them while the zone's operator has owner scripts on, a co-mod only reads them.
   Leaving with an unsaved script asks first, as a studio does.
   The Timers tab (arena-timers.js, zone-link 0.32.0) holds the arena's countdowns: whoever may change
   its settings changes them while the zone's operator has `timers` among the owner writes; else
   they are only read. Leaving with unsaved timers asks first too. */

import { api, forgetPilot, PATHS } from "./account.js";
import { zoneMessage, fromBase64, groupSettings, ZONES_PATH } from "./zones.js";
import { showOwnerEditors, openOwnerPart, ownerKinds, comodKinds, ownerRefusal, sha256Hex, sameUpload, zoneFileName } from "./zone-owner.js";
import { zoneHasOwnerFeatures, showArenaLooks } from "./zone-owner-features.js";
import { controlKinds, controlRefusal, showControls, mayDiscard, mayReopen, showDiscard, showReopen } from "./arena-controls.js";
import { showBots, zoneHasBots, ownersMayBots } from "./zone-bots.js";
import { showScripts } from "./script-editor.js";
import { zoneHasScripts, NO_SCRIPT_OPS_NOTE } from "./script.js";
import { showTimers, zoneHasTimers, ownerTimers, NO_TIMER_OPS_NOTE } from "./arena-timers.js";
import { myRights, arenaRights, botsZoneWide, decidesArenas, rightKinds, rightControls, groupWords, notYoursWords } from "./zone-rights.js";
import { decodeLvl, drawLvl } from "./lvl-view.js";
import { builderMap, spawnChanges, spawnName } from "./arena-builder/place.js";
import { deskFor, showStaffDesk } from "./arena-builder/staff-desk.js";
import { fromRegions, spawnSettings } from "./map/labels.js";
import { splitAllowed } from "./map/arena-send.js";
import { mapOf } from "./map-place.js";
import { Lvl } from "./map/lvl.js";
import { forModes, randomWords } from "./map/mapgen/for-modes.js";
import { putOnArena, putWords, ownCopyWords } from "./map/library.js";
import { upload, uploadWords } from "./uploads.js";
import { joinHref } from "./arena-directory.js";
import {
  startArenaForm, showComods, zoneHasComods, zoneOffers, arenaLimit, noRoomWords,
  nameProblem, playerProblem, refusalWords, ACTIONS, doneWords,
} from "./zone-arenas.js";

export const MY_ARENAS_PATH = "/my-arenas/";

/** Whether a level file's bytes carry their own tileset: a bitmap (BM, at least its 54-byte headers)
    before the tiles, as the map readers (map/tiles.js splitLvl) take one, and a little stricter: its
    declared size must lie within the file, where splitLvl would cut a longer one at the file's end. */
export function hasOwnTiles(bytes) {
  if (!bytes || bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return false;
  const size = (bytes[2] | (bytes[3] << 8) | (bytes[4] << 16) | (bytes[5] << 24)) >>> 0;
  return size >= 54 && size <= bytes.length;
}

/** The studios the arena page opens in place: their module (from this file), the stylesheets their
    own pages load, and the class their root has there. Each sits in a .create-page, as on its page. */
export const STUDIOS = {
  lvz: { module: "./lvz/studio.js", css: ["/static/map/map.css", "/static/lvz/lvz.css"], root: "" },
  tiles: { module: "./tiles/studio.js", css: ["/static/map/map.css", "/static/tiles/tiles.css", "/static/tiles/studio.css"], root: "tileapp" },
};

/** Loads studio `kind` (STUDIOS): its stylesheets into `doc`'s head, once each, then its module
    through `importer`. A module that doesn't load is said in plain words. */
export async function loadStudioWith(doc, kind, importer) {
  const s = STUDIOS[kind];
  for (const href of s.css) {
    if (doc.querySelector(`link[href="${href}"]`)) continue;
    const l = doc.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    doc.head.append(l);
  }
  try { return await importer(s.module); } catch { throw new Error("it couldn't be loaded. Check your connection and try again"); }
}

/* ------------------------------------------------------------ pure parts */

/** The arena builder's menu, in order: [key, words]. The keys are the addresses (`tab=…`); `make`
    (Make an arena) is a part of the frame, not of one arena. */
export const TABS = Object.freeze([
  ["overview", "Overview"],
  ["map", "Map and modes"],
  ["look", "Look"],
  ["settings", "Settings"],
  ["timers", "Timers"],
  ["scripts", "Scripts"],
  ["bots", "Bots"],
  ["crew", "Crew"],
  ["make", "Make an arena"],
]);
const TAB_KEYS = new Set(TABS.map(([k]) => k));
/** The owner guide each part's heading links (website#439's pages, by section). */
/** The states transfer_arena acts on (spec zone-link "Arena lifecycle"). */
const TRANSFERABLE = new Set(["active", "suspended", "archived"]);

export const PART_GUIDES = Object.freeze({
  overview: "/docs/arena-owners/#running",
  map: "/docs/arena-owner-reference/#site",
  look: "/docs/arena-owner-reference/#site",
  settings: "/docs/arena-owner-reference/#site",
  timers: "/docs/arena-owner-reference/#site",
  scripts: "/docs/arena-owner-reference/#site",
  bots: "/docs/arena-owner-reference/#site",
  crew: "/docs/arena-owner-reference/#roles",
  make: "/docs/arena-owner-reference/#making",
});
/** Older or other names for a tab: "mode" (Game mode), "features" and "bundles" are on Map and modes. */
const TAB_ALIASES = { mode: "map", features: "map", bundles: "map" };

/** A role in words, and its badge's class. */
export const ROLES = Object.freeze({
  owner: { words: "Owner", cls: "ma-role-owner" },
  comod: { words: "Co-mod", cls: "ma-role-comod" },
  staff: { words: "Staff", cls: "ma-role-staff" },
  read: { words: "Read only", cls: "ma-role-read" },
});

/** Past this many arenas the list gets a search box and a zone filter. */
export const SEARCH_FROM = 7;

const ZONE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ARENA = /^[A-Za-z0-9-]{1,15}$/;
const FEATURE_ID = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const ARMORY_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** What the address asks for: { zone, zoneName, arena, tab, add, mode }. With no arena it is the
    list (perhaps of one zone); `add` (a feature id) with `mode` (an Armory id) asks for a saved game
    mode to be opened in an arena's Game mode tab. With no arena, "&tab=bots" asks for the Bots tab
    of the zone's one arena (the list, when there are several), and "&tab=staff" the zone's Staff
    desk (website#480). */
export function parseArenaRoute(hash) {
  const none = { zone: "", zoneName: "", arena: "", tab: "", add: "", mode: "" };
  let p;
  try { p = new URLSearchParams(String(hash || "").replace(/^#/, "")); } catch { return none; }
  const zone = ZONE_ID.test(p.get("zone") || "") ? p.get("zone") : "";
  const named = (p.get("zone-name") || "").trim();
  const zoneName = !zone && named && named.length <= 64 && !/[\u0000-\u001f]/.test(named) ? named : "";
  const arena = (zone || zoneName) && ARENA.test(p.get("arena") || "") ? p.get("arena").toLowerCase() : "";
  const asked = p.get("tab") || "";
  const tab = !arena ? ((asked === "bots" || asked === "staff") && (zone || zoneName) ? asked : "") : TAB_KEYS.has(asked) ? asked : TAB_ALIASES[asked] || "overview";
  const add = FEATURE_ID.test(p.get("add") || "") ? p.get("add") : "";
  const mode = add && ARMORY_ID.test(p.get("mode") || "") ? p.get("mode") : "";
  return { zone, zoneName, arena, tab: add && arena ? "map" : add && tab === "staff" ? "" : tab, add, mode };
}

/** The hash for a view (the inverse of parseArenaRoute). The Overview tab is left out. */
export function arenaHash({ zone = "", zoneName = "", arena = "", tab = "", add = "", mode = "" } = {}) {
  const p = new URLSearchParams();
  if (zone) p.set("zone", zone);
  else if (zoneName) p.set("zone-name", zoneName);
  else return "";
  if (arena) {
    p.set("arena", arena);
    if (tab && tab !== "overview" && !add) p.set("tab", tab);
  } else if ((tab === "bots" || tab === "staff") && !add) p.set("tab", tab);
  if (add) { p.set("add", add); if (mode) p.set("mode", mode); }
  return `#${p}`;
}

/** An arena record's state in words (spec zone-link "States"). */
export function stateWords(state) {
  switch (state) {
    case "active": return "Open";
    case "requested": return "Waiting for a decision";
    case "suspended": return "Suspended";
    case "archived": return "Closed";
    case "declined": return "Declined";
    default: return state ? String(state) : "Open";
  }
}

/** The arenas a player may change in one zone, from list_my_arenas (`mine`) and list_arenas
    (`listed`): [{ zone, arena, role, state, live, players, owner }], owners' first, then those they
    help with, then those only staff may change, each in the zone's order. Names are compared in
    lower case; a name in two lists keeps its first role. A listed arena is staff's when its
    `may_edit` says so, or, with `staff` (the player's zone-wide group has `zonelink_arenas`,
    website#471), whatever it says: `may_edit` covers only the read ops, which `zonelink_arenas`
    doesn't give, while the zone lets such staff change any arena, running or not (spec zone-link
    "Who may use each op"). */
export function arenaRows(zone, mine, listed, { staff = false } = {}) {
  const rows = [];
  const seen = new Set();
  const live = new Map();
  for (const a of Array.isArray(listed && listed.arenas) ? listed.arenas : []) {
    if (a && typeof a.name === "string") live.set(a.name.toLowerCase(), a);
  }
  const add = (rec, role) => {
    if (!rec || typeof rec.name !== "string" || !ARENA.test(rec.name)) return;
    const name = rec.name.toLowerCase();
    if (seen.has(name)) return;
    seen.add(name);
    const l = live.get(name);
    rows.push({
      zone, arena: name, role,
      state: typeof rec.state === "string" ? rec.state : "active",
      owner: typeof rec.owner === "string" ? rec.owner : "",
      live: l ? !!l.live : false,
      players: l && Number.isInteger(l.players) ? l.players : null,
      // list_arenas' `record` (zone-link 0.25.0): false for a zone arena; null when the zone doesn't say
      record: l && typeof l.record === "boolean" ? l.record : null,
    });
  };
  for (const a of Array.isArray(mine && mine.arenas) ? mine.arenas : []) add(a, "owner");
  for (const a of Array.isArray(mine && mine.helping) ? mine.helping : []) add(a, "comod");
  for (const a of Array.isArray(listed && listed.arenas) ? listed.arenas : []) if (a && (a.may_edit || staff)) add(a, "staff");
  return rows;
}

/** What a row's arena is to the zone's staff (website#481): "public" (its name only digits),
    "none" (a zone arena from the zone's own configuration, with no owner's record), "owned" (an
    owner's record), or "" when the zone doesn't say, as a zone before zone-link 0.25.0 doesn't. */
export function zoneArenaKind(row) {
  if (!row || typeof row.arena !== "string") return "";
  if (/^[0-9]+$/.test(row.arena)) return "public";
  if (row.record === false) return "none";
  if (row.record === true) return "owned";
  return "";
}

/** Whether `zone` speaks zone-link 0.25.0 or later (Zone arenas: its staff change an arena with no
    owner's record, public ones included, as an owner changes their own), as its list_arenas says:
    an arena listed with a `record` member. The link carries no version number, so this is how a
    site tells (spec zone-link, list_arenas). */
export function zoneSaysRecords(rows, zone) {
  return Array.isArray(rows) && rows.some((r) => r && r.zone === zone && typeof r.record === "boolean");
}

/** Whether the zone gives arenas from its configuration owners through the link: its zone_info
    lists adopt_arena (zone-link 0.20.1). */
export function zoneAdopts(info) {
  return !!(info && Array.isArray(info.ops) && info.ops.includes("adopt_arena"));
}

/** The rows a search (`q`, words in any order) and a zone filter (`zone`, "" for all) keep.
    `names`: zone id → its name, so a zone's name finds its arenas too. */
export function matchRows(rows, q = "", zone = "", names = new Map()) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (zone && r.zone !== zone) return false;
    const text = `${r.arena} ${names.get(r.zone) || r.zone} ${ROLES[r.role] ? ROLES[r.role].words : ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** The role the player has in `arena` of `zone`, by the rows; "read" when none says. */
export function roleOf(rows, zone, arena) {
  const r = rows.find((x) => x.zone === zone && x.arena === arena);
  return r ? r.role : "read";
}

/** What a role may not do on a tab, in one sentence, or "" when the role (as far as the site
    knows) may. The zone decides in the end. */
export function roleNote(role, tab) {
  if (role === "read") return "You may look at this arena but not change it.";
  if (role !== "comod") return "";
  switch (tab) {
    case "map": return "Only the arena's owner can change its map or add and remove game modes and bundles. Team spawns are settings, so you can move them under Settings.";
    case "look": return "Only the arena's owner can upload its level files and its pack. You can pick a game mode's HUD layout on the Map and modes part.";
    default: return "";
  }
}

/** Whether the player may ask for one more arena in a zone: the limit that applies to them (their
    own from list_my_arenas `mine`, none for staff, else the policy's) against the arenas they own. */
export function mayStart(policy, ownedCount, mine = null) {
  return arenaLimit(policy, mine) > ownedCount;
}

/* ------------------------------------------------------------- the page */

/** Wires up the page in `doc`. `env` is for tests: { fetch, location, store, history }. */
export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-my-arenas]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  /** A studio's module (STUDIOS), its stylesheets put in the page first; `env.loadStudio` in tests. */
  const loadStudio = env.loadStudio || ((kind) => loadStudioWith(doc, kind, (m) => import(m)));
  // the studios open on this arena's page: { dirty() }; leaving the page with unsaved work there asks first
  let studios = [];
  const unsaved = () => studios.some((h) => (typeof h.dirty === "function" ? h.dirty() : !!h.dirty));
  // reloading, closing the tab or following a link off the page with unsaved work asks the browser's question
  const win = env.window || globalThis;
  if (typeof win.addEventListener === "function") win.addEventListener("beforeunload", (e) => { if (unsaved()) { e.preventDefault(); e.returnValue = ""; } });
  const call = (path, opts) => api(path, opts, fetchImpl);
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => {
    if (!node) return;
    node.textContent = text || "";
    node.dataset.kind = text ? kind : "";
  };
  const link = (words, href, cls = "btn btn-secondary btn-sm") => {
    const a = el("a", cls, words);
    a.href = href;
    return a;
  };

  const state = $("#ma-state");
  const listView = $("#ma-list");
  const arenaView = $("#ma-arena");
  let zones = [];
  let rows = [];
  let loaded = false;
  let loadError = "";
  const zoneInfo = new Map(); // zone id → zone_info's answer (the relayed result)
  const myArenas = new Map(); // zone id → list_my_arenas's result (the player's records, their limit)
  const zoneNames = new Map(); // zone id → the name the zone gives itself
  const joins = new Map(); // "zone/arena" → a join link from the public directory
  const modes = new Map(); // "zone/arena" → what the arena runs, in words
  let seq = 0;
  let shown = "";
  let urls = [];

  function signedOut() {
    forgetPilot(env.store, doc);
    loc.assign(`${PATHS.signIn}?next=${encodeURIComponent(MY_ARENAS_PATH)}`);
  }
  function common(r) {
    if (r && r.error && r.error.code === "not_signed_in") { signedOut(); return true; }
    return false;
  }
  // ops that change an arena's map, or put a pending one in: the builder's map hears of them
  // (mapHooks), whichever part of the page asked
  const MAP_OPS = new Set(["set_arena_map", "restart_arena"]);
  const mapHooks = new Set();
  async function ask(zoneId, op, args = {}) {
    const r = await call(`/api/me/zones/${encodeURIComponent(zoneId)}/ops`, { method: "POST", body: { op, args } });
    if (common(r)) return null;
    if (r && r.ok && MAP_OPS.has(op)) for (const h of [...mapHooks]) h(zoneId, op, args, r);
    return r;
  }
  const okOf = (r) => (r && r.ok && r.data && r.data.ok ? r.data.ok : null);
  const zoneWords = (id) => zoneNames.get(id) || id;
  /** Whether My arenas lists staff rows of `zone` for the player (deskFor's last word). */
  const staffRowsOf = (zone) => rows.some((r) => r.zone === zone && r.role === "staff");

  // What one load of the list knows, replaced whole by the next load (`loadGen` counts them), so
  // an answer that comes after a reload changes nothing.
  let loadGen = 0;
  // the player's rights in each zone (my_rights), asked once a load and shared by the list's staff
  // rows and its Adopt buttons; the arena page asks again each time it opens (website#501)
  let rightsAsked = new Map(); // zone id → Promise of the rights, or null where the zone gives none
  // zones whose answer was null: the zone offline, a timeout, or a zone that gives none, which the
  // site can't tell apart. Kept while one list or page is drawn, so its rows share the one answer,
  // and asked again by the next (forgetFailedRights, website#547).
  let rightsFailed = new Set();
  function rightsIn(zone, fresh = false) {
    if (fresh || !rightsAsked.has(zone)) {
      const p = myRights(zone, fetchImpl);
      rightsAsked.set(zone, p);
      rightsFailed.delete(zone);
      const was = rightsFailed;
      void p.then((r) => { if (!r && rightsAsked.get(zone) === p && was === rightsFailed) rightsFailed.add(zone); });
    }
    return rightsAsked.get(zone);
  }
  /** Forgets each answer that came back null, so the list or page drawn next asks those zones again. */
  function forgetFailedRights() {
    for (const zone of rightsFailed) rightsAsked.delete(zone);
    rightsFailed.clear();
  }

  // website#471: list_arenas gives `may_edit` only for its read ops, which the zone-wide
  // `zonelink_arenas` doesn't give, though the zone lets such staff change any arena. So in a zone
  // that lists arenas without may_edit, the player's rights are asked, once a load (again after an
  // answer that failed) and only when the list is shown or an arena opened, and with
  // zonelink_arenas zone-wide (as the zone says: unknown rights add nothing) each of those arenas
  // becomes a staff row too.
  let staffLists = new Map(); // zone id → { mine, listed } of a zone listing arenas without may_edit
  // Each zone is asked on its own (website#547), so an arena page waits only on its own zone's.
  let staffAsks = new Map(); // zone id → the asking under way: → how many rows it added
  let staffSettled = new Set(); // zones whose rights answered this load: their staff rows are in
  const staffAnswered = new WeakSet(); // the staff asks that have answered
  /** One zone's staff rows: → how many it added. A null answer settles nothing, so the next list
      or page asks again. `fresh`, the arena page's own rights ask, takes the place of an older ask
      still under way, so a stale answer can't leave its arena read-only. */
  function staffRowsIn(zone, fresh = null) {
    const l = staffLists.get(zone);
    if (!l || staffSettled.has(zone)) return Promise.resolve(0);
    if (fresh || !staffAsks.has(zone)) {
      const gen = loadGen;
      // an older ask still under way that `fresh` takes the place of: should `fresh` come back null
      // and the older one then succeed, the older one stands for the zone again, so a page that
      // waits on the zone's rows (eachStaffRows) gets them when it answers
      const older = fresh && staffAsks.has(zone) && !staffAnswered.has(staffAsks.get(zone)) ? staffAsks.get(zone) : null;
      const p = (fresh || rightsIn(zone)).then((rights) => {
        staffAnswered.add(p);
        if (gen !== loadGen) return 0;
        if (staffAsks.get(zone) === p) staffAsks.delete(zone);
        if (!rights) {
          if (older && !staffAnswered.has(older) && !staffAsks.has(zone)) staffAsks.set(zone, older);
          return 0;
        }
        staffSettled.add(zone);
        if (!decidesArenas(rights)) return 0;
        const have = new Set(rows.filter((r) => r.zone === zone).map((r) => r.arena));
        const more = arenaRows(zone, l.mine, l.listed, { staff: true }).filter((r) => !have.has(r.arena));
        rows.push(...more);
        return more.length;
      });
      staffAsks.set(zone, p);
    }
    return staffAsks.get(zone);
  }
  /** Each zone's staff rows still to come, `then(n)` called for each zone as it answers, so a fast
      zone's rows don't wait for the slowest. */
  function eachStaffRows(then) {
    for (const zone of staffLists.keys()) if (!staffSettled.has(zone)) staffRowsIn(zone).then(then);
  }
  let listRefresh = null; // the list on show: draws its rows again, keeping its search and Start form
  /** Whether `arena` is one a zone lists without may_edit, so staffRowsIn() may make it a staff row. */
  const listedOnly = (zone, arena) => {
    const l = staffLists.get(zone);
    return Boolean(l) && l.listed.arenas.some((a) => a && !a.may_edit && typeof a.name === "string" && a.name.toLowerCase() === arena);
  };
  /** A refused read of an arena's map, in words. An arena the zone lists without may_edit that is
      the player's as staff all the same (zonelink_arenas alone, website#471) is one whose map the
      zone doesn't let the site read yet (subspace-extensions#447): not one whose staff list leaves
      the player out, as the zone's usual words would say. */
  const mapRefusal = (zone, arena, r) => (r && r.data && r.data.error && r.data.error.zone_code === "forbidden"
      && listedOnly(zone, arena) && roleOf(rows, zone, arena) === "staff"
    ? "This zone doesn't let the site read this arena's map for its staff yet, so the map can't be shown here. Your other tools work as usual."
    : zoneMessage(r));
  const key = (zone, arena) => `${zone}/${arena}`;

  // --- reading every zone's arenas

  async function load() {
    say(state, "Finding your arenas…", "info");
    const r = await call("/api/me/zones");
    if (common(r)) return;
    if (!r.ok || !r.data || !Array.isArray(r.data.zones)) {
      loadError = zoneMessage(r);
      say(state, loadError);
      return;
    }
    zones = r.data.zones;
    const lists = new Map();
    const per = await Promise.all(zones.map((z) => readZone(z, lists)));
    loadGen++;
    rows = per.flat();
    staffLists = lists;
    staffAsks = new Map();
    staffSettled = new Set();
    rightsAsked = new Map();
    rightsFailed = new Set();
    // Join links, from the public directory (open arenas whose zone reported a play address).
    const dir = await call("/api/arenas?limit=100");
    for (const a of dir && dir.ok && dir.data && Array.isArray(dir.data.arenas) ? dir.data.arenas : []) {
      const href = joinHref(a && a.join);
      if (href && a.zone && typeof a.zone.id === "string" && typeof a.arena === "string") joins.set(key(a.zone.id, a.arena.toLowerCase()), href);
    }
    loaded = true;
    say(state, "");
    shown = "";
    route();
    readModes();
  }

  /** One zone's rows; its zone_info is kept for the arena page. */
  async function readZone(z, lists) {
    if (!z || !z.zone_id || !z.online) return [];
    const info = await ask(z.zone_id, "zone_info");
    const i = okOf(info);
    if (!i) return [];
    zoneInfo.set(z.zone_id, info);
    if (typeof i.name === "string" && i.name.trim()) zoneNames.set(z.zone_id, i.name.trim().slice(0, 64));
    const scopes = Array.isArray(i.scopes) ? i.scopes : z.scopes || [];
    if (!scopes.includes("arenas")) return [];
    const [mine, listed] = await Promise.all([ask(z.zone_id, "list_my_arenas"), ask(z.zone_id, "list_arenas")]);
    myArenas.set(z.zone_id, okOf(mine));
    const l = okOf(listed);
    // an arena listed without may_edit may still be the zone's staff's (website#471): staffRowsIn()
    if (l && Array.isArray(l.arenas) && l.arenas.some((a) => a && !a.may_edit)) lists.set(z.zone_id, { mine: okOf(mine), listed: l });
    return arenaRows(z.zone_id, okOf(mine), l);
  }

  /** What each arena the player owns or helps with runs (arena_content's features), filled in
      after the list is drawn. */
  async function readModes() {
    for (const r of rows.filter((x) => x.role !== "staff" && x.state === "active")) {
      const c = okOf(await ask(r.zone, "arena_content", { name: r.arena }));
      const feats = c && Array.isArray(c.features) ? c.features.filter((f) => f && typeof f.id === "string") : [];
      modes.set(key(r.zone, r.arena), feats.length ? feats.map((f) => f.name || f.id).join(", ") : "None");
      for (const cell of root.querySelectorAll(`[data-mode="${key(r.zone, r.arena)}"]`)) cell.textContent = modes.get(key(r.zone, r.arena));
    }
  }

  // --- routing

  let shownHash = loc.hash;
  let resetSwitch = null; // puts the arena switcher back on the arena shown
  function route() {
    const want = parseArenaRoute(loc.hash);
    const k = JSON.stringify(want);
    if (k === shown) return;
    if (unsaved()) {
      const w = env.window || globalThis;
      const what = (studios.find((h) => (typeof h.dirty === "function" ? h.dirty() : !!h.dirty)) || {}).what || "A studio";
      if (typeof w.confirm === "function" && !w.confirm(`${what} on this page has changes you haven't saved. Leave it and lose them?`)) {
        loc.hash = shownHash; // back where it was; that hash is the one shown, so nothing is drawn again
        if (resetSwitch) resetSwitch(); // and the arena switcher, if that's how they asked to leave
        return;
      }
    }
    studios = [];
    resetSwitch = null;
    doc.body?.classList?.remove?.("studio-full"); // a studio left in full screen
    shown = k;
    shownHash = loc.hash;
    const mine = ++seq;
    viewFailed.clear(); // a refusal is asked about again on the next view, never within one
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    if (!loaded) { if (loadError) say(state, loadError); return; }
    let zone = want.zone;
    if (!zone && want.zoneName) {
      const w = want.zoneName.toLowerCase();
      zone = zones.map((z) => z.zone_id).find((id) => (zoneNames.get(id) || "").toLowerCase() === w) || "";
      if (!zone) {
        showList("", `None of your zones is ${want.zoneName} yet. Bind your player there on My zones, then come back.`, want);
        return;
      }
    }
    if (zone && want.arena) { showArena(zone, want.arena, want.tab, want, mine); return; }
    if (zone && want.tab === "staff") { showDesk(zone, mine); return; }
    // A saved mode, or the Bots tab, for a zone where the player has one arena it fits: that arena.
    if (zone && (want.add || want.tab === "bots")) {
      const fits = rows.filter((r) => r.zone === zone && r.state === "active" && (want.add ? r.role === "owner" : true));
      if (fits.length === 1) {
        const h = arenaHash({ zone, arena: fits[0].arena, tab: want.tab, add: want.add, mode: want.mode });
        const hist = env.history || globalThis.history;
        if (hist && typeof hist.replaceState === "function") hist.replaceState(null, "", h);
        else loc.hash = h;
        shown = JSON.stringify(parseArenaRoute(h));
        showArena(zone, fits[0].arena, want.add ? "map" : want.tab, want, mine);
        return;
      }
    }
    showList(zone, "", want);
  }

  // --- the list

  function showList(zone, note, want) {
    // the zone's staff rows (website#471): drawn when the rights answer, by whichever list is shown
    // then; a zone whose answer failed is asked again (website#547)
    forgetFailedRights();
    eachStaffRows((n) => { if (n && root.dataset.view === "list" && listRefresh) listRefresh(); });
    root.dataset.view = "list";
    arenaView.hidden = true;
    listView.hidden = false;
    listView.replaceChildren();
    const msg = el("p", "formmsg ma-msg");
    msg.setAttribute("role", "status");
    listView.append(msg);
    if (note) say(msg, note, "info");
    else if (want.add) say(msg, "Pick the arena to add it to.", "info");
    else if (want.tab === "bots") say(msg, "Pick the arena whose bots to manage: they are on its Bots tab.", "info");

    const all = rows;
    const none = el("p", "hint", zones.length
      ? "None of your zones lists an arena you may change yet. Start one below, or ask an arena's owner to name you a co-moderator."
      : "You have no zones yet. Link a zone you run, or bind your player in one, on My zones.");
    if (!all.length) listView.append(none);
    let q = "";
    let only = zone;
    let pick = null;
    const box = el("div", "ma-rows");
    // the search bar's place, filled now or once late rows take the list to SEARCH_FROM (website#547)
    const barSlot = el("div", "ma-barslot");
    const wantsBar = () => all.length >= SEARCH_FROM || zone;
    function makeBar() {
      const bar = el("div", "ma-bar");
      const search = el("input", "input ma-search");
      search.type = "search";
      search.setAttribute("aria-label", "Search your arenas");
      search.setAttribute("placeholder", "Search arenas");
      pick = el("select", "input ma-zone");
      pick.setAttribute("aria-label", "Zone");
      const allOpt = el("option", "", "All zones");
      allOpt.value = "";
      pick.append(allOpt);
      for (const id of [...new Set(all.map((r) => r.zone))]) {
        const o = el("option", "", zoneWords(id));
        o.value = id;
        pick.append(o);
      }
      pick.value = only;
      search.addEventListener("input", () => { q = search.value; draw(); });
      pick.addEventListener("change", () => { only = pick.value; draw(); });
      bar.append(search, pick);
      barSlot.append(bar);
    }
    if (wantsBar()) makeBar();
    listView.append(barSlot, box);
    // each zone's staff section the player folded stays folded when the rows are drawn again (website#547)
    const folded = new Set();

    function draw() {
      const keep = matchRows(all, q, only, zoneNames);
      box.replaceChildren();
      const main = keep.filter((r) => r.role !== "staff");
      if (main.length) box.append(table(main, want));
      for (const id of [...new Set(keep.filter((r) => r.role === "staff").map((r) => r.zone))]) {
        const staff = keep.filter((r) => r.role === "staff" && r.zone === id);
        const d = el("details", "ma-staff");
        d.open = !folded.has(id);
        d.addEventListener("toggle", () => { if (d.open) folded.delete(id); else folded.add(id); });
        d.append(el("summary", "", `As ${zoneWords(id)}'s staff (${staff.length} ${staff.length === 1 ? "arena" : "arenas"})`), table(staff, want));
        box.append(d);
      }
      if (all.length && !keep.length) box.append(el("p", "hint", "No arena matches."));
    }
    draw();
    listView.append(startBox(only));
    // rows added later (the staff's, website#471): drawn again in place, the search, the zone picked
    // and a Start form being filled in kept as they are
    listRefresh = () => {
      if (all.length) none.remove?.();
      if (!pick && wantsBar()) makeBar(); // late rows that take the list to SEARCH_FROM (website#547)
      else if (pick) {
        const have = new Set(Array.from(pick.querySelectorAll("option"), (o) => o.value));
        for (const id of [...new Set(all.map((r) => r.zone))]) {
          if (have.has(id)) continue;
          const o = el("option", "", zoneWords(id));
          o.value = id;
          pick.append(o);
        }
      }
      draw();
    };
  }

  /** zoneArenaState's answers this page has had, by key(zone, arena) (website#564 review): a redraw
      after making or adopting an arena asks only about the arenas it hasn't asked about, as the site
      service relays a limited number of requests per account. A failure is kept for one view only (viewFailed); an adopted
      arena is forgotten, as it has a record now. */
  const knownStates = new Map();
  /** The failures this view has had, by the same key: one view asks about an arena once. */
  const viewFailed = new Map();
  // Reuse the status checks when the list is filtered.
  const zoneArenas = new WeakMap();
  // whether the player decides on arenas in a zone (website#501): from the rights asked once per
  // zone each time the list is loaded (rightsIn, shared with the staff rows), never kept past that
  const decidesThere = (zone) => rightsIn(zone).then(decidesArenas);
  function table(list, want) {
    let pending = Promise.resolve();
    const t = el("table", "ma-table");
    const head = el("tr");
    for (const h of ["Arena", "Zone", "You are", "State", "Players", "Game mode", ""]) head.append(el("th", "", h));
    const thead = el("thead");
    thead.append(head);
    const tbody = el("tbody");
    for (const r of list) {
      const tr = el("tr");
      const name = el("td", "ma-name");
      name.dataset.label = "Arena";
      name.append(link(r.arena, MY_ARENAS_PATH + arenaHash({ zone: r.zone, arena: r.arena, add: want.add, mode: want.mode }), "ma-arena-link"));
      const cell = (label, text, cls = "") => {
        const td = el("td", cls, text);
        td.dataset.label = label;
        return td;
      };
      const role = cell("You are", "");
      role.append(roleBadge(r.role));
      const players = r.players === null ? "—" : r.live ? String(r.players) : "not running";
      const mode = cell("Game mode", modes.get(key(r.zone, r.arena)) || (r.role === "staff" ? "—" : "…"));
      mode.dataset.mode = key(r.zone, r.arena);
      const acts = cell("", "", "ma-acts");
      acts.append(link(want.add ? "Add it here" : "Open", MY_ARENAS_PATH + arenaHash({ zone: r.zone, arena: r.arena, add: want.add, mode: want.mode })));
      const info = okOf(zoneInfo.get(r.zone));
      // a zone arena: as list_arenas' record says (zone-link 0.25.0, website#481), else, for a
      // zone that doesn't say, arena_status, one row at a time
      const kind = zoneArenaKind(r);
      if (r.role === "staff" && !r.owner && (kind === "none" || (kind === "" && zoneOffers(info, "arena_status")))) {
        if (!zoneArenas.has(r)) {
          if (kind === "none") zoneArenas.set(r, Promise.resolve(true));
          else {
            pending = pending.then(() => isZoneArena(r.zone, r.arena));
            zoneArenas.set(r, pending);
          }
        }
        zoneArenas.get(r).then(async (configured) => {
          if (!configured) return;
          name.append(el("span", "badge", "Zone arena"));
          // Adopt is for the zone's staff with zonelink_arenas, as the zone says
          if (zoneAdopts(info) && !nameProblem(r.arena) && await decidesThere(r.zone)) {
            acts.append(link("Adopt", MY_ARENAS_PATH + arenaHash(r) + "&adopt=1"));
          }
        });
      }
      const join = joins.get(key(r.zone, r.arena));
      if (join) {
        const play = link("Play", join, "btn btn-text btn-sm");
        play.rel = "noopener";
        acts.append(play);
      }
      tr.append(name, cell("Zone", zoneWords(r.zone)), role, cell("State", stateWords(r.state)), cell("Players", players, "num"), mode, acts);
      tbody.append(tr);
    }
    t.append(thead, tbody);
    return t;
  }

  function roleBadge(role) {
    const r = ROLES[role] || ROLES.read;
    return el("span", `badge ma-role ${r.cls}`, r.words);
  }

  /** "Start an arena in <zone>", for each zone that allows arenas and has room for another of the
      player's: the zone's request form, folded. A zone with no room says so: the arenas the player
      owns there and the limit. For the zone's staff (no limit, zone-link 0.21.0), where the zone
      offers them: Make an arena (for any player) and Players' limits. A new arena shows in the list
      once the zone has it. */
  function startBox(only) {
    const sec = el("section", "set-sec ma-start");
    const h = el("h2", "h2", "Start an arena");
    h.id = "ma-start-h";
    sec.setAttribute("aria-labelledby", h.id);
    sec.append(h);
    const forms = [];
    const full = [];
    const staffParts = [];
    for (const z of zones) {
      if (only && z.zone_id !== only) continue;
      const info = zoneInfo.get(z.zone_id);
      const i = okOf(info);
      if (!i || !Array.isArray(i.scopes) || !i.scopes.includes("arenas")) continue;
      const policy = i.arenas || null;
      const mine = myArenas.get(z.zone_id) || null;
      // every record that isn't declined counts towards the limit (spec zone-link "Policy")
      const recs = mine && Array.isArray(mine.arenas) ? mine.arenas : [];
      const owned = recs.filter((r) => r && typeof r.name === "string" && r.state !== "declined").map((r) => r.name);
      // a new arena redraws the list, and this section with it: its words go above the list
      const ctx = { el, say, ask, zoneMessage, zid: z.zone_id, policy, limit: arenaLimit(policy, mine), onDone: async (_rec, done) => { await load(); if (done) say(state, done, "ok"); } };
      if (mayStart(policy, owned.length, mine)) {
        const d = el("details", "ma-start-zone");
        d.append(el("summary", "", `Start an arena in ${zoneWords(z.zone_id)}`));
        d.append(startArenaForm(ctx));
        forms.push(d);
      } else {
        const words = noRoomWords(zoneWords(z.zone_id), owned, policy, mine, zoneOffers(i, "set_arena_limit"));
        full.push(el("p", "hint ma-start-full", words));
      }
      // the zone's staff (no limit of their own) make arenas for others and set players' limits on
      // the zone's Staff desk (website#480): a link to it in their place
      if (deskFor(null, mine, staffRowsOf(z.zone_id))) {
        const p = el("p", "ma-desk-zone");
        p.append(link(`Staff desk for ${zoneWords(z.zone_id)}`, MY_ARENAS_PATH + arenaHash({ zone: z.zone_id, tab: "staff" }), "link"));
        staffParts.push(p);
      }
    }
    if (forms.length) {
      sec.append(el("p", "hint", "Ask the zone for an arena of your own. It opens at once when it passes the zone's checks, or waits for the zone's staff."), ...forms);
    }
    sec.append(...full);
    if (!forms.length && !full.length) {
      sec.append(el("p", "hint", "None of your zones takes arena requests through the site. A zone's operator turns them on."));
    }
    sec.append(...staffParts);
    return sec;
  }

  // --- the Staff desk (website#480)

  async function showDesk(zone, mine) {
    const left = () => mine !== seq;
    root.dataset.view = "desk";
    listView.hidden = true;
    arenaView.hidden = false;
    arenaView.replaceChildren();
    const box = el("div", "sd");
    arenaView.append(box);
    const z = zones.find((x) => x.zone_id === zone);
    const info = zoneInfo.get(zone);
    const i = okOf(info);
    const vstate = el("p", "acct-state ma-vstate");
    vstate.setAttribute("role", "status");
    if (!z || !z.online || !i) {
      box.append(vstate);
      say(vstate, !z ? "None of your zones has that id."
        : !z.online ? `${zoneWords(zone)} is offline now, so its Staff desk can't be read. Try again later.`
        : info ? zoneMessage(info) : "The zone did not answer.");
      return;
    }
    box.append(el("p", "hint ma-reading", `Reading your rights in ${zoneWords(zone)}…`));
    forgetFailedRights();
    const rights = await rightsIn(zone);
    if (left()) return;
    box.replaceChildren();
    const my = myArenas.get(zone) || null;
    await showStaffDesk(box, {
      el, say, ask, zoneMessage, left, zid: zone, zoneName: zoneWords(zone), fetchImpl, info: i, mine: my,
      staff: deskFor(rights, my, staffRowsOf(zone)),
      listHref: MY_ARENAS_PATH + arenaHash({ zone }),
      arenaHref: (arena) => MY_ARENAS_PATH + arenaHash({ zone, arena }),
      arenaState: (arena) => zoneArenaState(zone, arena),
      adopt: (arena, into, known = "none") => adoptPart(z, arena, into, left, known, { heading: false }),
      onDone: async (_rec, done) => { await load(); if (done) say(state, done, "ok"); },
    });
  }

  // --- one arena

  async function showArena(zone, arena, tab, want, mine) {
    const left = () => mine !== seq;
    root.dataset.view = "arena";
    listView.hidden = true;
    arenaView.hidden = false;
    arenaView.replaceChildren();
    const z = zones.find((x) => x.zone_id === zone);
    // What this player may do here (website#501), asked each time the page opens: null where it
    // isn't known (a zone before zone-link 0.28.0), and the tools are as before. The same answer
    // serves the zone's staff rows (website#471), so an arena only they make the player's opens as
    // staff's, and the arena switcher lists those arenas too.
    const asks = roleOf(rows, zone, arena) !== "read" || listedOnly(zone, arena);
    if (asks) arenaView.append(el("p", "hint ma-reading", `Reading your rights in ${arena}…`));
    forgetFailedRights(); // another zone's failed answer is asked again (website#547)
    const rightsAsk = asks ? rightsIn(zone, true) : null;
    // the page waits on its own zone's staff rows alone; another zone's join the switcher when
    // they come (website#547)
    if (asks && staffLists.has(zone) && !staffSettled.has(zone)) {
      await staffRowsIn(zone, rightsAsk);
      if (left()) return;
    }
    let refillSwitch = null; // set once the bar is drawn
    eachStaffRows((n) => { if (n && !left() && refillSwitch) refillSwitch(); });
    const role = roleOf(rows, zone, arena);
    const row = rows.find((x) => x.zone === zone && x.arena === arena);
    const info = zoneInfo.get(zone);
    const i = okOf(info) || {};
    const policy = i.arenas || null;
    const join = joins.get(key(zone, arena));
    // The arena as the zone has it (arena_content), asked once: the bar's pending map, the Overview's
    // facts and Map and modes share the answer. A read-only view asks nothing of it.
    const content = role !== "read" ? ask(zone, "arena_content", { name: arena }) : Promise.resolve(null);
    const rights = role !== "read" && rightsAsk ? await rightsAsk : null;
    if (left()) return;
    arenaView.replaceChildren();
    // A zone arena (a public one, or one from the zone's configuration with no owner's record) on
    // a zone before zone-link 0.25.0, whose staff may write only to arenas with a record
    // (website#481): every part is read-only, under one line saying why; Give it an owner stays.
    // Such a zone has no my_rights either (0.28.0: one that answers it is newer), so the parts go
    // by these rights: none to write.
    let frozen = "";
    if (role === "staff" && !rights && !zoneSaysRecords(rows, zone) && !(row && row.owner)) {
      // an arena whose arena_status answer failed stays read-only too (fails closed). A zone without
      // arena_status can't tell its staff's arenas apart at all: it keeps its tools, as before, since
      // freezing there would also freeze every arena with an owner
      if (/^[0-9]+$/.test(arena)) frozen = "public";
      else if (zoneOffers(i, "arena_status")) {
        const st = (await zoneArenaState(zone, arena)).state;
        if (st === "none" || st === "declined") frozen = "none"; // a declined record has no owner (website#600)
        else if (st === "failed") frozen = "unknown";
      }
      if (left()) return;
    }
    const ar = frozen ? { group: "", level: "", from: "zone", record: null, caps: new Set(), bundles: new Set() } : arenaRights(rights, arena);
    // deciding on arenas (giving one an owner, suspending, closing, giving it away) is for the zone's
    // staff with zonelink_arenas, as the zone says; not known: as before (the zone decides)
    const decides = decidesArenas(rights);

    // the frame: a side menu that stays in view, and beside it the bar and the part
    const grid = el("div", "ab");
    const menu = el("nav", "ab-menu");
    menu.setAttribute("aria-label", "This arena");
    const main = el("div", "ab-main");
    grid.append(menu, main);
    arenaView.append(grid);

    menu.append(el("span", "ab-who", zoneWords(zone)));
    for (const [k, words] of TABS) {
      if (role === "read" && !["overview", "map", "settings"].includes(k)) continue;
      const a = link(words, MY_ARENAS_PATH + arenaHash({ zone, arena, tab: k }), "ab-item");
      if (k === tab) a.setAttribute("aria-current", "page");
      menu.append(a);
    }
    menu.append(el("hr"));
    // the zone's Staff desk (website#480), for its staff
    const desk = deskFor(rights, myArenas.get(zone), staffRowsOf(zone));
    if (desk) menu.append(link("Staff desk", MY_ARENAS_PATH + arenaHash({ zone, tab: "staff" }), "ab-item"));
    menu.append(
      link("Guides", "/docs/arena-owners/", "ab-item"),
      link("My Armory", "/armory/", "ab-item"),
      link("All my arenas", MY_ARENAS_PATH, "ab-item"),
    );

    // the Editing arena bar: the arena picker, its status, players, role, Enter and Restart
    const bar = el("div", "ab-bar");
    bar.append(el("span", "label", "Editing arena"));
    // the arena picker once there is more than one arena to pick, else the arena's name; another
    // zone's staff rows may come after the page is drawn and make it a picker then (website#547)
    const pickSlot = el("span", "ab-arena");
    let sw = null;
    let was = "";
    const fill = () => {
      const yours = el("optgroup");
      yours.label = "Yours";
      const zoned = el("optgroup");
      zoned.label = "Zone arenas";
      // the zone's arenas for its staff (website#481): public ones, then owned, then those from
      // the zone's configuration with no owner, each marked so
      const order = { public: 0, owned: 1, "": 1, none: 2 };
      const mark = { public: " · public", none: " · no owner" };
      const staffRows = rows.filter((r) => r.role === "staff").map((r, i) => ({ r, i, k: zoneArenaKind(r) }))
        .sort((a, b) => order[a.k] - order[b.k] || a.i - b.i);
      for (const r of rows) {
        if (r.role === "staff") continue;
        const o = el("option", "", `${r.arena} · ${zoneWords(r.zone)}`);
        o.value = arenaHash({ zone: r.zone, arena: r.arena, tab });
        yours.append(o);
      }
      for (const { r, k } of staffRows) {
        const o = el("option", "", `${r.arena} · ${zoneWords(r.zone)}${mark[k] || ""}`);
        o.value = arenaHash({ zone: r.zone, arena: r.arena, tab });
        zoned.append(o);
      }
      sw.replaceChildren();
      if (yours.children.length) sw.append(yours);
      if (zoned.children.length) sw.append(zoned);
    };
    const drawPick = () => {
      if (rows.length <= 1) { pickSlot.replaceChildren(el("span", "ab-arena-name", arena)); return; }
      if (sw) { fill(); sw.value = was; return; } // the arena shown stays picked
      sw = el("select", "select ma-switch");
      sw.setAttribute("aria-label", "Arena");
      fill();
      if (row) sw.value = arenaHash({ zone, arena, tab });
      was = sw.value;
      resetSwitch = () => { sw.value = was; }; // a leave the player declined: the arena shown again
      sw.addEventListener("change", () => { loc.hash = sw.value; });
      pickSlot.replaceChildren(sw);
    };
    drawPick();
    refillSwitch = drawPick;
    bar.append(pickSlot);
    const stateW = stateWords(row ? row.state : "active");
    bar.append(el("span", stateW === "Open" ? "badge badge-ok" : "badge badge-warn", stateW));
    bar.append(roleBadge(role));
    // the group the zone counts the player in here, and its level (its name is the zone's text)
    if (ar && ar.group) { const g = groupWords(el, ar); g.className = "faint ma-rights"; g.title = "Your group in this arena, as the zone says. It decides which tools you have here."; bar.append(g); }
    // a map waiting for the arena to empty (set_arena_map's pending, arena_content's pending_map)
    const pendingBadge = el("span", "badge badge-warn ab-pending", "New map pending");
    pendingBadge.hidden = true;
    bar.append(pendingBadge);
    const showPending = (name) => {
      pendingBadge.hidden = !name;
      if (name) pendingBadge.title = `${name} goes in when ${arena} is empty: players in it keep the map they have.`;
    };
    void content.then((r) => { const c = okOf(r); if (!left() && c && c.pending_map && c.pending_map.name) showPending(c.pending_map.name); });
    if (row) {
      const pw = row.players === null ? "" : row.live ? `${row.players} playing` : "not running";
      if (pw) bar.append(el("span", "faint", pw));
    }
    bar.append(el("span", "sp"));
    // Enter arena, offering Put on first for a draft (an arena not in the directory has no join link)
    if (join) {
      const enter = link("Enter arena", join, "btn btn-secondary btn-sm");
      enter.rel = "noopener";
      bar.append(enter);
    } else {
      const put = el("button", "btn btn-secondary btn-sm", "Enter arena");
      put.type = "button";
      put.title = "Put on the arena first, then enter it.";
      put.addEventListener("click", () => say(vstate, "This arena isn't in the arena list yet. Put on its map first, then enter it.", "info"));
      bar.append(put);
    }
    // Restart and enter: the existing controls' restart now (a countdown is out of scope), then in
    const ctl = rightControls(controlKinds(policy), ar);
    const canRestart = !!(ctl && ctl.has("restart"));
    const re = el("button", "btn btn-secondary btn-sm", "Restart and enter");
    re.type = "button";
    if (!join || !canRestart) {
      re.disabled = true;
      re.title = join ? "This zone doesn't let you restart the arena from here." : "Put on the arena first, then enter it.";
    } else {
      re.addEventListener("click", async () => {
        const w = env.window || globalThis;
        if (typeof w.confirm === "function" && !w.confirm(`Restart ${arena} now and enter? Everyone in it re-enters and the scores start over.`)) return;
        re.disabled = true;
        say(vstate, "Restarting…", "info");
        const r = await ask(zone, "restart_arena", { name: arena });
        re.disabled = false;
        if (left() || !r) return;
        if (!r.ok) { say(vstate, controlRefusal(r, policy, (x) => ownerRefusal(x, zoneMessage))); return; }
        say(vstate, `${arena} restarted.`, "ok");
        loc.assign(join);
      });
    }
    bar.append(re);
    main.append(bar);
    if (frozen) {
      const older = `${zoneWords(zone)}'s link is older than zone-link 0.25.0`;
      const update = "ask the zone's operator to update the zone.";
      const adopt = frozen === "none" && zoneOffers(i, "adopt_arena") ? `Give it an owner, or ${update}` : `${update[0].toUpperCase()}${update.slice(1)}`;
      main.append(el("p", "notice ab-frozen", frozen === "public"
        ? `${older}, so its staff can't change a public arena from here. ${adopt}`
        : frozen === "none"
          ? `${older}, so its staff can't change an arena with no owner from here. ${adopt}`
          : `${older}, so its staff can change only an arena with an owner from here, and the zone didn't say whether ${arena} has one. Look again later, or ${update}`));
    }

    const part = el("section", "ab-part");
    const [partKey, partWords] = TABS.find(([k]) => k === tab) || TABS[0];
    part.setAttribute("aria-label", partWords);
    // the part's heading, with its owner guide
    const head = el("div", "ab-head");
    head.append(el("h2", "h2 ab-title", partWords), link("Guide", PART_GUIDES[partKey], "link ab-guide"));
    part.append(head);
    const vstate = el("p", "acct-state ma-vstate");
    vstate.setAttribute("role", "status");
    part.append(vstate);
    main.append(part);

    if (!z) { say(vstate, "None of your zones has that id."); return; }
    if (!z.online) { say(vstate, `${zoneWords(zone)} is offline now, so its arenas can't be read. Try again later.`); return; }
    if (!info || !info.ok) { say(vstate, info ? zoneMessage(info) : "The zone did not answer."); return; }

    const note = roleNote(role, tab);
    if (note) part.append(el("p", "hint ma-note", note));
    const comod = role === "comod";
    // the operator's switches, then (where the zone says) the player's rights here: a mod's group has
    // settings, bots and controls; an smod's (an owner's) uploads, bundles, privacy, co-mods, scripts
    const kinds = ar ? rightKinds(ownerKinds(policy), ar) : comod ? comodKinds(policy) : ownerKinds(policy);
    // bundles: the caps the zone's bundle ops take (zonelink_arenas doesn't cover them)
    // set_arena_zone_pack (website#549) also takes the zone-wide zonelink_arenas, as every owner op
    // does, in an arena with an owner's record; on a zone arena it takes zonelink_features alone.
    // A staff row doesn't say whether the arena has one: arena_status does, where the zone offers it
    // (without it, the site offers less, and the zone decides)
    let packStaff = Boolean(rights && decidesArenas(rights) && row && row.owner && row.state !== "declined");
    if (!packStaff && rights && decidesArenas(rights) && ar && !ar.bundles.has("arena_settings")
      && zoneHasOwnerFeatures(i) && zoneOffers(i, "arena_status") && !/^[0-9]+$/.test(arena)) {
      const st = await ask(zone, "arena_status", { name: arena });
      if (left()) return;
      const rec = st && st.ok && st.data && st.data.ok && st.data.ok.arena && typeof st.data.ok.arena === "object" ? st.data.ok.arena : null;
      packStaff = Boolean(rec && typeof rec.owner === "string" && rec.owner && rec.state !== "declined");
    }
    const featuresOn = zoneHasOwnerFeatures(i) && (!ar || ar.bundles.has("arena_features") || ar.bundles.has("arena_settings") || packStaff);
    // a co-mod's way with the bundles (their settings, no adding or removing), for anyone without
    // arena_features here
    const asComod = ar ? !ar.bundles.has("arena_features") : comod;
    const editors = (parts, box = el("div", "ma-part"), again = false, more = {}) => {
      if (!again) part.append(box); // shown again in place
      return showOwnerEditors(arena, box, { el, say, ask, zoneMessage, left, policy, fetchImpl, zid: zone, comod: asComod, rights: ar, packStaff, features: featuresOn, parts, head: false, ...more });
    };
    // a part the rights here don't include: for the player's own record that isn't open, that's why
    // a frozen arena's part that has nothing it may show: one short line, the notice above says why
    const frozenNote = (what) => `Nothing to show: ${arena}'s ${what} can't be read or changed from here, as the line above says.`;
    const notYours = (what) => frozen ? "" : (ar && ar.record && ar.record !== "active" && (ar.from === "owner" || ar.from === "comod")
      ? `${arena} is ${stateWords(ar.record).toLowerCase()} now, so ${what} can't be changed from here.`
      : notYoursWords(what));
    const offFor = (cap, what, operator) => off(ar && !ar.caps.has(cap) ? notYours(what) : operator);
    // co-moderators named here: the owner, or (as the zone says) whoever has arena_comods, for an
    // arena with an owner's record
    const comodsOk = ar ? ar.caps.has("arena_comods") && (role === "owner" || role === "comod" || !!(row && row.owner)) : role === "owner";
    const off = (text) => { if (text) part.append(el("p", "hint ow-off", text)); };
    // the arena's controls, as zone-owner.js shows them, with only `only` of them: who may enter and
    // the restart on the Overview, the messages on Settings
    const controlsPart = async (title, only) => {
      const sec = el("div", `ma-part ma-controls ma-controls-${only.join("-")}`);
      const h = el("h3", "h3", title);
      sec.append(h);
      part.append(sec);
      let uid = 0;
      await showControls(sec, arena, {
        el, say, policy, comod: asComod, rights: ar, only,
        id: (p) => `${p}-${++uid}`,
        button: (words, cls = "btn btn-secondary btn-sm") => { const b = el("button", cls, words); b.type = "button"; return b; },
        status: () => { const m = el("p", "formmsg"); m.setAttribute("role", "status"); m.setAttribute("tabindex", "-1"); return m; },
        refused: (x) => ownerRefusal(x, zoneMessage),
        ask: async (op, args) => { const r = await ask(zone, op, args); return !r || left() ? null : r; },
      });
    };

    if (tab === "overview") {
      await overview(z, arena, row, role, part, left, { editors, featuresOn, featuresAdd: featuresOn && !asComod, policy, join, content, ctl, comodsOk, decides, desk, controlsPart, frozen, rightsHere: ar });
    } else if (tab === "map") {
      // Map and modes (website#475, #476): the arena's map with its labels beside the game modes and
      // bundles, then the map's own part. Place it on a mode's checklist places the missing spot on
      // this map in place, as a draft that Put on sends to the arena. The map is asked for once: the
      // bundles' checklists and the map drawn share the answer.
      const mapAnswer = ask(zone, "get_map", { arena });
      const split = el("div", "ab-split ma-mapsplit");
      const mapCol = role === "read" ? part : el("div", "ma-mapcol");
      const side = role === "read" ? part : el("div", "ma-mapside");
      if (role !== "read") { split.append(mapCol, side); part.append(split); }
      const sideOff = (text) => { if (text) side.append(el("p", "hint ow-off", text)); };
      // Place it puts a map on the arena, so it is for a player who may: the owner's map writes
      const canPlace = role !== "read" && (ar ? true : !comod) && kinds.has("map");
      let builder = null, mapPart = null, random = null, hook = null;
      const watchers = [], settlers = [], starters = [];
      const placer = canPlace ? {
        place: (id, row) => (builder ? builder.place(id, row) : false),
        labels: () => (builder ? builder.labels() : null),
        watch: (fn) => { watchers.push(fn); },
        settles: (fn) => { settlers.push(fn); },
        puts: (fn) => { starters.push(fn); },
        usable: () => (builder ? builder.usable() : false),
        shown: () => (builder ? builder.shown() : null),
        writing: () => (builder ? builder.writing() : () => {}),
        sha: () => (hook ? hook.sha() : ""),
        resync: () => (hook ? hook.resync() : null),
      } : null;
      const build = canPlace ? (box, bytes, m) => {
        const mm = mapOf(bytes);
        if (!mm) return false;
        hook = mountBuilder(box, { zone, arena, bytes, m, mm, content, policy, left, showPending, settlers, starters,
          canSettings: kinds.has("settings"),
          onPut: () => { if (mapPart) void editors(["map"], mapPart, true, { random }); } });
        builder = hook.builder;
        random = hook.random;
        builder.watch((l) => { for (const w of watchers) w(l); });
        studios.push({ dirty: () => builder.dirty(), what: "The map" }); // leaving with a change not put on asks first
        return hook;
      } : null;
      const map = await drawMap(z, arena, mapCol, left, false, mapAnswer, build);
      if (left()) return;
      if (role !== "read") {
        if (!featuresOn) sideOff(frozen ? "" : zoneHasOwnerFeatures(i) ? notYours("its game modes and bundles") : "This zone doesn't let arena owners add game modes or bundles from the site.");
        else {
          const box = el("div", "ma-part");
          side.append(box);
          await editors(["features"], box, true, { mapAnswer, placer });
          if (left()) return;
          if (want.add) say(vstate, openOwnerPart(box, { edit: "features", add: want.add, mode: want.mode }), "info");
        }
      }
      if (role === "read") return;
      if (map) tilesetStudio(side, arena, map);
      if (kinds.has("map")) {
        mapPart = el("div", "ma-part");
        side.append(mapPart);
        await editors(["map"], mapPart, true, { random });
      } else if (ar && !ar.caps.has("arena_upload")) sideOff(notYours("its map"));
      else if (!comod) sideOff("This zone's operator has not turned on map changes from the site.");
      if (left()) return;
      const sp = el("p", "hint ma-spawns");
      sp.append("Team spawns are settings: place them on the map under ", link("Settings", MY_ARENAS_PATH + arenaHash({ zone, arena, tab: "settings" }), "link"), " (Spawns).");
      side.append(sp);
    } else if (tab === "bots") {
      if (frozen) { off(frozenNote("bots")); return; }
      if (!zoneHasBots(i)) { off("This zone does not manage bots through the site."); return; }
      if (ar && !ar.caps.has("arena_bots")) { off(notYours("its bots")); return; }
      // a zone-wide arena_bots or zonelink_arenas sets bots whatever OwnerWrites says
      const staffBots = ar ? botsZoneWide(rights) : role === "staff";
      if (!staffBots && !ownersMayBots(policy)) { off("This zone's operator has not turned on bots from the site for arena owners, so this arena's bots are managed in the zone itself."); return; }
      const box = el("div", "ma-part ma-bots");
      part.append(box);
      await showBots(z, box, { doc, el, say, ask, zoneMessage, left, vstate, info, fromBase64, rights });
      if (left()) return;
      pickBotsArena(box, arena);
    } else if (tab === "look") {
      if (frozen) { off(frozenNote("level files and pack")); return; }
      // the bundles' looks (website#522), above the level files: each running bundle with a look
      // and its Look editor, as the Look button on Map and modes opens it
      // It draws beside Level files, not before them: its catalogue read doesn't hold up the tab.
      // A player whose rights here include neither bundle cap is told why, as Map and modes does.
      let looksDrawn = null;
      if (featuresOn && role !== "read") {
        const looks = el("div", "ma-part ma-looks");
        part.append(looks);
        let uid = 0;
        looksDrawn = showArenaLooks(arena, looks, {
          el, say, ask, zoneMessage, left, policy, fetchImpl, zid: zone, rights: ar, packStaff, content,
          part: (title, key = "") => {
            const s = el("div", "ow-part");
            s.dataset.part = key || String(title).toLowerCase();
            const h = el("h4", "h3", title);
            h.id = `ma-looks-h-${++uid}`;
            s.setAttribute("role", "group");
            s.setAttribute("aria-labelledby", h.id);
            s.append(h);
            return s;
          },
          button: (words, cls = "btn btn-secondary btn-sm") => { const b = el("button", cls, words); b.type = "button"; return b; },
        });
      } else if (zoneHasOwnerFeatures(i) && role !== "read") {
        off(notYours("its bundles' looks"));
      }
      const look = el("div", "ma-part");
      if (kinds.has("files") || kinds.has("pack")) await editors(["files", "pack", "armory"], look);
      else if (ar && !ar.caps.has("arena_upload")) off(notYours("its level files and pack"));
      else if (!comod) off("This zone's operator has not turned on level files or packs from the site.");
      if (left()) return;
      if (kinds.has("files")) {
        // the zone's restart, offered after a Publish when its operator lets this player restart
        const ctlk = rightControls(controlKinds(policy), ar);
        const restart = ctlk && ctlk.has("restart") ? async () => {
          const r = await ask(zone, "restart_arena", { name: arena });
          if (!r) return null;
          return r.ok ? { ok: true } : { ok: false, words: controlRefusal(r, policy, (x) => ownerRefusal(x, zoneMessage)) };
        } : null;
        lvzStudio(part, { zoneId: zone, zone: zoneWords(zone), arena }, restart, () => editors(["files", "pack", "armory"], look, true));
      }
      const more = el("p", "hint ma-more");
      more.append("Make art for it: ", link("Ship Lab", "/create/lab/", "link"), " · ", link("Tileset tool", "/create/tiles/", "link"), " · ", link("Pack creator", "/create/#pack", "link"), ".");
      const foundry = el("p", "hint ma-foundry");
      foundry.append("Or find art others made: ", link("Foundry graphics", "/foundry/", "link"), ", by what they draw (Ships, Weapons, Items, Effects, Map art, Screen and HUD).");
      part.append(more, foundry);
      // the Looks part finishes on its own time: nothing above waited for its catalogue read
      if (looksDrawn) await looksDrawn;
    } else if (tab === "settings") {
      // a frozen arena's settings may still be read (get_settings): shown as a player who may only read sees them
      if (role === "read" || frozen) { await readSettings(z, arena, part, left); return; }
      if (kinds.has("settings")) await editors(["settings"]);
      else offFor("arena_settings", "its settings", "This zone's operator has not turned on settings changes from the site, so this arena's settings are changed in the zone itself.");
      if (left()) return;
      // the arena's messages: its greeting and timed messages (the controls' messages)
      const ctlk = rightControls(controlKinds(policy), ar);
      if (ctlk && ctlk.has("messages")) await controlsPart("The arena's messages", ["messages"]);
    } else if (tab === "scripts") {
      if (role === "read") return;
      if (!zoneHasScripts(i)) { off(NO_SCRIPT_OPS_NOTE); return; }
      // such a zone doesn't let its staff read a zone arena's scripts either
      if (frozen) { off(frozenNote("scripts")); return; }
      const box = el("div", "ma-part ma-scripts");
      part.append(box);
      let uid = 0;
      const button = (words, cls = "btn") => { const b = el("button", cls, words); b.type = "button"; return b; };
      const status = () => { const m = el("p", "formmsg"); m.setAttribute("role", "status"); m.setAttribute("tabindex", "-1"); return m; };
      await showScripts(box, arena, {
        // without arena_scripts here (where the zone says), the scripts are only read, as a co-mod's
        el, say, button, status, id: (p) => `${p}-${++uid}`, policy, comod: ar ? !ar.caps.has("arena_scripts") : comod,
        refused: (x) => ownerRefusal(x, zoneMessage),
        ask: async (op, args) => { const r = await ask(zone, op, args); return left() || !r ? null : r; },
        register: (h) => { if (!left()) studios.push(h); }, // leaving with an unsaved script asks first
      });
    } else if (tab === "timers") {
      if (role === "read") return;
      if (!zoneHasTimers(i)) { off(NO_TIMER_OPS_NOTE); return; }
      if (frozen) { off(frozenNote("timers")); return; } // nor its timers
      // both timer ops take arena_settings here (or zonelink_arenas zone-wide, which gives it)
      if (ar && !ar.caps.has("arena_settings")) { off(notYours("its timers")); return; }
      const box = el("div", "ma-part ma-timers ac-part");
      part.append(box);
      let uid = 0;
      const button = (words, cls = "btn btn-secondary btn-sm") => { const b = el("button", cls, words); b.type = "button"; return b; };
      const status = () => { const m = el("p", "formmsg"); m.setAttribute("role", "status"); m.setAttribute("tabindex", "-1"); return m; };
      await showTimers(box, arena, {
        el, say, button, status, id: (p) => `${p}-${++uid}`, policy, write: ownerTimers(policy),
        refused: (x) => ownerRefusal(x, zoneMessage),
        ask: async (op, args) => { const r = await ask(zone, op, args); return left() || !r ? null : r; },
        register: (h) => { if (!left()) studios.push(h); }, // leaving with unsaved timers asks first
      });
    } else if (tab === "crew") {
      if (comodsOk && zoneHasComods(i)) {
        const box = el("div", "ma-part ma-comods");
        part.append(box);
        await showComods(box, { el, say, ask, zoneMessage, left, zid: zone, policy, arena });
        if (left()) return;
      } else if (ar && zoneHasComods(i) && (role === "owner" || role === "comod") && !ar.caps.has("arena_comods")) {
        off(notYours("its co-moderators"));
      } else if (role === "staff") {
        await staffCrew(z, arena, row, part, left, decides, off);
      } else if (role === "comod") {
        off("Only the arena's owner names its co-moderators. To stop helping with this arena, step down on My zones (Arena requests).");
      } else {
        off("This zone does not name co-moderators through the site.");
      }
    } else if (tab === "make") {
      part.append(startBox(zone));
    }
  }

  /** A part that opens studio `kind` in place on asking: `go(root)` mounts it, inside a .create-page
      (as on the studio's own page) that is in the page first, so the studio can measure itself. */
  function studioPart(body, kind, cls, title, hint, words, go) {
    const sec = el("section", `ma-part ma-studio ${cls}`);
    const h = el("h3", "h3", title);
    const open = el("button", "btn btn-secondary btn-sm", words);
    open.type = "button";
    const msg = el("p", "formmsg");
    msg.setAttribute("role", "status");
    sec.append(h, el("p", "hint", hint), open, msg);
    open.addEventListener("click", async () => {
      open.disabled = true;
      say(msg, "Opening…", "info");
      const wrap = el("div", "create-page ma-studio-root");
      const root = el("div", STUDIOS[kind].root);
      wrap.append(root);
      sec.append(wrap);
      try {
        studios.push(await go(root));
        open.remove();
        say(msg, "");
      } catch (err) {
        wrap.remove();
        open.disabled = false;
        say(msg, `The studio didn't open: ${err && err.message ? err.message : "try again"}.`);
      }
    });
    body.append(sec);
  }

  /** The LVZ studio on Look, on this arena: `place` { zoneId, zone, arena }; `restart` the zone's
      restart (null when this player may not); `published()` after a Publish, which brings the Level
      files part up to date. */
  function lvzStudio(body, place, restart, published) {
    studioPart(body, "lvz", "ma-lvz", "LVZ studio",
      `Make or change one of ${place.arena}'s level files: images, and objects on the screen or the map. Publish puts it on ${place.arena}.`,
      "Open the LVZ studio here", async (root) => {
        const m = await loadStudio("lvz");
        return m.mount(root, { fetch: fetchImpl, place, restart, onPublished: () => { Promise.resolve(published()).catch(() => {}); } });
      });
  }

  /** Tile Studio on Map and spawns, opened on the tileset of `map` ({ name, bytes }, as get_map sent it). */
  function tilesetStudio(body, arena, map) {
    studioPart(body, "tiles", "ma-tiles", "Tileset",
      `Draw on ${arena}'s own tileset, the tiles inside its map. Save keeps a copy in Your tilesets.`,
      "Open its tileset in Tile Studio", async (root) => {
        const m = await loadStudio("tiles");
        const studio = m.mount(root, {});
        if (!(await studio.openLevel(map.name, map.bytes, `${arena}'s map`))) throw new Error(`the tileset in ${arena}'s map couldn't be read`);
        return studio;
      });
  }

  /** The bots part opens on this arena: its own button when the zone listed it among the player's,
      else the staff's "another arena" form; the arena picker itself is then hidden. */
  function pickBotsArena(box, arena) {
    const mineBtn = Array.from(box.querySelectorAll("button")).find((b) => b.textContent === `Bots in ${arena}`);
    const mineBox = box.querySelector(".bt-mine");
    const pickSec = mineBox ? mineBox.parentElement || mineBox.parent || null : null;
    if (mineBtn) mineBtn.click();
    else {
      const form = box.querySelector(".bt-other");
      const input = form && form.querySelector(".bt-arena");
      if (form && input) {
        input.value = arena;
        const Ev = globalThis.Event;
        form.dispatchEvent(Ev ? new Ev("submit", { cancelable: true }) : { type: "submit" });
      }
    }
    if (pickSec) pickSec.hidden = true;
  }

  async function overview(z, arena, row, role, part, left, { editors, featuresOn, featuresAdd = featuresOn, policy, join, content, ctl, comodsOk, decides = true, desk = false, controlsPart = null, frozen = "", rightsHere = null }) {
    const split = el("div", "ab-split");
    const mapBox = el("div", "ma-ov-map");
    const info = el("div", "ma-ov-info");
    split.append(mapBox, info);
    part.append(split);

    // the name, its line, and a button to each part
    info.append(el("h2", "h2 ma-title", arena));
    const sub = el("p", "muted ma-sub");
    sub.append(role === "owner" ? "Yours" : (ROLES[role] || ROLES.read).words, " · ", (row ? stateWords(row.state) : "Open").toLowerCase(), " · ", zoneWords(z.zone_id));
    info.append(sub);
    const tiles = el("div", "ab-tiles");
    const parts = role === "read" ? TABS.filter(([k]) => ["map", "settings"].includes(k)) : TABS.slice(1).filter(([k]) => k !== "make");
    for (const [k, words] of parts) tiles.append(link(words, MY_ARENAS_PATH + arenaHash({ zone: z.zone_id, arena, tab: k }), k === "map" ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm"));
    info.append(tiles);

    // the facts: what the arena runs and has, and who may enter (the controls part below); `ctl`,
    // the controls the zone allows this player here
    const dl = el("dl", "ab-facts");
    const fact = (k, v) => dl.append(el("dt", "", k), el("dd", "", v));
    const running = el("dd", "", modes.get(key(z.zone_id, arena)) || "…");
    dl.append(el("dt", "", "Game mode and bundles"), running);
    if (row && row.owner && role !== "owner") fact("Owner", row.owner);
    const who = el("dd", "");
    // Change scrolls to the controls part's who-may-enter: it's hidden when the role can't change
    // it (a read-only view) or the zone's controls don't offer it.
    if (role !== "read" && ctl && ctl.has("privacy")) {
      const change = el("button", "btn-text", "Change");
      change.type = "button";
      change.addEventListener("click", () => part.querySelector("[data-control=privacy]")?.scrollIntoView?.({ block: "start" }));
      who.append(change);
    }
    // a frozen arena's privacy can't be read from here (website#600): no empty row
    if (!frozen) dl.append(el("dt", "", "Who may enter"), who);
    info.append(dl);

    const go = el("p", "faint ma-go");
    go.append("In game: ", el("code", "", `?go ${arena}`), " · ");
    go.append(link("Owner walkthrough", "/docs/arena-owners/", "link"));
    if (join) {
      const play = link("Enter arena", join, "link");
      play.rel = "noopener";
      go.append(" · ", play);
    }
    info.append(go);

    await drawMap(z, arena, mapBox, left, true);
    if (left()) return;
    if (role !== "read") {
      const c = okOf(await content);
      if (left()) return;
      if (c) {
        const feats = Array.isArray(c.features) ? c.features.filter((f) => f && typeof f.id === "string") : [];
        running.textContent = feats.length ? feats.map((f) => `${f.name || f.id} ${f.version || ""}`.trim()).join(", ") : featuresAdd ? "None yet: add one on the Map and modes part." : "None";
        if (c.map && c.map.name) fact("Map", c.map.name);
        // a map waiting for the arena to empty, as the bar says it
        if (c.pending_map && c.pending_map.name) {
          const dd = el("dd", "");
          dd.append(el("span", "badge badge-warn", "Pending"), ` ${c.pending_map.name} goes in when ${arena} is empty.`);
          dl.append(el("dt", "", "New map"), dd);
        }
        if (c.pack && c.pack.id) fact("Pack", `${c.pack.id} ${c.pack.version || ""}`.trim());
      }
      // who may enter and the restart; the messages are on Settings
      if (ctl && (ctl.has("privacy") || ctl.has("restart"))) {
        if (controlsPart) await controlsPart("Controls", ["privacy", "restart"]);
        else await editors(["controls"]);
        if (left()) return;
      }
      // the owner's Discard of their open arena, where the zone lets owners discard, and Reopen of
      // their closed one (zone-link 0.40.0, archive_arena and revive_arena); the zone's staff close
      // and reopen arenas on the Staff desk
      const zi = okOf(zoneInfo.get(z.zone_id)) || {};
      if (role === "owner" && row && !frozen) {
        const mine = { owner: true, state: row.state };
        const discard = mayDiscard(policy, zi, rightsHere, mine);
        const reopen = !discard && mayReopen(zi, rightsHere, mine);
        if (discard || reopen) {
          const box = el("div", "ma-part ma-discard");
          part.append(box);
          const done = (words) => async () => { await load(); say(state, words, "ok"); };
          const kit = {
            el, say,
            button: (words, cls = "btn btn-secondary btn-sm") => { const b = el("button", cls, words); b.type = "button"; return b; },
            status: () => { const m = el("p", "formmsg"); m.setAttribute("role", "status"); m.setAttribute("tabindex", "-1"); return m; },
            refused: (x) => ownerRefusal(x, zoneMessage),
            ask: async (op, args) => { const r = await ask(z.zone_id, op, args); return !r || left() ? null : r; },
          };
          if (discard) {
            // how many are in it, as list_arenas said: none while it isn't running
            const players = row.live === false ? 0 : row.live && Number.isInteger(row.players) ? row.players : null;
            showDiscard(box, arena, { ...kit, players, onDone: done(`${arena} is closed. Nothing was deleted: you can reopen it from its page here.`) });
          } else {
            showReopen(box, arena, { ...kit, onDone: done(`${arena} is open again.`) });
          }
        }
      }
      const i = okOf(zoneInfo.get(z.zone_id)) || {};
      if (comodsOk && zoneHasComods(i)) {
        const box = el("div", "ma-part ma-comods");
        part.append(box);
        await showComods(box, { el, say, ask, zoneMessage, left, zid: z.zone_id, policy, arena });
        if (left()) return;
      }
      // giving an arena an owner needs the zone-wide zonelink_arenas (`decides`)
      if (role === "staff" && decides && zoneAdopts(i)) {
        await adoptPart(z, arena, part, left);
        if (left()) return;
      }
      const requests = `${ZONES_PATH}#${new URLSearchParams({ zone: z.zone_id, tab: "requests" })}`;
      // staff without zonelink_arenas have no decisions on My zones: nothing to point them to
      // staff are pointed to the Staff desk only where they may use it (deskFor, as the menu)
      if (role !== "owner" && (role !== "staff" || (decides && desk))) {
        const more = el("p", "hint ma-more");
        // staff: the zone's Staff desk (website#480), where its player-owned arenas are
        if (role === "staff") more.append("Suspending, closing and giving an arena to another player are on the ", link("Staff desk", MY_ARENAS_PATH + arenaHash({ zone: z.zone_id, tab: "staff" }), "link"), ".");
        else more.append("To stop helping with this arena, step down on ", link("My zones", requests, "link"), " (Arena requests).");
        part.append(more);
      }
    }
  }

  /** Crew for the zone's staff: the arena's owner, as arena_status says, and by the record's state
      what may be done (spec zone-link "Arena lifecycle"). A public arena (its name only digits) is
      the zone's and has none. With zonelink_arenas (`decides`): an arena with no record, or a
      declined one, can be given an owner (adopt_arena, which takes a declined record's place); an
      active, suspended or archived one can be transferred to another player (transfer_arena), where
      the zone has the op; one waiting for a decision is decided on My zones. Without, the line
      saying who decides. */
  async function staffCrew(z, arena, row, body, left, decides, off) {
    const i = okOf(zoneInfo.get(z.zone_id)) || {};
    const box = el("div", "ma-part ma-owner");
    box.append(el("h3", "h3", "Owner"));
    body.append(box);
    if (/^[0-9]+$/.test(arena)) {
      box.append(el("p", "", `${arena} is one of the zone's public arenas. It belongs to the zone and has no owner.`));
      return;
    }
    let rec = null, noRecord = false;
    if (zoneOffers(i, "arena_status")) {
      const st = await ask(z.zone_id, "arena_status", { name: arena });
      if (left()) return;
      rec = st && st.ok && st.data && st.data.ok && st.data.ok.arena && typeof st.data.ok.arena === "object" ? st.data.ok.arena : null;
      noRecord = !rec && !!(st && !st.ok && st.data && st.data.error && st.data.error.zone_code === "not_found");
    } else if (row && row.owner) {
      rec = { owner: row.owner, state: row.state || "active" };
    }
    const owner = rec && typeof rec.owner === "string" ? rec.owner : "";
    const state = rec && typeof rec.state === "string" ? rec.state : "active";
    const line = el("p", "ma-owner-line");
    line.textContent = noRecord ? `${arena} comes from the zone's own configuration and has no owner.`
      : !owner ? `The zone didn't say who owns ${arena}.`
      : state === "declined" ? `${arena} was asked for by ${owner} and declined, so it has no owner.`
      : state === "requested" ? `${owner} asked for ${arena}; the zone's staff haven't decided yet.`
      : `${arena} is ${owner}'s.`;
    box.append(line);
    if (!decides) { off("Its co-moderators are named by its owner, and deciding on arenas is for the zone's staff who look after its arenas."); return; }
    // adopt_arena needs the arena to exist. It does here: staff reach this part only through a row
    // from list_arenas, which lists the arenas that exist, so a declined request that was never
    // made into an arena has no row and gets the read-only view instead (arenaRows, roleOf).
    if (noRecord || (owner && state === "declined")) {
      if (zoneAdopts(i)) await adoptPart(z, arena, body, left, noRecord ? "none" : "declined");
      else off("This zone doesn't give its own arenas an owner through the site.");
      return;
    }
    if (!owner) return;
    if (state === "requested") { off("Approving or declining it is on My zones (Arena requests)."); return; }
    if (!TRANSFERABLE.has(state)) return;
    if (!zoneOffers(i, ACTIONS.transfer.op)) { off("This zone doesn't give arenas to another player through the site."); return; }
    let current = owner;
    const form = el("form", "ma-transfer");
    form.setAttribute("novalidate", "");
    const label = el("label", "", "Give to another player");
    const input = el("input", "input");
    input.type = "text";
    input.id = "ma-transfer-to";
    input.setAttribute("maxlength", "24");
    input.setAttribute("autocomplete", "off");
    input.setAttribute("aria-describedby", "ma-transfer-hint");
    label.setAttribute("for", input.id);
    const go = el("button", "btn btn-secondary btn-sm", "Transfer");
    go.type = "submit";
    const msg = el("p", "formmsg");
    msg.setAttribute("role", "status");
    msg.tabIndex = -1;
    const acts = el("div", "acts");
    acts.append(go);
    const field = el("div", "field");
    const hint = el("p", "hint", ACTIONS.transfer.prompt);
    hint.id = "ma-transfer-hint";
    field.append(label, input, hint);
    form.append(field, acts);
    box.append(form, msg);
    form.addEventListener("submit", async (e) => {
      e.preventDefault?.();
      const to = String(input.value || "").trim();
      if (!to) { say(msg, "Give the player's name."); return; }
      const w = env.window || globalThis;
      if (typeof w.confirm === "function" && !w.confirm(transferQuestion(arena, current, to))) return;
      go.disabled = true;
      say(msg, "Asking the zone…", "info");
      const r = await ask(z.zone_id, ACTIONS.transfer.op, { name: arena, to });
      go.disabled = false;
      if (!r || left()) return;
      if (!r.ok) { say(msg, transferRefusal(r, arena, to)); msg.focus?.(); return; }
      const done = r.data && r.data.ok ? r.data.ok.arena : null;
      current = (done && typeof done.owner === "string" && done.owner) || to.toLowerCase();
      line.textContent = `${arena} is ${current}'s.`;
      input.value = "";
      say(msg, doneWords("transfer", { owner: current }, arena), "ok");
      msg.focus?.();
    });
  }

  /** For staff, on an arena from the zone's own configuration, which has no owner's record
      (arena_status says not_found), or one whose record was declined: give it an owner with
      adopt_arena (zone-link 0.20.1). An arena with an owner's record shows nothing here; giving it
      to another player is on Arena requests. */
  async function isZoneArena(zone, arena) {
    return ["none", "declined"].includes((await zoneArenaState(zone, arena)).state);
  }

  /** Whether an arena has an owner's record, as arena_status says: { state: "none" } (not_found:
      one from the zone's own configuration), { state: "declined" } (a record whose request was
      declined: it has no owner, website#600), { state: "record" }, or { state: "failed", r } when
      the zone refused or didn't answer (r: the answer, or null), so a caller can say it doesn't know. */
  async function zoneArenaState(zone, arena) {
    if (/^[0-9]+$/.test(arena)) return { state: "record" };
    const k = key(zone, arena);
    if (knownStates.has(k)) return { state: knownStates.get(k) };
    if (viewFailed.has(k)) return viewFailed.get(k);
    const st = await ask(zone, "arena_status", { name: arena });
    if (st && st.ok) {
      const rec = st.data && st.data.ok && st.data.ok.arena;
      const state = rec && typeof rec === "object" && rec.state === "declined" ? "declined" : "record";
      knownStates.set(k, state);
      return { state };
    }
    if (st && st.data && st.data.error && st.data.error.zone_code === "not_found") { knownStates.set(k, "none"); return { state: "none" }; }
    const failed = { state: "failed", r: st || null };
    viewFailed.set(k, failed);
    return failed;
  }

  async function adoptPart(z, arena, body, left, known = "", { heading = true } = {}) {
    // `known`: "none" (arena_status said not_found) or "declined" (its record was declined), as Crew
    // already asked; otherwise ask here. `heading`: false on the Staff desk, whose line names the
    // arena; there several of these share the page, so each input's id names its arena
    if (!known) {
      const st = (await zoneArenaState(z.zone_id, arena)).state;
      if (left() || !["none", "declined"].includes(st)) return;
      known = st;
    }
    const box = el("div", "ma-part ma-adopt");
    if (heading) box.append(el("h3", "h3", "Give this arena an owner"));
    const problem = nameProblem(arena);
    if (problem) {
      box.append(el("p", "hint", `${arena} has no owner, and can't be given one with this name: ${problem} `
        + "Rename its folder in the zone to a name players could ask for, while nobody is in it, then give it an owner here."));
      body.append(box);
      return;
    }
    box.append(el("p", "hint", (known === "declined"
      ? `${arena} was declined and has no owner. Giving it one replaces the declined request. `
      : `${arena} comes from the zone's own configuration and has no owner yet. `)
      + "Its owner gets the owner tools here, as for an arena they asked for. You and the other staff keep what the staff list gives you."));
    const form = el("form", "ma-adopt-form");
    form.setAttribute("novalidate", "");
    const label = el("label", "label", "Player");
    const input = el("input", "input");
    input.id = heading ? "ma-adopt-to" : `ma-adopt-to-${arena}`;
    label.setAttribute("for", input.id);
    input.setAttribute("maxlength", "24");
    input.value = ((z.bindings || [])[0] || {}).name || "";
    const hint = el("p", "hint", "A player who has logged in to the zone. It can be you.");
    const go = el("button", "btn btn-primary btn-sm", `Give ${arena} an owner`);
    go.type = "submit";
    const msg = el("p", "formmsg");
    msg.setAttribute("role", "alert");
    msg.tabIndex = -1;
    const acts = el("div", "acts");
    acts.append(go);
    form.append(label, input, hint, acts);
    box.append(form, msg);
    body.append(box);
    if (new URLSearchParams(loc.hash.slice(1)).get("adopt") === "1") input.focus();
    form.addEventListener("submit", async (e) => {
      e.preventDefault?.();
      const to = String(input.value || "").trim();
      const p = playerProblem(to);
      if (p) { say(msg, p); input.setAttribute("aria-invalid", "true"); return; }
      input.setAttribute("aria-invalid", "false");
      go.disabled = true;
      say(msg, "Asking the zone…", "info");
      const r = await ask(z.zone_id, "adopt_arena", { name: arena, to });
      go.disabled = false;
      if (left() || !r) return;
      if (!r.ok) { say(msg, adoptRefusal(r, arena, to)); msg.focus?.(); return; }
      const rec = r.data && r.data.ok ? r.data.ok.arena : null;
      knownStates.delete(key(z.zone_id, arena));
      const owner = (rec && rec.owner) || to;
      await load();
      say(state, `${arena} now belongs to ${owner}.`, "ok");
    });
  }

  /** What Transfer asks before it sends transfer_arena: what moving an arena undoes. */
  function transferQuestion(arena, owner, to) {
    return `Give ${arena} to ${to}? ${owner} stops owning it, its co-moderators are removed (${to} names their own), `
      + "and every owner script of the arena is turned off until its new owner turns it on again.";
  }

  /** The zone's refusal of transfer_arena, in plain words. This form refreshes nothing, so it says
      what to reload rather than that the page is up to date. */
  function transferRefusal(r, arena, to) {
    const zc = r && r.error && r.error.code === "zone_error" && r.data && r.data.error ? r.data.error.zone_code : "";
    switch (zc) {
      case "wrong_state": return `${to} already owns ${arena}, or its record has changed. Reload the page to see.`;
      case "unknown_player": return `The zone knows no player called ${to}. They have to have logged in to the zone.`;
      case "forbidden": return "Only the zone's staff who look after its arenas can give an arena to another player. The zone did not give you that.";
      case "not_found": return `The zone has no record of ${arena} any more. Reload the page to see.`;
      default: return refusalWords(r, zoneMessage);
    }
  }

  /** The zone's refusal of adopt_arena, in plain words. */
  function adoptRefusal(r, arena, to) {
    const zc = r && r.error && r.error.code === "zone_error" && r.data && r.data.error ? r.data.error.zone_code : "";
    switch (zc) {
      case "forbidden": return "Only the zone's staff who look after its arenas can give an arena an owner. The zone did not give you that.";
      case "name_refused": return `${arena} can't have an owner: it is one of the zone's public or reserved arenas.`;
      case "wrong_state": return `${arena} has an owner now. Reload the page to see who; giving it to another player is on My zones (Arena requests).`;
      case "unknown_player": return `The zone knows no player called ${to}. They have to have logged in to the zone.`;
      case "not_found": return `The zone has no arena called ${arena} any more.`;
      default: return refusalWords(r, zoneMessage);
    }
  }

  /** The builder's map in `box` (arena-builder/place.js builderMap), with Put on wired to the zone:
      the labelled map uploaded and set with set_arena_map, as the map editor's Put on does
      (map/library.js putOnArena). `o`: { zone, arena, bytes, m (get_map's map), mm (map-place.js
      mapOf), content (the arena_content answer), policy, left, showPending, settlers (the Bundles
      part's settle functions), canSettings (the zone lets owners change settings here), onPut }.
      Answers { builder, link(a) }: `link` takes the Download link, kept pointing at the map the
      arena plays.

      Settings follow the map without overwriting an owner's: a Put on the arena plays at once sets
      the spawns this draft added or moved (place.js spawnChanges, nothing reset) and the game modes'
      spots their settings don't hold, each after reading the arena anew. A pending map writes
      nothing: once it is in, the checklists read it, and a spot the mode isn't using has Use it
      (zone-owner-features useSpot), which is state, not memory, so it survives leaving the page and
      covers a map put on from the map editor too.

      The map can change under the builder: the Map part below (upload, Use it, From your maps), the
      map editor in another tab, or a pending map going in. So the builder's map is read again when
      the page hears of a map op (mapHooks) or comes back into view, and before each Put on: a map
      changed elsewhere is loaded (asked first over a draft), and Put on is refused until then, so it
      never undoes that change. A map pending that this page didn't put on holds placing and Put on,
      as set_arena_map would replace it unseen. A pending map goes in once the arena is empty: the
      builder reads the arena again every POLL_MS while one is pending, and nothing here relies on
      a restart putting it in. */
  /** How often the builder reads the arena again while a map is pending (ms): arena_content
      alone, and only while the page is in view. The site relays 120 zone ops per 10 minutes per
      account (site-service docs/api.md, "The zone link"), and every other action on the site
      shares them. */
  const POLL_MS = 60000;
  function mountBuilder(box, o) {
    const { zone, arena, left } = o;
    const button = (words, cls = "btn btn-secondary btn-sm") => { const b = el("button", cls, words); b.type = "button"; return b; };
    const status = () => { const p = el("p", "formmsg"); p.setAttribute("role", "status"); p.setAttribute("tabindex", "-1"); return p; };
    const a = { zoneId: zone, zone: zoneWords(zone), arena };
    // the file the arena plays (the next Put on keeps its name); whether a map is pending; whether
    // what the arena has is known yet
    let b = null, dl = null, putting = false, fileName = o.m.name, pendingNow = true, known = false;
    const labelsOf = (mm) => { try { return fromRegions(mm.regions || []); } catch { return []; } };
    const list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
    // A pending map goes in once the arena has no players (zone-link set_arena_map). A restart
    // doesn't promise that (its players re-enter), so none is offered for it: the page checks again
    // now and then while one is pending, and when it comes back into view.
    const heldWords = (p) => `${p.name} is waiting to go on ${arena} once it's empty, put on from elsewhere. Placing waits for it: a Put on from here would replace it unseen. This page picks it up once it's in.`;
    let poll = null, pendingSha = "";
    // this page's pending map is a whole new one (not labels on the arena's): once it's in, the
    // modes' spots are offered to move to it
    let pendingNew = false;
    // this page's own map pending: a second Put on would replace it unseen, so Put on waits for it
    const waitWords = (name) => `${name} is waiting to go on ${arena} once it's empty. Put on waits until it's in; Discard drops the changes made here since.`;
    const later = (fn, ms) => { const t = (win.setTimeout || setTimeout)(fn, ms); t?.unref?.(); return t; };
    /** While a map is pending, arena_content is read again every POLL_MS, while the page is in
        view (a hidden page reads nothing: coming back into view catches up, as on focus). get_map
        (up to MapMaxBytes) is read only once the pending map has gone in or changed. */
    const watchPending = () => {
      if (poll || left() || !pendingNow) return;
      poll = later(async () => {
        poll = null;
        if (left() || !pendingNow) return;
        if (doc.hidden) return; // the chain stops; visibilitychange or focus starts it again
        if (putting || syncing) { watchPending(); return; } // a Put on or a read under way: next time
        const c = await ask(zone, "arena_content", { name: arena });
        if (left()) return;
        const p = c && c.ok ? (okOf(c) || {}).pending_map : undefined;
        if (p && p.sha256 && p.sha256 === pendingSha) { watchPending(); return; } // still the same one
        if (p === undefined) { watchPending(); return; } // not read: try again later
        // a Put on may have started meanwhile, when resync reads nothing: the chain goes on regardless
        const run = resync();
        if (run) run.finally(watchPending); else watchPending();
      }, POLL_MS);
    };

    /** Download the map: `bytes`, the map the arena plays now. */
    function download(bytes) {
      if (!dl || !bytes) return;
      try { URL.revokeObjectURL?.(dl.href); } catch { /* not ours to revoke */ }
      dl.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
      urls.push(dl.href);
    }

    /** What the arena has now: { bytes (get_map's), name, pending (arena_content's pending_map) },
        or { error } in words. */
    async function readArena() {
      const [g, c] = await Promise.all([ask(zone, "get_map", { arena }), ask(zone, "arena_content", { name: arena })]);
      if (left()) return null;
      const bad = [g, c].find((r) => !r || !r.ok);
      if (bad) return { error: bad ? (bad === g ? mapRefusal(zone, arena, bad) : zoneMessage(bad)) : "the zone didn't answer" };
      const m = okOf(g) && okOf(g).map;
      const cc = okOf(c) || {};
      return { bytes: m ? fromBase64(m.data) : null, name: m ? m.name : "", pending: cc.pending_map || null, settings: Array.isArray(cc.settings) ? cc.settings : null };
    }
    const same = (x, y) => !!x && !!y && x.length === y.length && x.every((v, i) => v === y[i]);
    const shaOf = async (bytes) => (bytes ? sha256Hex(bytes) : "");

    /** Brings the builder up to date with `now` (readArena): the badge, a hold for a pending map not
        this page's, and a map changed elsewhere loaded (asked first over a draft; `ask` asks again
        even when the player kept their changes over this very map). Answers the words that refuse
        a Put on, or "". */
    async function sync(now, ask = false) {
      if (!now || !b) return "";
      if (now.error) {
        watchPending(); // a read that failed (coming back into view, say) leaves the checks going
        return `${arena}'s map couldn't be read to check it first: ${now.error} Nothing was sent.`;
      }
      const mine = b.bytes();
      const p = now.pending;
      if (now.settings) held = now.settings;
      o.showPending(p && p.name ? p.name : null);
      const was = pendingNow && known; // a map was pending, as this page knew it
      pendingNow = !!p;
      pendingSha = p && p.sha256 ? p.sha256 : "";
      known = true;
      watchPending();
      if (p) {
        // pending: this page's own map (its last Put on), or another one that Put on would replace
        const ours = p.sha256 && p.sha256 === (await shaOf(mine));
        if (left()) return "";
        b.hold(ours ? "" : heldWords(p));
        b.wait(ours ? waitWords(p.name || "The new map") : "");
        if (!was) b.notify();
        return ours ? "" : heldWords(p);
      }
      b.hold("");
      b.wait("");
      if (was && o.onPut) o.onPut(); // a pending map has gone in: the Map part below says so
      if (same(now.bytes, mine)) {
        // the arena plays this page's map (a pending one has gone in): the checklists say which of
        // its spots the modes aren't using, with Use it
        if (now.name) fileName = now.name;
        if (was) {
          download(now.bytes);
          b.notify();
          b.say(`${fileName} is in: ${arena} plays it now.`);
          if (pendingNew) offerMove(now.bytes);
          pendingNew = false;
        }
        return "";
      }
      const mm = now.bytes ? mapOf(now.bytes) : null;
      if (!mm) return `${arena}'s map has changed since this page read it, and it couldn't be read here. Reload the page before Put on.`;
      const next = { bytes: now.bytes, map: mm, labels: labelsOf(mm), name: now.name };
      const loaded = b.offerReload(next, `${arena}'s map has changed since this page read it (on the Map part below, or in another tab).`, ask);
      return loaded ? "" : `${arena}'s map has changed since this page read it. Load it first: a Put on from here would undo that change.`;
    }
    let syncing = null;
    /** Reads what the arena has and brings the builder up to date: the read, or null when none was
        started (the page left, or a Put on under way). */
    const resync = () => {
      if (left() || putting) return null;
      syncing = syncing || readArena().then((n) => sync(n)).finally(() => { syncing = null; showSpawns(); });
      return syncing;
    };

    /** The spawns this draft added or moved (`before` → `after`), set in the arena's settings with
        no reset, after reading the arena anew for which ones its owner may set: the words. */
    async function writeSpawns(before, after) {
      const { settings, names } = spawnChanges(before, after);
      if (!names.length) return "";
      if (!o.canSettings) return `The zone doesn't let owners change ${arena}'s settings here, so the ${list(names)} ${names.length > 1 ? "aren't" : "isn't"} set in them.`;
      const c = await ask(zone, "arena_content", { name: arena });
      if (left()) return "";
      if (!c || !c.ok) return `The ${list(names)} weren't set, as the arena couldn't be read: ${c ? zoneMessage(c) : "the zone didn't answer"}`;
      const allowed = (okOf(c) || {}).settings || [];
      if (Array.isArray(allowed)) held = allowed;
      const { changes, skipped } = splitAllowed(settings, allowed);
      const words = [];
      if (changes.length) {
        const set = [...new Set(changes.map((x) => spawnName(`${x.section}:${x.key}`)))];
        const r = await ask(zone, "set_arena_settings", { name: arena, changes });
        if (left()) return "";
        if (r && r.ok && held) for (const x of changes) { const s = held.find((h) => h.section === x.section && h.key === x.key); if (s) s.value = x.value; }
        words.push(r && r.ok ? `Set the ${list(set)} in ${arena}'s settings.` : `The ${list(set)} weren't set in ${arena}'s settings: ${r ? ownerRefusal(r, zoneMessage) : "the zone didn't answer"}`);
      }
      const no = [...new Set(skipped.map(spawnName))];
      if (no.length) words.push(`The zone doesn't let owners set the ${list(no)} here.`);
      return words.join(" ");
    }

    b = builderMap(box, {
      el, button, status, say, doc, arena, mapName: o.m.name, bytes: o.bytes, map: o.mm, labels: labelsOf(o.mm),
      ownCopyWords: "", ready: false,
      classicBmp: async () => {
        try {
          const r = await fetchImpl("/create/map/tiles.bm2");
          return r && r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
        } catch { return null; }
      },
      check: async () => sync(await readArena(), true),
      // `putting` lasts the whole Put on, the settings writes after it included: a focus or map op
      // meanwhile doesn't take this page's own new map for one changed elsewhere
      putOn: async (out, labels, before, how = {}) => {
        putting = true;
        try { return await putOnHere(out, labels, before, !!how.whole); } finally { putting = false; void Promise.resolve().then(showSpawns); }
      },
      onPut: o.onPut,
      // the arena's map, loaded here: its name for the next Put on, and Download
      onLoad: (next) => { fileName = next.name || fileName; download(next.bytes); },
    });
    /** What a Put on sets once its map plays: each game mode's spots from the map's labels (on a
        `whole` new map, replacing the ones the arena held: they were the old map's) and the spawns
        added or moved. The words, or null when the page was left. */
    async function settleAll(labels, before, whole) {
      const more = [];
      for (const fn of o.settlers) { try { more.push(...await fn(labels, { replace: whole })); } catch { /* a part gone meanwhile */ } }
      if (left()) return null;
      const sp = await writeSpawns(before, labels);
      if (left()) return null;
      if (sp) more.push(sp);
      return more;
    }
    /** A map from here has gone in while the page is open: one action moves every game mode's
        spots and the team spawns to its labels, replacing the ones held (the old map's). Asked,
        not done by itself: the checklists say which spots aren't this map's in any case. */
    function offerMove(bytes) {
      const mm = mapOf(bytes);
      if (!mm || !o.settlers.length) return;
      const labels = labelsOf(mm);
      b.offer(`The game modes' spots and the team spawns in ${arena}'s settings may still be the old map's. This sets them all from ${fileName}'s labels.`,
        "Move the modes' spots to the new map", async () => {
          if (putting || b.sending()) return `A Put on to ${arena} is under way: nothing was moved. The checklists say which spots aren't its map's once it's done.`;
          if (!same(b.bytes(), bytes)) return "The map has changed again since: nothing was moved. The checklists say which spots aren't this map's.";
          const done = b.writing();
          putting = true;
          let more;
          try {
            // the arena's map as the zone has it now: moved onto only the map this was offered for
            const moved = await mapMovedWords(bytes);
            if (moved !== "") { if (moved !== null) void Promise.resolve().then(resync); return moved || ""; }
            more = await settleAll(labels, [], true);
          } finally { putting = false; done(); }
          if (left() || !more) return "";
          b.notify();
          return more.length ? more.join(" ") : "The spots already were this map's.";
        });
    }
    /** Words when the arena no longer plays `bytes` (its map changed elsewhere: staff, a co-mod,
        another device, with no focus here to say so) or a map is pending; "" when it plays them;
        null when the page was left. */
    async function mapMovedWords(bytes) {
      const c = await ask(zone, "arena_content", { name: arena });
      if (left()) return null;
      if (!c || !c.ok) return `${arena} couldn't be read to check its map first: ${c ? zoneMessage(c) : "the zone didn't answer"} Nothing was set.`;
      const cc = okOf(c) || {};
      if (Array.isArray(cc.settings)) held = cc.settings;
      if (cc.pending_map) return `A map is pending for ${arena}: nothing was set. Once it's in, the checklists say which spots aren't its map's.`;
      const sha = cc.map && typeof cc.map.sha256 === "string" ? cc.map.sha256.toLowerCase() : "";
      if (sha && sha === await shaOf(bytes)) return "";
      return `${arena}'s map has changed since this page read it: nothing was set. The page reads it again.`;
    }

    // The team spawns (and flag and ball spawns) the arena's settings hold, against the spawn labels
    // of the map it plays: spots an old map left behind (a page closed before the move, a map put
    // on elsewhere) are said, with Use the map's. `held`: arena_content's settings as last read
    // (those the zone lets owners set, with their values), or null before the first read.
    let held = null;
    const spawnBox = el("div", "ab-spawns");
    spawnBox.hidden = true;
    /** The spawn settings that differ from the map's labels: { changes, names }. */
    function spawnsOff() {
      const want = spawnSettings(b.labels());
      const have = new Map((held || []).filter((s) => s && typeof s.section === "string" && typeof s.key === "string")
        .map((s) => [`${s.section}:${s.key}`.toLowerCase(), s]));
      const changes = {}, names = [];
      for (const [k, v] of Object.entries(want)) {
        const s = have.get(k.toLowerCase());
        if (!s || String(s.value ?? "").trim() === v) continue;
        changes[k] = v;
        const n = spawnName(k);
        if (!names.includes(n)) names.push(n);
      }
      return { changes, names };
    }
    function showSpawns() {
      spawnBox.replaceChildren();
      const off = known && !pendingNow && held && o.canSettings && !b.dirty() ? spawnsOff() : { names: [] };
      spawnBox.hidden = !off.names.length;
      if (!off.names.length) return;
      const ul = el("ul", "ab-need");
      const li = el("li", "ab-unused");
      const go = button("Use the map's");
      go.setAttribute("aria-label", "Use the map's spawns");
      li.append(el("span", "unused", "◐"), el("span", "grow", `${list(off.names)}: set in the arena's settings to ${off.names.length > 1 ? "other spots" : "another spot"} than the map's`), go);
      ul.append(li);
      const msg = status();
      spawnBox.append(ul, msg);
      go.addEventListener("click", async () => {
        go.disabled = true;
        if (putting || b.sending()) { say(msg, `A Put on to ${arena} is under way: nothing was set.`, "info"); go.disabled = false; return; }
        // what the line said, from the map as it is now: written only if the arena still plays it
        const bytes = b.bytes();
        const { changes } = spawnsOff();
        const done = b.writing();
        let words;
        try {
          const moved = await mapMovedWords(bytes);
          if (moved === null) return;
          if (moved) { words = moved; void Promise.resolve().then(resync); }
          else {
            const { changes: set, skipped } = splitAllowed(changes, held || []);
            if (!set.length) words = skipped.length ? `The zone doesn't let owners set the ${list([...new Set(skipped.map(spawnName))])} here.` : "The spawns already are the map's.";
            else {
              const r = await ask(zone, "set_arena_settings", { name: arena, changes: set });
              if (left()) return;
              const names = [...new Set(set.map((x) => spawnName(`${x.section}:${x.key}`)))];
              if (r && r.ok) {
                for (const x of set) { const s = held.find((h) => h.section === x.section && h.key === x.key); if (s) s.value = x.value; }
                words = `Set the ${list(names)} in ${arena}'s settings from the map.`;
              } else words = `The ${list(names)} weren't set in ${arena}'s settings: ${r ? ownerRefusal(r, zoneMessage) : "the zone didn't answer"}`;
            }
          }
        } finally { done(); }
        showSpawns();
        say(spawnStatus, words, words.startsWith("Set the") ? "ok" : "info");
      });
    }
    const spawnStatus = status();

    async function putOnHere(out, labels, before, whole) {
        b.offer("");
        const refusedOp = { ok: false, status: 0, error: { code: "unknown", message: "" } };
        for (const fn of o.starters || []) { try { fn(); } catch { /* a part gone meanwhile */ } }
        const res = await putOnArena({
          upload: (kind, bytes) => upload(fetchImpl, kind, bytes),
          sha256Hex, sameUpload,
          ops: async (zid, op, args) => (await ask(zid, op, args)) || refusedOp,
        }, a, zoneFileName(fileName, ".lvl"), out);
        if (left()) return null;
        const words = putWords(a, res, (x) => (x.stage === "upload" ? uploadWords(x.r) : ownerRefusal(x.r, zoneMessage)));
        if (!res.ok) return { ok: false, words };
        const name = res.map ? res.map.name : zoneFileName(fileName, ".lvl");
        o.showPending(res.pending ? name : null);
        if (res.pending) {
          // the arena keeps its old map, whose spots stay, until this one goes in: nothing is
          // written now. Once it's in, the checklists say which spots a mode isn't using.
          pendingNow = true;
          pendingNew = whole;
          b.wait(waitWords(name));
          watchPending();
          return { ok: true, pending: true, words: `${words} Once it's in, this page offers to move the game modes' spots to it, if it is still open; either way, the checklists say which spots aren't this map's, with Use it.` };
        }
        fileName = name;
        download(out);
        const more = await settleAll(labels, before, whole);
        if (!more) return null;
        return { ok: true, pending: false, words: [words, ...more].join(" ") };
    }
    // Use it sets spots from the arena's own map: not over a draft, nor while a map is pending
    b.usable = () => known && !pendingNow && !b.dirty();
    box.append(spawnBox, spawnStatus);
    b.watch(() => showSpawns()); // a draft over the map, or the arena's map read again

    // what the arena has: an arena that plays the zone's own map, shared with the zone's other
    // arenas, gets a copy of its own, said before the first Put on, as the map editor does; a map
    // pending holds the builder unless it is this page's. Put on waits for the answer.
    void o.content.then(async (r) => {
      const c = okOf(r);
      if (left()) return;
      if (c && c.map === null && !c.pending_map) b.askOwnCopy(ownCopyWords(a));
      pendingNow = !!(c && c.pending_map);
      known = !!c;
      if (c && Array.isArray(c.settings)) held = c.settings;
      if (c && c.pending_map) await sync({ bytes: o.bytes, name: o.m.name, pending: c.pending_map });
      watchPending();
      if (left()) return;
      b.ready();
      b.notify(); // the checklists: Use it, now that what the arena has is known
      showSpawns();
    });
    // a map op from anywhere on the page, and the page coming back into view (the map editor in
    // another tab): the builder reads the arena's map again
    const hook = (zid, op, args, r) => {
      if (left()) { mapHooks.delete(hook); return; }
      if (zid !== zone || putting || (args && args.name !== arena)) return;
      void r;
      resync();
    };
    mapHooks.add(hook);
    const back = () => {
      if (left()) { win.removeEventListener?.("focus", back); return; }
      resync();
    };
    win.addEventListener?.("focus", back);
    const seen = () => {
      if (left()) { doc.removeEventListener?.("visibilitychange", seen); return; }
      if (!doc.hidden) resync();
    };
    doc.addEventListener?.("visibilitychange", seen);
    /** Random map (website#477): a map made for the game modes on the arena (arena_content, read
        now), with their spots placed (map/mapgen/for-modes.js), drawn here as a draft that Put on
        sends. A mode no random map can serve alongside the others is said, and left to Place it.
        Answers the words for the Map part. */
    async function random() {
      const c = await ask(zone, "arena_content", { name: arena });
      if (left()) return "";
      if (!c || !c.ok) return `${arena}'s game modes couldn't be read, so no map was made: ${c ? zoneMessage(c) : "the zone didn't answer."}`;
      const feats = ((okOf(c) || {}).features || []).filter((f) => f && typeof f.id === "string");
      const nameOf = (id) => { const f = feats.find((x) => x.id === id); return (f && f.name) || id; };
      const seed = Math.floor(Math.random() * 0x7fffffff);
      const g = forModes(seed, feats.map((f) => f.id));
      const bytes = Lvl.serialize(g.grid, null);
      const mm = mapOf(bytes);
      if (!mm) return "The random map couldn't be drawn. Try again.";
      const served = g.ok ? g.serves.map(nameOf) : [];
      const words = randomWords(g, arena, nameOf);
      // a route over Escort's limit: the zone would refuse Route, so this map can't go on as it is
      const route = (g.checks || []).find((x) => x.id === "route" && !x.ok);
      const blocked = route ? `Its escort route has ${route.value}: the zone would refuse it. Make another map before Put on.` : "";
      const drawn = b.draftMap({ bytes, map: mm, labels: g.labels, name: "Random map", words, blocked });
      if (drawn === null) return `A Put on to ${arena} is under way: make a new map once it's done.`;
      box.scrollIntoView?.({ block: "start", behavior: "smooth" });
      const made = !g.ok ? "Made a map that failed its checks" : served.length ? `Made a map for ${list(served)}` : "Made a map";
      return drawn ? `${made}: it is on the map above, as a draft.` : `${made}. The map above asks first, as this page has changes of its own.`;
    }
    return { builder: b, link(x) { dl = x; }, random, sha: () => shaOf(b.bytes()), resync };
  }

  /** The arena's map, drawn from its tiles (get_map, or `answer`, a get_map answer the page already
      asked for), with a Download; `build(box, bytes, m)` draws the builder's map in its place, and
      answers whether it could. Answers { name, bytes } when the map has a tileset of its own (for
      Tile Studio), else null. */
  async function drawMap(z, arena, box, left, small = false, answer = null, build = null) {
    const map = await (answer || ask(z.zone_id, "get_map", { arena }));
    if (left() || !map) return;
    if (!map.ok) { box.append(el("p", "hint", mapRefusal(z.zone_id, arena, map))); return; }
    const m = map.data.ok && map.data.ok.map;
    if (!m) { box.append(el("p", "hint", "This arena has no map file of its own.")); return; }
    const bytes = fromBase64(m.data);
    const lvl = bytes && decodeLvl(bytes);
    // the builder's map (arena-builder/place.js), with its labels and Place it, where `build` is given
    const built = !small && lvl && build ? build(box, bytes, m) : false;
    if (!built) {
      const fig = el("figure", small ? "mz-map ma-map ma-map-small" : "mz-map ma-map");
      if (lvl) {
        const canvas = doc.createElement("canvas");
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `The map of ${arena}`);
        if (drawLvl(canvas, lvl.tiles)) fig.append(canvas);
      }
      fig.append(el("figcaption", "hint", `${m.name} · ${lvl ? `${lvl.tiles.length} tiles` : "could not be read as a map"}`));
      box.append(fig);
    }
    const got = lvl ? { name: m.name, bytes } : null;
    if (!small && bytes && globalThis.Blob && globalThis.URL && URL.createObjectURL) {
      // the arena's map, named so, as a new map (Random map) may be the draft on show above it
      const a = el("a", "btn btn-secondary btn-sm", `Download the map of ${arena}`);
      a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
      urls.push(a.href);
      a.download = `${arena}.lvl`;
      if (built && built.link) built.link(a); // Put on brings it up to date
      const acts = el("div", "acts");
      acts.append(a);
      box.append(acts);
    }
    if (!small && got && !hasOwnTiles(bytes)) box.append(el("p", "hint ma-classic", `${arena}'s map uses the game's classic tiles: it has no tileset of its own to draw on.`));
    return got && hasOwnTiles(bytes) ? got : null;
  }

  /** An arena the player may only read: its settings as the zone sent them, by section. */
  async function readSettings(z, arena, body, left) {
    const s = await ask(z.zone_id, "get_settings", { arena });
    if (left() || !s) return;
    if (!s.ok) { body.append(el("p", "formmsg", zoneMessage(s))); return; }
    const groups = groupSettings(s.data.ok && s.data.ok.settings);
    if (!groups.length) body.append(el("p", "hint", "No settings."));
    const grid = el("div", "ma-readgrid");
    for (const [section, list] of groups) {
      const d = el("details", "mz-section");
      const sum = el("summary", "", section);
      sum.append(el("span", "aside num", ` ${list.length}`));
      const dl = el("dl", "dl mz-settings");
      for (const { key: k, value } of list) dl.append(el("dt", "", k), el("dd", "v", value));
      d.append(sum, dl);
      grid.append(d);
    }
    body.append(grid);
  }

  (env.window || globalThis).addEventListener?.("hashchange", () => { route(); });
  root.classList.add("ma-on");
  load();
  return { load, route };
}
