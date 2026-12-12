// Base duel (website#266): each team has its own classic base (basegen.js, website#265), one winding
// path from its goal room, where the team spawns and its flag is, out to a middle hall; the other
// team's base is its exact mirror image. A team wins in the other team's goal room. "Long base" is the
// other layout: one point-symmetric base, a single path from one team's goal room through a middle
// hall (the base's own goal room) to the other team's, with no way in from outside.
//
// Unlike the cave modes this works in tiles, straight from the base's grid, so its 1-tile inner walls
// stay as drawn: the plan's `a` is the map, 0 open and 1 rock, with rock all round the bases.
import { makeBase, OPEN } from "./basegen.js";
import { rng } from "./grid.js";

export const LAYOUTS = { "two-bases": "Two bases, mirrored", long: "Long base" };
/** Cells across a base at each map size; Long base is about twice as long and as high. */
const CELLS = { small: 6, medium: 9, large: 11, huge: 12 };
const M = 4; // rock between the map's edge and anything open
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** A tile rect for a cell of a base: its open inside. */
const cellRect = (b, c) => { const cx = c % b.nx, cy = Math.floor(c / b.nx); return { x: b.X0[cx] + 1, y: b.Y0[cy] + 1, w: b.cw[cx], h: b.rh[cy] }; };

/**
 * A team's spot in a room: the spawn on its middle tile, the flag `deep` tiles further in the
 * direction `d` (away from the way in), one tile short of the wall.
 */
function spots(r, d) {
  const cx = r.x + Math.floor((r.w - 1) / 2), cy = r.y + Math.floor((r.h - 1) / 2);
  const deep = Math.max(1, Math.floor(((d[0] ? r.w : r.h) - 1) / 2) - 1);
  return { spawn: [cx, cy], flag: [cx + d[0] * deep, cy + d[1] * deep], r: Math.max(1, Math.floor(Math.min(r.w, r.h) / 2) - 2) };
}

/**
 * The plan for one map. options: size small|medium|large|huge; layout two-bases|long; width 5-10
 * (default 7); loops none|rare|some; curve 0 (straight) to 1. Returns { base: true, W, H, a, layout,
 * width, curve, spawns, flags, bases, regions, parts, hall, sym } in tiles; `parts` are the bases as
 * placed: { b, ox, oy, flip, closed } (flip: drawn mirrored left to right; closed: no entrance).
 */
export function duel(seed, options = {}) {
  const rand = rng((seed >>> 0) ^ 0x2545f491), n = CELLS[options.size] ?? CELLS.medium;
  const width = Math.max(5, Math.min(10, Math.round(options.width ?? 7))), curve = options.curve ?? 0;
  const layout = LAYOUTS[options.layout] ? options.layout : "two-bases", loops = options.loops ?? "rare";
  const pick = () => { const r = rand(); return r < 0.6 ? "rect" : r < 0.8 ? "oct" : "round"; };
  return layout === "long"
    ? longBase(seed, { n, width, curve, loops, shape: rand() < 0.75 ? "rect" : "oct" })
    : twoBases(seed, { n, width, curve, loops, shape: pick() });
}

function twoBases(seed, { n, width, curve, loops, shape }) {
  // facing right (side 0): its entrance opens toward the middle
  const b = makeBase(seed, { width, nx: n, ny: n, shape, sym: "free", loops, curve, face: 0 });
  const e = b.entrances[0], BW = b.W, BH = b.H;
  // the middle hall: round, or an octagon when walls are straight; the corridor to it is as wide as
  // the entrance and runs level with it, so the hall sits level with the entrance
  const R = Math.max(18, Math.round(2.4 * n + width)), G = 10 + width;
  const W = 2 * (M + BW + G + R), cx = W / 2 - 0.5, ey = e.y + (e.h - 1) / 2;
  const oy = Math.max(M, Math.ceil(M + R + 2 - ey)), hy = oy + ey;
  const H = Math.max(oy + BH, Math.ceil(hy + R + 3)) + M;
  const a = new Uint8Array(W * H).fill(1), at = (x, y) => y * W + x;
  // the left base, as drawn (its outside is rock)
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) if (b.a[y * BW + x] === OPEN) a[at(M + x, oy + y)] = 0;
  // the hall's left half
  const round = curve >= 0.5, inHall = (dx, dy) => (round ? dx * dx + dy * dy <= R * R : Math.max(Math.abs(dx), Math.abs(dy)) <= R && Math.abs(dx) + Math.abs(dy) <= R * 1.4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) if (inHall(x - cx, y - hy)) a[at(x, y)] = 0;
  // the corridor from the entrance to the hall's middle
  for (let y = oy + e.y; y < oy + e.y + e.h; y++) for (let x = M + e.x + 1; x < W / 2; x++) a[at(x, y)] = 0;
  // two pillars in the hall, above and below the corridor's line: square, or round when curved
  const off = Math.round(R * 0.45) + 0.5, pr = Math.max(2.5, Math.round(R * 0.11) + 0.5);
  for (const py of [hy - off, hy + off]) for (let y = Math.floor(py - pr); y <= py + pr; y++) for (let x = Math.floor(cx - pr); x < W / 2; x++) {
    const dx = x - cx, dy = y - py;
    if (round ? dx * dx + dy * dy <= pr * pr : Math.abs(dx) <= pr && Math.abs(dy) <= pr) a[at(x, y)] = 1;
  }
  // the right half: the exact mirror image
  for (let y = 0; y < H; y++) for (let x = W / 2; x < W; x++) a[at(x, y)] = a[at(W - 1 - x, y)];

  // each team in its own goal room: the spawn in the middle, the flag deeper in, away from the way in
  const path = b.paths[0].cells, prev = path.length > 1 ? path[path.length - 2] : e.cell, last = path[path.length - 1];
  const into = b.goal.cells.includes(last) ? prev : last, g0 = b.goal.cells[0];
  const d = [Math.sign((g0 % b.nx) - (into % b.nx)), Math.sign(Math.floor(g0 / b.nx) - Math.floor(into / b.nx))];
  const room = { x: M + b.goal.x, y: oy + b.goal.y, w: b.goal.w, h: b.goal.h }, sp = spots(room, d[0] || d[1] ? d : [-1, 0]);
  const mx = (x) => W - 1 - x, room1 = { ...room, x: W - room.x - room.w };
  const plan = {
    base: true, W, H, a, layout: "two-bases", width, curve, sym: "mirror",
    spawns: [{ team: 0, x: sp.spawn[0], y: sp.spawn[1], r: sp.r }, { team: 1, x: mx(sp.spawn[0]), y: sp.spawn[1], r: sp.r }],
    flags: [{ team: 0, x: sp.flag[0], y: sp.flag[1] }, { team: 1, x: mx(sp.flag[0]), y: sp.flag[1] }],
    bases: [{ team: 0, ...room }, { team: 1, ...room1 }],
    hall: { x: cx, y: hy, r: R, pillars: 2 },
    regions: [{ name: "Middle hall", team: -1, rect: { x: Math.ceil(cx - R), y: Math.ceil(hy - R), w: 2 * Math.floor(R) + 2, h: 2 * Math.floor(R) + 1 } }],
    parts: [{ b, ox: M, oy, flip: false }, { b, ox: W - M - BW, oy, flip: true }],
  };
  return plan;
}

function longBase(seed, { n, width, curve, loops, shape }) {
  // one base, turned 180 degrees onto itself: each half's path runs from its entrance cell (now a
  // team's goal room, closed off) to the goal room in the middle (now the middle hall)
  const b = makeBase(seed, { width, nx: 2 * n, ny: n, shape, sym: "point", loops, curve, face: 2 });
  const W = b.W + 2 * M, H = b.H + 2 * M, a = new Uint8Array(W * H).fill(1);
  for (let y = 0; y < b.H; y++) for (let x = 0; x < b.W; x++) if (b.a[y * b.W + x] === OPEN) a[(M + y) * W + M + x] = 0;
  // no way out: the entrances are walled up again
  for (const e of b.entrances) for (let y = e.y; y < e.y + e.h; y++) for (let x = e.x; x < e.x + e.w; x++) a[(M + y) * W + M + x] = 1;
  // Red at the left end, as in the other layout
  const ends = b.entrances.map((e) => ({ e, r: cellRect(b, e.cell) })).sort((p, q) => p.r.x - q.r.x);
  const teams = ends.map(({ e, r }, t) => {
    const room = { x: M + r.x, y: M + r.y, w: r.w, h: r.h };
    return { t, room, sp: spots(room, DIRS[e.side]) };
  });
  const g = b.goal;
  return {
    base: true, W, H, a, layout: "long", width, curve, sym: "point",
    spawns: teams.map(({ t, sp }) => ({ team: t, x: sp.spawn[0], y: sp.spawn[1], r: sp.r })),
    flags: teams.map(({ t, sp }) => ({ team: t, x: sp.flag[0], y: sp.flag[1] })),
    bases: teams.map(({ t, room }) => ({ team: t, ...room })),
    hall: { x: M + g.x + (g.w - 1) / 2, y: M + g.y + (g.h - 1) / 2, r: Math.min(g.w, g.h) / 2, pillars: 0 },
    regions: [{ name: "Middle hall", team: -1, rect: { x: M + g.x, y: M + g.y, w: g.w, h: g.h } }],
    parts: [{ b, ox: M, oy: M, flip: false, closed: true }],
  };
}
