// The game modes' plans. Each mode lays out a small graph (rooms and the corridors between them),
// carves it into a Grid, and says what to check: which routes must stay separate, how long the
// journey should be, where the battle points are. Mirrored modes draw the left half only; the
// generator mirrors the grid and the plan. Positions are in cells (one cell = 3 x 3 tiles).
import { duel } from "./duel.js";
import { pack } from "./pack.js";
import { Grid, room, corridor, door, soften, bite, clearance, nearChoke, nearProtect } from "./grid.js";

const GAP = 3; // cells of flying room (9 tiles) kept round cover

export function newMap(W, H) {
  return { g: Grid(W, H), mk: new Uint8Array(W * H), nodes: [], edges: [], lines: [], chokes: [], protect: [], spawns: [], flags: [], bases: [], battle: [], asteroids: [], motifs: [], plazas: [] };
}

// The motifs (motifs.js) each mode allows, and how many plazas it cuts for them.
const WALL_MOTIFS = ["pillars", "ring", "brackets", "arcs", "fort", "cross", "gate"];

/**
 * Rock pillars in a battle room, each kept only if no gap round it falls under 9 tiles. With `twin`
 * (a room on the mirror line of a map already mirrored), each pillar gets its mirror image too.
 */
export function cover(m, rand, n, k, twin = false) {
  const { g } = m;
  for (let i = 0; i < k; i++) {
    const ang = rand() * 6.283, rr = 0.3 + rand() * 0.4, x = n.x + Math.cos(ang) * n.rx * rr, y = n.y + Math.sin(ang) * n.ry * rr, r = 0.8 + rand() * 1.2;
    if (nearProtect(m, x, y, r + 2) || nearChoke(m, x, y, r + 3)) continue;
    const D = clearance(g);
    let ok = true;
    for (let yy = Math.floor(y - r); yy <= Math.ceil(y + r) && ok; yy++)
      for (let xx = Math.floor(x - r); xx <= Math.ceil(x + r); xx++)
        if ((xx - x) ** 2 + (yy - y) ** 2 <= r * r && (D[yy * g.W + xx] ?? 0) < GAP + 1) { ok = false; break; }
    if (!ok) continue;
    g.blob(x, y, r, g.curve < 0.5, g.rock);
    if (twin) g.blob(g.W - 1 - x, y, r, g.curve < 0.5, g.rock);
  }
}

// ---- Two-flag CTF: a base and flag room at each end, lanes and a central arena between -----------
function ctf(rand, sz) {
  const H = Math.round(96 * sz), W = H * 2, m = newMap(W, H), { g } = m, mid = H / 2;
  m.sym = true;
  const F = { id: "F", x: W * (0.06 + rand() * 0.015), y: mid + (rand() - 0.5) * H * 0.16, rx: H * 0.065, ry: H * 0.08, kind: "flag", shape: "oct" };
  const B = { id: "B", x: W * 0.18, y: mid + (rand() - 0.5) * H * 0.08, rx: H * 0.1, ry: H * 0.17, kind: "base" };
  const M = { id: "M", x: W / 2, y: mid + (rand() - 0.5) * H * 0.1, rx: H * (0.13 + rand() * 0.04), ry: H * (0.16 + rand() * 0.04), kind: "battle" };
  const lanes = 2 + Math.floor(rand() * 2), side = [];
  for (let i = 0; i < lanes; i++) {
    const top = i % 2 === 0, depth = Math.floor(i / 2);
    side.push({ id: "L" + i, x: W * (0.33 + rand() * 0.07), y: top ? H * (0.16 + 0.12 * depth + rand() * 0.05) : H * (0.84 - 0.12 * depth - rand() * 0.05),
      rx: H * (0.07 + rand() * 0.03), ry: H * (0.065 + rand() * 0.03), kind: rand() < 0.65 ? "battle" : "junction" });
  }
  m.nodes.push(F, B, M, ...side);
  for (const n of m.nodes) room(g, rand, n);
  const sr = Math.max(3, Math.round(Math.min(B.rx, B.ry) * 0.55));
  m.spawns.push({ team: 0, x: B.x, y: B.y, r: sr });
  m.protect.push({ x: B.x, y: B.y, r: sr + 1 }, { x: F.x, y: F.y, r: Math.max(F.rx, F.ry) + 1 });
  for (const s of [-1, 1]) { const y = F.y + s * F.ry * 0.55; door(m, { x: F.x + F.rx * 0.7, y }, { x: B.x - B.rx * 0.85, y: y + s * 0.5 }); m.edges.push(["F", "B"]); }
  const corr = (a, b, w) => { m.edges.push([a.id, b.id]); corridor(m, rand, a, b, w, 0.22); };
  corr(B, M, 5);
  for (const s of side) {
    corr(B, s, 4);
    if (rand() < 0.7) corr(s, M, 3 + Math.floor(rand() * 2));
    corridor(m, rand, s, { x: W / 2, y: s.y + (rand() - 0.5) * 6 }, 4);
    m.edges.push([s.id, s.id + "'"]);
  }
  if (rand() < 0.6) { // a narrow back way out of the flag room, round the edge
    const down = rand() < 0.5, e = { id: "E", x: W * 0.1, y: down ? H * 0.9 : H * 0.1, rx: 2, ry: 2, kind: "junction" };
    m.nodes.push(e);
    g.blob(e.x, e.y, 2, g.curve < 0.5);
    const out = { x: F.x, y: F.y + (down ? F.ry : -F.ry) }, step = { x: out.x, y: out.y + (down ? 3 : -3) };
    door(m, { x: F.x, y: F.y + (down ? F.ry * 0.6 : -F.ry * 0.6) }, step);
    corridor(m, rand, step, e, 3, 0.1);
    corr(e, side.find((s) => (s.y > mid) === down) || M, 3);
    m.edges.push(["F", "E"]);
  }
  m.flags.push({ x: F.x, y: F.y, team: 0 });
  m.bases.push({ team: 0, x0: F.x - F.rx - 1, y0: Math.min(F.y - F.ry, B.y - B.ry) - 1, x1: B.x + B.rx + 1, y1: Math.max(F.y + F.ry, B.y + B.ry) + 1 });
  bite(m, rand, 0.02);
  soften(m, 2);
  for (const n of side) if (n.kind === "battle") cover(m, rand, n, 2 + Math.floor(rand() * 3));
  m.axisHosts = [{ n: M, cover: 2 + Math.floor(rand() * 3) }]; // a centrepiece, or cover when none fits
  m.kinds = WALL_MOTIFS;
  m.plazaCount = 2 + Math.floor(rand() * 2);
  m.axis = ["M"];
  m.target = { team0: "F'" };
  m.checks = { routes: [["B", "F'"]], minRoutes: 2, journey: [0.55, 1.15] };
  return m;
}

// ---- Base: the flag room at the top, many small routes up, everyone spawning far below ------------
function base(rand, sz) {
  const W = Math.round(112 * sz), H = Math.round(W * 1.45), m = newMap(W, H), { g } = m, cx = W / 2;
  m.sym = true;
  const F = { id: "F", x: cx, y: H * 0.09, rx: W * 0.13, ry: H * 0.05, kind: "flag", shape: "rrect" };
  const A = { id: "A", x: cx, y: H * 0.2, rx: W * 0.27, ry: H * 0.035, kind: "junction", shape: "rrect" };
  const Sp = { id: "S", x: cx, y: H * 0.88, rx: W * 0.3, ry: H * 0.075, kind: "spawn", shape: "ellipse" };
  m.nodes.push(F, A, Sp);
  for (const n of [F, A, Sp]) room(g, rand, n);
  const r = Math.max(3, Math.round(Math.min(Sp.rx, Sp.ry) * 0.45));
  m.spawns.push({ team: 0, x: cx - Sp.rx * 0.45, y: Sp.y, r });
  m.protect.push({ x: cx - Sp.rx * 0.45, y: Sp.y, r: r + 1 }, { x: cx, y: Sp.y, r: Sp.ry }, { x: F.x, y: F.y, r: F.rx + 1 }, { x: A.x, y: A.y, r: A.ry + 2 });
  // the flag room's doors onto the gallery: two (one each side) or three (with one on the mirror line)
  const doors = rand() < 0.5 ? [-0.65, 0.65] : [-0.7, 0, 0.7];
  for (const fx of doors) {
    if (fx > 0) continue; // drawn on the left; the mirror makes the right
    const x = cx + fx * F.rx - (fx === 0 ? 0.5 : 0);
    door(m, { x, y: F.y + F.ry * 0.7 }, { x, y: A.y - A.ry * 0.6 });
    m.edges.push(["F", "A"]);
  }
  const rows = 4, rowY = (i) => H * (0.32 + 0.12 * i), rowsN = [];
  for (let i = 0; i < rows; i++) {
    const k = 2 + Math.floor(rand() * 2), row = [];
    for (let j = 0; j < k; j++) row.push({ id: `R${i}.${j}`, x: W * (0.1 + 0.34 * (j + 0.5) / k) + (rand() - 0.5) * W * 0.04, y: rowY(i) + (rand() - 0.5) * H * 0.03, rx: 2.5 + rand() * 2, ry: 2.5 + rand() * 2, kind: "junction" });
    rowsN.push(row);
  }
  const BM = { id: "BM", x: cx, y: rowY(1) + H * 0.06, rx: W * 0.11, ry: H * 0.05, kind: "battle" };
  m.nodes.push(BM);
  room(g, rand, BM);
  const bs = rowsN[2][Math.floor(rand() * rowsN[2].length)];
  Object.assign(bs, { kind: "battle", rx: W * 0.07, ry: H * 0.035 });
  for (const row of rowsN) for (const n of row) { m.nodes.push(n); room(g, rand, n); }
  const corr = (a, b, w) => { m.edges.push([a.id, b.id]); corridor(m, rand, a, b, w, 0.18); };
  for (const n of rowsN[rows - 1]) corr(n, Sp, 3);
  for (let i = rows - 1; i > 0; i--) for (const n of rowsN[i]) {
    const up = rowsN[i - 1].slice().sort((p, q) => Math.abs(p.x - n.x) - Math.abs(q.x - n.x));
    corr(n, up[0], 3);
    if (rand() < 0.5 && up[1]) corr(n, up[1], 3);
  }
  for (const row of rowsN) for (let j = 0; j + 1 < row.length; j++) if (rand() < 0.4) corr(row[j], row[j + 1], 3);
  for (const row of rowsN) if (rand() < 0.55) { const n = row[row.length - 1]; corridor(m, rand, n, { x: cx, y: n.y + (rand() - 0.5) * 4 }, 3); m.edges.push([n.id, n.id + "'"]); }
  for (const n of [...rowsN[1], ...rowsN[2]]) if (rand() < 0.6) corr(n, BM, 4);
  corr(BM, rowsN[0][rowsN[0].length - 1], 4);
  for (const n of rowsN[0]) corr(n, A, 3);
  m.flags.push({ x: F.x, y: F.y, team: -1 });
  m.bases.push({ team: -1, x0: F.x - F.rx - 1, y0: F.y - F.ry - 1, x1: F.x + F.rx + 1, y1: F.y + F.ry + 1 });
  bite(m, rand, 0.018);
  soften(m, 2);
  m.axisHosts = [{ n: BM, cover: 4 }];
  cover(m, rand, bs, 2);
  m.kinds = WALL_MOTIFS;
  m.plazaCount = 2 + Math.floor(rand() * 2);
  m.axis = ["F", "A", "S", "BM"];
  m.target = { team0: "F" };
  m.checks = { routes: [["S", "A"]], minRoutes: 3, doors: doors.length, journey: [0.7, 1.5] };
  m.doorsOk = true; // real doors may go on the flag room's chokes
  return m;
}

// ---- Asteroid field: an open oval with curved belts of real asteroids -----------------------------
function asteroidField(rand, sz) {
  const W = Math.round(170 * sz), H = Math.round(W * 0.72), m = newMap(W, H), { g } = m, cx = W / 2, cy = H / 2;
  m.sym = true;
  const lumps = [...Array(7)].map(() => [rand() * 6.28, rand() * 0.06]);
  for (let y = 2; y < H - 2; y++) for (let x = 2; x <= cx; x++) {
    const u = (x - cx) / (W / 2 - 3), v = (y - cy) / (H / 2 - 3), ang = Math.atan2(v, u);
    let r = 0.94;
    for (const [p, a] of lumps) r += a * Math.cos(3 * ang + p);
    if (Math.abs(u) ** 2.6 + Math.abs(v) ** 2.6 <= r * r) g.open(x, y);
  }
  const sp = { x: W * 0.1, y: cy + (rand() - 0.5) * H * 0.2 };
  m.protect.push({ x: sp.x, y: sp.y, r: 9 }, { x: cx, y: cy, r: 4 });
  // rock planetoids: heavy cover, never near the spawn
  for (let i = 0; i < 1 + Math.floor(rand() * 2); i++) {
    const p = { x: W * (0.14 + rand() * 0.26), y: H * (0.2 + rand() * 0.6), r: 3 + rand() * 4 };
    if (Math.hypot(p.x - sp.x, p.y - sp.y) < p.r + 12) continue;
    g.disc(p.x, p.y, p.r, g.rock);
    for (let k = 0; k < 3; k++) g.disc(p.x + (rand() - 0.5) * p.r * 1.3, p.y + (rand() - 0.5) * p.r * 1.3, p.r * 0.55, g.rock);
  }
  g.blob(sp.x, sp.y, 7, g.curve < 0.5);
  m.spawns.push({ team: 0, x: sp.x, y: sp.y, r: 5 });
  const C = { id: "C", x: cx, y: cy, rx: 6, ry: 6, kind: "battle" };
  m.nodes.push({ id: "S0", x: sp.x, y: sp.y, kind: "spawn" }, C);
  m.edges.push(["S0", "C"]);
  if (rand() < 0.5) m.flags.push({ x: cx, y: cy, team: -1 });
  m.axis = ["C"];
  m.battle = [C];
  m.checks = { routes: null, journey: [0.45, 1.3] };
  // asteroid clusters and rings first, with some built pieces among them; no plazas (the field is open)
  m.kinds = ["rocks", "rocks", "astring", "astring", "fort", "ring", "arcs", "brackets"];
  m.plazaCount = 0;
  m.motifCount = [0, 3, 6];
  // after mirroring: the belts, drift and planetoids' asteroids, in tiles, mirrored pairwise
  m.post = (m, S) => placeAsteroids(m, rand, S);
  return m;
}

/** Curved belts of asteroids (216, 218 small; about 1 in 5 a large 217, 2 x 2) and a light drift, left half mirrored to the right. */
function placeAsteroids(m, rand, S) {
  const { g } = m, { W, H } = g, TW = W * S, TH = H * S, occ = new Uint8Array(TW * TH);
  const openT = (tx, ty) => !g.get(Math.floor(tx / S), Math.floor(ty / S));
  const clear = (tx, ty) => m.spawns.every((s) => Math.hypot(tx / S - s.x, ty / S - s.y) >= s.r + 4)
    && m.motifs.every((q) => Math.hypot(tx / S - q.x, ty / S - q.y) >= q.r + 1.5);
  // the motifs' asteroids are already there
  for (const a of m.asteroids) { const s = a.t === 217 ? 2 : 1; for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) occ[(a.y + dy) * TW + a.x + dx] = 1; }
  const fits = (tx, ty, t) => {
    const s = t === 217 ? 2 : 1;
    // a one-tile gap round every asteroid
    for (let dy = -1; dy <= s; dy++) for (let dx = -1; dx <= s; dx++) { const x = tx + dx, y = ty + dy; if (x < 0 || y < 0 || x >= TW || y >= TH || occ[y * TW + x]) return false; }
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) if (!openT(tx + dx, ty + dy)) return false;
    return clear(tx, ty);
  };
  const put = (tx, ty, t) => {
    const s = t === 217 ? 2 : 1;
    for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) occ[(ty + dy) * TW + tx + dx] = 1;
    m.asteroids.push({ x: tx, y: ty, t });
  };
  // both halves of a pair or neither, so the field stays exactly mirrored; never one touching its own twin
  const pair = (tx, ty, t) => {
    const s = t === 217 ? 2 : 1, mx = TW - 1 - tx - (s - 1);
    if (mx - (tx + s - 1) < 2 || !fits(tx, ty, t) || !fits(mx, ty, t)) return;
    put(tx, ty, t); put(mx, ty, t);
  };
  const kind = () => (rand() < 0.22 ? 217 : rand() < 0.5 ? 216 : 218);
  const belts = 2 + Math.floor(rand() * 2);
  for (let b = 0; b < belts; b++) {
    const y0 = H * (0.15 + rand() * 0.7), y1 = H * (0.15 + rand() * 0.7), bow = (rand() - 0.5) * H * 0.5, width = 2.5 + rand() * 3;
    for (let i = 0; i <= 60; i++) {
      const t = i / 60, x = W * (0.18 + t * 0.32), y = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * bow;
      const n = 4 + Math.floor(rand() * 5);
      for (let k = 0; k < n; k++) {
        const gx = (rand() + rand() + rand() - 1.5) * width, gy = (rand() + rand() + rand() - 1.5) * width;
        pair(Math.round((x + gx) * S), Math.round((y + gy) * S), kind());
      }
    }
  }
  for (let i = 0; i < W * H * 0.02; i++) pair(Math.floor(rand() * TW / 2), Math.floor(rand() * TH), rand() < 0.15 ? 217 : rand() < 0.5 ? 216 : 218);
}

// ---- Escort run: a winding route through checkpoints, flanks with chokes, defenders' stages ------
function escort(rand, sz) {
  const H = Math.round(100 * sz), W = Math.round(H * 2.1), m = newMap(W, H), { g } = m;
  m.sym = false;
  const k = 3, cps = [];
  const start = { id: "A", x: W * 0.07, y: H * (0.3 + rand() * 0.4), rx: H * 0.09, ry: H * 0.12, kind: "spawn" };
  const goal = { id: "G", x: W * 0.93, y: H * (0.3 + rand() * 0.4), rx: H * 0.08, ry: H * 0.1, kind: "flag" };
  for (let i = 0; i < k; i++) {
    const up = (i % 2 === 0) !== (rand() < 0.5);
    cps.push({ id: "C" + i, x: W * (0.27 + 0.23 * i) + (rand() - 0.5) * W * 0.04, y: up ? H * (0.27 + rand() * 0.1) : H * (0.63 + rand() * 0.1), rx: H * 0.1, ry: H * 0.09, kind: "battle" });
  }
  m.nodes.push(start, goal, ...cps);
  for (const n of m.nodes) room(g, rand, n);
  m.spawns.push({ team: 0, x: start.x, y: start.y, r: 4 });
  m.protect.push({ x: start.x, y: start.y, r: start.ry }, { x: goal.x, y: goal.y, r: goal.ry });
  const path = [start, ...cps, goal];
  m.path = [];
  for (let i = 0; i + 1 < path.length; i++) { m.path.push(...corridor(m, rand, path[i], path[i + 1], 4, 0.12)); m.edges.push([path[i].id, path[i + 1].id]); }
  m.stages = [];
  const flanks = [];
  for (let i = 0; i < k; i++) {
    const c = cps[i], nxt = path[i + 2];
    const d = { id: "D" + i, x: (c.x + nxt.x) / 2 + (rand() - 0.5) * 10, y: c.y < H / 2 ? H * 0.84 : H * 0.16, rx: 5, ry: 4, kind: "junction" };
    m.nodes.push(d);
    room(g, rand, d);
    m.protect.push({ x: d.x, y: d.y, r: 5 });
    corridor(m, rand, d, nxt, 3, 0.15); corridor(m, rand, d, c, 3, 0.15);
    m.edges.push([d.id, nxt.id], [d.id, c.id]);
    m.stages.push({ stage: i + 1, x: d.x, y: d.y, rx: d.rx, ry: d.ry });
    const prev = path[i], f = { id: "f" + i, x: (prev.x + c.x) / 2, y: c.y < H / 2 ? Math.min(H - 7, c.y + H * 0.3) : Math.max(7, c.y - H * 0.3), rx: 3, ry: 3, kind: "junction" };
    m.nodes.push(f);
    g.blob(f.x, f.y, 3, g.curve < 0.5);
    m.edges.push([prev.id, f.id], [f.id, c.id]);
    flanks.push([prev, f, c]);
  }
  // flanks last, so nothing carved after them widens their chokes
  // each flank's choke goes on whichever of its two legs runs farther from the other corridors
  const clearOf = (p, q) => {
    const x = (p.x + q.x) / 2, y = (p.y + q.y) / 2;
    let best = Infinity;
    for (const l of m.lines) for (const [lx, ly] of l.line) best = Math.min(best, Math.hypot(lx - x, ly - y) - l.w / 2);
    return best;
  };
  for (const [prev, f, c] of flanks) {
    const second = clearOf(f, c) >= clearOf(prev, f);
    corridor(m, rand, prev, f, 3, 0.1, second ? null : [0.42, 0.58]);
    corridor(m, rand, f, c, 3, 0.1, second ? [0.42, 0.58] : null);
  }
  m.spawns.push({ team: 1, x: m.stages[0].x, y: m.stages[0].y, r: 3 });
  m.goal = goal;
  bite(m, rand, 0.02);
  soften(m, 2);
  // cover in the checkpoints, kept off the route itself
  m.path.forEach(([x, y], i) => { if (i % 3 === 0) m.protect.push({ x, y, r: 1.5, route: true }); });
  for (const c of cps) cover(m, rand, c, 3);
  m.kinds = WALL_MOTIFS; // not mirrored: each shape stands alone
  m.plazaCount = 3;
  m.plazaBeside = true; // plazas open off the route, so shapes stand clear of it
  m.battle = cps;
  m.axis = [];
  m.target = { team0: "G" };
  m.checks = { routes: path.slice(0, -1).map((n, i) => [n.id, path[i + 1].id]), minRoutes: 2, journey: [0.9, 2.2] };
  return m;
}

export const MODES = {
  ctf: { name: "Two-flag CTF", fn: ctf },
  base: { name: "Base (flag room at the top)", fn: base },
  // a base mode (basegen.js) works in tiles: fn(seed, options) gives a tile plan; width is its default corridor width
  duel: { name: "Base duel", fn: duel, base: true, width: 7, layouts: true },
  pack: { name: "Base pack", fn: pack, base: true, width: 6 },
  asteroids: { name: "Asteroid field", fn: asteroidField },
  escort: { name: "Escort run", fn: escort },
};
