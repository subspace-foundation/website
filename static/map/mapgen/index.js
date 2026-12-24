// Random maps by game mode (the map editor's Random map, "Game modes"). A mode lays out a plan
// (spawns, flag rooms, bases, battle points and the routes between them, with planned choke points),
// carves it into a grid of cells, mirrors it where the mode is mirrored, repairs any narrow place the
// plan didn't ask for, and checks the result. If a check fails it tries the seed's next sub-seed, so a
// seed always gives the same map. The map comes back as tiles, with its game labels (labels.js) and a
// list of the checks and what was measured. Works in the browser and in Node (for tests).
import { LvlGen } from "../lvlgen.js";
import { Autotile } from "../autotile.js";
import { TEAMS, FLAG_TILE } from "../labels.js";
import { rng, mirrorX, repair, style } from "./grid.js";
import { MODES, cover } from "./modes.js";
import { plazas, placeAxis, placeMotifs, motifSummary } from "./place.js";
import { analyse } from "./check.js";
import { LAYOUTS as BASE_LAYOUTS } from "./duel.js";
import { LOOPS } from "./basegen.js";
import { rockTiles, tidyRock, squareSteps, wallGrid } from "./tiles.js";

const S = 3; // tiles per cell
const TRIES = 12;
const SIZES = { small: 0.75, medium: 1, large: 1.3, huge: 1.6 };
const SHAPES = { none: 0, some: 1, plenty: 2 };
export const DOOR_TILE = 162;
const N_TILES = 1024;

/** Mirrors the plan and everything placed on it: nodes on the mirror line (m.axis) are shared. */
function mirrorPlan(m) {
  const W = m.g.W, ax = new Set(m.axis), mx = (x) => W - 1 - x;
  const flip = (id) => (ax.has(id) ? id : id.endsWith("'") ? id.slice(0, -1) : id + "'");
  m.nodes = [...m.nodes, ...m.nodes.filter((n) => !ax.has(n.id)).map((n) => ({ ...n, id: n.id + "'", x: mx(n.x) }))];
  m.edges = [...m.edges, ...m.edges.map(([a, b]) => [flip(a), flip(b)])];
  const other = (t) => (t >= 0 ? 1 - t : t);
  m.spawns.push(...m.spawns.map((s) => ({ ...s, x: mx(s.x), team: other(s.team) })));
  m.flags.push(...m.flags.filter((f) => f.team >= 0).map((f) => ({ ...f, x: mx(f.x), team: other(f.team) })));
  m.bases.push(...m.bases.filter((b) => b.team >= 0).map((b) => ({ ...b, team: other(b.team), x0: mx(b.x1), x1: mx(b.x0) })));
  m.chokes.push(...m.chokes.map((c) => ({ ...c, x: W - 1 - c.x })));
  m.protect.push(...m.protect.map((p) => ({ ...p, x: mx(p.x) })));
  m.plazas.push(...m.plazas.map((p) => ({ ...p, x: mx(p.x) })));
}

/**
 * One try: the mode's plan, carved; plazas cut (left half, before mirroring); mirrored; then motifs
 * (place.js): a centrepiece on the mirror line, and `shapes` (0 none, 1 some, 2 plenty) more, in pairs
 * on mirrored maps, each twin exact or (`loose`) varied.
 */
function build(mode, seed, sz, shapes = 2, loose = true) {
  const rand = rng(seed), m = MODES[mode].fn(rand, sz), prand = rng((seed ^ 0x5bd1e995) >>> 0);
  if (shapes > 0 && m.plazaCount) plazas(m, prand, Math.round(m.plazaCount * (shapes === 1 ? 0.5 : 1)));
  if (m.sym) { mirrorX(m.g); mirrorPlan(m); }
  if (!m.battle.length) m.battle = m.nodes.filter((n) => n.kind === "battle");
  for (const h of m.axisHosts || []) if (!(shapes > 0 && placeAxis(m, prand, h.n, m.kinds, S)) && h.cover) cover(m, prand, h.n, h.cover, m.sym);
  const want = m.motifCount ? m.motifCount[shapes] : [0, Math.max(1, (m.plazaCount || 0) >> 1), (m.plazaCount || 0) + 2][shapes];
  m.pairs = want && m.kinds ? placeMotifs(m, prand, want, m.kinds, loose, S) : 0;
  // with plenty of shapes, a try that places fewer than this is passed over while another might do better
  m.wantPairs = shapes === 2 ? m.minPairs ?? (m.motifCount ? 3 : 2) : 0;
  if (m.post) m.post(m, S);
  const pre = m.g.a.slice();
  m.left = repair(m);
  // notches in a shape that repair filled belong to the shape, unless they touch the cave's own rock
  for (let pass = 0; pass < 3; pass++) {
    const { W, H, a } = m.g;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!a[i] || pre[i] || m.mk[i]) continue;
      let shape = false, cave = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = i + dy * W + dx;
        if (m.mk[j]) shape = true; else if (pre[j]) cave = true;
      }
      if (shape && !cave) m.mk[i] = 1;
    }
  }
  return m;
}

/** The most points a route may have: Escort's Route setting takes at most 64 (oss-server
    examples/lua/escort/module.toml). */
export const ROUTE_MAX = 64;

/** The corners of a cell path, Douglas-Peucker: every cell dropped is within `eps` cells of the
    straight leg that replaces it, so with `eps` under the corridor's half-width (2 cells) each leg
    stays in the carved corridor. Indexes into `path`, the first and last included. */
function corners(path, eps) {
  const keep = new Set([0, path.length - 1]);
  const stack = [[0, path.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = path[a], [bx, by] = path[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    let far = -1, worst = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (path[i][0] - ax) - dx * (path[i][1] - ay)) / len;
      if (d > worst) { worst = d; far = i; }
    }
    if (far >= 0) { keep.add(far); stack.push([a, far], [far, b]); }
  }
  return [...keep].sort((a, b) => a - b);
}

/** A map's check for its escort route (routeLabel's): at most ROUTE_MAX points. */
export function routeCheck(route) {
  return { id: "route", name: "Escort route", ok: !route.over, value: `${route.points.length} points${route.over ? `, more than the ${ROUTE_MAX} Escort takes` : ""}` };
}

/** Whether the straight leg from tile a to tile b crosses no rock on `grid` (N wide), a quarter
    tile at a time, as the beacon flies it. */
function clearLeg(grid, N, [ax, ay], [bx, by]) {
  const L = Math.hypot(bx - ax, by - ay);
  for (let t = 0; t <= L; t += 0.25) {
    const x = Math.round(ax + ((bx - ax) * t) / (L || 1)), y = Math.round(ay + ((by - ay) * t) / (L || 1));
    if (x < 0 || y < 0 || x >= N || y >= N || grid[y * N + x]) return false;
  }
  return true;
}

/** A route's points, at its corners and no more than about 18 tiles apart, at most ROUTE_MAX, with
    its stops: the checkpoints and the end. Every leg is checked on the map's own tiles (`clear`):
    one through rock gets the path's points between its ends until none is. Over ROUTE_MAX, it takes
    the fewest points whose legs are all clear, farthest first. `over` says when even those are too
    many (the map then fails its route check). */
export function routeLabel(m, tile, clear) {
  const n = m.path.length;
  const at$ = (i) => tile(m.path[i][0], m.path[i][1]);
  const ok = (i, j) => clear(at$(i), at$(j));
  /** `at` with each leg through rock split at the path's points between its ends. */
  const repair = (at) => {
    const out = [at[0]];
    for (let k = 1; k < at.length; k++) {
      const stack = [[out[out.length - 1], at[k]]];
      while (stack.length) {
        const [a, b] = stack.pop();
        if (b - a <= 1 || ok(a, b)) out.push(b);
        else { const mid = (a + b) >> 1; stack.push([mid, b], [a, mid]); }
      }
    }
    return out;
  };
  let at = [];
  // corners, then a point every `gap` cells along the straight legs; a long route gets fewer, farther apart
  for (let gap = 6; ; gap += 2) {
    const c = corners(m.path, 1);
    at = [];
    for (let k = 0; k < c.length; k++) {
      at.push(c[k]);
      if (k + 1 < c.length) for (let i = c[k] + gap; i < c[k + 1] - gap / 2; i += gap) at.push(i);
    }
    at = repair(at);
    if (at.length <= ROUTE_MAX || gap > n) break;
  }
  if (at.length > ROUTE_MAX) {
    // the fewest points: from each, the farthest point along the path it can see
    at = [0];
    while (at[at.length - 1] < n - 1) {
      const i = at[at.length - 1];
      let j = i + 1;
      while (j + 1 < n && ok(i, j + 1)) j++;
      at.push(j);
    }
  }
  const pts = at.map(at$);
  const stops = m.battle.map((c) => {
    const [cx, cy] = tile(c.x, c.y);
    let best = 0;
    pts.forEach(([x, y], i) => { if (Math.hypot(x - cx, y - cy) < Math.hypot(pts[best][0] - cx, pts[best][1] - cy)) best = i; });
    return best;
  });
  return { kind: "route", name: "Escort route", points: pts, over: pts.length > ROUTE_MAX, stops: [...new Set([...stops, pts.length - 1])].sort((a, b) => a - b) };
}

const NO_RULES = { noWeapons: false, noAntiwarp: false, noFlagDrops: false };

/** A plan's named regions (m.regions: [{ name, team, rect }], rect in tiles): a team's base, or an area. */
function regionLabels(m, ox, oy) {
  return (m.regions || []).map(({ name, team, rect: r }) => ({ kind: team >= 0 ? "base" : "area", ...(team >= 0 ? { team } : {}), name, x: ox + r.x, y: oy + r.y, w: r.w, h: r.h, ...NO_RULES }));
}

/** The game labels for a base mode's map (its plan is in tiles): spawns, goal rooms as bases, flags. */
function baseLabels(m, ox, oy) {
  const out = m.spawns.map((s) => ({ kind: "spawn", team: s.team, name: `${TEAMS[s.team]} spawn`, x: ox + s.x, y: oy + s.y, r: s.r }));
  for (const b of m.bases) out.push({ kind: "base", team: b.team, name: `${TEAMS[b.team]} base`, x: ox + b.x, y: oy + b.y, w: b.w, h: b.h, ...NO_RULES });
  m.flags.forEach((f, i) => out.push({ kind: "flagspot", index: i, name: `${TEAMS[f.team]} flag`, x: ox + f.x, y: oy + f.y }));
  return [...out, ...regionLabels(m, ox, oy)];
}

/** The game labels for a generated map, in tiles. */
function labelsOf(m, mode, ox, oy, grid, N = 1024) {
  if (m.base) return baseLabels(m, ox, oy);
  const tile = (x, y) => [ox + Math.round(x * S + 1), oy + Math.round(y * S + 1)];
  const rect = (b) => ({ x: ox + Math.floor(b.x0) * S, y: oy + Math.floor(b.y0) * S, w: (Math.ceil(b.x1) - Math.floor(b.x0) + 1) * S, h: (Math.ceil(b.y1) - Math.floor(b.y0) + 1) * S });
  const out = [];
  for (const s of m.spawns) {
    const [x, y] = tile(s.x, s.y);
    out.push({ kind: "spawn", team: s.team, name: `${TEAMS[s.team]} spawn`, x, y, r: s.r * S });
  }
  for (const b of m.bases) {
    const r = rect(b), rules = { noWeapons: false, noAntiwarp: false, noFlagDrops: false };
    out.push(b.team >= 0 ? { kind: "base", team: b.team, name: `${TEAMS[b.team]} base`, ...r, ...rules } : { kind: "base", name: "Flag room", ...r, ...rules });
  }
  m.flags.forEach((f, i) => {
    const [x, y] = tile(f.x, f.y);
    out.push({ kind: "flagspot", index: i, name: f.team >= 0 ? `${TEAMS[f.team]} flag` : "Flag", x, y });
  });
  if (m.stages) for (const s of m.stages) {
    const [x, y] = tile(s.x - s.rx, s.y - s.ry), w = Math.round(s.rx * 2 * S), h = Math.round(s.ry * 2 * S);
    out.push({ kind: "area", name: `Defenders stage ${s.stage}`, x, y, w, h, noWeapons: false, noAntiwarp: false, noFlagDrops: false });
  }
  if (m.goal) {
    const g = m.goal, [x, y] = tile(g.x - g.rx * 0.6, g.y - g.ry * 0.6);
    out.push({ kind: "area", name: "Escort goal", x, y, w: Math.round(g.rx * 1.2 * S), h: Math.round(g.ry * 1.2 * S), noWeapons: false, noAntiwarp: false, noFlagDrops: false });
  }
  if (m.path) out.push(routeLabel(m, tile, (a, b) => !grid || clearLeg(grid, N, a, b)));
  return [...out, ...regionLabels(m, ox, oy)];
}

/** Door tiles across each planned choke: the shorter open run through its middle, horizontal or vertical. */
function putDoors(grid, m, ox, oy, N) {
  for (const c of m.chokes) {
    const cx = ox + Math.round(c.x * S), cy = oy + Math.round(c.y * S);
    let best = null;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      // step to open space first: the choke's mark sits on its middle, within a tile or two
      let sx = cx, sy = cy;
      for (let k = 0; k < 3 && grid[sy * N + sx]; k++) { sx += dy; sy += dx; }
      if (grid[sy * N + sx]) continue;
      let a = 0, b = 0;
      while (a < 12 && !grid[(sy - dy * (a + 1)) * N + sx - dx * (a + 1)]) a++;
      while (b < 12 && !grid[(sy + dy * (b + 1)) * N + sx + dx * (b + 1)]) b++;
      const run = a + b + 1;
      if (run <= 9 && (!best || run < best.run)) best = { run, cells: Array.from({ length: run }, (_, i) => (sy + dy * (i - a)) * N + sx + dx * (i - a)) };
    }
    if (best) for (const i of best.cells) grid[i] = DOOR_TILE;
  }
}

/**
 * The motifs' wall tiles: every wall tile of a piece of wall that stands free of the cave rock and that
 * the motifs made. A motif joined to the rock (by repair, or by the cut of the rock's edge) keeps the
 * first wall set, so the two sets never meet.
 */
function motifTiles(grid, m, ox, oy, N) {
  const { W, H, a } = m.g, TW = W * S, TH = H * S, seen = new Uint8Array(TW * TH), out = [];
  const wall = (x, y) => x >= 0 && y >= 0 && x < TW && y < TH && grid[(oy + y) * N + ox + x] >= 1 && grid[(oy + y) * N + ox + x] <= 161;
  for (let y0 = 0; y0 < TH; y0++) for (let x0 = 0; x0 < TW; x0++) {
    const c0 = Math.floor(y0 / S) * W + Math.floor(x0 / S);
    if (seen[y0 * TW + x0] || !m.mk[c0] || !a[c0] || !wall(x0, y0)) continue;
    // the piece of wall this motif tile is in (tiles touching side or corner)
    const piece = [], q = [[x0, y0]];
    let free = true;
    seen[y0 * TW + x0] = 1;
    while (q.length) {
      const [x, y] = q.pop(), c = Math.floor(y / S) * W + Math.floor(x / S);
      piece.push((oy + y) * N + ox + x);
      if (a[c] && !m.mk[c]) free = false; // in a cell of the cave's own rock
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if ((dx || dy) && wall(X, Y) && !seen[Y * TW + X]) { seen[Y * TW + X] = 1; q.push([X, Y]); }
      }
    }
    if (free) out.push(...piece);
  }
  return out;
}

/**
 * options: mode (ctf, base, duel, asteroids, escort); size small|medium|large|huge; shapes none|some|plenty
 * (motifs, default plenty); symmetry exact|loose (on mirrored modes, each motif's twin is its exact
 * mirror image, or varied: the default); doors (Base: real doors on the flag room's chokes); thickness
 * 0 solid rock or 1-3 walls; tile: the wall tile when there's no tile layout; tiles: an Autotile layout
 * to tidy with; tiles2: another for the motifs' walls, so they read as built pieces. A base mode
 * (Base duel) also takes layout, width and loops (generateBase); options it doesn't have are ignored.
 * Returns { grid, labels, checks, stats, shapes, ok, tries, mode, seed, size: [w, h] in tiles, origin: [x, y]
 * of the map's top-left tile, plan }.
 */
export function generate(seed, options = {}) {
  const mode = MODES[options.mode] ? options.mode : "ctf";
  if (MODES[mode].base) return generateBase(seed, mode, options);
  const sz = SIZES[options.size] ?? SIZES.medium;
  const shapes = SHAPES[options.shapes] ?? SHAPES.plenty, loose = options.symmetry !== "exact";
  // 0 straight (horizontal, vertical and 45 degree walls) to 1 curved; today's maps when unset
  const curve = Number.isFinite(options.curve) ? Math.max(0, Math.min(1, options.curve)) : 1;
  // the first try that passes every check and has its shapes; failing that, the passing try with the
  // most of them; failing that, the last try
  let m = null, report = null, tries = 0, best = null;
  const enough = (x) => x.pairs >= x.wantPairs;
  const score = (x) => x.pairs;
  for (let k = 0; k < TRIES; k++) {
    style.curve = curve;
    let next;
    try { next = build(mode, (seed >>> 0) * 131 + k, sz, shapes, loose); } finally { style.curve = 1; }
    const r = analyse(next);
    tries = k + 1;
    m = next; report = r;
    if (r.ok && (!best || score(next) > score(best.m))) best = { m: next, r };
    if (r.ok && enough(next)) break;
  }
  if (best && !(report.ok && enough(m))) ({ m, r: report } = best);
  const { W, H } = m.g;
  // where the map sits and how deep its solid rock goes (the tile budget) come from LvlGen; the rock's
  // edge is cut here, straight or round, and tidied
  const { ox, oy, N, depth } = LvlGen.toTiles(m.g.a, W, H, { smooth: true, thickness: options.thickness ?? 0, tile: options.tile ?? 1 });
  const R = rockTiles(m.g.a, W, H, curve < 0.5);
  tidyRock(R, W * S, H * S);
  if (curve < 0.5 && squareSteps(R, W * S, H * S)) tidyRock(R, W * S, H * S);
  const grid = wallGrid(R, W * S, H * S, { N, ox, oy, depth, tile: options.tile ?? 1 });
  for (const f of m.flags) grid[(oy + Math.round(f.y * S + 1)) * N + ox + Math.round(f.x * S + 1)] = FLAG_TILE;
  // an asteroid goes only where its tiles are all open (the cut of the rock's edge can cover a few)
  const isWall = (x, y) => { const t = grid[(oy + y) * N + ox + x]; return t >= 1 && t <= 161; };
  for (const a of m.asteroids) {
    const s = a.t === 217 ? 2 : 1;
    let free = true;
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) if (isWall(a.x + dx, a.y + dy)) free = false;
    if (free) grid[(oy + a.y) * N + ox + a.x] = a.t;
  }
  if (options.doors && m.doorsOk) putDoors(grid, m, ox, oy, N);
  if (options.tiles) Autotile.tidy(grid, options.tiles);
  if (options.tiles2 && options.tiles2 !== options.tiles) Autotile.tidyCells(grid, options.tiles2, motifTiles(grid, m, ox, oy, N), false);
  const placed = motifSummary(m);
  // an escort route over what Escort takes (ROUTE_MAX points) fails the map: said, never sent unseen
  const labels = labelsOf(m, mode, ox, oy, grid, N);
  const route = labels.find((l) => l.kind === "route" && Array.isArray(l.points));
  const checks = route ? [...report.checks, routeCheck(route)] : report.checks;
  if (route) delete route.over;
  return { grid, labels, checks, stats: [...report.stats, ["Shapes", placed || "none"]], shapes: placed, ok: report.ok && checks.every((c) => c.ok), tries, mode, seed, size: [W * S, H * S], origin: [ox, oy], plan: m };
}

/**
 * A base mode's map (website#266), in tiles straight from its plan: no rock cutting or rounding, so the
 * bases' 1-tile walls stay as drawn; then the wall tile, the flags and the tile layout's tidying, and the
 * checks on the tiles as they finally are. options: size; layout two-bases|balanced|long; width 5-10 (the
 * mode's own by default); loops none|rare|some; curve 0 straight (the default) to 1; wild 0 (the
 * default) to 1, wildness; thickness, tile, tiles.
 * A try that fails a check passes to the seed's next sub-seed, as the other modes do.
 */
function generateBase(seed, mode, options) {
  const spec = MODES[mode], size = SIZES[options.size] ? options.size : "medium";
  const curve = Number.isFinite(options.curve) ? Math.max(0, Math.min(1, options.curve)) : 0;
  const width = Number.isFinite(Number(options.width)) && options.width !== "" && options.width != null ? Number(options.width) : spec.width;
  const loops = LOOPS[options.loops] !== undefined ? options.loops : "rare", layout = BASE_LAYOUTS[options.layout] ? options.layout : "two-bases";
  const tile = options.tile ?? 1, thickness = options.thickness ?? 0;
  const wild = Number.isFinite(Number(options.wild)) && options.wild !== "" && options.wild != null ? Math.max(0, Math.min(1, Number(options.wild))) : 0;
  let out = null;
  for (let k = 0; k < TRIES; k++) {
    const m = spec.fn((seed >>> 0) * 131 + k, { size, layout, width, loops, curve, wild }), { W, H } = m;
    const ox = Math.floor(N_TILES / 2 - W / 2), oy = Math.floor(N_TILES / 2 - H / 2);
    // solid rock, or a band of wall `thickness` tiles deep round the open space (a base map is small
    // enough for solid rock to stay under the tile budget)
    const R = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) R[i] = m.a[i] ? 1 : 0;
    const grid = wallGrid(R, W, H, { N: N_TILES, ox, oy, depth: thickness || 1 << 20, tile });
    for (const f of m.flags) grid[(oy + f.y) * N_TILES + ox + f.x] = FLAG_TILE;
    if (options.tiles) Autotile.tidy(grid, options.tiles);
    // the checks read the tiles as they finally are; hollow rock (a band of wall round it, its inside
    // left empty) is still rock, not open space
    const open = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const t = grid[(oy + y) * N_TILES + ox + x]; open[y * W + x] = !R[y * W + x] && (t === 0 || t === FLAG_TILE) ? 1 : 0; }
    const report = analyse(m, open);
    out = { grid, labels: labelsOf(m, mode, ox, oy), checks: report.checks, stats: report.stats, shapes: "", ok: report.ok, tries: k + 1, mode, seed, size: [W, H], origin: [ox, oy], plan: m };
    if (report.ok) break;
  }
  return out;
}

export const Mapgen = {
  generate, MODES: Object.fromEntries(Object.entries(MODES).map(([k, v]) => [k, v.name])), SIZES: Object.keys(SIZES), SHAPES: Object.keys(SHAPES),
  /** The base modes (basegen.js): their default corridor widths, and whether they have layouts (Base duel's); the layouts and loops settings. */
  BASE_MODES: Object.fromEntries(Object.entries(MODES).filter(([, v]) => v.base).map(([k, v]) => [k, { width: v.width, ...(v.layouts ? { layouts: true } : {}) }])),
  BASE_LAYOUTS, LOOPS: Object.keys(LOOPS),
};
