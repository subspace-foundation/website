/* The game mode wizard's coverage of the server's game-design settings (website#377).

   The server documents every setting it reads in its cfghelp list (oss-server's
   crates/oss-server/src/modules/cfghelp/settings.tsv; this site keeps no copy: the coverage test
   reads it from an oss-server checkout). Its game-design settings are those an arena sets
   for itself: the ones whose place is the arena's own config ("Arena", or "Global/Arena"). A zone's
   own settings ("Global", or a file such as passwd.conf) belong to its operator, never to an arena
   or a game mode.

   Every arena setting is either a wizard control (MAPPED) or left out on purpose, with the reason
   (EXCLUDED_KEYS for one setting, else EXCLUDED_SECTIONS for its whole [Section]).
   tests/zones/mode-coverage.test.mjs fails on an arena setting in the list that is neither, and on
   an entry here that names no setting in the list, so the two can't drift apart.

   A game mode is mostly a feature (CTF, base hold, duel, escort), whose module's fields the wizard
   sets. The arena settings it sets itself are those of the classic modes soccer and flag games
   (classic-modes.js, website#436): the ones setting each mode up needs, as MAPPED says. The rest of
   the arena's own settings are set elsewhere: in its All settings editor (owner-settings.js), those
   the zone's operator lets owners set, the rest of [Soccer] and [Flag] and the turf game's rewards
   included; ship by ship with the ship wizard; spawn places with the map editor's spawn labels;
   level files on the arena's Look; messages on its Controls. */

import { classicSettings } from "./classic-modes.js";

/** The settings the wizard sets, "Section:Key" → the step and control that set it. */
export const MAPPED = Object.freeze(classicSettings());

// The arena's All settings editor shows the settings its zone's operator lets owners set, grouped
// by the operator's groups or else by family (owner-settings.js FAMILIES): the family is named here.
const ALL_SETTINGS = "set in the arena's All settings";
const CLASSIC = "the wizard's classic modes (website#436) set only those a setup needs";
const NOT_DESIGN = "not game design: how the zone runs (network, lag, chat, staff or modules), the zone operator's";

/** Whole [Section]s left out, and why. */
export const EXCLUDED_SECTIONS = {
  // ships and weapons
  All: `each ship's own settings ([All] stands for every ship's section: Warbird, Javelin and the rest), ${ALL_SETTINGS} (Ships); the ship wizard sets their role, pace and items. Not a game mode's`,
  Bomb: `a weapon rule, ${ALL_SETTINGS} (Weapons), not by a game mode`,
  Brick: `a weapon rule, ${ALL_SETTINGS} (Weapons), not by a game mode`,
  Bullet: `a weapon rule, ${ALL_SETTINGS} (Weapons), not by a game mode`,
  Burst: `a weapon rule, ${ALL_SETTINGS} (Weapons), not by a game mode`,
  Mine: `a weapon rule, ${ALL_SETTINGS} (Weapons), not by a game mode`,
  Repel: `a weapon rule, ${ALL_SETTINGS} (Weapons), not by a game mode`,
  Rocket: `a weapon rule, ${ALL_SETTINGS} (Weapons), not by a game mode`,
  Shrapnel: `a weapon rule, ${ALL_SETTINGS} (Weapons), not by a game mode`,
  Toggle: `how far antiwarp reaches, a ship rule, ${ALL_SETTINGS} (Game rules), not by a game mode`,
  Legalship: `which ships the arena and its teams may fly, ${ALL_SETTINGS} (Other)`,
  // prizes and the shop
  Prize: `prizes, ${ALL_SETTINGS} (Prizes)`,
  PrizeWeight: `prizes, ${ALL_SETTINGS} (Prizes)`,
  DPrizeWeight: `prizes, ${ALL_SETTINGS} (Prizes)`,
  Cost: `what an item costs to buy, ${ALL_SETTINGS} (Prizes)`,
  // the classic modes
  Flag: `a flag game's finer rule (the flaggers' ship, drops and their owners), ${ALL_SETTINGS} (Flags and balls); ${CLASSIC}`,
  Soccer: `a soccer game's finer rule (the ball's feel, rewards, more balls' spawns), ${ALL_SETTINGS} (Flags and balls), the ball spawns also by the map editor's spawn labels; ${CLASSIC}`,
  TurfReward: `a turf game's reward, ${ALL_SETTINGS} (Other): turf games stay there (website#436)`,
  Periodic: `the classic periodic reward for holding flags, ${ALL_SETTINGS} (Game rules), with turf games' rewards`,
  Kill: `kill points and bounty, ${ALL_SETTINGS} (Game rules): every mode shares them`,
  // the arena's other rules
  Team: `teams and frequencies, ${ALL_SETTINGS} (Game rules): a game mode's teams are its own fields`,
  Spawn: "where each team starts, set by the map editor's spawn labels and All settings (Spawns)",
  Spectator: `what spectators see, ${ALL_SETTINGS} (Game rules)`,
  Misc: `the arena's general rules, ${ALL_SETTINGS} (Game rules; its messages under Chat); the greeting and timed messages also on the arena's Controls`,
  Door: `the map's doors, ${ALL_SETTINGS} (Game rules)`,
  Wormhole: `the map's wormholes, ${ALL_SETTINGS} (Game rules)`,
  Radar: `the radar, ${ALL_SETTINGS} (Chat)`,
  General: `the arena's player counts and score group, ${ALL_SETTINGS} (Game rules)`,
  Banners: `how players' banners show, not a mode's: the zone operator's, or ${ALL_SETTINGS} (Other)`,
  Npc: "the server's NPC packs and their limits: the zone operator's, or All settings; not the Bots tab, which runs headless bots",
  // not game design
  Chat: NOT_DESIGN,
  Message: NOT_DESIGN,
  Lag: NOT_DESIGN,
  Latency: NOT_DESIGN,
  Net: NOT_DESIGN,
  Security: NOT_DESIGN,
  Modules: NOT_DESIGN,
  log_staff: NOT_DESIGN,
};

/** Single settings left out for a reason of their own, ahead of their section's. */
export const EXCLUDED_KEYS = {
  "General:Map": "the arena's map, set on the arena's Map, or put on from the map editor or the Armory",
  "General:LevelFiles": "the arena's level files (.lvz), put on by the arena's Look",
  "General:ExtraLevelFilesKeys": "the arena's level files (.lvz), put on by the arena's Look",
  "Misc:TimedGame": `a timed game for the whole arena, ${ALL_SETTINGS} (Game rules): a game mode times its own rounds`,
  // oss-server#494 (Quest Q9). Only this one: [Rpg]'s other settings are the zone's (Global), and a
  // later arena setting in [Rpg] still fails the coverage test until it is placed here.
  "Soccer:Mode": `which goal tiles count for which team, ${ALL_SETTINGS} (Flags and balls): not in the wizard's Soccer mode until oss-server#572, as the clients read it as a number and the server's scoring only as a GOAL_* name`,
  "Rpg:EntryFlag": "the arena's entry gate for its NPC pack (a flag of the pack's progress a player must hold to enter), set with the pack by the zone operator; not a game mode's spot or rule",
};

/** The places a cfghelp row may name: an arena's config, the zone's, or a file of the zone's. */
const PLACES = new Set(["Arena", "Global", "Global/Arena"]);
/** Is `place` one the list is known to use? An unknown one fails the coverage test, rather than
    being taken for a zone's own setting that needs no entry. */
export const knownPlace = (place) => PLACES.has(place) || /^File: \S+$/.test(place);

/** Is this cfghelp row an arena's own setting? Its place is "Arena" or "Global/Arena". */
export const isArenaSetting = (row) => row.place.split("/").includes("Arena");

/** The rows of a cfghelp list (settings.tsv): section, key, place, type, range, module, default and
    help, tab-separated, one setting a line. */
export function parseSettings(text) {
  return String(text).split("\n").filter((l) => l !== "").map((l) => {
    const [section, key, place, type, range, module, def, help] = l.split("\t");
    return { section, key, place, type, range, module, default: def, help };
  });
}

/** How the wizard covers `row`: { how: "control", where } or { how: "excluded", why }, or null for
    an arena setting it doesn't place. */
export function coverageOf(row) {
  const id = `${row.section}:${row.key}`;
  if (Object.hasOwn(MAPPED, id)) return { how: "control", where: MAPPED[id] };
  if (Object.hasOwn(EXCLUDED_KEYS, id)) return { how: "excluded", why: EXCLUDED_KEYS[id] };
  if (Object.hasOwn(EXCLUDED_SECTIONS, row.section)) return { how: "excluded", why: EXCLUDED_SECTIONS[row.section] };
  return null;
}

/** What doesn't add up between the list `rows` and this coverage: { unplaced, stale, places }.
    `unplaced`: the arena settings neither mapped nor excluded ("Section:Key"). `stale`: entries here
    that name no arena setting in the list. `places`: rows whose place is none the list is known to
    use ("Section:Key (place)"), which can't be sorted into arena or zone settings. */
export function coverageGaps(rows) {
  const arena = rows.filter(isArenaSetting);
  const places = rows.filter((r) => !knownPlace(r.place)).map((r) => `${r.section}:${r.key} (${r.place})`);
  const ids = new Set(arena.map((r) => `${r.section}:${r.key}`));
  const sections = new Set(arena.map((r) => r.section));
  const unplaced = arena.filter((r) => !coverageOf(r)).map((r) => `${r.section}:${r.key}`);
  const stale = [
    ...Object.keys(MAPPED).filter((id) => !ids.has(id)),
    ...Object.keys(EXCLUDED_KEYS).filter((id) => !ids.has(id)),
    ...Object.keys(EXCLUDED_SECTIONS).filter((s) => !sections.has(s)).map((s) => `[${s}]`),
  ];
  return { unplaced, stale, places };
}
