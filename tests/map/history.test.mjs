// Node tests for the map editor's undo and redo (static/map/history.js) and how the page wires them
// (website#323): a step undone and redone puts the tiles and labels back, its own status text replaces
// the one that described it, and the generator's controls reach Base duel.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { history, applyTiles } from "../../static/map/history.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const page = readFileSync(join(ROOT, "static", "map", "page.js"), "utf8");
const html = readFileSync(join(ROOT, "templates", "map.html"), "utf8");

/** An editor's worth of state: a grid, labels and the status line, with the history over them. */
function editor() {
  const st = { grid: new Uint16Array(8), labels: ["a"], said: [], drawn: 0 };
  st.hist = history({
    apply(s, dir) { applyTiles(st.grid, s, dir); if (s.labels) st.labels = s.labels[dir === "undo" ? 0 : 1]; },
    after() { st.drawn++; },
    say: (t) => st.said.push(t),
  });
  return st;
}

test("undo puts the tiles back, last change first; redo does them again", () => {
  const e = editor();
  e.grid.set([1, 2, 3]);
  const step = [[0, 1, 9], [1, 2, 8], [0, 9, 7]];
  for (const [i, , t] of step) e.grid[i] = t;
  assert.ok(e.hist.push(step));
  e.hist.undo();
  assert.deepEqual([...e.grid.slice(0, 3)], [1, 2, 3]);
  e.hist.redo();
  assert.deepEqual([...e.grid.slice(0, 3)], [7, 8, 3]);
  assert.equal(e.drawn, 2);
  assert.equal(e.hist.undo(), step);
  assert.equal(e.hist.undo(), null, "nothing more to undo");
});

test("a recolour's own text replaces the status line on undo and on redo; a step with none leaves it", () => {
  const e = editor(), step = [[3, 5, 6]];
  step.undone = "Recolour undone: 1 wall tile back in Red."; step.redone = "Recoloured 1 wall tile to Blue.";
  e.grid[3] = 6; e.hist.push(step);
  e.hist.undo();
  assert.deepEqual(e.said, [step.undone]);
  e.hist.redo();
  assert.deepEqual(e.said, [step.undone, step.redone]);
  const plain = [[4, 0, 1]]; e.grid[4] = 1; e.hist.push(plain);
  e.hist.undo();
  assert.equal(e.said.length, 2, "no text for a plain stroke");
});

test("a new step clears what could be redone; an empty one is ignored; labels come and go with their step", () => {
  const e = editor();
  e.hist.push([[0, 0, 1]]); e.grid[0] = 1; e.hist.undo();
  assert.equal(e.hist.redoStack.length, 1);
  assert.equal(e.hist.push([]), false);
  assert.equal(e.hist.redoStack.length, 1, "an empty step clears nothing");
  const lab = []; lab.labels = [["a"], ["a", "b"]]; e.labels = ["a", "b"];
  assert.ok(e.hist.push(lab));
  assert.equal(e.hist.redoStack.length, 0);
  e.hist.undo(); assert.deepEqual(e.labels, ["a"]);
  e.hist.redo(); assert.deepEqual(e.labels, ["a", "b"]);
});

test("the page wires undo and redo through the history: buttons, keys, and the retile and recolour steps' texts", () => {
  assert.match(page, /import \{ history, applyTiles \} from "\.\/history\.js";/);
  assert.match(page, /const hist = history\(\{/);
  assert.match(page, /const undo = \(\) => hist\.undo\(\), redo = \(\) => hist\.redo\(\);/);
  assert.match(page, /\$\("undo"\)\.addEventListener\("click", undo\);/);
  assert.match(page, /\$\("redo"\)\.addEventListener\("click", redo\);/);
  assert.match(page, /e\.shiftKey\) redo\(\); else undo\(\);/);
  // both retiles say what undo did, so the status line no longer says "Recoloured" after it
  assert.match(page, /step\.undone = `Recolour undone: /);
  assert.match(page, /step\.undone = `Retile undone: /);
  assert.equal((page.match(/step\.redone = done;/g) || []).length, 3, "retile, refill and recolour");
  assert.ok(!/function undo\(\) \{/.test(page), "no second undo of its own");
});

test("the generator's Wildness and layouts reach Base duel, and a mirrored fallback is said", () => {
  assert.match(html, /<input type="range" id="genwild" min="0" max="1" step="0.25" value="0.5">/);
  assert.match(html, /<option value="balanced">two bases, each its own<\/option>/);
  assert.match(page, /wild: Number\(\$\("genwild"\)\.value\)/);
  assert.match(page, /\$\("genwildrow"\)\.hidden = !\(base && base\.layouts\)/);
  assert.match(page, /g\.plan\.mirrored \? "No second base with a main path as long was found, so Blue's base mirrors Red's. "/);
});
