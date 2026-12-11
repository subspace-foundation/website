// Base duel (website#239): one base, mirrored and joined end to end. Each team starts in a hall at its
// own end, behind its flag room; a maze of 9-tile corridors fills the rest, crossed by straight bomb
// lines, and the teams fight past each other in the central hall to reach the other team's flag room,
// whose doors are the chokes. Windows, 1-tile slots in a 1-tile wall, let shots through between
// corridors running side by side; ships (about 2 tiles across) can't pass. Positions are in cells
// (3 x 3 tiles); like the other mirrored modes it draws the left half and the generator mirrors it.
import { Grid, room, corridor, door, soften, nearChoke } from "./grid.js";

function newMap(W, H) {
  return { g: Grid(W, H), mk: new Uint8Array(W * H), nodes: [], edges: [], lines: [], chokes: [], protect: [], spawns: [], flags: [], bases: [], battle: [], asteroids: [], motifs: [], plazas: [], windows: [] };
}

export function duel(rand, sz) {
  const H = Math.round(84 * sz), W = Math.round(H * 2.25), m = newMap(W, H), { g } = m, mid = H / 2;
  m.sym = true;
  // the start hall at the far edge, and the flag room in front of it
  const Sh = { id: "S", x: W * 0.045, y: mid, rx: W * 0.03, ry: H * 0.15, kind: "spawn", shape: "rrect" };
  const F = { id: "F", x: W * 0.125, y: mid + (rand() - 0.5) * H * 0.06, rx: W * 0.035, ry: H * 0.085, kind: "flag", shape: rand() < 0.5 ? "oct" : "rrect" };
  m.nodes.push(Sh, F);
  room(g, rand, Sh); room(g, rand, F);
  m.spawns.push({ team: 0, x: Sh.x, y: Sh.y, r: Math.max(3, Math.round(Sh.rx * 0.7)) });
  m.protect.push({ x: Sh.x, y: Sh.y, r: Sh.ry + 2 }, { x: F.x, y: F.y, r: Math.max(F.rx, F.ry) + 2 });

  // the maze: a lattice of junctions about 9 cells apart, from just past the flag room to the middle
  const U = 9, x0 = F.x + F.rx + U * 0.9; // junctions 9 cells apart at every size: bigger maps get more of them
  const cols = Math.max(3, Math.floor((W / 2 - x0) / U)), rows = Math.max(5, Math.floor((H - 2 * U * 0.8) / U) + 1), y0 = (H - (rows - 1) * U) / 2;
  const L = [];
  for (let c = 0; c < cols; c++) {
    L.push([]);
    for (let r = 0; r < rows; r++) {
      const n = { id: `N${c}.${r}`, x: x0 + c * U + (rand() - 0.5) * 1.4, y: y0 + r * U + (rand() - 0.5) * 1.4, rx: 1.6, ry: 1.6, kind: "junction", c, r };
      L[c].push(n); m.nodes.push(n); g.blob(n.x, n.y, 1.6, g.curve < 0.5);
    }
  }
  const C = { id: "C", x: W / 2, y: mid + (rand() - 0.5) * U * 0.4, rx: U * 1.25, ry: U * 1.6, kind: "battle", shape: "oct" };
  m.nodes.push(C);
  room(g, rand, C);
  const done = new Set(), key = (a, b) => (a.id < b.id ? a.id + b.id : b.id + a.id);
  const link = (a, b, w = 3, wig = 0) => { const k = key(a, b); if (done.has(k)) return; done.add(k); m.edges.push([a.id, b.id]); corridor(m, rand, a, b, w, wig); };
  const toAxis = (n, wig) => { corridor(m, rand, n, { x: W / 2, y: n.y }, 3, wig); m.edges.push([n.id, n.id + "'"]); };

  // a random depth-first spanning tree, so it all joins up (about a quarter of links curved) ...
  const seen = new Set(), stack = [L[0][rows >> 1]];
  seen.add(stack[0].id);
  while (stack.length) {
    const n = stack[stack.length - 1];
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dc, dr]) => L[n.c + dc] && L[n.c + dc][n.r + dr]).filter((q) => q && !seen.has(q.id));
    if (!nb.length) { stack.pop(); continue; }
    const q = nb[Math.floor(rand() * nb.length)];
    seen.add(q.id); link(n, q, 3, rand() < 0.25 ? 0.2 : 0); stack.push(q);
  }
  // ... then braided extra links, for loops
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const n = L[c][r];
    if (L[c + 1] && rand() < 0.3) link(n, L[c + 1][r], 3, rand() < 0.3 ? 0.18 : 0);
    if (L[c][r + 1] && rand() < 0.22) link(n, L[c][r + 1], 3);
  }
  // bomb lines: one or two lattice rows run dead straight, end to end
  const bomb = [rand() < 0.5 ? 1 : rows - 2];
  if (rand() < 0.6) bomb.push(rows >> 1);
  m.bomb = [];
  for (const r of bomb) {
    const y = Math.round(L[0][r].y);
    for (let c = 0; c < cols; c++) L[c][r].y = y; // the row's junctions on one line
    for (let c = 0; c + 1 < cols; c++) link(L[c][r], L[c + 1][r], 3, 0);
    toAxis(L[cols - 1][r], 0);
    m.bomb.push({ y, x0: Math.round(L[0][r].x) });
  }
  // the middle: the last column joins the central hall; some rows cross the axis directly
  for (let r = 0; r < rows; r++) {
    const n = L[cols - 1][r];
    if (Math.abs(n.y - C.y) < C.ry + U * 0.6) link(n, C, 4);
    else if (rand() < 0.35 && !bomb.includes(r)) toAxis(n, 0.1);
  }
  // the start hall's two exits, round the flag room top and bottom, into the maze's first column
  for (const s of [-1, 1]) {
    const ex = { x: Sh.x + Sh.rx * 0.3, y: Sh.y + s * Sh.ry * 0.85 }, tgt = L[0][s < 0 ? 1 : rows - 2];
    corridor(m, rand, ex, tgt, 3, 0.15);
    m.edges.push(["S", tgt.id]);
  }
  // the flag room's doors into the maze: the planned chokes, 6 tiles
  const doors = rand() < 0.5 ? [-0.5, 0.5] : [-0.6, 0, 0.6];
  for (const t of doors) {
    const y = F.y + t * F.ry, tgt = L[0].slice().sort((p, q) => Math.abs(p.y - y) - Math.abs(q.y - y))[0];
    door(m, { x: F.x + F.rx * 0.7, y }, { x: tgt.x - 1.8, y: tgt.y });
    m.edges.push(["F", tgt.id]);
  }
  // about one junction in seven grows into a small room with a pillar (never on a bomb line)
  for (const col of L) for (const n of col) if (rand() < 0.14 && !bomb.includes(n.r) && !nearChoke(m, n.x, n.y, 3)) { g.oct(n.x, n.y, 4.2, 4.2); n.pillar = true; }
  m.flags.push({ x: F.x, y: F.y, team: 0 });
  m.bases.push({ team: 0, x0: Sh.x - Sh.rx - 1, y0: Math.min(Sh.y - Sh.ry, F.y - F.ry) - 1, x1: F.x + F.rx + 1, y1: Math.max(Sh.y + Sh.ry, F.y + F.ry) + 1 });
  soften(m, 1);
  for (const col of L) for (const n of col) if (n.pillar) g.blob(n.x, n.y, 1.1, g.curve < 0.5, g.rock);
  // keep the bomb lines clear of anything placed later
  for (const b of m.bomb) for (let x = b.x0; x < W / 2; x += 2) m.protect.push({ x, y: b.y, r: 1.5, route: true });

  m.axis = ["C"];
  m.battle = [C];
  m.target = { team0: "F'" };
  m.checks = { routes: [["S", "F'"]], minRoutes: 2, journey: [0.75, 1.8], doors: doors.length };
  m.doorsOk = true;
  m.kinds = ["pillars", "gate", "cross", "brackets"];
  m.plazaCount = 0;
  m.motifCount = [0, 1, 2];
  m.minWindows = 4; // a try with fewer is passed over while another might do better
  m.minPairs = 0; // the maze leaves little open room: the central hall's centrepiece is its shape
  m.axisHosts = [{ n: C, cover: 3 }];
  m.finish = (m) => findWindows(m, rand, U);
  return m;
}

/**
 * Windows: where two corridors run side by side behind one to three cells of rock (3 to 9 tiles), a
 * place to thin the wall to one tile and cut a one-tile slot, with a short bay either side of it. Chosen on the left half, spaced apart, each with its mirror
 * twin; 4 to 10 a map. Each is { x, y, t, dir }: t rock cells starting at (x, y), across them along
 * dir ("h": corridors left and right; "v": above and below).
 */
function findWindows(m, rand, U) {
  const { g } = m, { W, H } = g, cand = [];
  const rock = (x, y) => g.get(x, y) === 1;
  // spawns and flag rooms keep windows away; the bomb lines' own marks don't (a window beside one is fine)
  const keep = m.protect.filter((q) => !q.route), near = (x, y, pad) => keep.some((q) => Math.hypot(x - q.x, y - q.y) <= q.r + pad);
  for (let y = 4; y < H - 4; y++) for (let x = 4; x < W / 2 - 3; x++) {
    if (!rock(x, y) || m.mk[y * W + x] || (rock(x - 1, y) && rock(x, y - 1))) continue;
    for (const [dx, dy, dir] of [[1, 0, "h"], [0, 1, "v"]]) {
      if (rock(x - dx, y - dy)) continue; // open just before the wall
      let t = 0;
      while (t < 4 && rock(x + dx * t, y + dy * t)) t++;
      if (t < 1 || t > 3) continue;
      // open beyond it, two cells deep on both sides (corridors, not a dent), and the wall runs on
      // two cells either side across the window (corridors side by side)
      if (rock(x + dx * t, y + dy * t) || rock(x + dx * (t + 1), y + dy * (t + 1)) || rock(x - dx * 2, y - dy * 2)) continue;
      let wall = true;
      for (let s = -2; s <= 2 && wall; s++) for (let k = 0; k < t; k++) if (s && !rock(x + dx * k + dy * s, y + dy * k + dx * s)) { wall = false; break; }
      if (!wall) continue;
      const cx = x + dx * (t - 1) / 2, cy = y + dy * (t - 1) / 2;
      if (near(cx, cy, 1) || nearChoke(m, cx, cy, 2) || cx + t > W / 2 - 2) continue;
      cand.push({ x, y, t, dir, cx, cy });
    }
  }
  const pairs = 2 + Math.floor(rand() * 4); // 4 to 10 windows
  while (m.windows.length < pairs * 2 && cand.length) {
    const c = cand.splice(Math.floor(rand() * cand.length), 1)[0];
    if (m.windows.some((w) => Math.hypot(w.cx - c.cx, w.cy - c.cy) < U * 0.8)) continue;
    m.windows.push(c, { ...c, mirror: true, cx: W - 1 - c.cx });
  }
}

/**
 * The tiles a window changes, for a window on the left half: [index, tile] pairs (0 open, 1 wall) in
 * the 1024 x 1024 grid. The rock across the corridor gap is opened for three tile rows except one
 * tile in the middle of it, which keeps a wall tile above and below a one-tile slot. The twin is the
 * same, mirrored tile for tile.
 */
export function windowTiles(w, ox, oy, N, TW, S = 3) {
  const out = [], along = w.dir === "h";
  const len = w.t * S, start = along ? w.x * S : w.y * S, band = along ? w.y * S : w.x * S, mid = start + Math.floor(len / 2);
  for (let a = start; a < start + len; a++) for (let b = band; b < band + S; b++) {
    const keep = a === mid && b !== band + 1; // the wall: above and below the slot
    let tx = along ? a : b, ty = along ? b : a;
    if (w.mirror) tx = TW - 1 - tx;
    out.push([(oy + ty) * N + ox + tx, keep ? 1 : 0]);
  }
  return out;
}
