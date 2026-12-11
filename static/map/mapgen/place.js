// Placing motifs (motifs.js) on a mode's map: plazas cut along the longer corridors as stages for them,
// centrepieces on the mirror line, and pairs, one on each side of a mirrored map. A motif is kept only
// if it stays 9 tiles clear of walls, spawns, flag rooms and planned chokes, leaves every open cell
// reachable and makes no new narrow passage. Motif rock is marked in m.mk, so its walls can be drawn
// with their own wall set.
import { rng, clearance, allReached, narrowCells, nearChoke, nearProtect, angular } from "./grid.js";
import { MOTIFS, motifRadius, rasterize } from "./motifs.js";

export const GAP = 3; // cells (9 tiles) of flying room round every motif

/**
 * Open rooms cut along the longer corridors, clear of spawns, flag rooms and chokes, as stages for
 * motifs. With m.plazaBeside (Escort) a plaza opens off the side of its corridor, so a shape in it
 * stands clear of the route; otherwise it sits on the corridor, a little to one side.
 */
export function plazas(m, rand, count) {
  const { g } = m, W = g.W, cands = m.lines.filter((l) => l.w >= 3 && l.line.length > 20);
  const keep = m.protect.filter((q) => !q.route); // the route's own marks don't keep a plaza away
  const near = (x, y, pad) => keep.some((q) => Math.hypot(x - q.x, y - q.y) <= q.r + pad);
  m.plazas = m.plazas || [];
  for (let i = 0; i < count * 8 && m.plazas.length < count && cands.length; i++) {
    const l = cands[Math.floor(rand() * cands.length)], j = Math.floor(l.line.length * (0.2 + rand() * 0.6));
    const a = l.line[Math.max(0, j - 2)], b = l.line[Math.min(l.line.length - 1, j + 2)], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const R = 10 + rand() * 4, side = rand() < 0.5 ? -1 : 1, off = m.plazaBeside ? R * 0.95 : (rand() - 0.5) * R * 0.6;
    const p = [l.line[j][0] - (b[1] - a[1]) / len * off * side, l.line[j][1] + (b[0] - a[0]) / len * off * side];
    if (m.sym && p[0] + R > W / 2 - 2) continue;
    if (near(p[0], p[1], R + 2) || nearChoke(m, p[0], p[1], R + 2)) continue;
    if (p[0] - R < 3 || p[1] - R < 3 || p[1] + R > g.H - 4 || p[0] + R > W - 4) continue;
    if (m.plazas.some((q) => Math.hypot(q.x - p[0], q.y - p[1]) < q.r + R + 4)) continue;
    const shape = rand();
    if (shape < 0.4) g.oct(p[0], p[1], R, R * (0.8 + rand() * 0.3));
    else if (shape < 0.75) g.ellipse(p[0], p[1], R, R * (0.8 + rand() * 0.3));
    else g.rrect(p[0], p[1], R, R * 0.85, R * 0.45);
    m.plazas.push({ x: p[0], y: p[1], r: R });
  }
}

const pickKind = (rand, kinds) => {
  const total = kinds.reduce((a, k) => a + MOTIFS[k].w, 0);
  let r = rand() * total;
  for (const k of kinds) { r -= MOTIFS[k].w; if (r <= 0) return k; }
  return kinds[0];
};

/** Asteroids that fit: inside the map, on open cells, clear of spawns and of each other by a tile. */
function fitAsteroids(m, list, S) {
  const { g } = m, TW = g.W * S, TH = g.H * S, taken = new Set();
  const span = (a) => (a.t === 217 ? 2 : 1);
  const mark = (a, set) => { for (let dy = 0; dy < span(a); dy++) for (let dx = 0; dx < span(a); dx++) set.add((a.y + dy) * TW + a.x + dx); };
  for (const a of m.asteroids) mark(a, taken);
  const out = [];
  for (const a of list) {
    const s = span(a);
    if (a.x < 3 * S || a.y < 3 * S || a.x + s > TW - 3 * S || a.y + s > TH - 3 * S) continue;
    let ok = true;
    for (let dy = -1; dy <= s && ok; dy++) for (let dx = -1; dx <= s; dx++) if (taken.has((a.y + dy) * TW + a.x + dx)) { ok = false; break; }
    for (let dy = 0; dy < s && ok; dy++) for (let dx = 0; dx < s; dx++) if (g.get(Math.floor((a.x + dx) / S), Math.floor((a.y + dy) / S))) { ok = false; break; }
    if (!ok || nearProtect(m, a.x / S, a.y / S, 1)) continue;
    mark(a, taken);
    out.push(a);
  }
  return out;
}

/** Puts placed motifs (rasterize results) on the map, or nothing if any breaks a rule. */
function tryPut(m, parts) {
  const { g } = m, { W, H } = g, D = clearance(g), s0 = m.spawns[0];
  // inside the map, 9 tiles clear of rock, and off anything kept clear (spawns, flag rooms, routes, bomb lines)
  for (const r of parts) for (const [x, y] of r.cells) if (x < 3 || y < 3 || x >= W - 3 || y >= H - 3 || (D[y * W + x] ?? 0) < GAP + 1 || nearProtect(m, x, y, 1)) return false;
  const before = g.a.slice(), mk = m.mk.slice(), nAst = m.asteroids.length;
  for (const r of parts) {
    for (const [x, y] of r.cells) { g.a[y * W + x] = 1; m.mk[y * W + x] = 1; }
    m.asteroids.push(...r.ast);
  }
  const box = parts.flatMap((r) => r.cells);
  const bad = !allReached(g, s0.x, s0.y)
    || narrowCells(g).some((c) => !nearChoke(m, c.x, c.y) && box.some(([x, y]) => Math.abs(x - c.x) + Math.abs(y - c.y) <= GAP + 2));
  if (bad) { g.a.set(before); m.mk.set(mk); m.asteroids.length = nAst; return false; }
  return true;
}

/** A motif's twin across the mirror line, exactly: its cells and asteroids mirrored one for one. */
function mirrored(r, W, S) {
  const TW = W * S;
  return { cells: r.cells.map(([x, y]) => [W - 1 - x, y]), ast: r.ast.map((a) => ({ ...a, x: TW - 1 - a.x - (a.t === 217 ? 1 : 0) })) };
}

/**
 * A centrepiece for a battle room on the mirror line: a motif joined with its own mirror image, so it
 * is symmetric itself. Returns false when none fits (the room then gets plain cover).
 */
export function placeAxis(m, rand, host, kinds, S = 3) {
  const W = m.g.W, room = Math.min(host.rx, host.ry) - GAP, walls = kinds.filter((k) => !MOTIFS[k].asteroids);
  if (!walls.length) return false;
  for (let t = 0; t < 8; t++) {
    const straight = angular(m.g, rand);
    const kind = pickKind(rand, walls), prims = MOTIFS[kind].make(rng(Math.floor(rand() * 1e9)), straight), R0 = motifRadius(prims), k = Math.min(1.1, room / R0);
    if (k < 0.75) continue;
    const th = [0, Math.PI / 2, Math.PI / 4][Math.floor(rand() * 3)], cx = (W - 1) / 2;
    const r = rasterize(prims, cx, host.y, th, k, false, S, straight), seen = new Set(), cells = [];
    for (const [x, y] of [...r.cells, ...mirrored(r, W, S).cells]) if (!seen.has(y * W + x)) { seen.add(y * W + x); cells.push([x, y]); }
    if (tryPut(m, [{ cells, ast: [] }])) { m.motifs.push({ kind, x: cx, y: host.y, r: R0 * k, axis: true }); return true; }
  }
  return false;
}

/**
 * Up to `count` motifs of `kinds`, in plazas first, then wherever there is room. On a mirrored map each
 * has a twin on the other side: the exact mirror image, or (`loose`) the same kind built from its own
 * seed, turned and scaled a little differently and up to 1.5 cells off.
 */
export function placeMotifs(m, rand, count, kinds, loose, S = 3) {
  const { g } = m, { W, H } = g, half = m.sym ? W / 2 : W;
  const cands = (m.plazas || []).filter((p) => p.x < half).map((p) => ({ x: p.x, y: p.y, room: p.r - GAP, goes: 0 }));
  let placed = 0;
  const used = new Map();
  for (let tries = 0; placed < count && tries < count * 40; tries++) {
    // a plaza gets several goes (another kind, turn or scale may fit) before the next is tried
    let c = cands[0];
    if (c && ++c.goes >= 6) cands.shift();
    if (!c) {
      const D = clearance(g);
      for (let t = 0; t < 40 && !c; t++) {
        const x = 3 + Math.floor(rand() * (half - 6)), y = 3 + Math.floor(rand() * (H - 6)), d = D[y * W + x];
        if (!g.a[y * W + x] && d >= GAP + 4) c = { x, y, room: d - GAP };
      }
      if (!c) continue;
    }
    // one of each kind, built from its own seed; pick among those that fit this spot
    const straight = angular(g, rand);
    const built = kinds.map((kind) => { const seed = Math.floor(rand() * 1e9), prims = MOTIFS[kind].make(rng(seed), straight); return { kind, seed, prims, R0: motifRadius(prims) }; });
    // no kind more than twice (asteroid kinds excepted: a field is many clusters), so a map mixes them
    const fit = built.filter((b) => c.room / b.R0 >= 0.75 && (MOTIFS[b.kind].asteroids || (used.get(b.kind) || 0) < 2));
    if (!fit.length) continue;
    // for variety: the bigger the motif for the spot the likelier, and each kind less likely once placed
    const weight = (b) => MOTIFS[b.kind].w * (b.R0 / c.room) ** 2 / (1 + (used.get(b.kind) || 0)) ** 3;
    let r = rand() * fit.reduce((t, b) => t + weight(b), 0), chosen = fit[fit.length - 1];
    for (const b of fit) { r -= weight(b); if (r <= 0) { chosen = b; break; } }
    const { kind, seed, prims, R0 } = chosen, mk = MOTIFS[kind];
    const k = Math.min(1.15, c.room / R0);
    // turned by a multiple of 45 degrees, and on a curved map a little more
    const R = R0 * k, eighth = Math.floor(rand() * 8), tilt = (rand() - 0.5) * 0.3, th = eighth * Math.PI / 4 + (straight ? 0 : tilt);
    if (m.sym && c.x + R > W / 2 - GAP - 1) continue;
    if (nearProtect(m, c.x, c.y, R + GAP) || nearChoke(m, c.x, c.y, R + GAP + 1)) continue;
    const one = rasterize(prims, c.x, c.y, th, k, false, S, straight);
    one.ast = fitAsteroids(m, one.ast, S);
    const parts = [one], at = [{ x: c.x, y: c.y }];
    if (m.sym) {
      if (loose) {
        const x = W - 1 - c.x + (rand() - 0.5) * 1.5, y = c.y + (rand() - 0.5) * 1.5;
        const turn = (rand() - 0.5) * 0.5;
        const two = rasterize(mk.make(rng(seed + 1), straight), x, y, th + (straight ? 0 : turn), k * (0.92 + rand() * 0.1), true, S, straight);
        two.ast = fitAsteroids(m, two.ast, S);
        parts.push(two); at.push({ x, y });
      } else { parts.push(mirrored(one, W, S)); at.push({ x: W - 1 - c.x, y: c.y }); }
    }
    if (mk.asteroids && parts.some((p) => p.ast.length < 4)) continue;
    if (!tryPut(m, parts)) continue;
    for (const p of at) m.motifs.push({ kind, x: p.x, y: p.y, r: R });
    used.set(kind, (used.get(kind) || 0) + 1);
    if (cands[0] === c) cands.shift(); // the plaza is taken
    placed++;
  }
  return placed;
}

/** "2 broken ring, 2 small fort, 1 cross": the motifs placed, most first. */
export function motifSummary(m) {
  const n = new Map();
  for (const q of m.motifs || []) n.set(MOTIFS[q.kind].name, (n.get(MOTIFS[q.kind].name) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(", ");
}
