/* The map editor's "Game modes on <arena>" checklist (website#478): opened on an arena, the editor's
   side column lists the game modes the arena runs, each with the same checklist as the arena
   builder's Map and modes (arena-builder/modes.js modeChecklist). Its lines are read from the labels
   being edited and checked against the tiles being drawn, so a tile edit that breaks a mode is
   flagged before anything goes on the arena: Escort's route now crossing a wall, a spawn painted
   over, a base turned all rock.

   editorChecklist and modeLines are pure (node tests: tests/map/arena-modes.test.mjs). The page
   (page.js) reads the arena's bundles (arena_content) and the zone's catalogue, and draws with
   showChecklist; text from the zone or the catalogue is only ever set as textContent. */

import { api } from "../account.js";
import { modeChecklist, isGameMode, readsLabels } from "../arena-builder/modes.js";
import { ownerFields } from "../zone-owner-features.js";
import { mapProblems } from "../mode-wizard.js";
import { toRegions } from "./labels.js";
import { tileKind } from "../lvl-view.js";

/** The zone's catalogue through the site (GET /api/me/zones/<id>/catalogue): its entries, [] when
    it can't be read (the checklist then says the catalogue doesn't say). */
export async function zoneCatalogue(fetchImpl, zoneId) {
  const r = await api(`/api/me/zones/${encodeURIComponent(zoneId)}/catalogue`, {}, fetchImpl);
  return r && r.ok && r.data && Array.isArray(r.data.features) ? r.data.features : [];
}

/** The map problems (mode-wizard.js mapProblems) that mean a spot on the map no longer works for
    the mode: a path through walls, a point on a wall, a region or rectangle all rock, a name the
    map has no region of. A path running near walls is only a warning in the wizard, so not here. */
// The same kinds as arena-builder/modes.js OFF_MAP: website#518 shares the one set.
const BREAKS = new Set(["walls", "wall", "no_open", "no_region"]);

/** The map the checklist checks: the editor's tiles (`grid`, N×N tile ids, index y·N + x) with the
    regions its labels make, as Put on writes them. { tiles, regions, walls } as map-place.js mapOf
    gives for a map's bytes; `regions` are the map's own when the labels can't be made into regions. */
export function editorMap(grid, labels, n = 1024) {
  // A view of the grid, read tile by tile, not a Set of every wall: the checks ask about a few
  // tiles, and this runs on every change. mapProblems only asks `has`, and `size` for "any walls?".
  const walls = {
    size: grid && grid.length ? 1 : 0,
    has(t) {
      const x = t % 1024, y = Math.floor(t / 1024);
      if (!grid || x >= n || y >= n) return false;
      const v = grid[y * n + x];
      return !!v && tileKind(v) === "wall";
    },
  };
  let regions = [];
  try { regions = toRegions(Array.isArray(labels) ? labels : []); } catch { regions = []; }
  return { tiles: [], regions, walls };
}

/** One mode's checklist in the map editor: modeChecklist's lines for `fields` (the mode's
    map-bound owner fields) from `labels`, with each spot the labels place checked against `map`
    (editorMap). A spot the map breaks is ● with what is wrong, in the wizard's words (`flag`: the
    problem's kind). A spot held in the arena's `settings` is judged as modeChecklist judges it. */
export function editorChecklist(fields, labels, id, settings = {}, map = null) {
  const rows = modeChecklist(fields, labels, id, settings, map);
  if (!map) return rows;
  const byKey = new Map((Array.isArray(fields) ? fields : []).filter((f) => f && f.map).map((f) => [f.key, f]));
  return rows.map((r) => {
    if (!r.ok || r.held || !r.use) return r;
    const f = byKey.get(r.key);
    if (!f) return r;
    const bad = mapProblems([f], { [f.key]: r.use }, map, settings).find((p) => p.key === f.key && BREAKS.has(p.kind));
    return bad ? { ...r, ok: false, flag: bad.kind, say: bad.say, place: false } : r;
  });
}

/** The arena's game modes for the checklist, from arena_content's `features` and the zone's
    catalogue (`entries`): [{ id, name, rows, note }], in the arena's order. `rows` is the mode's
    editorChecklist; `note` says why a mode has none ("" when it has lines, or none to show because
    the map has everything it needs). Bundles that are no game mode are left out. */
export function modeLines(features, entries, labels, map) {
  const byId = new Map((Array.isArray(entries) ? entries : []).filter((e) => e && typeof e.id === "string").map((e) => [e.id, e]));
  const out = [];
  for (const f of Array.isArray(features) ? features : []) {
    if (!f || typeof f.id !== "string" || !isGameMode(f.id)) continue;
    const name = typeof f.name === "string" && f.name.trim() ? f.name.trim() : f.id;
    const of = ownerFields(byId.get(f.id), f.version);
    const fields = of ? of.fields.filter((x) => x && x.map) : [];
    if (!readsLabels(f.id)) {
      out.push({ id: f.id, name, rows: [], note: "The site doesn't read this mode's spots from the map's labels yet." });
      continue;
    }
    if (!of) {
      out.push({ id: f.id, name, rows: [], note: "The catalogue doesn't say which of its spots are on the map." });
      continue;
    }
    const rows = editorChecklist(fields, labels, f.id, f.settings || {}, map);
    out.push({ id: f.id, name, rows, note: rows.length ? "" : "Nothing to place on the map." });
  }
  return out;
}
