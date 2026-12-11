// Random maps by game mode (the map editor's Random map, "Game modes"). A mode lays out a plan
// (spawns, flag rooms, bases, battle points and the routes between them, with planned choke points),
// carves it into a grid of cells, mirrors it where the mode is mirrored, repairs any narrow place the
// plan didn't ask for, and checks the result. If a check fails it tries the seed's next sub-seed, so a
// seed always gives the same map. The map comes back as tiles, with its game labels (labels.js) and a
// list of the checks and what was measured. Works in the browser and in Node (for tests).
import { LvlGen } from "../lvlgen.js";
import { Autotile } from "../autotile.js";
import { TEAMS, FLAG_TILE } from "../labels.js";
import { rng, mirrorX, repair } from "./grid.js";
import { MODES } from "./modes.js";
import { analyse } from "./check.js";

const S = 3; // tiles per cell
const TRIES = 12;
const SIZES = { small: 0.75, medium: 1, large: 1.3, huge: 1.6 };
export const DOOR_TILE = 162;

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
}

function build(mode, seed, sz) {
  const rand = rng(seed), m = MODES[mode].fn(rand, sz);
  if (m.sym) { mirrorX(m.g); mirrorPlan(m); }
  if (!m.battle.length) m.battle = m.nodes.filter((n) => n.kind === "battle");
  if (m.post) m.post(m, S);
  m.left = repair(m);
  return m;
}

/** A route's points, about every 18 tiles, with its stops: the checkpoints and the end. */
function routeLabel(m, tile) {
  const pts = [];
  m.path.forEach(([x, y], i) => { if (i % 6 === 0 || i === m.path.length - 1) pts.push(tile(x, y)); });
  const stops = m.battle.map((c) => {
    const [cx, cy] = tile(c.x, c.y);
    let best = 0;
    pts.forEach(([x, y], i) => { if (Math.hypot(x - cx, y - cy) < Math.hypot(pts[best][0] - cx, pts[best][1] - cy)) best = i; });
    return best;
  });
  return { kind: "route", name: "Escort route", points: pts, stops: [...new Set([...stops, pts.length - 1])].sort((a, b) => a - b) };
}

/** The game labels for a generated map, in tiles. */
function labelsOf(m, mode, ox, oy) {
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
  if (m.path) out.push(routeLabel(m, tile));
  return out;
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
 * options: mode (ctf, base, asteroids, escort); size small|medium|large|huge; doors (Base: real doors
 * on the flag room's chokes); thickness 0 solid rock or 1-3 walls; tile: the wall tile when there's no
 * tile layout; tiles: an Autotile layout to tidy with.
 * Returns { grid, labels, checks, stats, ok, tries, mode, seed, size: [w, h] in tiles }.
 */
export function generate(seed, options = {}) {
  const mode = MODES[options.mode] ? options.mode : "ctf";
  const sz = SIZES[options.size] ?? SIZES.medium;
  let m = null, report = null, tries = 0;
  for (let k = 0; k < TRIES; k++) {
    const next = build(mode, (seed >>> 0) * 131 + k, sz), r = analyse(next);
    tries = k + 1;
    m = next; report = r;
    if (r.ok) break;
  }
  const { W, H } = m.g;
  const t = LvlGen.toTiles(m.g.a, W, H, { smooth: true, thickness: options.thickness ?? 0, tile: options.tile ?? 1 });
  const { grid, ox, oy, N } = t;
  for (const f of m.flags) grid[(oy + Math.round(f.y * S + 1)) * N + ox + Math.round(f.x * S + 1)] = FLAG_TILE;
  for (const a of m.asteroids) grid[(oy + a.y) * N + ox + a.x] = a.t;
  if (options.doors && m.doorsOk) putDoors(grid, m, ox, oy, N);
  if (options.tiles) Autotile.tidy(grid, options.tiles);
  return { grid, labels: labelsOf(m, mode, ox, oy), checks: report.checks, stats: report.stats, ok: report.ok, tries, mode, seed, size: [W * S, H * S], plan: m };
}

export const Mapgen = { generate, MODES: Object.fromEntries(Object.entries(MODES).map(([k, v]) => [k, v.name])), SIZES: Object.keys(SIZES) };
