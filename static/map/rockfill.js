// Hollowing and refilling a map's rock for the map editor's Fill choice (website#332). Rock is the plain
// wall tiles (1-161). "Empty" hollows it: a wall tile with wall on all eight sides is inside the rock,
// so it is emptied, leaving a band one tile deep round the open space and round any special in it.
// "Flat" and "with details" fill it back: a sealed pocket (open tiles walled in on every side, off the map's edge, with no label in it
// and not the map's biggest open space) is rock that was hollowed, so it is filled. Both return the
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
 * Fills sealed pockets with wall: open regions (4-connected empty tiles) that don't touch the map's
 * edge, whose every neighbour outside them is a plain wall, that hold no labelled tile (kept(x, y)),
 * and that aren't the map's biggest open region. Each pocket takes `tileFor(i)` for its tiles, i an
 * index of a wall beside it (the caller gives the inside piece of that wall's set).
 */
export function refill(grid, kept = () => false, tileFor = (i) => grid[i]) {
  const seen = new Uint8Array(N * N), regions = [];
  for (let s = 0; s < N * N; s++) {
    if (grid[s] || seen[s]) continue;
    const cells = [s], q = [s];
    let sealed = true, wall = -1;
    seen[s] = 1;
    while (q.length) {
      const i = q.pop(), x = i % N, y = (i - x) / N;
      if (x === 0 || y === 0 || x === N - 1 || y === N - 1) sealed = false;
      if (sealed && kept(x, y)) sealed = false;
      for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, y > 0 ? i - N : -1, y < N - 1 ? i + N : -1]) {
        if (j < 0) continue;
        const t = grid[j];
        if (!t) { if (!seen[j]) { seen[j] = 1; q.push(j); cells.push(j); } }
        else if (!isPlainWall(t)) sealed = false;
        else wall = j;
      }
    }
    regions.push({ cells, sealed: sealed && wall >= 0, wall });
  }
  const biggest = regions.reduce((b, r) => (!b || r.cells.length > b.cells.length ? r : b), null);
  const out = [];
  for (const r of regions) if (r.sealed && r !== biggest) { const t = tileFor(r.wall); for (const i of r.cells) out.push([i, 0, t]); }
  for (const [i, , t] of out) grid[i] = t;
  return out;
}
