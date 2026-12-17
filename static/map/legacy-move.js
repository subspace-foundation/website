// Moving a map saved with an old four-set sheet (website#359): the move and its undo step, with no DOM,
// so the tests (tests/map/legacy.test.mjs) can drive it without the page. page.js (moveLegacy) is the
// thin wiring: it gives the opened map's state, the legacy tables and its sheet loader, and takes the
// step for its undo stack and the screen through the callbacks below.
import { findLegacy, legacyPlan, legacyRetile, tilesetBmp, prefixFor, choiceFor } from "./tilesets.js";

const tilesWord = (n) => `${n.toLocaleString()} wall tile${n === 1 ? "" : "s"}`;

/**
 * Moves an opened map that carries one of the old four-set sheets to the sheet that replaced it, as one
 * undo step: the walls are retiled (grid, in place), the map's tileset is swapped, and the step puts the
 * old tiles and tileset back (step.art = [before, after], each { prefix, mapTileset, choice, ownSets }).
 * ctx: { grid, prefix, mapTileset, choice, ownSets, arts, legacy, loadSheet, decodeBmp, setArt, push,
 * redraw, say, opened } — the map's state and the tilesets it may show (arts), the legacy tables, the
 * loader for the replacement sheets (addr -> { bmp, sets }, or null), and what the page does with the
 * result: setArt(next) takes the map's new tileset, push(step) its one undo step, redraw() the screen
 * (the page marks the map changed there), say(text, ok) the status line.
 * Returns the step, or null when nothing moves: the map's tileset is not an old sheet's, the tiles that
 * replaced them couldn't be loaded (said, and the map keeps its own), or no wall is in an old set
 * (website#366) — the map is left exactly as it is.
 */
export async function moveLegacyMap(ctx) {
  const { grid, prefix, mapTileset, choice, ownSets, arts, legacy, loadSheet, decodeBmp, setArt, push, redraw, say, opened } = ctx;
  const old = tilesetBmp(prefix), e = findLegacy(old, legacy);
  if (!e) return null;
  const targets = {};
  try {
    for (const a of new Set(e.sets.map((x) => x.sheet))) { const t = await loadSheet(a); if (!t) throw new Error(a); targets[a] = t; }
  } catch {
    say(`${opened} It was saved with the old four-set ${e.name.replace(/ \(four sets\)$/, "")} tiles, and the tiles that replaced them couldn't be loaded: it keeps its own.`, false);
    return null;
  }
  const plan = legacyPlan(grid, e, old, targets), t = targets[plan.sheet];
  // no wall in any old set: nothing to move; the map keeps its own tileset, unchanged (website#366)
  if (!plan.used.length) return null;
  const before = { prefix, mapTileset, choice, ownSets };
  const step = legacyRetile(grid, plan, t.sets);
  const next = { prefix: prefixFor(prefix, "foundry", t.bmp), mapTileset: decodeBmp(t.bmp), choice: choiceFor(t.bmp, arts) };
  next.ownSets = next.choice === "own" ? t.sets : null;
  step.art = [before, next];
  const was = e.name.replace(/ \(four sets\)$/, ""), now = (t.sets[0] && t.sets[0].name.split(": ")[0]) || "the new tiles";
  const byColour = plan.used.filter((k) => e.sets[k].sheet !== plan.sheet).map((k) => `its ${e.sets[k].name} walls have no place on ${now}, so they took ${(t.sets[plan.map[k]].name || "").split(": ").pop()}, the closest colour`);
  step.undone = "Back to the old four-set tiles, as the map was saved.";
  step.redone = `${opened} Moved from the old four-set ${was} tiles to ${now}: ${tilesWord(step.length)} retiled${byColour.length ? `; ${byColour.join("; ")}` : ""}. Undo puts the old tiles and tileset back.`;
  setArt(next);
  push(step);
  redraw();
  say(step.redone, true);
  return step;
}