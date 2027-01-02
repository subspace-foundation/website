/* The game mode editor: an arena's owner makes a game mode of their own and applies it to the
   arena. It opens from the game mode wizard's first step (mode-wizard.js, "Make your own").

   Ported from the maintainer's Dare zone Game mode tab (gamemode.js), with Dare's own modules for
   the maths (gamemode-ships.js, gamemode-rules.js, gamemode-templates.js). As there:
   - a new mode starts from a starting point (Classic CTF, Rabbit, Turf, Powerball, a lives duel)
     or blank, then "First time?": Yes walks through one panel at a time, No shows every panel on
     one page, "I know what I'm doing" shows them as tabs;
   - the panels: Objective, Teams, Scoring, Time, Flags / ball (when the objective has flags or a
     ball), Ships (pace, items, upgrades, starting items, a role and fine-tuning for each ship),
     Graphics, Review, and Timers;
   - each panel says what it changes, and the foot lists every setting the mode sets.

   What differs on a Foundation zone:
   - **Locked settings.** A Foundation zone lets an arena's owner set only its owner settings
     (gamemode-locks.js). How much more an owner may set is the maintainer's open decision
     (website#339, decision 3). Until then every value the zone doesn't offer is shown locked, with
     the reason, and never sent: the panels' lists mark it, a fine-tune row is disabled, an
     objective whose rules are all locked says so, and the Review counts what stays as it is.
   - **Apply** is set_arena_settings: a dry run first (what would change, what the zone would
     refuse), then the write, both in batches of at most 64.
   - **Where modes are kept.** Dare kept them in the account. Here the browser keeps the working
     copy (at most MAX_MODES), as you edit, and with an account Save to my Armory keeps it there too
     (website#576): a `classic.custom` mode (gamemode-armory.js), which the editor opens again, a
     link from the Armory opens here, and Share to the Foundry shares. The Armory takes 60 changes
     an hour, so saving is a button, not every edit. The browser's modes are offered for moving to
     the Armory once.
   - **Timers** belong to the arena: the panel links to its Timers tab (arena-timers.js, zone-link
     owner timers), which saves them through the zone.
   - **Graphics** and the Escort objective need a bundle on a Foundation zone (the flag and the
     beacon are bundle slots, gamemode-graphics.js): the panel and the card say so and lead to the
     bundles.

   Text from a zone goes in with textContent only. */

import * as G from "./gamemode-ships.js";
import * as R from "./gamemode-rules.js";
import * as T from "./gamemode-templates.js";
import { applyPlan, canSet, specsFrom, intended, lockedWords, neverSent, NOT_OFFERED } from "./gamemode-locks.js";
import { lockedReason, previewLines, cannotPreview, localPreview } from "./owner-settings.js";
import { batches } from "./settings-file.js";
import { toArmory, toSettings, fromSettings, isEditorMode } from "./gamemode-armory.js";
import { LIMITS, modeProblem, armoryMessage } from "./armory-api.js";

/* ------------------------------------------------------------ pure parts */

/** The most game modes this browser keeps, as Dare's account kept. */
export const MAX_MODES = 25;
/** Where this browser keeps them. */
export const STORE_KEY = "foundation.gamemodes/1";
/** A mode's name: at most this many characters. */
export const NAME_CHARS = 40;
/** Set once the browser's modes were offered for moving to the Armory (website#576). */
export const MOVED_KEY = "foundation.gamemodes/moved";

export const PANELS = [["objective", "Objective"], ["teams", "Teams"], ["scoring", "Scoring"], ["time", "Time"],
  ["flags", "Flags / ball"], ["ships", "Ships"], ["graphics", "Graphics"], ["review", "Review"], ["timers", "Timers"]];
export const EXPERIENCES = [
  { id: "first", label: "Yes, walk me through it" },
  { id: "some", label: "No, show me everything" },
  { id: "expert", label: "I know what I'm doing" },
];
const PACE_LABELS = { slow: "Slow & deliberate", steady: "Steady", standard: "Standard", fast: "Fast", mayhem: "Crazy mayhem" };
const ITEM_LABELS = { none: "None", few: "Few", standard: "Standard", lots: "Lots", loads: "Loads" };
const UPGRADE_LABELS = { off: "Off", slow: "Slow", standard: "Standard", fast: "Fast" };
export const GROUPS = [
  ["Movement", ["InitialSpeed", "MaximumSpeed", "InitialThrust", "MaximumThrust", "InitialRotation", "MaximumRotation", "AfterburnerEnergy", "Gravity", "GravityTopSpeed"]],
  ["Energy & upgrades", ["InitialEnergy", "MaximumEnergy", "InitialRecharge", "MaximumRecharge", "UpgradeEnergy", "UpgradeRecharge", "UpgradeSpeed", "UpgradeThrust", "UpgradeRotation"]],
  ["Guns", ["InitialGuns", "MaxGuns", "DoubleBarrel", "BulletSpeed", "BulletFireDelay", "BulletFireEnergy", "MultiFireAngle", "MultiFireDelay", "MultiFireEnergy"]],
  ["Bombs & mines", ["InitialBombs", "MaxBombs", "BombBounceCount", "BombSpeed", "BombThrust", "BombFireDelay", "BombFireEnergy", "BombFireEnergyUpgrade", "ShrapnelMax", "ShrapnelRate", "EmpBomb", "MaxMines", "LandmineFireDelay", "LandmineFireEnergy", "LandmineFireEnergyUpgrade", "SeeMines"]],
  ["Items", [...G.START_ITEMS.flatMap((i) => [`Initial${i}`, `${i}Max`]), "BurstSpeed", "BurstShrapnel", "RocketTime"]],
  ["Specials", ["CloakStatus", "StealthStatus", "XRadarStatus", "AntiWarpStatus", "CloakEnergy", "StealthEnergy", "XRadarEnergy", "AntiWarpEnergy", "TurretLimit", "TurretThrustPenalty", "TurretSpeedPenalty", "AttachBounty", "SuperTime", "ShieldsTime", "InitialBounty", "DamageFactor", "PrizeShareLimit"]],
];
const STATUS = ["No", "Can get", "Starts with"]; // CloakStatus etc. 0/1/2
/** Objectives a Foundation zone plays only through a bundle: the card leads to the bundles. */
export const BUNDLE_OBJECTIVES = Object.freeze({ escort: "Escort is a bundle on this zone: add it from the game modes list, where its beacon is picked too." });

const words = (k) => k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^Initial /, "Start ").replace(/^Maximum |^Max /, "Max ");

/** A mode's data with every part filled in, as Dare's editor opened one. */
export function normalise(d = {}) {
  const ships = { ...G.defaults(), ...(d.ships || {}) };
  ships.start = { ...G.defaults().start, ...(ships.start || {}) };
  ships.roles = { ...G.defaults().roles, ...(ships.roles || {}) };
  ships.tweaks = { ...(ships.tweaks || {}) };
  return { version: 1, ships, game: d.game ? R.withDefaults(d.game) : null, wizard: { experience: "expert", ...(d.wizard || {}) } };
}

/** A new mode's data from a starting point (a template id, or "blank") and the opening answer. */
export function newData(start, experience) {
  const tpl = start === "blank" ? null : T.find(start);
  return normalise({ ships: tpl ? tpl.ships : G.defaults(), game: tpl ? tpl.game : R.defaults(),
    wizard: tpl ? { experience, template: tpl.id } : { experience } });
}

/** The modes kept in `storage`: [{ id, name, data }], or [] when none or unreadable. */
export function loadModes(storage) { return readModes(storage).modes; }

/** The modes kept in `storage`, whether what is kept there could be read, and the entries the editor
    can't use: { modes, readable, other }. Nothing kept reads as no modes; a value that won't parse,
    isn't a list, or a storage that throws is unreadable, and the editor then never writes over it (it
    may be another version's). An entry that isn't a mode the editor can open, or one past the limit,
    goes in `other` as it was kept, and saveModes writes it back unchanged. */
export function readModes(storage) {
  const unreadable = { modes: [], readable: false, other: [] };
  let raw;
  try { raw = storage ? storage.getItem(STORE_KEY) : null; } catch { return unreadable; }
  if (raw === null || raw === undefined) return { modes: [], readable: true, other: [] };
  let list;
  try { list = JSON.parse(raw); } catch { return unreadable; }
  if (!Array.isArray(list)) return unreadable;
  const usable = (m) => m && typeof m.id === "string" && typeof m.name === "string" && m.data && typeof m.data === "object";
  const modes = [];
  const other = [];
  for (const m of list) {
    if (usable(m) && modes.length < MAX_MODES) modes.push({ id: m.id, name: m.name.slice(0, NAME_CHARS), data: normalise(m.data), ...linkOf(m) });
    else other.push(m);
  }
  return { modes, readable: true, other };
}

/** A kept mode's link to the Armory (website#576): the item's id (`armory`), what it held when last
    saved or opened (`saved`, a signature), and its maker's name (`maker`), each only when kept. */
function linkOf(m) {
  const out = {};
  for (const k of ["armory", "saved", "maker"]) if (typeof m[k] === "string" && m[k]) out[k] = m[k];
  return out;
}

/** What a mode would hold in the Armory, to tell whether it changed since it was saved there. How
    it is shown (one step at a time, one page, tabs) isn't a change. */
export function signature(name, data) {
  const s = toSettings(data);
  delete s["wizard.experience"];
  return JSON.stringify([name, s]);
}

/** Why the Armory won't take `mode` (an editor mode's `foundation.mode/1`), in the editor's words,
    or "": the service's limits first (site-service docs/api.md, "Armory"), then its shape. */
export function armoryProblem(mode, limits = LIMITS) {
  const n = Object.keys(mode.settings || {}).length;
  if (n > 200) return `it changes ${n} things from a blank mode, and the Armory keeps at most 200.`;
  const max = limits.mode_bytes || LIMITS.mode_bytes;
  if (new TextEncoder().encode(JSON.stringify(mode)).length > max) return `it is larger than ${Math.round(max / 1024)} KB, the most a game mode may be.`;
  const p = modeProblem(mode, { limits });
  return p ? p.replace(/^./, (c) => c.toLowerCase()) : "";
}

/** A mode's link as one string, to tell whether it changed: its armory, saved and maker. */
const linkKey = (m) => { const l = linkOf(m || {}); return JSON.stringify([l.armory || "", l.saved || "", l.maker || ""]); };

/** A late Armory answer's link (website#661): writes mode `m`'s `fields` of its link (armory,
    saved, maker) into the mode kept in `storage` with its id, and nothing else: every other kept
    entry, and that mode's other parts, are written back as they were. Only while the kept link is as
    it was when the request was made (`asked`: those parts of it, a missing one as undefined): a
    link a newer editor wrote meanwhile stays. A mode not kept there, or a list that can't be read,
    writes nothing. False when nothing was written. */
export function keepLink(storage, m, { asked = {}, fields = ["armory", "saved", "maker"] } = {}) {
  let list;
  try { list = JSON.parse(storage.getItem(STORE_KEY)); } catch { return false; }
  if (!Array.isArray(list) || !m) return false;
  const kept = list.find((x) => x && typeof x === "object" && x.id === m.id);
  if (!kept) return false;
  const was = linkOf(kept);
  for (const k of Object.keys(asked)) if (was[k] !== (asked[k] || undefined)) return false;
  const link = linkOf(m);
  let changed = false;
  for (const k of fields) {
    if (link[k] !== undefined ? kept[k] !== link[k] : k in kept) { changed = true; if (link[k] !== undefined) kept[k] = link[k]; else delete kept[k]; }
  }
  if (!changed) return false;
  try { storage.setItem(STORE_KEY, JSON.stringify(list)); return true; } catch { return false; }
}

/** Keeps `modes` in `storage`, then `other` (the entries readModes couldn't use) as they were; false
    when the browser refuses (full, or private browsing). */
export function saveModes(storage, modes, other = []) {
  try { storage.setItem(STORE_KEY, JSON.stringify([...modes.slice(0, MAX_MODES), ...other])); return true; } catch { return false; }
}

/** A name as a mode keeps it, or "" for none. */
export const cleanName = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, NAME_CHARS);

/** The panels a mode walks through: Flags / ball only when the objective uses flags or a ball. */
const RULE_GAMES = ["ctf", "holdbase"];
export function steps(game) {
  return ["objective", "teams", "scoring", "time",
    ...(R.usesFlags(game) || R.usesBall(game) || RULE_GAMES.includes(game.objective) ? ["flags"] : []), "ships", "graphics", "review"];
}

/** Which keys each panel shows under "What this changes"; anything else lands under Objective. */
export const PANEL_KEYS = {
  teams: (k) => k.startsWith("Team:") || k.startsWith("LegalShip:") || k === "Misc:ShipChangeInterval" || k === "GameMode:Lives",
  scoring: (k) => k.startsWith("Kill:") || ["Misc:TeamKillPoints", "Flag:FlagReward", "Flag:SplitPoints", "GameMode:FlatFlagReward", "Periodic:RewardPoints", "Soccer:Reward", "King:RewardFactor", "GameMode:KingReward",
    "GameMode:WinScore", "GameMode:RoundReward", "GameMode:CaptureReward", "GameMode:HoldBaseReward"].includes(k),
  time: (k) => k === "Misc:TimedGame" || k === "GameMode:RoundTime" || k === "Misc:TimerWarnings",
  flags: (k) => ["GameMode:CtfReturnSec", "GameMode:CtfNeedOwnFlag", "GameMode:HoldBaseSec"].includes(k) || (k.startsWith("Flag:") && !["Flag:CarryFlags", "Flag:FlagMode", "Flag:FlagReward", "Flag:SplitPoints"].includes(k)) || (k.startsWith("Soccer:") && k !== "Soccer:Reward") || (k.startsWith("King:") && k !== "King:RewardFactor"),
};
/** The game settings panel `id` shows: [[key, value]]. */
export function panelSettings(id, game) {
  if (!game) return [];
  const values = intended({ ships: G.defaults(), game });
  return Object.keys(R.settings(game, new Proxy({}, { get: () => ({ type: "text" }) }))).map((k) => [k, values[k]])
    .filter(([k]) => (id === "objective" ? !Object.values(PANEL_KEYS).some((f) => f(k)) : PANEL_KEYS[id] && PANEL_KEYS[id](k)));
}

/** Why "Section:Key" is locked here, or "" when the owner may set it. */
export function lockOf(name, settings, all) {
  if (canSet(name, settings, all)) return "";
  const i = name.indexOf(":");
  return neverSent(name.slice(0, i), name.slice(i + 1)) || lockedReason(name.slice(0, i), name.slice(i + 1)) || NOT_OFFERED;
}

/** What the map checks read from an arena's map: its packed tile entries (lvl-view.js decodeLvl:
    x in bits 0-11, y in 12-23, the tile in 24-31) and its Game labels (map/labels.js fromRegions).
    { flags, goals, flagTiles: [[x, y]], labels }: flag tiles are 170, goal tiles 172. */
export function mapFacts(tiles, labels) {
  let flags = 0, goals = 0;
  const flagTiles = [];
  for (const v of tiles || []) {
    const t = v >>> 24;
    if (t === 170) { flags++; flagTiles.push([v & 0xfff, (v >>> 12) & 0xfff]); } else if (t === 172) goals++;
  }
  return { flags, goals, flagTiles, labels: Array.isArray(labels) ? labels : [] };
}

/** The map check for objective `game` on map facts `m` (mapFacts), as the Dare zone's editor gave
    it: { warn, text } or null (nothing to say). `arena` names the arena in the words. */
export function mapCheck(game, m, arena) {
  if (!m || !game) return null;
  const o = game.objective;
  const s = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  if (o === "turf") return m.flags ? { warn: false, text: `${arena}'s map has ${s(m.flags, "flag")}.` } : { warn: true, text: `Turf needs flags on the map, and ${arena}'s map has none.` };
  if (o === "powerball" && !m.goals) return { warn: true, text: `Powerball needs goals on the map, and ${arena}'s map has none.` };
  const parts = [];
  if (o === "powerball") {
    parts.push(`${arena}'s map has ${s(m.goals, "goal tile")}.`);
    const balls = m.labels.filter((l) => l.kind === "ballspawn").length;
    parts.push(balls ? `Balls start at the map's ${s(balls, "ball spawn label")}.` : "Balls start in the middle of the map; place Ball spawn labels in the map editor to choose.");
  }
  if (["carryall", "ownall", "rabbit"].includes(o)) {
    const f = m.labels.find((l) => l.kind === "flagspawn");
    parts.push(f ? `Flags appear at the map's Flag spawn area (${f.x}, ${f.y}, radius ${f.r}).` : "Flags appear near the middle of the map; place a Flag spawn area label in the map editor to choose.");
  }
  if (RULE_GAMES.includes(o)) {
    const check = R.labelCheck(game, m.labels, m.flagTiles);
    if (!check.ok) return { warn: true, text: `${check.lines.join(" ")} Add them in the map editor's Game labels.` };
    parts.push(...check.lines);
  }
  return parts.length ? { warn: false, text: parts.join(" ") } : null;
}

/* ------------------------------------------------------------ the editor */

/** A Dare-style element maker: el(tag, { class, text, …attributes }, ...children). Text only ever
    goes in as text. */
let doc = null; // the editor box's own document (showGameModeEditor sets it)
// Each editor shown counts one: only the newest keeps modes in this browser, so one closed and
// shown again (its Armory save answering late, say) doesn't write over what the new one keeps.
let shown = 0;
function el(tag, attrs, ...kids) {
  const n = (doc || document).createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = String(v);
    else if (k === "value") n.value = String(v);
    else n.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) n.append(typeof c === "string" ? c : c);
  return n;
}

/** Shows the editor in `box`. ctx: { arena, settings() (arena_content's owner settings), all
    (OwnerSettings all), ask(op, args) (the zone, as the arena's page asks it), timersHref,
    bundles() (back to the game modes list), storage (default localStorage), onApplied(written)
    (the { section, key, value } the zone set, also after a write that stopped partway),
    writesPerMinute (the zone's WritesPerMinute, zone_info's policy.writes_per_minute),
    armory ({ names(), list(), load(id), save(mode), replace(id, mode), share(id) }: the account's
    Armory, as zone-owner-features.js's armoryCtx; names() null without an account session),
    openArmory (an Armory item's id to open first, from an Armory link), openItem (that item, when
    the page has read it already) }. */
export function showGameModeEditor(box, ctx) {
  doc = box.ownerDocument || doc;
  const me = ++shown;
  const storage = ctx.storage || (typeof localStorage !== "undefined" ? localStorage : null);
  const read = readModes(storage);
  const st = { modes: read.modes, readable: read.readable, other: read.other,id: null, data: null, open: null, tab: "objective", step: 0, making: null, asking: null, saving: null, armory: null, preview: null, map: null, mapAsked: false };
  // each mode's link as this editor last read or wrote it (website#661): a stored link that differs
  // from it was written by a replaced editor's late answer, and adoptLinks takes it up
  const known = new Map(st.modes.map((m) => [m.id, linkKey(m)]));
  const settings = () => (typeof ctx.settings === "function" ? ctx.settings() : ctx.settings) || [];
  const all = ctx.all === true;
  const top = el("div", { class: "gm" });
  const msg = el("p", { class: "formmsg gm-msg", role: "status" });
  box.append(top, msg);

  const say = (text, kind = "ok") => { msg.textContent = text || ""; msg.dataset.kind = text ? kind : ""; };
  const current = () => st.modes.find((m) => m.id === st.id) || null;
  const ships = () => st.data.ships;
  const game = () => st.data.game || R.withDefaults(undefined);
  const specsNow = () => specsFrom(settings(), Object.keys(intended(st.data)));
  const computed = () => intended(st.data);
  function withoutTweak(name) {
    const t = { ...ships().tweaks }; delete t[name];
    return intended({ ships: { ...ships(), tweaks: t }, game: null })[name];
  }

  // ---- keeping the modes (this browser) ---------------------------------------------------------
  /** Keeps the modes in this browser. `learned`: a mode whose Armory answer this is, and `how`
      keepLink takes it; an editor a newer one replaced keeps only that mode's link (website#661),
      and the newer one takes it up (adoptLinks) before it writes. */
  function keep(learned = null, how = {}) {
    const m = current();
    if (m) m.data = st.data;
    if (me !== shown) { if (learned && st.readable) keepLink(storage, learned, how); return; } // a newer editor keeps them now
    adoptLinks(learned);
    if (!st.readable) { say("Not kept: the game modes this browser keeps couldn't be read, so they aren't written over. Your changes are still here until you leave.", "err"); return; }
    if (!saveModes(storage, st.modes, st.other)) { say("Not kept: this browser won't keep it (full, or private browsing). Your changes are still here until you leave.", "err"); return; }
    for (const x of st.modes) known.set(x.id, linkKey(x));
  }
  /** The links a replaced editor's late Armory answer kept (keepLink): a stored link that differs from
      the one this editor last read or wrote, for a mode whose link this editor hasn't changed since,
      is taken up (armory, saved and maker, as stored). Done before this editor reads a link (each redraw,
      so Share too; the delete box and its answer; an Armory open, before and after its read), writes
      the modes, or saves one to the Armory (after a redraw, or the last save's keep), so none of
      them uses or writes back its old link, or makes a second Armory item (website#669). `answered`:
      a mode this editor's own Armory answer just landed for, which stands even when its link's value
      didn't change (an unchanged re-save). */
  function adoptLinks(answered = null) {
    if (!st.readable || !storage) return;
    let list;
    try { list = JSON.parse(storage.getItem(STORE_KEY)); } catch { return; }
    if (!Array.isArray(list)) return;
    for (const x of list) {
      if (!x || typeof x !== "object") continue;
      const m = st.modes.find((y) => y.id === x.id);
      if (!m || m === answered) continue;
      if (linkKey(m) !== known.get(m.id)) continue; // changed here since: this editor's stands
      for (const k of ["armory", "saved", "maker"]) delete m[k];
      Object.assign(m, linkOf(x));
      known.set(m.id, linkKey(m)); // taken up: a later stored link is taken up too, not written over
    }
  }
  // an edit closes the apply preview (and stops its dry run): its plan is no longer the mode's. The
  // top's note says when it changed since saved to the Armory (an edit has changed st.data, which
  // the mode shares, before this runs).
  function changed() {
    st.preview = null; keep();
    const note = top.querySelector(".gm-where");
    if (note) note.textContent = whereKept();
    renderBody();
  }
  function whereKept() {
    const m = current();
    if (!m || !m.armory) return "Kept in this browser.";
    return m.saved === signature(m.name, m.id === st.id && st.data ? st.data : m.data) ? "Kept in this browser and your Armory." : "Kept in this browser. Changed since saved to your Armory.";
  }

  // ---- keeping the modes (the account's Armory, website#576) ------------------------------------
  // st.armory: { names, items } once the account is read; null without an account session, or
  // before. items: the Armory's editor modes, last changed first.
  const moved = () => { try { return !storage || storage.getItem(MOVED_KEY) !== null; } catch { return true; } };
  const markMoved = () => { try { storage.setItem(MOVED_KEY, "1"); } catch { /* offered again next time */ } };
  async function loadArmory() {
    const names = await ctx.armory.names();
    if (!Array.isArray(names) || !names.length) {
      if (ctx.openArmory) say("Sign in to open game modes from your Armory.", "err");
      return;
    }
    const r = typeof ctx.armory.list === "function" ? await ctx.armory.list() : null;
    const items = r && r.ok && r.data && Array.isArray(r.data.items) ? r.data.items.filter((x) => x && isEditorMode(x) && typeof x.id === "string") : [];
    st.armory = { names, items };
    if (ctx.openArmory) await openFromArmory(ctx.openArmory, ctx.openItem);
    else redraw();
  }
  // an Armory answer redraws the top, unless the pilot is answering a rename or delete there: that
  // box stays, and its answer redraws it
  const redraw = () => { if (!st.asking) render(); };
  // a redraw drops the button that was clicked: focus goes to its new one, unless the pilot moved on
  const refocus = (text) => {
    const a = doc.activeElement;
    if (a && a !== doc.body) return;
    const b = Array.from(top.querySelectorAll("button")).find((x) => x.textContent === text);
    if (b) b.focus();
  };
  const makerOf = (m) => (m.maker ? m.maker : st.armory.names[0]);
  // a copy kept from someone else's share: the service won't share it again (as the Armory page,
  // Share isn't offered)
  const mine = (m) => !m.maker || st.armory.names.some((n) => n.toLowerCase() === m.maker.toLowerCase());
  const linkedTo = (id) => st.modes.find((m) => m.armory === id) || null;

  /** Saves mode `m` to the Armory: a new item, or the one it is linked to. Returns whether it did. */
  async function saveArmory(m, { quiet = false } = {}) {
    if (!st.armory || !m) return false;
    // its links are taken up already: each caller redraws, or keeps the modes, just before
    // the link the request is made against: a late answer fills it in only while it is still so
    const asked = { armory: m.armory, saved: m.saved };
    if (m.id === st.id && st.data) m.data = st.data;
    const mode = toArmory(m.name, m.data, makerOf(m));
    const problem = armoryProblem(mode);
    if (problem) { say(`${m.name} isn't saved to your Armory: ${problem} It stays kept in this browser.`, "err"); return false; }
    // what is sent, taken now: an edit or rename made while the Armory answers isn't in it, and the
    // mode then reads as changed since saved
    const sent = signature(m.name, m.data);
    if (!quiet) say(`Saving ${mode.name} to your Armory…`, "info");
    let r = m.armory ? await ctx.armory.replace(m.armory, mode) : await ctx.armory.save(mode);
    // deleted from the Armory meanwhile: keep it there anew, under your own name, and say so. The
    // link and the maker go only once that save is made: a refused one leaves the mode as it was.
    let anew = "";
    if (m.armory && r && r.status === 404) {
      const was = makerOf(m);
      r = await ctx.armory.save({ ...mode, made_by: st.armory.names[0] });
      if (r && r.ok && r.data && typeof r.data.id === "string") {
        delete m.maker;
        anew = `${mode.name} was no longer in your Armory, so it is kept there again as a new game mode${was !== st.armory.names[0] ? `, made by ${st.armory.names[0]} now, not ${was}` : ""}.`;
      }
    }
    if (!r || !r.ok || !r.data || typeof r.data.id !== "string") { say(`${mode.name} isn't saved to your Armory. ${armoryMessage(r || {})}`, "err"); return false; }
    m.armory = r.data.id;
    m.saved = sent;
    st.armory.items = [r.data, ...st.armory.items.filter((x) => x.id !== r.data.id)];
    keep(m, { asked });
    if (anew) say(anew, "info");
    else if (!quiet) say(`Saved ${mode.name} to your Armory.`, "ok");
    return true;
  }

  async function share() {
    const m = current();
    if (!m || !m.armory || !mine(m) || st.saving) return;
    st.saving = "share"; render();
    try {
      if (m.saved !== signature(m.name, m.data) && !(await saveArmory(m))) return;
      say(`Sharing ${m.name} in the Foundry…`, "info");
      const r = await ctx.armory.share(m.armory);
      if (!r || !r.ok) { say(`${m.name} isn't shared. ${armoryMessage(r || {})}`, "err"); return; }
      say(`Shared ${m.name} in the Foundry. After a change, save and share it again to show the change there.`, "ok");
    } finally { st.saving = null; redraw(); refocus("Share to the Foundry"); }
  }

  async function saveOpen() {
    if (st.saving) return;
    st.saving = "save"; render();
    try { await saveArmory(current()); } finally { st.saving = null; redraw(); refocus("Save to my Armory"); }
  }

  /** The browser's modes that aren't in the Armory, offered for moving there once. */
  async function moveAll() {
    if (st.saving) return;
    const list = st.modes.filter((m) => !m.armory);
    st.saving = "move"; markMoved(); render();
    let done = 0, gone = 0;
    try {
      for (const m of list) {
        // deleted from this browser while the others were saved: not moved
        if (!st.modes.includes(m)) { gone++; continue; }
        say(`Saving ${m.name} to your Armory (${done + 1} of ${list.length - gone})…`, "info");
        if (!(await saveArmory(m, { quiet: true }))) break;
        done++;
      }
    } finally { st.saving = null; redraw(); refocus("Save to my Armory"); }
    const all = list.length - gone;
    if (!all) say("");
    else if (done === all) say(done === 1 ? "Saved your game mode to your Armory. This browser keeps it too, as you work on it."
      : `Saved all ${done} game modes to your Armory. This browser keeps them too, as you work on them.`, "ok");
    else if (done) say(`Saved ${done} of ${all} game modes to your Armory; ${msg.textContent} Save the others one by one.`, "err");
  }

  /** Opens Armory item `id` here, as the Armory has it now (`item`: the item already read, from an
      Armory link). The browser's copy linked to it takes the Armory's answers, unless it has
      changes of its own not saved there yet; without a copy, a new one is kept. It answers after
      the Armory does, so it redraws as the other Armory answers do: not over a rename or delete
      box being answered (website#661), which redraws when it is. */
  async function openFromArmory(id, item) {
    adoptLinks();
    const full = () => !linkedTo(id) && st.modes.length >= MAX_MODES;
    if (full()) { redraw(); say(`This browser keeps ${MAX_MODES} game modes; delete one to open another from your Armory.`, "err"); return; }
    let data = item;
    if (!data || !data.mode) {
      say("Reading the game mode from your Armory…", "info");
      const r = await ctx.armory.load(id);
      adoptLinks();
      const had = linkedTo(id);
      if (!r || !r.ok) { if (had) { open(had.id); redraw(); } else redraw(); say(armoryMessage(r || {}), "err"); return; }
      data = r.data;
      // the browser's modes, as they are now: the same item picked twice while it was read is
      // linked once, the second time to the copy the first made
      if (full()) { redraw(); say(`This browser keeps ${MAX_MODES} game modes; delete one to open another from your Armory.`, "err"); return; }
    }
    const have = linkedTo(id);
    const mode = data && data.mode && typeof data.mode === "object" ? data.mode : null;
    if (!mode) { redraw(); say(armoryMessage({}), "err"); return; }
    if (!isEditorMode(mode)) { redraw(); say(`${String(mode.name || "That mode")} is set up in the game mode wizard, not the editor.`, "err"); return; }
    const name = cleanName(mode.name) || "Game mode";
    const answers = normalise(fromSettings(mode.settings));
    const maker = typeof mode.made_by === "string" && mode.made_by ? mode.made_by : "";
    if (have) {
      if (have.saved !== signature(have.name, have.data)) {
        open(have.id); redraw();
        say(`${have.name} has changes in this browser not saved to your Armory yet: Save to my Armory keeps them there.`, "info");
        return;
      }
      Object.assign(have, { name, data: answers, saved: signature(name, answers) });
      if (maker) have.maker = maker;
      // a replaced editor keeps only who made it, while the copy is still linked to this item: not
      // `saved`, which would say the copy (not updated there) holds what the Armory holds
      open(have.id); keep(have, { asked: { armory: id }, fields: ["maker"] }); redraw();
      say(`Opened ${name} from your Armory.`, "ok");
      return;
    }
    const m = { id: newId(), name, data: answers, armory: id };
    if (maker) m.maker = maker;
    m.saved = signature(m.name, m.data);
    st.modes = [m, ...st.modes];
    open(m.id); keep(); redraw();
    say(`Opened ${m.name} from your Armory.`, "ok");
  }
  function open(id) {
    const m = st.modes.find((x) => x.id === id);
    st.id = m ? m.id : null; st.data = m ? normalise(m.data) : null;
    st.open = null; st.step = 0; st.tab = "objective"; st.preview = null;
  }

  function newId() { return `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; }

  // ---- the top: the modes, and what to do with the one open --------------------------------------
  function render() {
    st.asking = null;
    adoptLinks();
    const pick = el("select", { "aria-label": "Game mode", class: "gm-pick" });
    for (const m of st.modes) pick.append(el("option", { value: m.id, text: m.name }));
    pick.append(el("option", { value: "new", text: "+ New game mode" }));
    pick.value = st.id || "new";
    pick.addEventListener("change", () => {
      if (pick.value === "new") { pick.value = st.id || "new"; make(); return; }
      if (pick.value.startsWith("armory:")) {
        const id = pick.value.slice("armory:".length);
        pick.value = st.id || "new";
        void openFromArmory(id);
        return;
      }
      open(pick.value); render();
    });
    const btn = (text, fn, cls = "btn btn-secondary btn-sm") => { const b = el("button", { type: "button", class: cls, text }); b.addEventListener("click", fn); return b; };
    const back = ctx.bundles ? btn("Back to the game modes list", () => ctx.bundles(), "btn btn-text btn-sm") : null;
    // the Armory's editor modes this browser has no copy of, to open from there
    const elsewhere = st.armory ? st.armory.items.filter((x) => !linkedTo(x.id)) : [];
    if (elsewhere.length) {
      const og = el("optgroup", { label: "In your Armory" });
      for (const x of elsewhere) og.append(el("option", { value: `armory:${x.id}`, text: x.name }));
      pick.insertBefore(og, pick.lastChild);
      pick.value = st.id || "new";
    }
    const m = current();
    const saved = whereKept();
    const busy = (b) => { if (b && st.saving) b.disabled = true; return b; };
    const head = el("div", { class: "gm-top" }, pick,
      st.id ? btn("Rename", rename) : null, st.id ? btn("Duplicate", duplicate) : null, st.id ? btn("Delete", remove) : null,
      st.id && st.armory ? busy(btn("Save to my Armory", saveOpen)) : null,
      m && m.armory && st.armory && mine(m) ? busy(btn("Share to the Foundry", share)) : null,
      el("span", { class: "hint gm-where", text: saved }), back);
    // the browser's modes, offered for moving to the Armory once
    const unsaved = st.armory && st.readable && !moved() ? st.modes.filter((x) => !x.armory).length : 0;
    const offer = unsaved ? el("div", { class: "gm-ask gm-move" },
      el("b", { text: `Save ${unsaved === 1 ? "the game mode" : `the ${unsaved} game modes`} this browser keeps to your Armory, so ${unsaved === 1 ? "it's" : "they're"} on your account?` }),
      busy(btn("Save to my Armory", moveAll, "btn btn-primary btn-sm")),
      btn("Not now", () => { markMoved(); render(); }, "btn btn-text btn-sm")) : null;
    const lead = offer ? [head, offer] : [head];
    if (st.making) { top.replaceChildren(...lead, makePanel()); return; }
    if (!st.id) {
      top.replaceChildren(...lead, el("div", { class: "gm-empty" },
        el("p", { text: "A game mode is a set of rules you keep and apply to any of your arenas: what pilots try to do, the teams, scoring, time and ships. First time? The editor walks you through it." }),
        btn("Make a game mode", make, "btn btn-primary")));
      return;
    }
    const body = el("div", { class: "gm-body" });
    top.replaceChildren(...lead, body);
    st.body = body;
    renderBody();
  }

  // ---- a new mode: start from, first time?, a name (Dare asked these in dialogs) -----------------
  function make() {
    if (st.modes.length >= MAX_MODES) { say(`You have ${MAX_MODES} game modes; delete one to add another.`, "err"); return; }
    st.making = { start: null, experience: null };
    say("");
    render();
  }
  function makePanel() {
    const m = st.making;
    const box = el("div", { class: "gm-make" });
    const cancel = el("button", { type: "button", class: "btn btn-text btn-sm", text: "Cancel" });
    cancel.addEventListener("click", () => { st.making = null; render(); });
    if (!m.start) {
      const card = (id, name, blurb, needs) => {
        const c = el("button", { type: "button", class: "gm-card" }, el("b", { text: name }), el("span", { class: "hint", text: blurb }),
          needs ? el("span", { class: "gm-needs hint", text: "Map needs: " + needs }) : null);
        c.addEventListener("click", () => { m.start = id; render(); });
        return c;
      };
      box.append(el("h5", { class: "h3", text: "Start from" }),
        el("p", { class: "hint", text: "A starting point fills in the rules and ships. You can change every one of them afterwards." }),
        el("div", { class: "gm-cards" }, ...T.list().map((t) => card(t.id, t.name, t.blurb, t.needs)),
          card("blank", "Blank", "Start from nothing and choose everything yourself.", "")), cancel);
      return box;
    }
    if (!m.experience) {
      box.append(el("h5", { class: "h3", text: "Is this your first time making a game mode?" }));
      const opts = el("div", { class: "gm-how" });
      for (const x of EXPERIENCES) {
        const b = el("button", { type: "button", class: "btn btn-secondary", text: x.label });
        b.addEventListener("click", () => { m.experience = x.id; render(); });
        opts.append(b);
      }
      box.append(opts, cancel);
      return box;
    }
    const tpl = m.start === "blank" ? null : T.find(m.start);
    const name = el("input", { type: "text", maxlength: String(NAME_CHARS), "aria-label": "Name your game mode", class: "gm-name" });
    name.value = tpl ? tpl.name : "My game mode";
    const go = el("button", { type: "button", class: "btn btn-primary", text: "Make it" });
    go.addEventListener("click", () => {
      const n = cleanName(name.value);
      if (!n) { say("Give the game mode a name.", "err"); return; }
      const mode = { id: newId(), name: n, data: newData(m.start, m.experience) };
      st.modes = [mode, ...st.modes];
      st.making = null;
      open(mode.id);
      say(`Made ${n}.`, "ok");
      keep();
      render();
    });
    box.append(el("h5", { class: "h3", text: "Name your game mode." }), name, el("div", { class: "gm-nav" }, cancel, go));
    return box;
  }

  function rename() {
    const m = current();
    if (!m) return;
    const name = el("input", { type: "text", maxlength: String(NAME_CHARS), "aria-label": "New name for this game mode", class: "gm-name" });
    name.value = m.name;
    const ok = el("button", { type: "button", class: "btn btn-primary btn-sm", text: "Rename" });
    const cancel = el("button", { type: "button", class: "btn btn-text btn-sm", text: "Cancel" });
    ok.addEventListener("click", () => {
      const n = cleanName(name.value);
      if (!n) { say("Give the game mode a name.", "err"); return; }
      m.name = n; say(`Renamed to ${n}.`, "ok"); keep(); render();
    });
    cancel.addEventListener("click", render);
    top.replaceChildren(el("div", { class: "gm-ask" }, el("b", { text: "New name for this game mode." }), name, ok, cancel));
    st.asking = "rename";
  }

  function duplicate() {
    const m = current();
    if (!m) return;
    if (st.modes.length >= MAX_MODES) { say(`You have ${MAX_MODES} game modes; delete one to add another.`, "err"); return; }
    const copy = { id: newId(), name: cleanName(`${m.name} (copy)`), data: JSON.parse(JSON.stringify(st.data)) };
    st.modes = [copy, ...st.modes];
    open(copy.id); say(`Made ${copy.name}.`, "ok"); keep(); render();
  }

  function remove() {
    adoptLinks();
    const m = current();
    if (!m) return;
    const yes = el("button", { type: "button", class: "btn btn-danger btn-sm", text: "Delete" });
    const no = el("button", { type: "button", class: "btn btn-text btn-sm", text: "Cancel" });
    yes.addEventListener("click", () => {
      adoptLinks();
      st.modes = st.modes.filter((x) => x.id !== m.id);
      st.id = null; st.data = null;
      say(m.armory ? `Deleted ${m.name} from this browser; it is still in your Armory.` : `Deleted ${m.name}.`, "ok");
      keep(); // after: a browser that won't keep it says so
      if (st.modes[0]) open(st.modes[0].id);
      render();
    });
    no.addEventListener("click", render);
    const ask = m.armory ? `Delete ${m.name} from this browser? It stays in your Armory, to open again.` : `Delete the game mode ${m.name}? This can't be undone.`;
    top.replaceChildren(el("div", { class: "gm-ask" }, el("b", { text: ask }), yes, no));
    st.asking = "delete";
  }

  // ---- views: first time (one step at a time), some (one page), expert (tabs) --------------------
  const STEP_LABELS = Object.fromEntries(PANELS);

  function renderBody() {
    const host = st.body;
    if (!host || !st.data) return;
    const exp = st.data.wizard.experience;
    const link = (text, to) => {
      const b = el("button", { type: "button", class: "btn btn-text btn-sm", text });
      b.addEventListener("click", () => { st.data.wizard.experience = to; st.step = 0; changed(); });
      return b;
    };
    const from = T.find(st.data.wizard.template);
    const head = el("div", { class: "gm-summary" }, el("p", { text: st.data.game ? (from ? `Started from ${from.name}. ` : "") + R.summary(st.data.game, ships())
      : "Ships only so far: applying changes ship and prize settings. Choose an objective, teams, scoring or time to add the game." }),
      el("div", { class: "gm-views" }, exp !== "first" ? link("Walk me through it", "first") : null,
        exp !== "some" ? link("Show everything on one page", "some") : null, exp !== "expert" ? link("Show as tabs", "expert") : null));
    const list = steps(game());
    let body;
    if (exp === "first") {
      st.step = Math.max(0, Math.min(st.step, list.length - 1));
      const bar = el("div", { class: "gm-steps" }, ...list.map((id, i) => {
        const b = el("button", { type: "button", class: i === st.step ? "on" : i < st.step ? "done" : "", text: `${i + 1} ${STEP_LABELS[id]}` });
        if (i === st.step) b.setAttribute("aria-current", "step");
        b.addEventListener("click", () => { st.step = i; renderBody(); });
        return b;
      }));
      const back = el("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Back" });
      back.disabled = st.step === 0;
      back.addEventListener("click", () => { st.step--; renderBody(); });
      const last = st.step === list.length - 1;
      const next = el("button", { type: "button", class: "btn btn-primary", text: last ? `Apply to ${ctx.arena}…` : `Next: ${STEP_LABELS[list[st.step + 1]]}` });
      next.addEventListener("click", () => { if (last) preview(); else { st.step++; renderBody(); } });
      body = el("div", null, bar, panel(list[st.step]), el("div", { class: "gm-nav" }, back, next));
    } else if (exp === "some") {
      body = el("div", null, ...[...list.filter((id) => id !== "review"), "timers"].map((id) => el("section", { class: "gm-section" }, el("h5", { class: "h3", text: STEP_LABELS[id] }), panel(id))));
    } else {
      if (!list.includes(st.tab) && st.tab !== "timers") st.tab = "objective";
      const tabs = el("div", { class: "gm-tabs", role: "tablist" });
      for (const [id, label] of PANELS) {
        if (id === "flags" && !list.includes(id)) continue;
        const t = el("button", { type: "button", role: "tab", class: id === st.tab ? "on" : "", "aria-selected": String(id === st.tab), text: label });
        t.addEventListener("click", () => { st.tab = id; renderBody(); });
        tabs.append(t);
      }
      body = el("div", null, tabs, panel(st.tab));
    }
    const onReview = exp === "first" && list[st.step] === "review";
    host.replaceChildren(...[head, body, onReview ? null : footer(), st.preview].filter(Boolean));
  }

  function footer() {
    const out = computed();
    const plan = applyPlan(st.data, settings(), all);
    const locked = new Set(plan.locked.map((x) => x.id));
    const list = el("details", { class: "gm-list" }, el("summary", { text: "Show" }),
      el("ul", null, ...Object.entries(out).map(([k, v]) => el("li", { class: locked.has(k) ? "gm-locked" : "",
        text: `${k} = ${v}${locked.has(k) ? " (locked)" : ""}` }))));
    const b = el("button", { type: "button", class: "btn btn-primary", text: `Apply to ${ctx.arena}…` });
    b.addEventListener("click", preview);
    return el("div", { class: "gm-foot" }, el("span", null, "This game mode sets ", el("b", { text: String(Object.keys(out).length) }),
      " settings", plan.locked.length ? `, ${plan.locked.length} of them locked here ` : " "), list, b);
  }

  // ---- panels -------------------------------------------------------------------------------------
  function changes(id) {
    if (!st.data.game) return null;
    const mine = panelSettings(id, st.data.game);
    if (!mine.length) return null;
    const s = settings();
    const locks = mine.map(([k]) => lockOf(k, s, all));
    const n = locks.filter(Boolean).length;
    return el("details", { class: "gm-changes" }, el("summary", { text: `What this changes (${mine.length} setting${mine.length === 1 ? "" : "s"}${n ? `, ${n} locked` : ""})` }),
      el("ul", null, ...mine.map(([k, v], i) => el("li", { class: locks[i] ? "gm-locked" : "", text: `${k} = ${v}${locks[i] ? ` (locked: ${locks[i]})` : ""}` }))));
  }

  /** A note over a panel whose every setting is locked: what it sets stays as the arena has it. */
  function allLocked(id) {
    if (!st.data.game) return null;
    const mine = panelSettings(id, st.data.game);
    if (!mine.length || mine.some(([k]) => !lockOf(k, settings(), all))) return null;
    return el("p", { class: "gm-lock hint", text: `Locked: ${ctx.arena}'s zone doesn't let arena owners set what this panel sets, so applying leaves it as the arena has it. You can still choose it here; it is kept with the mode.` });
  }

  function panel(id) {
    const box = el("div", { class: "gm-panel" });
    if (id === "ships") { box.append(shipsPanel()); return box; }
    if (id === "timers") { timersPanel(box); return box; }
    if (id === "graphics") { graphicsPanel(box); return box; }
    const parts = { objective: objectivePanel, teams: teamsPanel, scoring: scoringPanel, time: timePanel, flags: flagsPanel, review: reviewPanel }[id]?.() || [];
    box.append(...[id === "review" ? null : allLocked(id), ...parts].filter(Boolean), ...(id === "review" ? [] : [changes(id)].filter(Boolean)));
    return box;
  }

  const setG = (fn) => { if (!st.data.game) st.data.game = R.withDefaults(undefined); fn(st.data.game); changed(); };
  function row(label, hint, ...controls) {
    return el("div", { class: "gm-row2" }, el("div", { class: "gm-lab" }, el("b", { text: label }), hint ? el("span", { class: "hint", text: hint }) : null),
      el("div", { class: "gm-val" }, ...controls.filter(Boolean)));
  }
  function choice(values, current, onPick, label) {
    const box = el("div", { class: "gm-seg", role: "radiogroup", "aria-label": label || "" });
    for (const [v, text] of values) {
      const b = el("button", { type: "button", role: "radio", "aria-checked": String(v === current), class: v === current ? "on" : "", text });
      b.addEventListener("click", () => onPick(v));
      box.append(b);
    }
    return box;
  }
  const yesNo = (value, onSet, label) => choice([[true, "Yes"], [false, "No"]], !!value, onSet, label);
  function numBox(value, min, max, onSet, label, suffix) {
    const n = el("input", { type: "number", min: String(min), max: String(max), step: "1", "aria-label": label, class: "gm-num" });
    n.value = String(value);
    n.addEventListener("change", () => { const v = Math.max(min, Math.min(max, Math.round(+n.value) || 0)); n.value = String(v); onSet(v); });
    return suffix ? el("span", { class: "gm-numwrap" }, n, el("span", { class: "hint", text: " " + suffix })) : n;
  }

  function objectivePanel() {
    const g = game();
    const cards = el("div", { class: "gm-cards" });
    for (const o of R.OBJECTIVES) {
      const bundle = BUNDLE_OBJECTIVES[o.id];
      const c = el("button", { type: "button", class: "gm-card" + (o.id === g.objective ? " on" : "") + (o.soon || bundle ? " soon" : ""), "aria-pressed": String(o.id === g.objective) },
        o.soon ? el("span", { class: "gm-badge", text: "COMING WITH RULES" }) : bundle ? el("span", { class: "gm-badge", text: "A BUNDLE HERE" }) : null,
        el("b", { text: o.name }), el("span", { class: "hint", text: bundle || o.blurb }));
      if (o.soon || bundle) c.disabled = true;
      else c.addEventListener("click", () => setG((x) => { x.objective = o.id; }));
      cards.append(c);
    }
    return [el("p", { class: "gm-q", text: "What do pilots try to do?" }), cards, mapNote()];
  }

  // ---- the map check: what the objective needs on the arena's map ------------------------------
  /** Reads the arena's map once (ctx.map(): { tiles, labels } or null); no note while unread. */
  function loadMap() {
    if (st.mapAsked || typeof ctx.map !== "function") return;
    st.mapAsked = true;
    Promise.resolve().then(() => ctx.map()).then((m) => {
      if (!m) return;
      st.map = mapFacts(m.tiles, m.labels);
      if (st.data) renderBody();
    }, () => { /* no map check */ });
  }
  function mapNote() {
    loadMap();
    const c = mapCheck(game(), st.map, ctx.arena);
    if (!c) return null;
    const note = el("div", { class: c.warn ? "gm-map gm-warn" : "gm-map hint" }, el("span", { text: `${c.text} ` }));
    if (ctx.mapHref) note.append(el("a", { class: "link", href: ctx.mapHref, text: c.warn ? "Fix the map" : "Open the map editor" }));
    return note;
  }

  function teamsPanel() {
    const t = game().teams;
    const shipsRow = el("div", { class: "gm-shiptoggles" });
    G.SHIPS.forEach((name, i) => {
      const on = ((t.ships >> i) & 1) === 1;
      const b = el("button", { type: "button", class: on ? "on" : "", "aria-pressed": String(on), text: name });
      b.addEventListener("click", () => setG((g) => { const m = g.teams.ships ^ (1 << i); g.teams.ships = m === 0 ? g.teams.ships : m; }));
      shipsRow.append(b);
    });
    return [
      el("p", { class: "gm-q", text: "Who plays against whom?" }),
      row("Teams", "How many teams the zone forms as pilots arrive.", choice([[0, "Free-for-all"], [2, "2"], [3, "3"], [4, "4"]], +t.count, (v) => setG((g) => { g.teams.count = v; }), "Teams")),
      +t.count ? row("Pilots per team", "The most on one team.", numBox(t.perTeam, 1, 100, (v) => setG((g) => { g.teams.perTeam = v; }), "Pilots per team")) : null,
      +t.count ? row("Keep teams even", "New pilots join the smaller team.", yesNo(t.even, (v) => setG((g) => { g.teams.even = v; }), "Keep teams even")) : null,
      row("Private teams", "Pilots may make their own team with ?team.", yesNo(t.private, (v) => setG((g) => { g.teams.private = v; }), "Private teams")),
      row("Ships allowed", "Tap a ship to turn it off. At least one stays on.", shipsRow),
      row("Ship change wait", "Seconds between ship changes; 0 for none.", numBox(t.shipChangeSec, 0, 600, (v) => setG((g) => { g.teams.shipChangeSec = v; }), "Ship change wait", "seconds")),
      row("Lives", "Lives per pilot each round. Out of lives, a pilot watches until the next round; the last team flying wins.",
        choice([[false, "Off"], [true, "On"]], game().objective === "lives" || +t.lives > 0, (v) => setG((g) => {
          if (v) g.teams.lives = +g.teams.lives > 0 ? g.teams.lives : 10;
          else { g.teams.lives = 0; if (g.objective === "lives") g.objective = "fight"; }
        }), "Lives"),
        game().objective === "lives" || +t.lives > 0 ? numBox(+t.lives > 0 ? t.lives : 10, 1, 999, (v) => setG((g) => { g.teams.lives = v; }), "Lives each", "lives") : null),
    ];
  }

  function scoringPanel() {
    const g = game(), s = g.scoring, o = g.objective;
    // Each reward: the number as written, or scaled like the server, (pilots)^2 * number / 1000.
    const SCALE = [["flat", "As written"], ["players", "Grows with pilots"]];
    const scale = (key, label) => choice(SCALE, s[key] === "players" ? "players" : "flat", (v) => setG((x) => { x.scoring[key] = v; }), label);
    return [
      el("p", { class: "gm-q", text: "How do pilots score?" }),
      row("Points for a kill", "The killed pilot's bounty, or the same number every time.",
        choice([["bounty", "Their bounty"], ["fixed", "Fixed"]], s.kill, (v) => setG((x) => { x.scoring.kill = v; }), "Points for a kill"),
        s.kill === "fixed" ? numBox(s.fixedKill, 0, 100000, (v) => setG((x) => { x.scoring.fixedKill = v; }), "Fixed kill points", "points") : null),
      row("Team kills score", "Points for killing a teammate.", yesNo(s.teamKills, (v) => setG((x) => { x.scoring.teamKills = v; }), "Team kills score")),
      ["carryall", "ownall", "rabbit"].includes(o) ? row("Win reward", "Points for winning the flag game, as written or growing with the number of pilots.", numBox(s.winReward, 0, 1000000, (v) => setG((x) => { x.scoring.winReward = v; }), "Win reward", "points"), scale("winScale", "How the win reward pays")) : null,
      ["carryall", "ownall", "rabbit"].includes(o) ? row("Split the reward", "Share it across the team instead of each getting it all.", yesNo(s.split, (v) => setG((x) => { x.scoring.split = v; }), "Split the reward")) : null,
      o === "turf" ? row("Points per flag", "For each flag a team holds, each time.", numBox(s.turfPoints, 0, 100000, (v) => setG((x) => { x.scoring.turfPoints = v; }), "Points per flag", "points")) : null,
      o === "turf" ? row("Every", "How often turf points are handed out.", numBox(s.turfEverySec, 10, 3600, (v) => setG((x) => { x.scoring.turfEverySec = v; }), "Turf interval", "seconds")) : null,
      o === "powerball" ? row("Goal reward", "Points for scoring a goal, as written or growing with the number of pilots.", numBox(s.goalReward, 0, 1000000, (v) => setG((x) => { x.scoring.goalReward = v; }), "Goal reward", "points"), scale("goalScale", "How the goal reward pays")) : null,
      o === "king" ? row("Winner's reward", "Points for the last crowned pilot, as written or growing with the number of pilots.", numBox(s.kingReward, 0, 100000, (v) => setG((x) => { x.scoring.kingReward = v; }), "King reward", "points"), scale("kingScale", "How the King reward pays")) : null,
      o === "ctf" ? row("Capture reward", "Points to each pilot on the team that captures.", numBox(g.ctf.captureReward, 0, 1000000, (v) => setG((x) => { x.ctf.captureReward = v; }), "Capture reward", "points")) : null,
      o === "holdbase" ? row("Hold reward", "Points to each pilot on the team that holds a base.", numBox(g.hold.reward, 0, 1000000, (v) => setG((x) => { x.hold.reward = v; }), "Hold reward", "points")) : null,
      row("First to", o === "ctf" ? "The first team to this many captures wins the round." : o === "holdbase" ? "The first team to hold bases this many times wins the round." : "The first team to this many kills wins the round.",
        choice([[false, "Off"], [true, "On"]], +s.winScore > 0, (v) => setG((x) => { x.scoring.winScore = v ? (o === "ctf" ? 3 : o === "holdbase" || o === "powerball" ? 5 : 25) : 0; }), "First to"),
        +s.winScore > 0 ? numBox(s.winScore, 1, 1000, (v) => setG((x) => { x.scoring.winScore = v; }), "First to", o === "ctf" ? "captures" : o === "holdbase" ? "holds" : o === "powerball" ? "goals" : "kills") : null),
      row("Round reward", "Points to each pilot on the team that wins a round (first to, last team flying, or ahead when time runs out).",
        numBox(s.roundReward, 0, 1000000, (v) => setG((x) => { x.scoring.roundReward = v; }), "Round reward", "points")),
    ];
  }

  function timePanel() {
    const t = game().time;
    const warn = el("input", { type: "text", "aria-label": "Warnings", class: "gm-text", maxlength: "40" });
    warn.value = t.warnings.join(", ");
    warn.addEventListener("change", () => setG((g) => {
      g.time.warnings = warn.value.split(/[\s,]+/).map((x) => Math.round(+x)).filter((x) => x > 0 && x < 100000).slice(0, 8);
    }));
    return [
      el("p", { class: "gm-q", text: "How long is a round?" }),
      row("Time limit", "0 for no limit. Pilots see the time left with ?time.", numBox(t.minutes, 0, 600, (v) => setG((g) => { g.time.minutes = v; }), "Time limit", "minutes")),
      +t.minutes ? row("Warnings", "Seconds before the end, separated by commas.", warn) : null,
      +t.minutes ? el("p", { class: "hint", text: ["carryall", "ownall", "rabbit"].includes(game().objective)
        ? "When time runs out, the team with the most flags wins the flag reward (a tie is a draw), and the next round starts. A flag win starts the next round too."
        : RULE_GAMES.includes(game().objective) || +game().scoring.winScore > 0
          ? "When time runs out, the team ahead wins the round (a tie is a draw), and the next round starts. Reaching the target score ends the round early."
          : "When time runs out, the next round starts." }) : null,
    ];
  }

  function flagsPanel() {
    const g = game(), f = g.flags, b = g.ball, o = g.objective;
    const out = [];
    if (R.usesFlags(g)) {
      out.push(el("p", { class: "gm-q", text: o === "turf" ? "Turf flags" : "The flags" }));
      if (o === "turf") out.push(el("p", { class: "hint", text: "Turf flags are the flag tiles on your map: place them in the map editor." }));
      if (o === "carryall" || o === "ownall") out.push(row("How many flags", "They appear near the middle of the map.", numBox(f.count, 1, 256, (v) => setG((x) => { x.flags.count = v; }), "How many flags")));
      if (o !== "turf") {
        out.push(row(o === "rabbit" ? "Hold to win" : "Hold all to win", "How long the winning team must keep them.", numBox(f.holdSec, 1, 3600, (v) => setG((x) => { x.flags.holdSec = v; }), "Hold time", "seconds")));
        out.push(row("Dropped flags go", "Where a flag lands when its carrier drops it.", choice([[false, "Near the carrier"], [true, "Back to the middle"]], !!f.dropCenter, (v) => setG((x) => { x.flags.dropCenter = v; }), "Dropped flags go")));
        out.push(row("Carrier drops it after", "Seconds; 0 to keep it until killed.", numBox(f.dropAfterSec, 0, 3600, (v) => setG((x) => { x.flags.dropAfterSec = v; }), "Auto drop", "seconds")));
        out.push(row("Carrier shows on radar", "Everyone sees the carrier as a red dot.", yesNo(f.carrierOnRadar, (v) => setG((x) => { x.flags.carrierOnRadar = v; }), "Carrier on radar")));
        out.push(row("Carrier speed change", "Negative slows the carrier down.", numBox(f.carrierSpeed, -5000, 5000, (v) => setG((x) => { x.flags.carrierSpeed = v; }), "Carrier speed")));
      }
    }
    if (o === "ctf") {
      const c = g.ctf;
      out.push(el("p", { class: "gm-q", text: "Capture the flag" }));
      out.push(el("p", { class: "hint", text: "Each team's flag sits on its flag spot. Carry the enemy's flag into your own base to capture it. Place a base and a flag spot for each team in the map editor (Game labels)." }));
      out.push(row("Own flag must be home", "A capture only counts while your own flag is on its spot.", yesNo(c.needOwnFlag, (v) => setG((x) => { x.ctf.needOwnFlag = v; }), "Own flag must be home")));
      out.push(row("Dropped flags go home after", "Seconds; 0 to wait for a teammate to touch it.", numBox(c.returnSec, 0, 600, (v) => setG((x) => { x.ctf.returnSec = v; }), "Return time", "seconds")));
      out.push(row("Carrier shows on radar", "Everyone sees the carrier as a red dot.", yesNo(g.flags.carrierOnRadar, (v) => setG((x) => { x.flags.carrierOnRadar = v; }), "Carrier on radar")));
      out.push(row("Carrier speed change", "Negative slows the carrier down.", numBox(g.flags.carrierSpeed, -5000, 5000, (v) => setG((x) => { x.flags.carrierSpeed = v; }), "Carrier speed")));
    }
    if (o === "holdbase") {
      out.push(el("p", { class: "gm-q", text: "Hold the base" }));
      out.push(el("p", { class: "hint", text: "A team with pilots in a base and no one else in it starts a countdown. Hold it to the end to score; anyone else coming in stops it. Bases are the Base labels in the map editor." }));
      out.push(row("Hold for", "Seconds a team must be alone in a base.", numBox(g.hold.seconds, 5, 3600, (v) => setG((x) => { x.hold.seconds = v; }), "Hold for", "seconds")));
    }
    if (R.usesBall(g)) {
      out.push(el("p", { class: "gm-q", text: "The ball" }));
      out.push(row("How many balls", "", numBox(b.count, 1, 8, (v) => setG((x) => { x.ball.count = v; }), "How many balls")));
      const layouts = el("div", { class: "gm-seg" });
      for (const l of R.GOAL_LAYOUTS) {
        const c = el("button", { type: "button", class: l.id === b.layout ? "on" : "", "aria-pressed": String(l.id === b.layout), text: l.name });
        c.addEventListener("click", () => setG((x) => { x.ball.layout = l.id; }));
        layouts.append(c);
      }
      const layoutLock = lockOf("Soccer:Mode", settings(), all);
      if (layoutLock) for (const c of layouts.children) c.disabled = true;
      out.push(row("Goals each team defends", layoutLock ? `Locked: ${layoutLock}. Any goal tile scores.` : "Goals are the goal tiles on your map.", layouts));
      out.push(row("Ball bounces off walls", "", yesNo(b.bounce, (v) => setG((x) => { x.ball.bounce = v; }), "Ball bounces")));
      out.push(row("Carrier can fire guns", "", yesNo(b.guns, (v) => setG((x) => { x.ball.guns = v; }), "Carrier guns")));
      out.push(row("Carrier can fire bombs", "", yesNo(b.bombs, (v) => setG((x) => { x.ball.bombs = v; }), "Carrier bombs")));
      out.push(row("Win by", "Goals ahead needed to win; 0 for any lead.", numBox(b.winBy, 0, 100, (v) => setG((x) => { x.ball.winBy = v; }), "Win by", "goals")));
    }
    out.push(mapNote());
    return out;
  }

  /** The arena's timers belong to the arena, not the mode: its Timers tab keeps them. */
  function timersPanel(box) {
    box.append(el("p", { class: "hint", text: "Timers belong to the arena, like its map: they start, stop and restart on what happens in a game, and are saved through the zone." }));
    if (ctx.timersHref) box.append(el("a", { class: "btn btn-secondary btn-sm", href: ctx.timersHref, text: `Open ${ctx.arena}'s timers` }));
  }

  /** On a Foundation zone a mode's pictures are slots of its bundle (gamemode-graphics.js). */
  function graphicsPanel(box) {
    box.append(el("p", { class: "gm-lock hint", text: "Locked: on this zone a game mode's pictures (the flag, the Escort beacon) are picked when you add the mode's bundle, from the game modes list. A mode made here uses the game's own." }));
    if (ctx.bundles) {
      const b = el("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Go to the game modes list" });
      b.addEventListener("click", () => ctx.bundles());
      box.append(b);
    }
  }

  function reviewPanel() {
    const out = computed();
    const plan = applyPlan(st.data, settings(), all);
    const m = current();
    const parts = [el("p", { class: "gm-q", text: `${m ? m.name : "This game mode"}, ready to apply` }),
      el("p", { class: "gm-big", text: st.data.game ? R.summary(st.data.game, ships()) : "Ships only: no game chosen yet." }),
      el("p", { class: "hint", text: `Sets ${Object.keys(out).length} settings: ${plan.write.length} to change in ${ctx.arena}, ${plan.same} it has already. You see every change before it's applied.` })];
    if (plan.locked.length) {
      parts.push(el("details", { class: "gm-changes" }, el("summary", { text: lockedWords(plan) }),
        el("ul", null, ...plan.locked.map((x) => el("li", { class: "gm-locked", text: `${x.id} = ${x.value} (locked: ${x.reason})` })))));
    }
    return parts;
  }

  // ---- ships ----------------------------------------------------------------------------------------
  function seg(label, values, labels, current, onPick, hint) {
    const box = el("div", { class: "gm-seg", role: "radiogroup", "aria-label": label });
    for (const v of values) {
      const b = el("button", { type: "button", role: "radio", "aria-checked": String(v === current), class: v === current ? "on" : "", text: labels[v] });
      b.addEventListener("click", () => onPick(v));
      box.append(b);
    }
    return el("div", { class: "gm-ctl" }, el("b", { text: label }), box, hint ? el("div", { class: "hint", text: hint }) : null);
  }

  function shipsPanel() {
    const host = el("div", { class: "gm-ships-panel" });
    const s = ships();
    const set = (k, v) => { s[k] = v; changed(); };

    const greens = el("span", { class: "gm-seg" }, ...[[true, "yes"], [false, "no"]].map(([v, t]) => {
      const b = el("button", { type: "button", class: s.greens === v ? "on" : "", "aria-pressed": String(s.greens === v), text: t });
      b.addEventListener("click", () => set("greens", v));
      return b;
    }));
    const upgrades = el("div", { class: "gm-ctl" },
      seg("Upgrades", G.UPGRADES, UPGRADE_LABELS, s.upgrades, (v) => set("upgrades", v), "How fast greens make a ship stronger."),
      el("div", { class: "gm-line" }, "Pilots pick up greens: ", greens),
      s.greens === false ? el("div", { class: "hint", text: "No greens appear in this arena; items come only from starting items." }) : null);

    const start = el("div", { class: "gm-items" });
    for (const i of G.START_ITEMS) {
      const n = el("input", { type: "number", min: "0", max: "3", step: "1", "aria-label": `Starting ${i}` });
      n.value = String(s.start[i] ?? 0);
      n.addEventListener("change", () => { s.start[i] = Math.max(0, Math.min(3, Math.round(+n.value) || 0)); n.value = String(s.start[i]); changed(); });
      start.append(el("label", null, i + " ", n));
    }

    const grid = el("div", { class: "gm-grid" },
      seg("Pace", G.PACES, PACE_LABELS, s.pace, (v) => set("pace", v), "Speed, fire rate, energy costs and recharge for every ship."),
      seg("Items", G.ITEMS, ITEM_LABELS, s.items, (v) => set("items", v), "How many greens appear and how many items a ship can hold."),
      upgrades,
      el("div", { class: "gm-ctl" }, el("b", { text: "Starting items" }), el("div", { class: "hint", text: "Every ship; a role can add more." }), start));

    const cards = el("div", { class: "gm-shipcards" });
    for (const ship of G.SHIPS) {
      const role = G.ROLES.find((r) => r.id === s.roles[ship]) || G.ROLES[0];
      const sel = el("select", { "aria-label": `${ship} role` });
      for (const r of G.ROLES) sel.append(el("option", { value: r.id, text: r.name }));
      sel.value = role.id;
      sel.addEventListener("change", () => {
        const n = G.tweakCount(s, ship);
        if (!n) { s.roles[ship] = sel.value; changed(); return; }
        // Dare asked in a dialog: keep the ship's tweaks, or clear them
        const to = sel.value;
        sel.value = role.id;
        const ask = el("div", { class: "gm-ask" }, el("b", { text: `Keep your ${n} tweak${n === 1 ? "" : "s"} on the ${ship}?` }));
        const keepB = el("button", { type: "button", class: "btn btn-secondary btn-sm", text: "Keep them" });
        const clearB = el("button", { type: "button", class: "btn btn-danger btn-sm", text: "Clear them" });
        const cancel = el("button", { type: "button", class: "btn btn-text btn-sm", text: "Cancel" });
        keepB.addEventListener("click", () => { s.roles[ship] = to; changed(); });
        clearB.addEventListener("click", () => { for (const k of Object.keys(s.tweaks)) if (k.startsWith(ship + ":")) delete s.tweaks[k]; s.roles[ship] = to; changed(); });
        cancel.addEventListener("click", () => renderBody());
        ask.append(keepB, clearB, cancel);
        card.append(ask);
      });
      const n = G.tweakCount(s, ship);
      const ft = el("button", { type: "button", class: "btn btn-text btn-sm", text: st.open === ship ? "Close" : "Fine-tune" });
      ft.addEventListener("click", () => { st.open = st.open === ship ? null : ship; renderBody(); });
      const card = el("div", { class: "gm-ship" + (st.open === ship ? " open" : "") },
        el("div", { class: "gm-shipname", text: ship }), sel,
        el("small", { class: "hint" }, role.blurb, n ? el("span", { class: "gm-tuned", text: ` ${n} tuned` }) : null), ft);
      cards.append(card);
    }

    host.append(...[grid, cards, st.open ? drawer(st.open) : null].filter(Boolean));
    return host;
  }

  function drawer(ship) {
    const s = ships(), sp = specsNow(), out = computed(), have = settings();
    const groups = el("div", { class: "gm-groups" });
    for (const [title, keys] of GROUPS) {
      const rows = keys.filter((k) => `${ship}:${k}` in out).map((k) => tuneRow(ship, k, sp[`${ship}:${k}`], out[`${ship}:${k}`], s, lockOf(`${ship}:${k}`, have, all)));
      if (rows.length) groups.append(el("div", null, el("b", { class: "hint", text: title }), ...rows));
    }
    const role = G.ROLES.find((r) => r.id === s.roles[ship])?.name || "Standard";
    // the reason most locked rows share is said once, here; a row with another says its own
    const offered = Object.keys(out).filter((k) => k.startsWith(`${ship}:`) && lockOf(k, have, all) === NOT_OFFERED).length;
    return el("div", { class: "gm-drawer" },
      el("h5", { class: "h3" }, `${ship}: ${role}, fine-tune `, el("span", { class: "hint", text: "(• is your change; it stays when pace or items change)" })),
      offered ? el("p", { class: "gm-lock hint", text: `Faint rows are locked: ${ctx.arena}'s zone doesn't let arena owners set them, so applying leaves them as the arena has them.` }) : null,
      groups);
  }

  function tuneRow(ship, key, spec, value, s, lock) {
    const name = `${ship}:${key}`;
    const tuned = name in s.tweaks;
    spec = spec || { type: "int" };
    const commit = (v) => {
      if (String(v) === withoutTweak(name)) delete s.tweaks[name]; else s.tweaks[name] = String(v);
      changed();
    };
    let input;
    if (spec.type === "bool") {
      input = el("input", { type: "checkbox", role: "switch", "aria-label": name });
      input.checked = value === "1";
      input.addEventListener("change", () => commit(input.checked ? 1 : 0));
    } else if (/Status$/.test(key) && spec.max === 2) {
      input = el("select", { "aria-label": name });
      STATUS.forEach((t, i) => input.append(el("option", { value: String(i), text: t })));
      input.value = value;
      input.addEventListener("change", () => commit(+input.value));
    } else {
      const num = el("input", { type: "number", step: "1", "aria-label": name, class: "gm-num" });
      num.value = value;
      if (spec.min != null) num.min = spec.min;
      if (spec.max != null) num.max = spec.max;
      num.addEventListener("change", () => { num.value = String(G.clamp(num.value, spec)); commit(num.value); });
      input = num;
    }
    if (lock) { input.disabled = true; input.setAttribute("title", `Locked: ${lock}`); }
    const reset = tuned && !lock ? el("button", { type: "button", class: "btn btn-text btn-sm", text: "reset", "aria-label": `Reset ${name}` }) : null;
    if (reset) reset.addEventListener("click", () => { delete s.tweaks[name]; changed(); });
    return el("div", { class: "gm-row" + (tuned ? " tuned" : "") + (lock ? " gm-locked" : "") }, el("span", { text: words(key) + (tuned ? " •" : "") }), input,
      lock && lock !== NOT_OFFERED ? el("span", { class: "hint gm-why", text: `Locked: ${lock}` }) : lock ? null : reset);
  }

  // ---- apply: a dry run, then the write, through the zone ----------------------------------------------
  async function preview() {
    const plan = applyPlan(st.data, settings(), all);
    const box = el("div", { class: "gm-preview" });
    st.preview = box;
    const m = current();
    box.append(el("h5", { class: "h3", text: `Apply ${m ? m.name : "this game mode"} to ${ctx.arena}` }));
    if (plan.locked.length) box.append(el("p", { class: "hint", text: lockedWords(plan) }));
    if (!plan.write.length) {
      box.append(el("p", { text: `${ctx.arena} has every setting this mode may change here already: nothing to apply.` }));
      renderBody();
      return;
    }
    const status = el("p", { class: "hint", text: "Asking the zone what would change…" });
    box.append(status);
    renderBody();
    const lines = [];
    const refused = new Set();
    let local = false;
    for (const part of batches(plan.write)) {
      const r = await ctx.ask("set_arena_settings", { name: ctx.arena, changes: part, dry_run: true });
      if (st.preview !== box) return;
      if (!r) { status.textContent = "The zone didn't answer: nothing was applied."; return; }
      if (!r.ok) {
        if (cannotPreview(r)) { local = true; break; }
        status.textContent = `The zone refused: ${(r.error && r.error.message) || "nothing was applied."}`;
        return;
      }
      const answer = (r.data && r.data.ok) || {};
      for (const x of answer.refused || []) refused.add(`${x.section}:${x.key}`.toLowerCase());
      lines.push(...previewLines(settings(), answer, all));
    }
    if (local) lines.splice(0, lines.length, ...previewLines(settings(), localPreview(settings(), plan.write), all));
    // The zone takes a batch whole or not at all, so a refused setting would stop its batch and
    // leave the arena half changed: what it would refuse is left out, and said.
    const sending = { ...plan, write: plan.write.filter((w) => !refused.has(`${w.section}:${w.key}`.toLowerCase())) };
    status.textContent = local ? "This zone can't preview: these are the changes as the editor works them out." : `What would change in ${ctx.arena}:`;
    box.append(el("ul", { class: "gm-lines" }, ...lines.map((l) => el("li", { class: l.kind === "refused" ? "gm-locked" : "", text: l.text }))));
    if (refused.size) box.append(el("p", { class: "gm-lock hint", text: `The zone would refuse ${refused.size} of these, so ${refused.size === 1 ? "it is" : "they are"} left out${sending.write.length ? `: the other ${sending.write.length} can still be applied` : ""}.` }));
    const writes = batches(sending.write).length;
    const wpm = Number(ctx.writesPerMinute);
    if (writes > 1) {
      box.append(el("p", { class: wpm > 0 && writes > wpm ? "gm-lock hint" : "hint", text: wpm > 0 && writes > wpm
        ? `Applying takes ${writes} writes, more than the ${wpm} a minute this zone allows: it would stop partway, with the first ${wpm} applied. Apply again after a minute for the rest.`
        : `Applying takes ${writes} writes (at most 64 settings each).` }));
    }
    const cancel = el("button", { type: "button", class: "btn btn-text btn-sm", text: "Cancel" });
    cancel.addEventListener("click", () => { st.preview = null; renderBody(); });
    if (!sending.write.length) { box.append(el("div", { class: "gm-nav" }, cancel)); return; }
    const go = el("button", { type: "button", class: "btn btn-primary", text: `Apply ${sending.write.length} change${sending.write.length === 1 ? "" : "s"}` });
    go.addEventListener("click", () => write(sending, go, refused.size));
    box.append(el("div", { class: "gm-nav" }, cancel, go));
  }

  /** Writes `plan` in batches; `left` is how many changes the dry run said the zone would refuse,
      which were left out of it. */
  async function write(plan, go, left = 0) {
    go.disabled = true;
    say("Applying…", "info");
    let done = 0;
    const written = [];
    for (const part of batches(plan.write)) {
      const r = await ctx.ask("set_arena_settings", { name: ctx.arena, changes: part });
      if (!r || !r.ok) {
        go.disabled = false;
        say(`${done ? `${done} settings were applied, then the zone ` : "The zone "}${!r ? "didn't answer" : `refused: ${(r.error && r.error.message) || "see the preview"}`}.`, "err");
        // the batches before it stay applied: the page's copy of the arena's settings follows them
        if (written.length && ctx.onApplied) ctx.onApplied(written);
        return;
      }
      done += part.length;
      // what the zone says it set (set_arena_settings' result), else what was sent
      const ok = r.data && r.data.ok ? r.data.ok : {};
      written.push(...(Array.isArray(ok.settings) ? ok.settings : part));
    }
    st.preview = null;
    const m = current();
    say(`Applied ${m ? m.name : "the game mode"} to ${ctx.arena}: ${done} setting${done === 1 ? "" : "s"} changed.${left ? ` ${left} the zone would refuse ${left === 1 ? "was" : "were"} left out.` : ""}${plan.locked.length ? ` ${lockedWords(plan)}` : ""}`, "ok");
    renderBody();
    if (ctx.onApplied) ctx.onApplied(written);
  }

  if (st.modes[0]) open(st.modes[0].id);
  render();
  const ready = ctx.armory && typeof ctx.armory.names === "function" ? loadArmory() : Promise.resolve();
  return { open: (id) => { open(id); render(); }, modes: () => st.modes, ready, openArmory: (id) => openFromArmory(id) };
}
