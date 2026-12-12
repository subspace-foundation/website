// Pen-drawn bases (website#265): a compact block closed by its own wall, with 1-tile inner walls, and
// inside it essentially one long winding corridor to a goal room, like the bases of the classic
// base-collection maps. Base duel and Base pack build their maps from these. Pure functions over
// plain data, in tiles; works in the browser and in Node.
//
// A base is a lattice of cells. Column cx is cw[cx] tiles wide and row cy is rh[cy] tiles high, with a
// 1-tile wall between neighbours and round the outside; the widths vary a little, so the corridor does
// too. One walk through the cells is the main path; cells it misses become dead-end alcoves; now and
// then a wall between two passes of the path opens, a short bypass. With symmetry each half has its own
// path from its own entrance to a goal room in the middle, and the other half is its exact image.
import { rng } from "./grid.js";

/** Tile values in a base's grid. */
export const OPEN = 0, WALL = 1, OUTSIDE = 2;
/** The mean number of extra links per half for each `loops` setting. */
export const LOOPS = { none: 0, rare: 0.25, some: 1 };
export const SHAPES = ["rect", "round", "oct", "heart"];
export const SYMMETRIES = ["free", "mirror", "point"];
/** The narrowest gap a base may have at a given width setting: 6 tiles, unless an owner sets less. */
export const minGap = (width) => Math.min(6, width);

// right, down, left, up: also the `face` and entrance side numbers
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Which cells of an nx x ny lattice are inside the shape. */
export function shapeMask(shape, nx, ny) {
  const m = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const u = ((x + 0.5) / nx) * 2 - 1, v = ((y + 0.5) / ny) * 2 - 1;
    let ok = true;
    if (shape === "round") ok = u * u + v * v <= 1.08;
    else if (shape === "oct") ok = Math.abs(u) + Math.abs(v) <= 1.45;
    else if (shape === "heart") { const X = u * 1.15, Y = -v * 1.2 + 0.25; ok = Math.pow(X * X + Y * Y - 1, 3) - X * X * Y * Y * Y <= 0.02; }
    m[y * nx + x] = ok ? 1 : 0;
  }
  return m;
}

/** The turns of a cell path: +1 one way, -1 the other, for each corner. */
function turns(p, nx) {
  const out = [];
  for (let i = 2; i < p.length; i++) {
    const [a, b, c] = [p[i - 2], p[i - 1], p[i]];
    const ax = (b % nx) - (a % nx), ay = Math.floor(b / nx) - Math.floor(a / nx), bx = (c % nx) - (b % nx), by = Math.floor(c / nx) - Math.floor(b / nx);
    const cr = Math.sign(ax * by - ay * bx);
    if (cr) out.push(cr);
  }
  return out;
}
/** How many runs of `n` or more same-way turns in a row a cell path has (a spiral is one long run). */
export function spiralRuns(p, nx, n = 4) {
  let run = 0, last = 0, runs = 0;
  for (const t of turns(p, nx)) {
    run = t === last ? run + 1 : 1; last = t;
    if (run === n) runs++;
  }
  return runs;
}

/**
 * One base. options:
 *   width 5-10 (default 7): corridor width in tiles; vary (default true): each column and row width +-1,
 *     never under 6 unless width is, and about 1 in 10 a straight 3 tiles wider;
 *   nx, ny (default 9 x 9): cells across and down (a mirrored base gets an even nx, a point one an even ny);
 *   shape rect|round|oct|heart; sym free|mirror|point; loops none|rare|some (default rare);
 *   curve 0-1 (the Walls slider: corners cut a few at a time, then all, longer, then rounded; cornerStyle);
 *   face 0-3 (right, down, left, up: the side the entrances open on; default down); tries (default 160).
 * Returns { W, H, a (OPEN, WALL or OUTSIDE per tile), nx, ny, cw, rh, X0, Y0, mask, width, sym,
 *   paths: [{ cells, points (tile centres), tiles (length in tiles) }], goal: { cells, x, y, w, h },
 *   entrances: [{ cell, side, x, y, w, h }], alcoves: [[cell]], links: [[cell, cell]], centre(cell) }.
 */
export function makeBase(seed, options = {}) {
  const width = Math.max(5, Math.min(10, Math.round(options.width ?? 7)));
  const shape = SHAPES.includes(options.shape) ? options.shape : "rect";
  const sym = SYMMETRIES.includes(options.sym) ? options.sym : "free";
  const loops = LOOPS[options.loops] ?? LOOPS.rare;
  const curve = options.curve ?? 0, face = (options.face ?? 1) & 3, vary = options.vary !== false, tries = options.tries ?? 160;
  const nx0 = Math.max(3, Math.round(options.nx ?? 9)), ny0 = Math.max(3, Math.round(options.ny ?? 9));
  const nx = sym === "mirror" ? nx0 + (nx0 % 2) : nx0, ny = sym === "point" ? ny0 + (ny0 % 2) : ny0;
  const rand = rng((seed >>> 0) * 7919 + 17), mask = shapeMask(shape, nx, ny), idx = (x, y) => y * nx + x;
  const inMask = (x, y) => x >= 0 && y >= 0 && x < nx && y < ny && mask[idx(x, y)] === 1;
  const twinXY = (x, y) => (sym === "mirror" ? [nx - 1 - x, y] : sym === "point" ? [nx - 1 - x, ny - 1 - y] : [x, y]);
  const twin = (c) => { const [x, y] = twinXY(c % nx, Math.floor(c / nx)); return idx(x, y); };
  // a symmetric base keeps only the cells whose image is in the shape too (a heart turned 180 degrees isn't a heart)
  if (sym !== "free") { const m0 = mask.slice(); for (let c = 0; c < m0.length; c++) mask[c] = m0[c] & m0[twin(c)]; }

  // the goal room of a symmetric base: the 2 x 2 (or 2 x 1) cells at the middle
  let goal = [];
  if (sym !== "free") {
    const gx = new Set([Math.floor((nx - 1) / 2), Math.ceil((nx - 1) / 2)]), gy = new Set([Math.floor((ny - 1) / 2), Math.ceil((ny - 1) / 2)]);
    for (const y of gy) for (const x of gx) if (inMask(x, y)) goal.push(idx(x, y));
  }
  const isGoal = (c) => goal.includes(c);
  // the half a symmetric walk may use
  const inDomain = (x, y) => {
    if (!inMask(x, y) || isGoal(idx(x, y))) return false;
    if (sym === "mirror") return x < nx / 2;
    if (sym === "point") return y < ny / 2;
    return true;
  };
  const onEdge = (x, y) => DIRS.some(([dx, dy]) => !inMask(x + dx, y + dy));
  const onFace = (x, y) => !inMask(x + DIRS[face][0], y + DIRS[face][1]);
  const domain = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (inDomain(x, y)) domain.push([x, y]);

  // one walk: fewest onward moves first, a bonus for going straight, some noise; then grown into the
  // free cells beside it
  const straight = 0.3 + rand() * 0.6, noise = 1.2 + rand() * 0.8;
  function walk(start) {
    const seen = new Set([idx(...start)]), path = [start];
    let dir = -1;
    for (;;) {
      const [x, y] = path[path.length - 1], cand = [];
      DIRS.forEach(([dx, dy], k) => {
        const X = x + dx, Y = y + dy;
        if (!inDomain(X, Y) || seen.has(idx(X, Y))) return;
        let free = 0;
        for (const [ex, ey] of DIRS) if (inDomain(X + ex, Y + ey) && !seen.has(idx(X + ex, Y + ey))) free++;
        cand.push({ X, Y, k, s: free + (k === dir ? -straight : 0) + rand() * noise });
      });
      if (!cand.length) break;
      cand.sort((a, b) => a.s - b.s);
      const c = cand[0];
      dir = c.k; seen.add(idx(c.X, c.Y)); path.push([c.X, c.Y]);
    }
    return path;
  }
  // where two steps a-b run beside two free cells c-d, detour a-c-d-b: still one path
  function grow(path) {
    const seen = new Set(path.map(([x, y]) => idx(x, y)));
    for (let grew = true; grew;) {
      grew = false;
      for (let i = 0; i + 1 < path.length; i++) {
        const [ax, ay] = path[i], [bx, by] = path[i + 1], px = by - ay, py = ax - bx;
        for (const s of rand() < 0.5 ? [1, -1] : [-1, 1]) {
          const c = [ax + px * s, ay + py * s], d = [bx + px * s, by + py * s];
          if (inDomain(...c) && inDomain(...d) && !seen.has(idx(...c)) && !seen.has(idx(...d))) {
            seen.add(idx(...c)); seen.add(idx(...d)); path.splice(i + 1, 0, c, d); grew = true; break;
          }
        }
      }
    }
    return path;
  }
  // a free base's path starts at its entrance, on the face near its middle; a symmetric one's starts
  // beside the goal room and must end on the outer edge (it is reversed below, entrance first)
  let starts;
  if (sym !== "free") starts = domain.filter(([x, y]) => DIRS.some(([dx, dy]) => isGoal(idx(x + dx, y + dy))));
  else {
    const along = (x, y) => (face % 2 ? Math.abs(x - (nx - 1) / 2) / nx : Math.abs(y - (ny - 1) / 2) / ny);
    starts = domain.filter(([x, y]) => onFace(x, y) && along(x, y) <= 0.2);
    if (!starts.length) starts = domain.filter(([x, y]) => onFace(x, y));
    if (!starts.length) starts = domain.filter(([x, y]) => onEdge(x, y));
  }
  if (!starts.length || !domain.length) throw new Error(`a ${shape} base of ${nx} x ${ny} cells has no room for a path`);
  let best = null;
  // the tries, and as many again (up to three times) while the best covers under 90% of the cells
  for (let t = 0; t < tries || (t < tries * 3 && (!best || best.p.length < 0.9 * domain.length)); t++) {
    let p = walk(starts[Math.floor(rand() * starts.length)]);
    if (sym !== "free" && !onEdge(...p[p.length - 1])) {
      // a symmetric path must end at the outer wall: back to its last cell there, then grown again
      let i = p.length - 1;
      while (i >= 0 && !onEdge(...p[i])) i--;
      if (i < 0) continue;
      p = p.slice(0, i + 1);
    }
    p = grow(p);
    const end = p[p.length - 1];
    const cells = p.map(([x, y]) => idx(x, y)), ts = turns(cells, nx);
    const L = ts.filter((v) => v > 0).length, R = ts.length - L;
    let score = p.length / domain.length + 1.2 * Math.min(L, R) / Math.max(1, ts.length) - 0.04 * spiralRuns(cells, nx, 3) - 0.5 * Math.max(0, spiralRuns(cells, nx, 4) - 2);
    if (sym === "free") score += 0.04 * Math.min(end[0], nx - 1 - end[0], end[1], ny - 1 - end[1]); // its goal deep inside
    else if (sym === "point" ? onFace(...end) || onFace(...twinXY(...end)) : onFace(...end)) score += 0.3;
    if (!best || score > best.score) best = { p, score };
  }
  if (!best) throw new Error(`no path reaches the edge of a ${shape} ${sym} base of ${nx} x ${ny} cells`);
  let main = best.p.map(([x, y]) => idx(x, y));
  if (sym !== "free") main = main.reverse();

  const open = new Set(), key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`), link = (a, b) => open.add(key(a, b));
  const onPath = new Map();
  main.forEach((c, i) => { onPath.set(c, i); if (i) link(main[i - 1], c); });
  if (sym === "free") goal = [main[main.length - 1]];
  else {
    const g = main[main.length - 1], gx = g % nx, gy = Math.floor(g / nx);
    link(g, goal.find((c) => DIRS.some(([dx, dy]) => idx(gx + dx, gy + dy) === c)));
    for (const a of goal) for (const b of goal) if (a < b && (b - a === 1 || b - a === nx)) link(a, b);
  }
  // the cells the walk missed: each group joins the path's latest pass beside it, as a short dead end
  const done = new Set(), alcoves = [];
  for (const [x, y] of domain) {
    const c0 = idx(x, y);
    if (onPath.has(c0) || done.has(c0)) continue;
    const comp = [c0], q = [c0];
    done.add(c0);
    while (q.length) {
      const c = q.pop(), cx = c % nx, cy = Math.floor(c / nx);
      for (const [dx, dy] of DIRS) {
        const n = idx(cx + dx, cy + dy);
        if (inDomain(cx + dx, cy + dy) && !onPath.has(n) && !done.has(n)) { done.add(n); comp.push(n); q.push(n); }
      }
    }
    const doors = [];
    for (const c of comp) for (const [dx, dy] of DIRS) {
      const X = (c % nx) + dx, Y = Math.floor(c / nx) + dy, n = idx(X, Y);
      if (inDomain(X, Y) && onPath.has(n)) doors.push({ c, n, i: onPath.get(n) });
    }
    if (!doors.length) continue;
    doors.sort((a, b) => b.i - a.i);
    link(doors[0].n, doors[0].c);
    const inC = new Set(comp), seen = new Set([doors[0].c]), stack = [doors[0].c], cells = [doors[0].c];
    while (stack.length) {
      const c = stack[stack.length - 1], cx = c % nx, cy = Math.floor(c / nx);
      const nb = DIRS.map(([dx, dy]) => idx(cx + dx, cy + dy)).filter((n, k) => inC.has(n) && !seen.has(n) && inDomain(cx + DIRS[k][0], cy + DIRS[k][1]));
      if (!nb.length) { stack.pop(); continue; }
      const n = nb[Math.floor(rand() * nb.length)];
      seen.add(n); link(c, n); stack.push(n); cells.push(n);
    }
    alcoves.push(cells);
  }
  // now and then a short bypass: the wall between two passes of the path 6-24 cells apart along it
  const cand = [];
  for (const [c, i] of onPath) for (const [dx, dy] of DIRS) {
    const X = (c % nx) + dx, Y = Math.floor(c / nx) + dy, n = idx(X, Y);
    if (!inDomain(X, Y) || !onPath.has(n) || n < c) continue;
    const j = onPath.get(n);
    if (Math.abs(i - j) >= 6 && Math.abs(i - j) <= 24) cand.push([c, n]);
  }
  cand.sort((a, b) => a[0] - b[0] || a[1] - b[1]); // Map order is insertion order; keep the draw stable
  let k = 0;
  if (loops > 0) { const L = Math.exp(-loops); let p = rand(); while (p > L) { k++; p *= rand(); } }
  const links = [];
  for (let t = 0; t < k && cand.length; t++) { const [a, b] = cand.splice(Math.floor(rand() * cand.length), 1)[0]; link(a, b); links.push([a, b]); }

  // the other half: the image of everything
  const paths = [main];
  if (sym !== "free") {
    for (const kk of [...open]) { const [a, b] = kk.split("|").map(Number); link(twin(a), twin(b)); }
    paths.push(main.map(twin));
    alcoves.push(...alcoves.map((al) => al.map(twin)));
    links.push(...links.map(([a, b]) => [twin(a), twin(b)]));
  }
  // entrances: the outer side of each path's first cell, the asked-for side if it can be
  // (the other half's is the image of the first, so the halves match tile for tile)
  const c0 = paths[0][0], x0 = c0 % nx, y0 = Math.floor(c0 / nx);
  const outs = [0, 1, 2, 3].filter((s) => !inMask(x0 + DIRS[s][0], y0 + DIRS[s][1]));
  const side0 = outs.includes(face) ? face : outs.includes((face + 2) & 3) ? (face + 2) & 3 : outs[0];
  const entrances = [{ cell: c0, side: side0 }];
  if (sym === "mirror") entrances.push({ cell: paths[1][0], side: side0 % 2 ? side0 : (side0 + 2) & 3 });
  if (sym === "point") entrances.push({ cell: paths[1][0], side: (side0 + 2) & 3 });

  // corridor widths: each column and row its own, kept symmetric so the halves match tile for tile
  const wrand = rng((seed >>> 0) * 31 + 5), lo = width >= 6 ? Math.max(6, width - 1) : width;
  const widths = (n, symm) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      if (symm && i >= n - i) { out.push(out[n - 1 - i]); continue; }
      const r = wrand();
      out.push(!vary ? width : r < 0.1 ? width + 3 : Math.max(lo, width + (r < 0.4 ? -1 : r < 0.75 ? 0 : 1)));
    }
    return out;
  };
  const cw = widths(nx, sym !== "free"), rh = widths(ny, sym === "point");
  return draw({ nx, ny, cw, rh, mask, open, paths, goal, entrances, alcoves, links, curve, width, sym, shape });
}

/**
 * How the Walls slider shapes a base's corners at `curve` (0-1): { share, size, round, outer }.
 * Above 0, a growing share of the concave corners of the open space is cut at 45 degrees (one tile);
 * from 0.35 every one is, and the cuts grow longer; from 0.7 they become rounded, wider as it rises.
 * The base's own outer corners are cut from 0.35.
 */
export function cornerStyle(curve) {
  const c = Math.max(0, Math.min(1, curve || 0));
  if (c <= 0) return { share: 0, size: 0, round: false, outer: false };
  if (c < 0.35) return { share: c / 0.35, size: 1, round: false, outer: false };
  if (c < 0.7) return { share: 1, size: Math.min(3, 1 + Math.floor((c - 0.35) / 0.35 * 3 + 1e-9)), round: false, outer: true };
  return { share: 1, size: 5 + Math.round((c - 0.7) / 0.3 * 3), round: true, outer: true };
}
// a small integer hash of a tile, for picking which corners a low slider cuts
const tileHash = (x, y) => { let h = (x * 374761393 + y * 668265263) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/**
 * Cuts the base's corners as the Walls slider says (cornerStyle). A cut fills open tiles in the corner
 * of a room: a 45-degree triangle of `size` tiles, or the part outside a quarter circle. It never
 * leaves a cell narrower than the narrowest gap allowed, so a cut is only as big as the cell's room
 * over that gap. Which corners a low slider cuts is chosen by tile, the same at a tile and its
 * symmetric image, so mirrored and point bases stay exact images.
 */
function cutCorners(a, W, H, b, X0, Y0) {
  const st = cornerStyle(b.curve);
  if (!st.share) return;
  const { nx, ny, cw, rh } = b, at = (x, y) => y * W + x, m = minGap(b.width);
  const colOf = new Int16Array(W).fill(-1), rowOf = new Int16Array(H).fill(-1);
  for (let i = 0; i < nx; i++) for (let x = X0[i] + 1; x < X0[i + 1]; x++) colOf[x] = i;
  for (let i = 0; i < ny; i++) for (let y = Y0[i] + 1; y < Y0[i + 1]; y++) rowOf[y] = i;
  // the image of a tile under the base's symmetry
  const img = (x, y) => (b.sym === "mirror" ? [W - 1 - x, y] : b.sym === "point" ? [W - 1 - x, H - 1 - y] : [x, y]);
  const picked = (x, y) => { if (st.share >= 1) return true; const [ix, iy] = img(x, y); return Math.min(tileHash(x, y), tileHash(ix, iy)) < st.share; };
  const cut = new Set();
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (a[at(x, y)] !== OPEN || colOf[x] < 0 || rowOf[y] < 0) continue;
    const room = Math.min(cw[colOf[x]], rh[rowOf[y]]) - m;
    if (room < 1 || !picked(x, y)) continue;
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      // a concave corner: wall on both sides and between them, open the other way
      if (!(a[at(x + dx, y)] === WALL && a[at(x, y + dy)] === WALL && a[at(x + dx, y + dy)] === WALL && a[at(x - dx, y)] === OPEN && a[at(x, y - dy)] === OPEN)) continue;
      // as long as both walls run straight beside it, up to the cut's size
      let run = st.size;
      for (let k = 1; k < run; k++) if (a[at(x + dx, y - dy * k)] !== WALL || a[at(x - dx * k, y + dy)] !== WALL) { run = k; break; }
      for (const [i, j] of cornerCut(st, Math.min(room, run))) {
        const tx = x - dx * i, ty = y - dy * j;
        if (a[at(tx, ty)] === OPEN && colOf[tx] === colOf[x] && rowOf[ty] === rowOf[y]) cut.add(at(tx, ty));
      }
    }
  }
  for (const i of cut) a[i] = WALL;
  if (!st.outer) return;
  const out = (x, y) => x < 0 || y < 0 || x >= W || y >= H || a[at(x, y)] === OUTSIDE, corner = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[at(x, y)] === WALL) {
    const o = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => out(x + dx, y + dy));
    // two outside neighbours at right angles, the other two wall: an outer corner
    if (((o[0] || o[1]) && (o[2] || o[3])) && o.filter(Boolean).length === 2 && !(o[0] && o[1]) && !(o[2] && o[3])) corner.push(at(x, y));
  }
  for (const i of corner) a[i] = OUTSIDE;
}

/**
 * The tiles [i, j] a corner cut fills, counted from the corner, inside a box of `box` x `box` tiles: a
 * ship of the narrowest gap still reaches every tile of a cell that a cut leaves open only when the cut
 * stays within the cell's room over that gap, so `box` is that room. A 45-degree cut is a triangle; a
 * rounded one is the part outside the widest quarter circle (radius at most the style's size) that fits
 * the box, or the box's triangle when the box is too small for a curve to read as one.
 */
export function cornerCut(st, box) {
  const tri = (r) => { const t = []; for (let j = 0; j < r; j++) for (let i = 0; i + j < r; i++) t.push([i, j]); return t; };
  if (box < 1) return [];
  if (!st.round) return tri(Math.min(st.size, box));
  for (let R = st.size; R >= 3; R--) {
    const t = [];
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) if ((R - i - 0.5) ** 2 + (R - j - 0.5) ** 2 > R * R) t.push([i, j]);
    if (t.every(([i, j]) => i < box && j < box) && t.length >= tri(Math.min(3, box)).length) return t;
  }
  return tri(Math.min(3, box));
}

/** The base in tiles. */
function draw(b) {
  const { nx, ny, cw, rh, mask, open } = b, X0 = [0], Y0 = [0];
  for (let i = 0; i < nx; i++) X0.push(X0[i] + cw[i] + 1);
  for (let i = 0; i < ny; i++) Y0.push(Y0[i] + rh[i] + 1);
  const W = X0[nx] + 1, H = Y0[ny] + 1, a = new Uint8Array(W * H).fill(OUTSIDE), at = (x, y) => y * W + x;
  const isOpen = (c1, c2) => open.has(c1 < c2 ? `${c1}|${c2}` : `${c2}|${c1}`);
  const cellIn = (x, y) => x >= 0 && y >= 0 && x < nx && y < ny && mask[y * nx + x] === 1;
  const centre = (c) => { const x = c % nx, y = Math.floor(c / nx); return [X0[x] + 1 + cw[x] / 2, Y0[y] + 1 + rh[y] / 2]; };
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) if (cellIn(cx, cy))
    for (let y = Y0[cy]; y <= Y0[cy + 1]; y++) for (let x = X0[cx]; x <= X0[cx + 1]; x++) a[at(x, y)] = WALL;
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) if (cellIn(cx, cy)) {
    for (let y = Y0[cy] + 1; y < Y0[cy + 1]; y++) for (let x = X0[cx] + 1; x < X0[cx + 1]; x++) a[at(x, y)] = OPEN;
    const c = cy * nx + cx;
    if (cx + 1 < nx && isOpen(c, c + 1)) for (let y = Y0[cy] + 1; y < Y0[cy + 1]; y++) a[at(X0[cx + 1], y)] = OPEN;
    if (cy + 1 < ny && isOpen(c, c + nx)) for (let x = X0[cx] + 1; x < X0[cx + 1]; x++) a[at(x, Y0[cy + 1])] = OPEN;
  }
  // entrances: the outer wall opened across the cell
  const entrances = b.entrances.map((e) => {
    const cx = e.cell % nx, cy = Math.floor(e.cell / nx);
    const r = e.side % 2 === 0
      ? { x: e.side === 0 ? X0[cx + 1] : X0[cx], y: Y0[cy] + 1, w: 1, h: rh[cy] }
      : { x: X0[cx] + 1, y: e.side === 1 ? Y0[cy + 1] : Y0[cy], w: cw[cx], h: 1 };
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) a[at(x, y)] = OPEN;
    return { ...e, ...r };
  });
  // the Walls slider toward curved, step by step (corners), cutCorners below
  cutCorners(a, W, H, b, X0, Y0);
  const gx = b.goal.map((c) => c % nx), gy = b.goal.map((c) => Math.floor(c / nx));
  const goal = { cells: b.goal, x: X0[Math.min(...gx)] + 1, y: Y0[Math.min(...gy)] + 1 };
  goal.w = X0[Math.max(...gx) + 1] - goal.x; goal.h = Y0[Math.max(...gy) + 1] - goal.y;
  const paths = b.paths.map((cells) => {
    const points = cells.map(centre);
    let tiles = 0;
    for (let i = 1; i < points.length; i++) tiles += Math.abs(points[i][0] - points[i - 1][0]) + Math.abs(points[i][1] - points[i - 1][1]);
    return { cells, points, tiles: Math.round(tiles) };
  });
  return { W, H, a, nx, ny, cw, rh, X0, Y0, mask, width: b.width, sym: b.sym, shape: b.shape, curve: b.curve, paths, goal, entrances, alcoves: b.alcoves, links: b.links, open, centre };
}
