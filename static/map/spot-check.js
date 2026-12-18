// The map's spots for a game mode (website#240): what is wrong with a map's labels (labels.js), the
// spawns, flag spots and route points marked in it as eLVL regions, for the mode an owner picks in the
// game mode wizard. The wizard's own check (mode-wizard.js mapProblems) covers the mode's map settings
// (its bases, spawns and route, placed on the map); this covers the labels, which the map carries and
// the arena's own settings come from (Publish sets the team spawns, Spawn:TeamN, from them).
//
// Every problem is a warning: the zone and the mode still run with them, so the owner may go on.
// Pure: no DOM; node tests (tests/map/spot-check.test.mjs) run it against the slot table below.

import { N, TEAMS, kindOf, shapeOf } from "./labels.js";

/** What each mode needs of the map's labels: `teams`, the team spawns it plays on (the arena's own
    Spawn:TeamN, where ships appear), when the mode places no ships itself. Read from the modes' server
    modules (oss-server examples/lua): ctf plays two teams and leaves where ships appear to the arena's
    spawns; duel, base-duel, hold-base and escort place ships (or have the zone's teams) by their own
    settings, which the wizard's map step places. For placement hints, `bases` lists the owner's
    region keys and `flags` counts flag spots that can guide placement instead. */
export const MODE_SPOTS = Object.freeze({
  // features/ctf/feature.toml: owner.settings BaseA and BaseB, a flag each (summary).
  "foundation.ctf": { name: "Capture the flag", teams: 2, bases: ["BaseA", "BaseB"], flags: 2 },
  "foundation.duel": { name: "Duel", teams: 0 },
  "foundation.base-duel": { name: "Base duel", teams: 0 },
  // features/hold-base/feature.toml: one Base in owner.settings.
  "foundation.hold-base": { name: "Hold the base", teams: 0, bases: ["Base"] },
  "foundation.escort": { name: "Escort", teams: 0 },
});

/** A team in words, as the map editor names it: "the Red team"; past the four named, "team 4" (numbered from 0, as the editor does). */
const teamWords = (t) => (TEAMS[t] ? `the ${TEAMS[t]} team` : `team ${t}`);
/** A label in words: "the Red team spawn", "Flag spot 2", "Escort route point 3", "the flag spawn
    area". Route points are numbered from 1 and escort spawns by stage from 0, as the editor has them;
    flag spots and ball spawns from 0, shown from 1. */
function labelWords(l) {
  if (l.kind === "spawn") return TEAMS[l.team ?? 0] ? `the ${TEAMS[l.team ?? 0]} team spawn` : `the spawn of team ${l.team}`;
  if (l.kind === "route" && Number.isInteger(l.index)) return `Escort route point ${l.index}`;
  if (l.kind === "stage" && Number.isInteger(l.index)) return `the escort spawn of ${teamWords(l.team ?? 0)} for stage ${l.index}`;
  const k = kindOf(l.kind);
  const name = k ? k.name : "A label";
  return Number.isInteger(l.index) ? `${name} ${l.index + 1}` : `the ${name.toLowerCase()}`;
}
/** What can't be there when a label of `kind` is inside a wall. */
const blocked = (kind) => ({
  flagspot: "the flag can't stand there", flagspawn: "flags can't appear there", ballspawn: "the ball can't appear there",
  route: "the beacon can't reach it",
})[kind] || "ships can't appear there";
const sentence = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const wallAt = (walls, x, y) => !!walls && x >= 0 && y >= 0 && x < N && y < N && walls.has(y * N + x);

/** Optional guidance for unset base fields. The wizard treats every spotProblems entry as a
    warning, and a drawn rectangle exists only in the owner's settings. */
export function baseHints(labels, featureId, settings) {
  const mode = MODE_SPOTS[featureId];
  if (!mode?.bases || mode.bases.every((key) => settings[key]?.trim())) return [];
  const bases = labels.filter((l) => l.kind === "base" ||
    (l.kind === "foreign" && /(?:^|[^a-z])base[ab]?(?![a-z])/i.test(l.name)));
  if (bases.length >= mode.bases.length) return [];
  if (mode.flags && labels.filter((l) => l.kind === "flagspot").length >= mode.flags) return [];
  return [{ kind: "base_hint", say: mode.flags
    ? "Pick a region or draw a rectangle for each team's base on the map."
    : "Pick a region or draw a rectangle for the base on the map." }];
}

/** What is wrong with the map's `labels` (labels.js fromRegions) for mode `featureId`, on a map whose
    wall tiles are `walls` (a Set of y * 1024 + x, as map-place.js mapOf has them; null: not known).
    [{ kind, say }] in the order: each team the mode plays (no spawn, or more than one), a spawn for a
    team the mode doesn't play, then spots inside walls in the labels' order.
    [] when it all fits, or for a mode not in MODE_SPOTS. */
export function spotProblems(labels, featureId, walls = null) {
  const mode = MODE_SPOTS[featureId];
  if (!mode) return [];
  const list = (Array.isArray(labels) ? labels : []).filter((l) => l && typeof l.kind === "string");
  const out = [];
  const spawns = list.filter((l) => l.kind === "spawn" && Number.isInteger(l.team));
  if (mode.teams) {
    for (let t = 0; t < mode.teams; t++) {
      const here = spawns.filter((l) => l.team === t);
      if (!here.length) out.push({ kind: "no_spawn", say: `No spawn for ${teamWords(t)}: ${mode.name} plays ${mode.teams} teams, and without one its ships appear anywhere on the map. Add a Team spawn for ${TEAMS[t]} in the map editor.` });
      else if (here.length > 1) out.push({ kind: "two_spawns", say: `${here.length} spawns for ${teamWords(t)}: the arena takes only the last one. Keep one, or move the others to another team.` });
    }
    for (const t of [...new Set(spawns.filter((l) => l.team >= mode.teams).map((l) => l.team))].sort((x, y) => x - y)) {
      out.push({ kind: "extra_spawn", say: `A spawn for ${teamWords(t)}, which ${mode.name} doesn't play: its ${mode.teams} teams are ${TEAMS.slice(0, mode.teams).join(" and ")}.` });
    }
  }
  for (const l of list) {
    const shape = l.kind === "foreign" ? "foreign" : shapeOf(l);
    if (shape === "point" || shape === "tile") {
      if (wallAt(walls, l.x, l.y)) out.push({ kind: "in_wall", say: `${sentence(labelWords(l))} is inside a wall, at ${l.x}, ${l.y}: ${blocked(l.kind)}. Move it onto open tiles.` });
    } else if (shape === "path") {
      const p = (l.points || []).findIndex(([x, y]) => wallAt(walls, x, y));
      if (p >= 0) out.push({ kind: "in_wall", say: `Point ${p + 1} of the escort route is inside a wall, at ${l.points[p][0]}, ${l.points[p][1]}. Move it onto open tiles.` });
    }
  }
  return out;
}

/** The map step's line when the labels fit, or "" when there are problems. */
export const spotsFit = (problems) => (problems.length ? "" : "The map's spawns and spots fit this mode.");
