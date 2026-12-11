// Cells to wall tiles for random maps (website#246). Each cell is 3 x 3 tiles. Two ways to cut the
// rock's edge at the tile step:
//   straight: the edge runs between the cells' centres the way marching squares draws it, so it is
//     horizontal, vertical or exactly 45 degrees, and a 45 degree edge comes out as a clean staircase
//     (one tile across, one tile down). Two rock cells that touch only at a corner are joined.
//   round: bilinear, as LvlGen.toTiles draws it (today's look).
// Then the rock is tidied at the tile step: one-tile spurs and notches go, and two walls never meet
// only at a corner. Pure; works in the browser and in Node.

const S = 3;
// a tile's place inside the square between four cell centres: 0, 1/3 or 2/3 of the way across
const FRAC = [2 / 3, 0, 1 / 3];

/** The rock mask (1 = rock) of a W x H cell grid at the tile step, (W*3) x (H*3), outside the map rock. */
export function rockTiles(cells, W, H, straight) {
  const TW = W * S, TH = H * S, R = new Uint8Array(TW * TH);
  const cell = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 1 : cells[y * W + x]);
  for (let ty = 0; ty < TH; ty++) for (let tx = 0; tx < TW; tx++) {
    const fx = FRAC[tx % S], fy = FRAC[ty % S], x0 = Math.round((tx + 0.5) / S - 0.5 - fx), y0 = Math.round((ty + 0.5) / S - 0.5 - fy);
    const a = cell(x0, y0), b = cell(x0 + 1, y0), c = cell(x0, y0 + 1), d = cell(x0 + 1, y0 + 1);
    let rock;
    if (!straight) rock = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy >= 0.5;
    else {
      const n = a + b + c + d;
      if (n === 0 || n === 4) rock = !!n;
      else if (n === 2 && a === d) {
        // a saddle: the rock joins across it in a 45 degree band, the open corners keep their triangles
        const [p, q] = a ? [[1, 0], [0, 1]] : [[0, 0], [1, 1]];
        rock = Math.abs(fx - p[0]) + Math.abs(fy - p[1]) >= 0.5 && Math.abs(fx - q[0]) + Math.abs(fy - q[1]) >= 0.5;
      }
      else if (n === 2) rock = a === b ? (fy < 0.5 ? !!a : !!c) : fx < 0.5 ? !!a : !!b; // a straight edge half way
      else {
        // one corner differs: it gets the triangle cut by the 45 degree line through the edge midpoints
        const odd = n === 1 ? 1 : 0, ox = a === odd ? 0 : b === odd ? 1 : c === odd ? 0 : 1, oy = a === odd || b === odd ? 0 : 1;
        const inCorner = Math.abs(fx - ox) + Math.abs(fy - oy) < 0.5;
        rock = inCorner ? !!odd : !odd;
      }
    }
    R[ty * TW + tx] = rock ? 1 : 0;
  }
  return R;
}

/**
 * Tidies a rock mask in place: a rock tile with rock on at most one side goes (a spur's tip); an open
 * tile with rock on three or four sides fills (a notch); a rock tile one tile thick between open tiles
 * gets the open tile on its emptier side filled; two rock tiles that meet only at a corner are joined.
 * `keep(i)` marks tiles to leave alone. Returns how many tiles it changed.
 */
export function tidyRock(R, TW, TH, keep = () => false) {
  const at = (x, y) => (x < 0 || y < 0 || x >= TW || y >= TH ? 1 : R[y * TW + x]);
  const rock8 = (x, y) => { let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(x + dx, y + dy)) n++; return n; };
  let changed = 0;
  for (let pass = 0; pass < 8; pass++) {
    let n = 0;
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
      const i = y * TW + x;
      if (keep(i)) continue;
      const N = at(x, y - 1), E = at(x + 1, y), Sx = at(x, y + 1), Wx = at(x - 1, y), sides = N + E + Sx + Wx;
      if (R[i]) {
        if (sides <= 1) { R[i] = 0; n++; continue; }
        // one tile thick: fill the open neighbour with more rock round it
        let fill = null;
        if (!N && !Sx) fill = rock8(x, y - 1) >= rock8(x, y + 1) ? [x, y - 1] : [x, y + 1];
        else if (!E && !Wx) fill = rock8(x + 1, y) >= rock8(x - 1, y) ? [x + 1, y] : [x - 1, y];
        if (fill && !keep(fill[1] * TW + fill[0])) { R[fill[1] * TW + fill[0]] = 1; n++; }
      } else if (sides >= 3) { R[i] = 1; n++; }
    }
    // corner-only touches: fill the open tile of the pair with more rock round it
    for (let y = 0; y < TH - 1; y++) for (let x = 0; x < TW - 1; x++) {
      const a = R[y * TW + x], b = R[y * TW + x + 1], c = R[(y + 1) * TW + x], d = R[(y + 1) * TW + x + 1];
      if (a + b + c + d !== 2 || a !== d) continue;
      const [p, q] = a ? [[x + 1, y], [x, y + 1]] : [[x, y], [x + 1, y + 1]];
      const f = rock8(...p) >= rock8(...q) ? p : q, j = f[1] * TW + f[0];
      if (!keep(j)) { R[j] = 1; n++; }
    }
    changed += n;
    if (!n) break;
  }
  return changed;
}

/**
 * Squares off single tile steps on a straight map, in place: a one-tile corner cut, or a one-tile
 * fillet, between two straight runs (a 45 degree edge must be at least two steps long). A tile flips
 * when two neighbouring sides of it are the other kind, and past each of those the run it would
 * join carries straight on. `keep(i)` marks tiles to leave alone. Returns how many tiles it changed.
 */
export function squareSteps(R, TW, TH, keep = () => false) {
  const at = (x, y) => (x < 0 || y < 0 || x >= TW || y >= TH ? 1 : R[y * TW + x]);
  const D = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  let changed = 0;
  for (let pass = 0; pass < 4; pass++) {
    let n = 0;
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
      const i = y * TW + x, K = R[i];
      if (keep(i)) continue;
      const other = D.map(([dx, dy]) => at(x + dx, y + dy) !== K);
      if (other.filter(Boolean).length !== 2) continue;
      for (let d = 0; d < 4; d++) {
        const e = (d + 1) % 4;
        if (!other[d] || !other[e]) continue;
        // sides d and e are the other kind. Across from e the edge must run on straight in direction d
        // for two tiles, and across from d straight on in direction e
        const [ax, ay] = D[d], [bx, by] = D[e];
        const run = (px, py, ux, uy, vx, vy) => at(px, py) === K && [1, 2].every((k) => at(px + ux * k, py + uy * k) === K && at(px + ux * k + vx, py + uy * k + vy) !== K);
        const flip = run(x - bx, y - by, ax, ay, bx, by) && run(x - ax, y - ay, bx, by, ax, ay);
        if (flip) { R[i] = K ? 0 : 1; n++; }
        break;
      }
    }
    changed += n;
    if (!n) break;
  }
  return changed;
}

/**
 * The map's wall tiles: rock within `depth` tiles of open space (or all of it), and the outer border,
 * written into a fresh N x N grid at (ox, oy), as LvlGen.toTiles lays them out.
 */
export function wallGrid(R, TW, TH, { N, ox, oy, depth, tile }) {
  const D = new Int32Array(TW * TH), BIG = 1 << 20;
  const dAt = (x, y) => (x < 0 || y < 0 || x >= TW || y >= TH ? BIG : D[y * TW + x]);
  for (let ty = 0; ty < TH; ty++) for (let tx = 0; tx < TW; tx++) {
    const i = ty * TW + tx;
    D[i] = R[i] ? Math.min(BIG, dAt(tx - 1, ty) + 1, dAt(tx, ty - 1) + 1, dAt(tx - 1, ty - 1) + 1, dAt(tx + 1, ty - 1) + 1) : 0;
  }
  for (let ty = TH - 1; ty >= 0; ty--) for (let tx = TW - 1; tx >= 0; tx--) {
    const i = ty * TW + tx;
    if (R[i]) D[i] = Math.min(D[i], dAt(tx + 1, ty) + 1, dAt(tx, ty + 1) + 1, dAt(tx + 1, ty + 1) + 1, dAt(tx - 1, ty + 1) + 1);
  }
  const grid = new Uint8Array(N * N), k = Math.min(depth, 3);
  for (let ty = 0; ty < TH; ty++) for (let tx = 0; tx < TW; tx++) {
    const i = ty * TW + tx;
    if (!R[i]) continue;
    const border = tx < k || ty < k || tx >= TW - k || ty >= TH - k;
    if (D[i] <= depth || border) grid[(oy + ty) * N + ox + tx] = tile;
  }
  return grid;
}
