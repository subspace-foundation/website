// The cell grid the mode generator carves (one cell = 3 x 3 tiles), and the measuring it does:
// reach, clearance, narrow passages (planned or not), repair, and separate routes in the plan.
// Pure functions over plain data; works in the browser and in Node.

/** A small fast PRNG (mulberry32): a seed always gives the same map. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * How far toward curves the generator goes (website#246), from 0 (straight: walls horizontal, vertical
 * or 45 degrees) to 1 (curved: today's look). Set by generate() for the map it is making.
 */
export const style = { curve: 1 };

/**
 * Whether the next piece is drawn angular: always below the middle of the slider, never at 1, and in
 * between more often the nearer the middle. Draws a random number only in between, so the ends keep
 * their maps.
 */
export function angular(g, rand) {
  const p = Math.max(0, Math.min(1, (g.curve - 0.5) * 2)); // the chance of a curve
  return p <= 0 ? true : p >= 1 ? false : rand() >= p;
}

/** A W x H grid of cells, all rock (1) to start; open cells are 0. Carving never opens the 2-cell border. */
export function Grid(W, H) {
  const a = new Uint8Array(W * H).fill(1);
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const g = {
    W, H, a, inside, curve: style.curve,
    get: (x, y) => (inside(x, y) ? a[y * W + x] : 1),
    open(x, y) { x = Math.round(x); y = Math.round(y); if (x >= 2 && y >= 2 && x < W - 2 && y < H - 2) a[y * W + x] = 0; },
    rock(x, y) { x = Math.round(x); y = Math.round(y); if (inside(x, y)) a[y * W + x] = 1; },
    disc(cx, cy, r, put = g.open) {
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
        for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) put(x, y);
    },
    /** A regular octagon (sides horizontal, vertical and 45 degrees) r cells from its centre to each side. */
    octa(cx, cy, r, put = g.open) {
      const k = r * Math.SQRT2;
      for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
        for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if (Math.abs(x - cx) <= r && Math.abs(y - cy) <= r && Math.abs(x - cx) + Math.abs(y - cy) <= k) put(x, y);
    },
    /** A round blob, or with `straight` an octagon. */
    blob(cx, cy, r, straight, put = g.open) { if (straight) g.octa(cx, cy, r, put); else g.disc(cx, cy, r, put); },
    ellipse(cx, cy, rx, ry) {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) g.open(x, y);
    },
    oct(cx, cy, rx, ry) {
      const k = Math.min(rx, ry) * 0.45;
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) if (Math.abs(x - cx) + Math.abs(y - cy) <= rx + ry - k) g.open(x, y);
    },
    rrect(cx, cy, rx, ry, r) {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
          const dx = Math.max(0, Math.abs(x - cx) - (rx - r)), dy = Math.max(0, Math.abs(y - cy) - (ry - r));
          if (dx * dx + dy * dy <= r * r) g.open(x, y);
        }
    },
  };
  return g;
}

/** Cuts a plan room (n.shape: ellipse, oct or rrect; picked at random when unset). */
export function room(g, rand, n) {
  let k = n.shape || ["ellipse", "oct", "rrect"][Math.floor(rand() * 3)];
  // angular: an ellipse becomes an octagon, a rounded box a box with its corners cut at 45 degrees
  if (k !== "oct" && angular(g, rand)) k = k === "ellipse" ? "oct" : "box";
  if (k === "box") { box(g, n.x, n.y, n.rx, n.ry, Math.min(n.rx, n.ry) * 0.3); n.shape = "box"; return; }
  n.shape = k;
  if (k === "ellipse") g.ellipse(n.x, n.y, n.rx, n.ry);
  else if (k === "oct") g.oct(n.x, n.y, n.rx, n.ry);
  else g.rrect(n.x, n.y, n.rx, n.ry, Math.min(n.rx, n.ry) * 0.5);
}

/** A box rx by ry from its centre, its corners cut c cells at 45 degrees. */
function box(g, cx, cy, rx, ry, c) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) if (Math.abs(x - cx) <= rx && Math.abs(y - cy) <= ry && Math.abs(x - cx) + Math.abs(y - cy) <= rx + ry - c) g.open(x, y);
}

/**
 * Points every half cell along straight runs from p to q, horizontal or vertical then 45 degrees
 * (or the other way round with `diagFirst`): an angular path's leg.
 */
function leg(p, q, diagFirst, out) {
  const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.min(Math.abs(dx), Math.abs(dy)), sx = Math.sign(dx), sy = Math.sign(dy);
  const diag = [sx * d, sy * d], flat = [dx - sx * d, dy - sy * d];
  const parts = diagFirst ? [diag, flat] : [flat, diag];
  let [x, y] = p;
  for (const [ex, ey] of parts) {
    const n = Math.ceil(Math.max(Math.abs(ex), Math.abs(ey)) * 2);
    for (let i = 1; i <= n; i++) out.push([x + ex * i / n, y + ey * i / n]);
    x += ex; y += ey;
  }
}

/** The centre line of a curve from a to b, bent through one or two points pushed aside by up to `wig` of its length. */
export function curve(rand, a, b, wig, straight = false) {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const k = L > 30 ? 2 : 1, pts = [[a.x, a.y]];
  for (let i = 1; i <= k; i++) {
    const t = i / (k + 1), o = (rand() - 0.5) * 2 * wig * L;
    pts.push([a.x + dx * t + nx * o, a.y + dy * t + ny * o]);
  }
  pts.push([b.x, b.y]);
  if (straight) {
    // straight runs with 45 degree turns through whole-cell points, so the walls come out clean
    const P = pts.map(([x, y]) => [Math.round(x), Math.round(y)]), line = [[a.x, a.y], P[0]];
    for (let i = 1; i < P.length; i++) leg(P[i - 1], P[i], i % 2 === 0, line);
    line.push([b.x, b.y]);
    return line;
  }
  const P = [pts[0], ...pts, pts[pts.length - 1]], line = [];
  for (let s = 1; s < P.length - 2; s++) {
    const [p0, p1, p2, p3] = [P[s - 1], P[s], P[s + 1], P[s + 2]];
    const n = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * 2) + 1;
    for (let i = 0; i < n; i++) {
      const t = i / n, t2 = t * t, t3 = t2 * t;
      const f = (q0, q1, q2, q3) => 0.5 * (2 * q1 + (-q0 + q2) * t + (2 * q0 - 5 * q1 + 4 * q2 - q3) * t2 + (-q0 + 3 * q1 - 3 * q2 + q3) * t3);
      line.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  line.push([b.x, b.y]);
  return line;
}

// a 2 x 2 stamp: a passage exactly 2 cells (6 tiles) across
const stamp2 = (g, x, y) => { const X = Math.floor(x), Y = Math.floor(y); g.open(X, Y); g.open(X + 1, Y); g.open(X, Y + 1); g.open(X + 1, Y + 1); };

/** A corridor w cells wide along a curve; `pinch` [t0, t1] makes that stretch a planned choke, 2 cells wide. Returns its centre line. */
export function corridor(m, rand, a, b, w, wig = 0.22, pinch = null) {
  const { g } = m, straight = angular(g, rand), line = curve(rand, a, b, wig, straight);
  // where along it a pinch falls: as planned on a curve; on a straight line, whose legs can run inside
  // a room or alongside another corridor, the stretch as long as planned that stays farthest from the
  // rooms and the corridors already cut
  let at = (i) => i / (line.length - 1);
  if (straight && pinch) {
    const clear = line.map(([x, y]) => {
      let d = Infinity;
      for (const n of m.nodes) if (n.rx) d = Math.min(d, (Math.hypot((x - n.x) / n.rx, (y - n.y) / n.ry) - 1) * Math.min(n.rx, n.ry));
      for (const l of m.lines) for (const [lx, ly] of l.line) d = Math.min(d, Math.hypot(lx - x, ly - y) - l.w / 2);
      return d;
    });
    const n = Math.max(2, Math.round((pinch[1] - pinch[0]) * (line.length - 1)));
    let best = -Infinity, s0 = Math.round(pinch[0] * (line.length - 1));
    for (let s = 0; s + n < line.length; s++) { const v = Math.min(...clear.slice(s, s + n + 1)); if (v > best) { best = v; s0 = s; } }
    const L = line.length - 1, p0 = pinch[0];
    at = (i) => p0 + (i - s0) / L;
  }
  line.forEach(([x, y], i) => { if (!(pinch && at(i) >= pinch[0] && at(i) <= pinch[1])) g.blob(x, y, w / 2, straight); });
  if (pinch) {
    const seg = line.filter((_, i) => at(i) >= pinch[0] - 0.02 && at(i) <= pinch[1] + 0.02);
    for (const [x, y] of seg) stamp2(g, x, y);
    const mid = seg[seg.length >> 1];
    m.chokes.push({ x: mid[0] + 0.5, y: mid[1] + 0.5, r: Math.max(3, seg.length / 4 + 2) });
  }
  m.lines.push({ line, w });
  return line;
}

/** A short straight door 2 cells wide from p to q: a planned choke. */
export function door(m, p, q) {
  if (m.g.curve < 0.5) { // straight: along a straight run with a 45 degree turn
    const line = [[p.x, p.y]];
    leg([p.x, p.y], [q.x, q.y], false, line);
    for (const [x, y] of line) stamp2(m.g, x, y);
  } else {
    const n = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * 2) + 1;
    for (let i = 0; i <= n; i++) stamp2(m.g, p.x + (q.x - p.x) * i / n, p.y + (q.y - p.y) * i / n);
  }
  m.chokes.push({ x: (p.x + q.x) / 2 + 0.5, y: (p.y + q.y) / 2 + 0.5, r: Math.max(3, Math.hypot(q.x - p.x, q.y - p.y) / 2 + 2) });
}

export const nearChoke = (m, x, y, pad = 0) => m.chokes.some((c) => Math.hypot(x - c.x, y - c.y) <= c.r + pad);
export const nearProtect = (m, x, y, pad = 0) => m.protect.some((p) => Math.hypot(x - p.x, y - p.y) <= p.r + pad);

/** Rounded walls: rock with 5 or more open neighbours opens (never near a planned choke). */
export function soften(m, rounds = 2) {
  const { g } = m, { W, H } = g;
  for (let r = 0; r < rounds; r++) {
    const next = g.a.slice();
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      if (!g.a[y * W + x] || nearChoke(m, x, y, 1)) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && !g.get(x + dx, y + dy)) n++;
      if (n >= 5) next[y * W + x] = 0;
    }
    g.a.set(next);
  }
}

/** Rough walls: bites out of room and corridor walls. Only opens rock, so planned widths hold. */
export function bite(m, rand, amount) {
  const { g } = m, { W, H } = g;
  if (g.curve < 0.5) return; // straight walls stay straight
  for (let i = 0; i < W * H * amount; i++) {
    const x = 2 + Math.floor(rand() * (W - 4)), y = 2 + Math.floor(rand() * (H - 4));
    if (!g.a[y * W + x] || nearChoke(m, x, y, 3)) continue;
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!g.get(x + dx, y + dy)) n++;
    if (n >= 1 && n <= 2 && rand() < 0.5) g.disc(x, y, 1 + rand() * 1.2);
  }
}

/** The left half copied, mirrored, over the right. */
export function mirrorX(g) {
  const { W, H, a } = g;
  for (let y = 0; y < H; y++) for (let x = 0; x < W >> 1; x++) a[y * W + W - 1 - x] = a[y * W + x];
}

/** Breadth-first steps from (sx, sy) through open cells (4-way), with `block` cells skipped. */
export function bfs(g, sx, sy, block) {
  const { W, H, a } = g, d = new Int32Array(W * H).fill(-1), from = new Int32Array(W * H).fill(-1);
  sx = Math.round(sx); sy = Math.round(sy);
  if (!g.inside(sx, sy) || a[sy * W + sx]) return { d, from };
  const q = [sy * W + sx];
  d[q[0]] = 0;
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % W, y = (i - x) / W;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const j = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || a[j] || d[j] >= 0 || (block && block[j])) continue;
      d[j] = d[i] + 1; from[j] = i; q.push(j);
    }
  }
  return { d, from };
}

/** Each cell's chessboard distance to the nearest rock cell (0 for rock). */
export function clearance(g) {
  const { W, H, a } = g, D = new Int32Array(W * H).fill(-1), q = [];
  for (let i = 0; i < W * H; i++) if (a[i]) { D[i] = 0; q.push(i); }
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % W, y = (i - x) / W;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy, j = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || D[j] >= 0) continue;
      D[j] = D[i] + 1; q.push(j);
    }
  }
  return D;
}

/** True when every open cell is reachable from (sx, sy). */
export function allReached(g, sx, sy) {
  const { d } = bfs(g, sx, sy);
  for (let i = 0; i < g.W * g.H; i++) if (!g.a[i] && d[i] < 0) return false;
  return true;
}

const N8 = (W) => [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];

/**
 * Narrow places, grouped. A narrow cell is open, next to rock, with no neighbour any further from rock:
 * a ridge 1 or 2 cells (3 to 6 tiles) across, in any direction. Neighbouring narrow cells form a group.
 * A group that opens onto wide space in two or more separate places is a passage; one that opens in only
 * one place is a spur (a dead-end tip or a dent). `thin` marks a cell with rock straight across it on
 * both sides (a single cell, 3 tiles, across).
 */
export function narrowGroups(g) {
  const { W, H, a } = g, D = clearance(g), raw = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (a[i] || D[i] !== 1) continue;
    let wide = false;
    for (const d of N8(W)) if (D[i + d] >= 2) { wide = true; break; }
    if (!wide) raw.push({ x, y, i, thin: !!((a[i - 1] && a[i + 1]) || (a[i - W] && a[i + W])) });
  }
  const at = new Map(raw.map((c) => [c.i, c])), seen = new Set(), groups = [], n8 = N8(W);
  for (const c of raw) {
    if (seen.has(c.i)) continue;
    const cells = [], q = [c.i];
    seen.add(c.i);
    while (q.length) {
      const i = q.pop();
      cells.push(at.get(i));
      for (const d of n8) if (at.has(i + d) && !seen.has(i + d)) { seen.add(i + d); q.push(i + d); }
    }
    const contact = new Set();
    for (const k of cells) for (const d of n8) { const j = k.i + d; if (!a[j] && !at.has(j)) contact.add(j); }
    let parts = 0;
    const done = new Set();
    for (const j of contact) {
      if (done.has(j)) continue;
      parts++;
      const q2 = [j];
      done.add(j);
      while (q2.length) { const i = q2.pop(); for (const d of n8) if (contact.has(i + d) && !done.has(i + d)) { done.add(i + d); q2.push(i + d); } }
    }
    groups.push({ cells, passage: parts !== 1 });
  }
  return groups;
}

/** The cells of every narrow passage (spurs left out). */
export const narrowCells = (g) => narrowGroups(g).filter((G) => G.passage).flatMap((G) => G.cells);

/** Fills dead-end spurs, then widens every passage the plan didn't ask for; returns how many narrow cells are left. */
export function repair(m) {
  const { g } = m, { W, H } = g;
  const prune = () => {
    for (let pass = 0; pass < 6; pass++) {
      let n = 0;
      for (const G of narrowGroups(g)) {
        if (G.passage || G.cells.some((c) => nearProtect(m, c.x, c.y) || nearChoke(m, c.x, c.y))) continue;
        for (const c of G.cells) { g.a[c.i] = 1; n++; }
      }
      if (!n) return;
    }
  };
  const left = () => narrowCells(g).filter((c) => !nearChoke(m, c.x, c.y));
  for (let pass = 0; pass < 6; pass++) {
    prune();
    const nar = left();
    if (!nar.length) return 0;
    for (const c of nar) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = c.x + dx, y = c.y + dy;
      if (x >= 2 && y >= 2 && x < W - 2 && y < H - 2 && g.a[y * W + x] && !nearChoke(m, x, y)) g.a[y * W + x] = 0;
    }
  }
  prune();
  return left().length;
}

/** How many routes from plan node s to t share no node (Edmonds-Karp max-flow, each node split in two). */
export function routes(nodes, edges, s, t) {
  const id = new Map(nodes.map((n, i) => [n.id, i]));
  if (!id.has(s) || !id.has(t)) return 0;
  const N = nodes.length * 2, cap = new Map(), adj = Array.from({ length: N }, () => []);
  const add = (u, v, c) => {
    const k = u + "," + v;
    if (!cap.has(k)) { adj[u].push(v); adj[v].push(u); cap.set(k, 0); if (!cap.has(v + "," + u)) cap.set(v + "," + u, 0); }
    cap.set(k, cap.get(k) + c);
  };
  nodes.forEach((n, i) => add(2 * i, 2 * i + 1, n.id === s || n.id === t ? 99 : 1));
  for (const [a, b] of edges) {
    const i = id.get(a), j = id.get(b);
    if (i == null || j == null) continue;
    add(2 * i + 1, 2 * j, 1); add(2 * j + 1, 2 * i, 1);
  }
  const S0 = 2 * id.get(s), T0 = 2 * id.get(t) + 1;
  let flow = 0;
  for (;;) {
    const prev = new Array(N).fill(-1);
    prev[S0] = S0;
    const q = [S0];
    while (q.length && prev[T0] < 0) { const u = q.shift(); for (const v of adj[u]) if (prev[v] < 0 && cap.get(u + "," + v) > 0) { prev[v] = u; q.push(v); } }
    if (prev[T0] < 0) break;
    for (let v = T0; v !== S0; v = prev[v]) { const u = prev[v]; cap.set(u + "," + v, cap.get(u + "," + v) - 1); cap.set(v + "," + u, cap.get(v + "," + u) + 1); }
    flow++;
  }
  return flow;
}
