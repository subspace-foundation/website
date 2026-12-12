// The checks every generated map must pass, and what is measured on it. Each check is
// { id, name, ok, value }; the generator retries the seed's next sub-seed until all pass.
import { bfs, clearance, narrowGroups, routes } from "./grid.js";
import { checkBaseMap } from "./basecheck.js";

const S = 3; // tiles per cell
const SPEED = 14; // tiles a second, about a ship's cruising speed, for journey times

export function analyse(m, tiles) {
  // a map of bases (Base duel) is checked as bases, on its final tiles (`tiles`: 1 where open)
  if (m.base) return m.check ? m.check(tiles) : checkBaseMap(m, tiles); // Base pack brings its own (pack.js)
  const { g } = m, { W, H } = g, checks = [], stats = [];
  const add = (id, name, ok, value) => checks.push({ id, name, ok: !!ok, value });
  const at = (p) => Math.round(p.y) * W + Math.round(p.x);
  const s0 = m.spawns[0], { d } = bfs(g, s0.x, s0.y);

  let open = 0, reached = 0;
  for (let i = 0; i < W * H; i++) if (!g.a[i]) { open++; if (d[i] >= 0) reached++; }
  add("connected", "Every route connects", reached === open, `${reached} of ${open} open cells reached`);

  const D = clearance(g);
  add("spawns", "Spawns on open space, with room", m.spawns.every((s) => !g.a[at(s)] && D[at(s)] >= Math.min(s.r, 3)),
    m.spawns.map((s) => `${D[at(s)] * S}`).join(" / ") + " tiles to a wall");

  const groups = narrowGroups(g), passages = groups.filter((G) => G.passage).flatMap((G) => G.cells);
  const planned = (c) => m.chokes.some((k) => Math.hypot(c.x - k.x, c.y - k.y) <= k.r);
  const thin = passages.filter((c) => c.thin).length, stray = passages.filter((c) => !planned(c)).length;
  add("width", "Wide enough to fly: no gap under 6 tiles", thin === 0, thin ? `${thin} cells` : "none");
  add("chokes", "No accidental chokes: gaps under 9 tiles only where planned", stray === 0, stray ? `${stray} cells` : "none");
  if (m.chokes.length) {
    const real = m.chokes.filter((k) => passages.some((c) => Math.hypot(c.x - k.x, c.y - k.y) <= k.r)).length;
    add("planned", "Planned chokes are narrow", real === m.chokes.length, `${real} of ${m.chokes.length}, 6 tiles`);
  }

  const tgt = m.goal ? m.goal : m.flags.length ? m.flags.find((f) => f.team === 1) || m.flags[0] : m.spawns[1];
  const len = d[at(tgt)];
  if (len >= 0) {
    const ratio = len / Math.max(W, H), [lo, hi] = m.checks.journey;
    add("journey", "Journey to the target", ratio >= lo && ratio <= hi, `${len * S} tiles, about ${Math.round(len * S / SPEED)} s`);
  } else add("journey", "Journey to the target", false, "no way there");

  if (m.checks.routes) {
    const rs = m.checks.routes.map(([a, b]) => routes(m.nodes, m.edges, a, b)), worst = Math.min(...rs);
    add("routes", rs.length > 1 ? "Two ways round each leg" : "Separate routes to the target", worst >= m.checks.minRoutes,
      `${rs.length > 1 ? "fewest " : ""}${worst} (needs ${m.checks.minRoutes})`);
  }
  if (m.checks.doors != null) add("doors", "Doors into the flag room", m.checks.doors >= 2, `${m.checks.doors}, each 6 tiles wide`);

  if (m.sym && m.spawns.length >= 2) {
    const two = m.flags.length === 2;
    const t0 = two ? m.flags.find((f) => f.team === 1) : m.flags.length ? tgt : m.spawns[1];
    const t1 = two ? m.flags.find((f) => f.team === 0) : m.flags.length ? tgt : m.spawns[0];
    const a = bfs(g, m.spawns[0].x, m.spawns[0].y).d[at(t0)], b = bfs(g, m.spawns[1].x, m.spawns[1].y).d[at(t1)];
    add("fair", "Fair: both teams' journeys match", a >= 0 && Math.abs(a - b) <= Math.max(1, a * 0.05), `${a * S} / ${b * S} tiles`);
  }

  if (m.battle.length && len >= 0) {
    let on = 0;
    // from the open cell nearest a battle room's middle: a centrepiece may stand on the middle itself
    const openNear = (p) => {
      for (let r = 0; r <= 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = Math.round(p.x) + dx, y = Math.round(p.y) + dy;
        if (x > 0 && y > 0 && x < W - 1 && y < H - 1 && !g.a[y * W + x]) return { x, y };
      }
      return p;
    };
    for (const b0 of m.battle) {
      const b = openNear(b0), ds = d[at(b)], dt = bfs(g, b.x, b.y).d[at(tgt)];
      if (ds >= 0 && dt >= 0 && ds + dt <= len * 1.35) on++;
    }
    add("battle", "Battle points on the way", on >= Math.min(2, m.battle.length), `${on} of ${m.battle.length}`);
  }

  if (m.asteroids.length) {
    const big = m.asteroids.filter((a) => a.t === 217).length;
    add("asteroids", "Asteroids clear of spawns", m.spawns.every((s) => m.asteroids.every((a) => Math.hypot(a.x / S - s.x, a.y / S - s.y) >= s.r + 1)), "none inside a spawn ring");
    stats.push(["Asteroids", `${m.asteroids.length} (${big} large)`]);
  }

  // the widest way through: the largest clearance that still gets from the spawn to the target
  if (len >= 0) {
    let lo = 1, hi = 30;
    const through = (c) => { const blk = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) if (D[i] < c) blk[i] = 1; blk[at(s0)] = 0; blk[at(tgt)] = 0; return bfs(g, s0.x, s0.y, blk).d[at(tgt)] >= 0; };
    while (lo < hi) { const c = (lo + hi + 1) >> 1; if (through(c)) lo = c; else hi = c - 1; }
    stats.push(["Widest way through narrows to", lo === 1 ? "6 tiles, at a planned choke" : `${(2 * lo - 1) * S} tiles`]);
  }
  stats.push(["Size", `${W * S} × ${H * S} tiles`], ["Open space", `${Math.round(open / (W * H) * 100)}%`], ["Planned chokes", String(m.chokes.length)]);
  return { checks, stats, ok: checks.every((c) => c.ok) };
}
