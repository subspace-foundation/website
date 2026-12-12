// Hollowing and refilling a map's rock for the map editor's Fill choice (website#332). Rock is the plain
// wall tiles (1-161). "Empty" hollows it: a wall tile with wall on all eight sides is inside the rock,
// so it is emptied, leaving a band one tile deep round the open space and round any special in it.
// "Flat" and "with details" fill back only what was hollowed (by the editor, or by the generator for a
// map it made), where it is still empty and still sealed: a room drawn by hand stays open. Both return the
// changes as [index, old, new], applied to grid, for one undo step; the caller retiles the walls round
// them. Plain module: no DOM.

const N = 1024;
const isPlainWall = (t) => t >= 1 && t <= 161;

/** Empties every plain wall tile with plain wall on all eight sides (a special keeps its wall round it). */
export function hollow(grid) {
  const out = [];
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x;
    if (!isPlainWall(grid[i])) continue;
    let inner = true;
    for (let dy = -1; dy <= 1 && inner; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && !isPlainWall(grid[i + dy * N + dx])) { inner = false; break; }
    if (inner) out.push([i, grid[i], 0]);
  }
  for (const [i] of out) grid[i] = 0;
  return out;
}

/**
 * Fills back rock the editor hollowed: of `cells` (indices it emptied), those still empty whose open
 * region (4-connected empty tiles) is still sealed: off the map's edge, every neighbour outside it a
 * plain wall, no labelled tile in it (kept(x, y)), and not the map's biggest open region. A room drawn
 * by hand is never among `cells`, so it stays open. Each cell takes `tileFor(i)`, i the index of a
 * wall beside its region (the caller gives the inside piece of that wall's set).
 */
export function refill(grid, cells, kept = () => false, tileFor = (i) => grid[i]) {
  const want = new Set();
  for (const i of cells) if (!grid[i]) want.add(i);
  if (!want.size) return [];
  const seen = new Uint8Array(N * N), out = [];
  let biggest = 0;
  // the biggest open region: the open space round everything, never filled
  for (let s = 0; s < N * N; s++) {
    if (grid[s] || seen[s]) continue;
    const q = [s]; let n = 0; seen[s] = 1;
    while (q.length) { const i = q.pop(), x = i % N; n++; for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) if (j >= 0 && j < N * N && !grid[j] && !seen[j]) { seen[j] = 1; q.push(j); } }
    if (n > biggest) biggest = n;
  }
  seen.fill(0);
  for (const s of want) {
    if (seen[s]) continue;
    const region = [s], q = [s];
    let sealed = true, wall = -1;
    seen[s] = 1;
    while (q.length) {
      const i = q.pop(), x = i % N, y = (i - x) / N;
      if (x === 0 || y === 0 || x === N - 1 || y === N - 1) sealed = false;
      if (sealed && kept(x, y)) sealed = false;
      for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, y > 0 ? i - N : -1, y < N - 1 ? i + N : -1]) {
        if (j < 0) continue;
        const t = grid[j];
        if (!t) { if (!seen[j]) { seen[j] = 1; q.push(j); region.push(j); } }
        else if (!isPlainWall(t)) sealed = false;
        else wall = j;
      }
    }
    if (!sealed || wall < 0 || region.length >= biggest) continue;
    const t = tileFor(wall);
    for (const i of region) if (want.has(i)) out.push([i, 0, t]);
  }
  for (const [i, , t] of out) grid[i] = t;
  return out;
}
