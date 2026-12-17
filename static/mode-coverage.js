/* The game mode wizard's coverage of the server's game-design settings (website#377).

   The server documents every setting it reads in its cfghelp list (oss-server's
   crates/oss-server/src/modules/cfghelp/settings.tsv; this site keeps a pinned copy,
   data/oss-server-settings.tsv, see sources.toml). Its game-design settings are those an arena sets
   for itself: the ones whose place is the arena's own config ("Arena", or "Global/Arena"). A zone's
   own settings ("Global", or a file such as passwd.conf) belong to its operator, never to an arena
   or a game mode.

   Every arena setting is either a wizard control (MAPPED) or left out on purpose, with the reason
   (EXCLUDED_KEYS for one setting, else EXCLUDED_SECTIONS for its whole [Section]).
   tests/zones/mode-coverage.test.mjs fails on an arena setting in the list that is neither, and on
   an entry here that names no setting in the list, so the two can't drift apart.

   Today the wizard writes no arena setting itself: a game mode is a feature (CTF, base hold, duel,
   escort), and the wizard sets the fields its module gives owners. The arena's own settings are set
   in its All settings editor (owner-settings.js), those the zone's operator lets owners set, with
   the ship wizard for ships, and the map editor for the map and spawn places. Controls in the wizard for the classic modes those settings
   make (flag games, soccer, turf rewards) are website#436. */

/** The settings the wizard sets, "Section:Key" → the step and control that set it. */
export const MAPPED = {};

const ALL_SETTINGS = "set in the arena's All settings";
const CLASSIC = `a classic mode's rule, ${ALL_SETTINGS} (wizard controls for classic modes are website#436)`;
const SHIPS = `a ship or weapon setting, ${ALL_SETTINGS} (Ships, Weapons) and the ship wizard, not by a game mode`;
const NOT_DESIGN = "not game design: how the zone runs (network, lag, chat, staff or modules), the zone operator's";

/** Whole [Section]s left out, and why. */
export const EXCLUDED_SECTIONS = {
  // ships and weapons
  All: SHIPS,
  Bomb: SHIPS,
  Brick: SHIPS,
  Bullet: SHIPS,
  Burst: SHIPS,
  Mine: SHIPS,
  Repel: SHIPS,
  Rocket: SHIPS,
  Shrapnel: SHIPS,
  Legalship: `which ships an arena allows, ${ALL_SETTINGS} (Ships) and the ship wizard`,
  // prizes and the shop
  Prize: `prizes, ${ALL_SETTINGS} (Prizes)`,
  PrizeWeight: `prizes, ${ALL_SETTINGS} (Prizes)`,
  DPrizeWeight: `prizes, ${ALL_SETTINGS} (Prizes)`,
  Cost: `what an item costs to buy, ${ALL_SETTINGS}`,
  // the classic modes
  Flag: CLASSIC,
  Soccer: CLASSIC,
  TurfReward: CLASSIC,
  Periodic: CLASSIC,
  Kill: `kill points and bounty, ${ALL_SETTINGS} (Game rules): every mode shares them`,
  // the arena's other rules
  Team: `teams and frequencies, ${ALL_SETTINGS} (Teams): a game mode's teams are its own fields`,
  Spawn: `spawn places, set in the map editor (spawn labels) and All settings (Spawns)`,
  Spectator: `what spectators see, ${ALL_SETTINGS}`,
  Misc: `the arena's general rules and messages, ${ALL_SETTINGS}`,
  Door: `the map's doors, ${ALL_SETTINGS}`,
  Toggle: `${ALL_SETTINGS}`,
  Wormhole: `the map's wormholes, ${ALL_SETTINGS}`,
  Radar: `the radar, ${ALL_SETTINGS}`,
  General: `the arena's player counts and score group, ${ALL_SETTINGS}`,
  Banners: "how players' banners show, the arena's look rather than a mode",
  Npc: "bots, set on the arena's Bots tab",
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
  "General:Map": "the arena's map, put on by the map editor",
  "General:LevelFiles": "the arena's level files, put on by the map editor and the Armory",
  "General:ExtraLevelFilesKeys": "the arena's level files, put on by the map editor and the Armory",
  "Misc:TimedGame": `a timed game for the whole arena, ${ALL_SETTINGS}: a game mode times its own rounds`,
};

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

/** What doesn't add up between the list `rows` and this coverage: { unplaced, stale }. `unplaced`:
    the arena settings neither mapped nor excluded ("Section:Key"). `stale`: entries here that name
    no arena setting in the list. */
export function coverageGaps(rows) {
  const arena = rows.filter(isArenaSetting);
  const ids = new Set(arena.map((r) => `${r.section}:${r.key}`));
  const sections = new Set(arena.map((r) => r.section));
  const unplaced = arena.filter((r) => !coverageOf(r)).map((r) => `${r.section}:${r.key}`);
  const stale = [
    ...Object.keys(MAPPED).filter((id) => !ids.has(id)),
    ...Object.keys(EXCLUDED_KEYS).filter((id) => !ids.has(id)),
    ...Object.keys(EXCLUDED_SECTIONS).filter((s) => !sections.has(s)).map((s) => `[${s}]`),
  ];
  return { unplaced, stale };
}
