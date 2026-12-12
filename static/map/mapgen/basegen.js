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
//
// Wildness (website#323) varies a base while it keeps its one main path: its outline (shapeMask),
// diagonal corridors (staircases of the path cut at 45 degrees), rooms on the path (round, octagonal,
// an island the path forks round and rejoins, a slalom, a pillar), a spiral approach to the goal and a
// wider spread of corridor widths. Every piece is kept only while a ship of the narrowest gap still
// reaches every open tile.
import { rng } from "./grid.js";

/** Tile values in a base's grid. */
export const OPEN = 0, WALL = 1, OUTSIDE = 2;
/** The mean number of extra links per half for each `loops` setting. */
export const LOOPS = { none: 0, rare: 0.25, some: 1 };
export const SHAPES = ["rect", "round", "oct", "heart"];
/** Every outline a base can have: SHAPES, which work at any symmetry, and those made for free bases
    (Base duel's), which a mirror or half-turn could cut in two. */
export const OUTLINES = [...SHAPES, "hex", "L", "T", "plus", "blob", "stepped"];
export const SYMMETRIES = ["free", "mirror", "point"];
/** The narrowest gap a base may have at a given width setting: 6 tiles, unless an owner sets less. */
export const minGap = (width) => Math.min(6, width);

// right, down, left, up: also the `face` and entrance side numbers
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Which cells of an nx x ny lattice are inside the shape. */
// With `flush` set, the face column (x = nx - 1) keeps its middle rows, so a base packed against another
// along that side meets it with a straight stretch of wall where the door goes. A shape is one piece:
// the part joined to the middle of its right side (or, failing that, its largest part).
export function shapeMask(shape, nx, ny, seed = 1, flush = false) {
  const m = new Uint8Array(nx * ny), r = rng((seed >>> 0) * 2246822519 + 3);
  // the parts of a shape that vary: which corner an L loses, which way a T points, a blob's lobes
  const q = Math.floor(r() * 4), cut = 0.05 + r() * 0.25, arm = 0.3 + r() * 0.16, tdir = Math.floor(r() * 3);
  const lobes = Array.from({ length: 3 + Math.floor(r() * 3) }, () => [r() * 1.0 - 0.5, r() * 1.0 - 0.5, 0.55 + r() * 0.3]);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const u = ((x + 0.5) / nx) * 2 - 1, v = ((y + 0.5) / ny) * 2 - 1, au = Math.abs(u), av = Math.abs(v);
    let ok = true;
    if (shape === "round") ok = u * u + v * v <= 1.08;
    else if (shape === "oct") ok = au + av <= 1.45;
    else if (shape === "heart") { const X = u * 1.15, Y = -v * 1.2 + 0.25; ok = Math.pow(X * X + Y * Y - 1, 3) - X * X * Y * Y * Y <= 0.02; }
    else if (shape === "hex") ok = av <= 0.9 && 0.6 * av + au <= 1.15;
    else if (shape === "L") ok = !((q & 1 ? u < -cut : u > cut) && (q & 2 ? v < -cut : v > cut));
    else if (shape === "T") ok = tdir === 0 ? v < -1 + 2 * arm || au < arm : tdir === 1 ? v > 1 - 2 * arm || au < arm : u > 1 - 2 * arm || av < arm;
    else if (shape === "plus") ok = au < arm || av < arm;
    else if (shape === "blob") ok = lobes.some(([cx, cy, rr]) => (u - cx) ** 2 + (v - cy) ** 2 <= rr * rr);
    else if (shape === "stepped") ok = Math.floor((1 - u) * 2) + Math.floor((1 + v) * 2) <= 4 && Math.floor((1 - u) * 2) + Math.floor((1 - v) * 2) <= 4;
    m[y * nx + x] = ok ? 1 : 0;
  }
  if (flush) for (let y = Math.floor(ny / 2 - 1); y <= Math.ceil(ny / 2); y++) if (y >= 0 && y < ny) m[y * nx + nx - 1] = 1;
  const part = (c0) => {
    const seen = new Uint8Array(nx * ny), st = [c0];
    seen[c0] = 1;
    while (st.length) { const c = st.pop(), cx = c % nx, cy = Math.floor(c / nx); for (const [dx, dy] of DIRS) { const X = cx + dx, Y = cy + dy, n = Y * nx + X; if (X >= 0 && Y >= 0 && X < nx && Y < ny && m[n] && !seen[n]) { seen[n] = 1; st.push(n); } } }
    return seen;
  };
  let keep = m[Math.floor(ny / 2) * nx + nx - 1] ? part(Math.floor(ny / 2) * nx + nx - 1) : null;
  if (!keep) for (let c = 0; c < m.length; c++) if (m[c]) { const p = part(c); if (!keep || p.reduce((t, v) => t + v, 0) > keep.reduce((t, v) => t + v, 0)) keep = p; }
  if (keep) for (let i = 0; i < m.length; i++) m[i] &= keep[i];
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
 *     never under 6 unless width is, and about 1 in 10 (more, and wider, the wilder) a straight wider;
 *   nx, ny (default 9 x 9): cells across and down (a mirrored base gets an even nx, a point one an even ny);
 *   shape (SHAPES; a free base any of OUTLINES, shapeSeed varying an L, T, plus or blob; default rect);
 *     sym free|mirror|point; loops none|rare|some
 *     (default rare); wild 0-1 (wildness, default 0); flush: the entrance on the face's outermost column
 *     or row (so a base packed against another along that side meets it there); start: a free base's
 *     entrance cell, when it is on the face; cw, rh: the column and row widths to use (another base's);
 *   curve 0-1 (the Walls slider: corners cut a few at a time, then all, longer, then rounded; cornerStyle);
 *   face 0-3 (right, down, left, up: the side the entrances open on; default down); tries (default 160).
 * Returns { W, H, a (OPEN, WALL or OUTSIDE per tile), nx, ny, cw, rh, X0, Y0, mask, width, sym,
 *   paths: [{ cells, points (tile centres), tiles (length in tiles) }], goal: { cells, x, y, w, h },
 *   entrances: [{ cell, side, x, y, w, h }], alcoves: [[cell]], links: [[cell, cell]], centre(cell) }.
 */
export function makeBase(seed, options = {}) {
  const width = Math.max(5, Math.min(10, Math.round(options.width ?? 7)));
  const sym = SYMMETRIES.includes(options.sym) ? options.sym : "free";
  const shape = OUTLINES.includes(options.shape) && (sym === "free" || SHAPES.includes(options.shape)) ? options.shape : "rect";
  const loops = LOOPS[options.loops] ?? LOOPS.rare;
  const wild = Math.max(0, Math.min(1, options.wild ?? 0)), curve = options.curve ?? 0, face = (options.face ?? 1) & 3, vary = options.vary !== false, tries = options.tries ?? 160;
  const nx0 = Math.max(3, Math.round(options.nx ?? 9)), ny0 = Math.max(3, Math.round(options.ny ?? 9));
  const nx = sym === "mirror" ? nx0 + (nx0 % 2) : nx0, ny = sym === "point" ? ny0 + (ny0 % 2) : ny0;
  const rand = rng((seed >>> 0) * 7919 + 17), mask = shapeMask(shape, nx, ny, options.shapeSeed ?? seed, !!options.flush), idx = (x, y) => y * nx + x;
  const inMask = (x, y) => x >= 0 && y >= 0 && x < nx && y < ny && mask[idx(x, y)] === 1;
  const twinXY = (x, y) => (sym === "mirror" ? [nx - 1 - x, y] : sym === "point" ? [nx - 1 - x, ny - 1 - y] : [x, y]);
  const twin = (c) => { const [x, y] = twinXY(c % nx, Math.floor(c / nx)); return idx(x, y); };
  // a symmetric base keeps only the cells whose image is in the shape too (a heart turned 180 degrees isn't a heart)
  if (sym !== "free") {
    const m0 = mask.slice();
    for (let c = 0; c < m0.length; c++) mask[c] = m0[c] & m0[twin(c)];
    // and stays one piece: the part joined to its middle
    const mid = idx(Math.floor((nx - 1) / 2), Math.floor((ny - 1) / 2)), seen = new Uint8Array(nx * ny), st = mask[mid] ? [mid] : [];
    if (st.length) {
      seen[mid] = 1;
      while (st.length) { const c = st.pop(), cx = c % nx, cy = Math.floor(c / nx); for (const [dx, dy] of DIRS) if (inMask(cx + dx, cy + dy) && !seen[idx(cx + dx, cy + dy)]) { seen[idx(cx + dx, cy + dy)] = 1; st.push(idx(cx + dx, cy + dy)); } }
      for (let c = 0; c < mask.length; c++) mask[c] &= seen[c];
    }
  }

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
    let dir = -1, prev = -1, diag = 0;
    for (;;) {
      // wildness: now and then a diagonal stretch, the walk turning one way then the other each cell
      if (wild && !diag && rand() < 0.1 * wild) diag = 3 + Math.floor(rand() * 5);
      const [x, y] = path[path.length - 1], cand = [];
      DIRS.forEach(([dx, dy], k) => {
        const X = x + dx, Y = y + dy;
        if (!inDomain(X, Y) || seen.has(idx(X, Y))) return;
        let free = 0;
        for (const [ex, ey] of DIRS) if (inDomain(X + ex, Y + ey) && !seen.has(idx(X + ex, Y + ey))) free++;
        cand.push({ X, Y, k, s: free + (k === dir ? -straight : 0) + (diag && k !== dir && k === prev ? -2.5 : 0) + rand() * noise });
      });
      if (!cand.length) break;
      cand.sort((a, b) => a.s - b.s);
      const c = cand[0];
      if (c.k !== dir) prev = dir;
      if (diag) diag--;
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
    const flush = (x, y) => !options.flush || (face === 0 ? x === nx - 1 : face === 2 ? x === 0 : face === 1 ? y === ny - 1 : y === 0);
    starts = domain.filter(([x, y]) => onFace(x, y) && flush(x, y) && along(x, y) <= 0.2);
    // a base that must open where another does (Base duel, each its own): its entrance cell is given
    if (options.start != null) { const s0 = domain.filter(([x, y]) => idx(x, y) === options.start && onFace(x, y)); if (s0.length) starts = s0; }
    if (!starts.length) starts = domain.filter(([x, y]) => onFace(x, y) && flush(x, y));
    if (!starts.length) starts = domain.filter(([x, y]) => onFace(x, y));
    if (!starts.length) starts = domain.filter(([x, y]) => onEdge(x, y));
  }
  if (!starts.length || !domain.length) throw new Error(`a ${shape} base of ${nx} x ${ny} cells has no room for a path`);
  let best = null;
  const spiral = wild > 0 && rand() < 0.35 * wild;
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
    // wildness: a spiral approach, the last stretch to the goal winding one way round it
    if (spiral) score += 0.25 * spiralRuns(cells.slice(-14), nx, 3) + 0.04 * spiralRuns(cells, nx, 4) * 4;
    // and diagonal stretches, wanted
    if (wild) score += 0.02 * wild * stairCells(cells, nx);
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
      out.push(!vary ? width : r < 0.1 + 0.3 * wild ? width + 3 + (wild ? Math.round(wild * 3 * wrand()) : 0) : Math.max(lo, width + (r < 0.4 ? -1 : r < 0.75 ? 0 : 1)));
    }
    return out;
  };
  const cw = widths(nx, sym !== "free"), rh = widths(ny, sym === "point");
  // wildness: some staircases of the path become diagonal corridors. A 45-degree corridor a ship of the
  // narrowest gap can fly needs its cells twice that gap, so their columns and rows widen to it.
  // a base that must match another tile for tile in size (Base duel, each its own) takes its widths
  if (options.cw?.length === nx && options.rh?.length === ny) { cw.splice(0, nx, ...options.cw); rh.splice(0, ny, ...options.rh); }
  else if (wild > 0) {
    const D2 = 2 * minGap(width) - 1, wr = rng((seed >>> 0) * 131 + 9);
    for (const run of stairRuns(paths[0], nx)) if (wr() < 0.35 + 0.5 * wild) for (const p of paths) for (const i of run) {
      const c = p[i], x = c % nx, y = Math.floor(c / nx);
      cw[x] = Math.max(cw[x], D2); rh[y] = Math.max(rh[y], D2);
    }
  }
  // wildness: rooms. A room is a run of consecutive cells on the main path that fills a rectangle
  // (2 x 2 up to 3 x 3): its inner walls open, so the path flows through it and nothing else changes.
  // No room takes in another pass of the path or an alcove, so it never adds a way round.
  const rooms = [];
  if (wild > 0) {
    const main0 = paths[0], used = new Set(goal);
    const shapes = wild >= 0.5 ? [[3, 3], [2, 3], [3, 2], [2, 2]] : [[2, 3], [3, 2], [2, 2]];
    const cand = [];
    for (const [kw, kh] of shapes) {
      const len = kw * kh;
      for (let i = 1; i + len < main0.length; i++) {
        const seg = main0.slice(i, i + len), xs = seg.map((c) => c % nx), ys = seg.map((c) => Math.floor(c / nx));
        const x0 = Math.min(...xs), y0 = Math.min(...ys);
        if (Math.max(...xs) - x0 + 1 !== kw || Math.max(...ys) - y0 + 1 !== kh) continue;
        cand.push({ i, len, seg, x: x0, y: y0, kw, kh, w: len });
      }
    }
    const want = Math.max(1, Math.round(wild * main0.length / 10));
    while (rooms.length < (sym === "free" ? want : 2 * want) && cand.length) {
      let tot = cand.reduce((t, r) => t + r.w, 0), pk = rand() * tot, ci = 0;
      while (pk > cand[ci].w) { pk -= cand[ci].w; ci++; }
      const r = cand.splice(ci, 1)[0];
      // rooms keep a cell of path between them, so they read as rooms on a corridor
      if (r.seg.some((c) => used.has(c) || (sym !== "free" && used.has(twin(c))))) continue;
      const cells = new Set(r.seg);
      for (const c of r.seg) for (const [dx, dy] of [[1, 0], [0, 1]]) { const d = c + dx + dy * nx; if (cells.has(d) && (c % nx) + dx < nx) link(c, d); }
      r.seg.forEach((c) => used.add(c));
      const kinds = ["pillar", "round", "island", "slalom", "oct", "plain"], kind = kinds[Math.floor(rand() * kinds.length)];
      rooms.push([r.x, r.y, r.kw, r.kh, kind]);
      if (sym !== "free") {
        const t = r.seg.map(twin), ts = new Set(t);
        for (const c of t) for (const [dx, dy] of [[1, 0], [0, 1]]) { const d = c + dx + dy * nx; if (ts.has(d) && (c % nx) + dx < nx) link(c, d); }
        t.forEach((c) => used.add(c));
        const xs = t.map((c) => c % nx), ys = t.map((c) => Math.floor(c / nx));
        rooms.push([Math.min(...xs), Math.min(...ys), r.kw, r.kh, kind]);
      }
    }
  }
  return draw({ nx, ny, cw, rh, mask, open, paths, goal, entrances, alcoves, links, curve, width, sym, shape, rooms, wild, seed });
}

/** The runs of a cell path where every cell turns, the other way each time (a staircase: a diagonal). */
export function stairRuns(p, nx, min = 3) {
  const d = (a, b) => [(b % nx) - (a % nx), Math.floor(b / nx) - Math.floor(a / nx)], runs = [];
  let run = [], last = 0;
  for (let i = 1; i + 1 < p.length; i++) {
    const [ax, ay] = d(p[i - 1], p[i]), [bx, by] = d(p[i], p[i + 1]), cr = Math.sign(ax * by - ay * bx);
    if (cr && cr !== last) { run.push(i); last = cr; }
    else { if (run.length >= min) runs.push(run); run = cr ? [i] : []; last = cr; }
  }
  if (run.length >= min) runs.push(run);
  return runs;
}
const stairCells = (p, nx) => stairRuns(p, nx).reduce((t, r) => t + r.length, 0);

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

/** Open tiles a ship of the narrowest gap can't cover (as basecheck's flyable, from every entrance). */
function stranded(a, W, H, m, entrances) {
  const P = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) P[(y + 1) * (W + 1) + x + 1] = (a[y * W + x] !== OPEN ? 1 : 0) + P[y * (W + 1) + x + 1] + P[(y + 1) * (W + 1) + x] - P[y * (W + 1) + x];
  const PW = W - m + 1, PH = H - m + 1;
  const fits = (x, y) => x >= 0 && y >= 0 && x < PW && y < PH && P[(y + m) * (W + 1) + x + m] - P[y * (W + 1) + x + m] - P[(y + m) * (W + 1) + x] + P[y * (W + 1) + x] === 0;
  const seen = new Uint8Array(Math.max(0, PW * PH)), q = [];
  for (const e of entrances) for (let y = e.y - m + 1; y <= e.y + e.h - 1; y++) for (let x = e.x - m + 1; x <= e.x + e.w - 1; x++) if (fits(x, y) && !seen[y * PW + x]) { seen[y * PW + x] = 1; q.push(y * PW + x); }
  const step = (X, Y) => { if (fits(X, Y) && !seen[Y * PW + X]) { seen[Y * PW + X] = 1; q.push(Y * PW + X); } };
  while (q.length) { const i = q.pop(), x = i % PW, y = (i / PW) | 0; step(x + 1, y); step(x, y + 1); step(x - 1, y); step(x, y - 1); }
  // a tile is covered when a reached place lies within m - 1 above and left of it: a sum over seen
  const S = new Int32Array((PW + 1) * (PH + 1));
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) S[(y + 1) * (PW + 1) + x + 1] = seen[y * PW + x] + S[y * (PW + 1) + x + 1] + S[(y + 1) * (PW + 1) + x] - S[y * (PW + 1) + x];
  const sum = (x0, y0, x1, y1) => S[y1 * (PW + 1) + x1] - S[y0 * (PW + 1) + x1] - S[y1 * (PW + 1) + x0] + S[y0 * (PW + 1) + x0];
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[y * W + x] === OPEN) {
    const x0 = Math.max(0, x - m + 1), y0 = Math.max(0, y - m + 1), x1 = Math.min(PW, x + 1), y1 = Math.min(PH, y + 1);
    if (x1 <= x0 || y1 <= y0 || !sum(x0, y0, x1, y1)) n++;
  }
  return n;
}

/** Wildness on the tiles: each room's shape (round, octagonal, island, slalom, pillar or plain) and
    the diagonal stretches' 45-degree cuts. Each piece has alternatives, biggest first; the first that
    leaves every open tile in reach of a ship of the narrowest gap, and no cell without an open tile,
    is kept. A symmetric base's pieces are drawn in one half and copied to their image tile by tile. */
function decorate(a, W, H, b, X0, Y0, entrances) {
  const { nx, cw, rh, open, wild } = b, at = (x, y) => y * W + x, m = minGap(b.width);
  const units = []; // each: a list of alternatives, the first that strands nothing is kept; each [[index, tile]]
  const roomAlts = ([x, y, kw, kh, kind]) => {
    const x0 = X0[x] + 1, x1 = X0[x + kw] - 1, y0 = Y0[y] + 1, y1 = Y0[y + kh] - 1, rw = x1 - x0 + 1, rhh = y1 - y0 + 1;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, alts = [];
    // in front of each doorway into the room a ship's depth stays open, so carving never narrows a door
    const keep = new Set();
    for (let j = 0; j < kh; j++) for (let i = 0; i < kw; i++) {
      const c = (y + j) * nx + x + i, ccx = x + i, ccy = y + j;
      for (const [dx, dy] of DIRS) {
        const X = ccx + dx, Y = ccy + dy, d = Y * nx + X;
        if (X >= x && X < x + kw && Y >= y && Y < y + kh) continue;
        if (!open.has(c < d ? `${c}|${d}` : `${d}|${c}`)) continue;
        for (let yy = Y0[ccy] + 1; yy < Y0[ccy + 1]; yy++) for (let xx = X0[ccx] + 1; xx < X0[ccx + 1]; xx++) {
          const depth = dx > 0 ? X0[ccx + 1] - xx : dx < 0 ? xx - X0[ccx] : dy > 0 ? Y0[ccy + 1] - yy : yy - Y0[ccy];
          if (depth <= m + 1) keep.add(at(xx, yy));
        }
      }
    }
    const carve = (t) => t.filter(([i]) => !keep.has(i));
    if (kind === "round") for (const p of [2, 2.6, 3.5, 5]) {
      // the room rounded: the tiles outside a superellipse in it go to wall (a circle first, then squarer)
      const t = [];
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) if (Math.abs((xx - cx) / (rw / 2)) ** p + Math.abs((yy - cy) / (rhh / 2)) ** p > 1) t.push([at(xx, yy), WALL]);
      alts.push(carve(t));
    }
    if (kind === "oct") for (const k of [0.32, 0.25, 0.18]) {
      const s = Math.round(Math.min(rw, rhh) * k), t = [];
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) if (Math.min(xx - x0, x1 - xx) + Math.min(yy - y0, y1 - yy) < s) t.push([at(xx, yy), WALL]);
      alts.push(carve(t));
    }
    if (kind === "island") {
      // a long wall down the room's middle: the path forks round it and joins again
      const along = rw >= rhh, L = (along ? rw : rhh) - 2 * (m + 2);
      for (const th of [3, 2, 1]) if (L >= 4) {
        const t = [];
        for (let k = 0; k < L; k++) for (let j = 0; j < th; j++) {
          const a0 = Math.round((along ? x0 : y0) + m + 2 + k), b0 = Math.round((along ? cy : cx) - (th - 1) / 2 + j);
          t.push([along ? at(a0, b0) : at(b0, a0), WALL]);
        }
        alts.push(t);
      }
    }
    if (kind === "slalom") {
      // baffles from the long sides in turn: the path snakes through
      const along = rw >= rhh, len = (along ? rhh : rw) - m, span = along ? rw : rhh;
      for (const gap of [m + 1, m + 2, m + 3]) if (len >= 3) {
        const t = [];
        let side = 0;
        for (let k = m + 1; k + 1 < span - m; k += gap + 1, side ^= 1) for (let j = 0; j < len; j++) {
          const a0 = (along ? x0 : y0) + k, b0 = side ? (along ? y1 : x1) - j : (along ? y0 : x0) + j;
          t.push([along ? at(a0, b0) : at(b0, a0), WALL]);
        }
        if (t.length) alts.push(t);
      }
    }
    if (kind === "pillar" || (kind !== "plain" && !alts.length)) alts.push(pillar([x, y, kw, kh]));
    return alts;
  };
  const pillar = ([x, y, kw, kh]) => {
    const t = [];
    const px = (X0[x] + X0[x + kw]) / 2, py = (Y0[y] + Y0[y + kh]) / 2;
    const rw = X0[x + kw] - X0[x] - 1, rhh = Y0[y + kh] - Y0[y] - 1;
    // a pillar: as big as leaves the narrowest gap round it, and never filling a whole cell
    const p = Math.min(rw - 2 * m, rhh - 2 * m, Math.min(...cw.slice(x, x + kw), ...rh.slice(y, y + kh)) - 2);
    if (p >= 2) {
      const r = (p - 1) / 2, round = b.curve >= 0.7;
      for (let yy = Math.floor(py - r); yy <= Math.ceil(py + r); yy++) for (let xx = Math.floor(px - r); xx <= Math.ceil(px + r); xx++) {
        const dx = xx - px, dy = yy - py;
        if (round ? dx * dx + dy * dy <= (r + 0.3) ** 2 : Math.abs(dx) <= r && Math.abs(dy) <= r) t.push([at(xx, yy), WALL]);
      }
    }
    return t;
  };
  const R = b.rooms || [], step = b.sym === "free" ? 1 : 2;
  // a symmetric base's features are drawn in the first half and copied to their image, tile by tile
  const imgT = (i) => { const x = i % W, y = (i - x) / W; return b.sym === "mirror" ? y * W + W - 1 - x : b.sym === "point" ? (H - 1 - y) * W + W - 1 - x : i; };
  const withImage = (t) => (b.sym === "free" ? t : t.concat(t.map(([i, v]) => [imgT(i), v])));
  for (let i = 0; i < R.length; i += step) units.push(roomAlts(R[i]).map(withImage));
  // diagonal stretches: each turning cell of a staircase cut on its outer corner at 45 degrees, as big
  // as leaves a ship room (from a full half-cell down), so the corridor runs on the diagonal
  const links = (c) => [1, -1, nx, -nx].filter((d) => open.has(c < c + d ? `${c}|${c + d}` : `${c + d}|${c}`)).length;
  // (never the last two cells, beside and at the goal room, where the spawn and flag go)
  const runsOf = (p) => stairRuns(p, nx).map((run) => run.filter((i) => links(p[i]) === 2 && i < p.length - 2).map((i) => [p[i - 1], p[i], p[i + 1]]));
  const pr = [runsOf(b.paths[0])];
  for (let r = 0; r < pr[0].length; r++) {
    const alts = [];
    for (let s = Math.max(...cw, ...b.rh) + 1; s >= 3; s--) {
      const t = [];
      for (const runs of pr) for (const [p, c, n] of runs[r] || []) {
        const cx = c % nx, cy = Math.floor(c / nx), sx = -Math.sign(((p % nx) - cx) + ((n % nx) - cx)), sy = -Math.sign((Math.floor(p / nx) - cy) + (Math.floor(n / nx) - cy));
        const ox = sx > 0 ? X0[cx + 1] - 1 : X0[cx] + 1, oy = sy > 0 ? Y0[cy + 1] - 1 : Y0[cy] + 1;
        for (let j = 0; j < s; j++) for (let i = 0; i + j < s; i++) { const tx = ox - sx * i, ty = oy - sy * j; if (tx > X0[cx] && tx < X0[cx + 1] && ty > Y0[cy] && ty < Y0[cy + 1]) t.push([at(tx, ty), WALL]); }
      }
      if (t.length) alts.push(withImage(t));
    }
    if (alts.length) units.push(alts);
  }
  // tidy up: wall bits of 3 tiles or fewer standing free in the open (posts left by opened walls) go
  const seen = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (a[i] === WALL && !seen[i]) {
    const comp = [i], q = [i]; seen[i] = 1; let touchesOut = false;
    while (q.length) { const j = q.pop(), x = j % W, y = (j - x) / W;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) { touchesOut = true; continue; } const n = Y * W + X; if (a[n] === OUTSIDE) touchesOut = true; if (a[n] === WALL && !seen[n]) { seen[n] = 1; comp.push(n); q.push(n); } } }
    if (!touchesOut && comp.length <= 3) for (const j of comp) a[j] = OPEN;
  }
  // a cell left with no open tile is one the path can't pass: count those as stranded too
  const cellsIn = [];
  for (let cy = 0; cy < b.ny; cy++) for (let cx = 0; cx < nx; cx++) if (b.mask[cy * nx + cx]) cellsIn.push([cx, cy]);
  const shut = () => { let n = 0; for (const [cx, cy] of cellsIn) { let o = false; for (let y = Y0[cy] + 1; y < Y0[cy + 1] && !o; y++) for (let x = X0[cx] + 1; x < X0[cx + 1]; x++) if (a[at(x, y)] === OPEN) { o = true; break; } if (!o) n++; } return n * 1000; };
  let base = stranded(a, W, H, m, entrances) + shut();
  for (const alts of units) for (const u of alts) {
    const old = u.map(([i]) => [i, a[i]]);
    for (const [i, t] of u) if (a[i] !== OUTSIDE) a[i] = t;
    const n = stranded(a, W, H, m, entrances) + shut();
    if (n > base) { for (const [i, t] of old.reverse()) a[i] = t; } else { base = n; break; }
  }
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
  // the Walls slider toward curved, step by step (corners), cutCorners below; then wildness, whose
  // jambs and pillars must not be cut into
  // a room's inner posts go before any corner is cut, so no cut is left standing in a room
  for (const [x, y, kw, kh] of b.rooms || []) for (let j = 1; j < kh; j++) for (let i = 1; i < kw; i++) a[at(X0[x + i], Y0[y + j])] = OPEN;
  cutCorners(a, W, H, b, X0, Y0);
  if (b.wild) decorate(a, W, H, b, X0, Y0, entrances);
  const gx = b.goal.map((c) => c % nx), gy = b.goal.map((c) => Math.floor(c / nx));
  const goal = { cells: b.goal, x: X0[Math.min(...gx)] + 1, y: Y0[Math.min(...gy)] + 1 };
  goal.w = X0[Math.max(...gx) + 1] - goal.x; goal.h = Y0[Math.max(...gy) + 1] - goal.y;
  const paths = b.paths.map((cells) => {
    const points = cells.map(centre);
    let tiles = 0;
    for (let i = 1; i < points.length; i++) tiles += Math.abs(points[i][0] - points[i - 1][0]) + Math.abs(points[i][1] - points[i - 1][1]);
    return { cells, points, tiles: Math.round(tiles) };
  });
  return { W, H, a, nx, ny, cw, rh, X0, Y0, mask, width: b.width, sym: b.sym, shape: b.shape, curve: b.curve, paths, goal, entrances, alcoves: b.alcoves, links: b.links, open, centre, rooms: b.rooms || [] };
}
