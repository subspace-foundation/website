// Base duel (website#266): each team has its own classic base (basegen.js, website#265), one winding
// path from its goal room, where the team spawns and its flag is, out to its entrance. The two bases
// are packed against each other (website#323): they share one wall, with one door in it where their
// entrances meet, and no middle and no rock between them. The other team's base is the exact mirror
// image, or ("each its own") another base of the same outline and size whose main path is within 3%
// as long. A team wins in the other team's goal room. "Long base" is the other layout: one
// point-symmetric base, a single path from one team's goal room through a middle hall (the base's own
// goal room) to the other team's, with no way in from outside.
//
// Unlike the cave modes this works in tiles, straight from the base's grid, so its 1-tile inner walls
// stay as drawn: the plan's `a` is the map, 0 open and 1 rock, with rock all round the bases.
import { makeBase, OPEN, OUTLINES } from "./basegen.js";
import { flyable } from "./basecheck.js";
import { rng } from "./grid.js";

export const LAYOUTS = { "two-bases": "Two bases, mirrored", balanced: "Two bases, each its own", long: "Long base" };
/** How far apart (a share of the first's length) the two main paths of "each its own" may be. */
export const BALANCE = 0.03, TRIES = 12;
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
 * The plan for one map. options: size small|medium|large|huge; layout two-bases|balanced|long; width
 * 5-10 (default 7); loops none|rare|some; curve 0 (straight) to 1; wild 0-1 (wildness, default 0: the
 * outline, size spread, diagonal corridors and rooms, basegen.js). Returns { base: true, W, H, a,
 * layout, width, curve, wild, spawns, flags, bases, regions, parts, door or hall, sym, mirrored } in tiles;
 * `parts` are the bases as placed: { b, ox, oy, flip, closed } (flip: drawn mirrored left to right;
 * closed: no entrance). `mirrored` is set when "each its own" found no second base close enough and
 * the other team's base is the mirror image instead.
 */
export function duel(seed, options = {}) {
  const rand = rng((seed >>> 0) ^ 0x2545f491), n = CELLS[options.size] ?? CELLS.medium;
  const width = Math.max(5, Math.min(10, Math.round(options.width ?? 7))), curve = options.curve ?? 0;
  const layout = LAYOUTS[options.layout] ? options.layout : "two-bases", loops = options.loops ?? "rare";
  const wild = Math.max(0, Math.min(1, Number(options.wild) || 0));
  const pick = () => { const r = rand(); return r < 0.6 ? "rect" : r < 0.8 ? "oct" : "round"; };
  if (layout === "long") return longBase(seed, { n, width, curve, loops, wild, shape: rand() < 0.75 ? "rect" : "oct" });
  // wildness: any outline (more often the wilder), and sizes from 2 cells fewer to 4 more each way
  let shape = pick();
  if (wild > 0 && rand() < 0.4 + 0.6 * wild) shape = OUTLINES[1 + Math.floor(rand() * (OUTLINES.length - 1))];
  const spread = Math.round(wild * 6), size = () => (spread ? n - Math.floor(spread / 3) + Math.floor(rand() * (spread + 1)) : n);
  const nx = size(), ny = size();
  return twoBases(seed, { nx, ny, width, curve, loops, wild, shape, balanced: layout === "balanced" });
}

/**
 * The spot for a team in its base's goal room (in the base's own tiles), facing away from the way in.
 * A wild base's walls can be cut at an angle near the goal room, so the flag comes back toward the
 * spawn until a ship of the narrowest gap reaches it.
 */
function goalSpots(b) {
  const e = b.entrances[0], path = b.paths[0].cells, prev = path.length > 1 ? path[path.length - 2] : e.cell, last = path[path.length - 1];
  const into = b.goal.cells.includes(last) ? prev : last, g0 = b.goal.cells[0];
  const d = [Math.sign((g0 % b.nx) - (into % b.nx)), Math.sign(Math.floor(g0 / b.nx) - Math.floor(into / b.nx))];
  const room = { x: b.goal.x, y: b.goal.y, w: b.goal.w, h: b.goal.h }, dd = d[0] || d[1] ? d : [-1, 0], sp = spots(room, dd);
  const cover = flyable(b), ok = ([x, y]) => cover[y * b.W + x] && b.a[y * b.W + x] === OPEN;
  while (!ok(sp.flag) && (sp.flag[0] !== sp.spawn[0] || sp.flag[1] !== sp.spawn[1])) sp.flag = [sp.flag[0] - dd[0], sp.flag[1] - dd[1]];
  return { room, sp };
}

function twoBases(seed, { nx, ny, width, curve, loops, wild, shape, balanced }) {
  // each base faces right (side 0), its entrance on its outermost column, so the two meet there
  const opt = { width, nx, ny, shape, shapeSeed: seed, sym: "free", loops, curve, face: 0, wild, flush: true };
  const L = makeBase(seed, opt), eL = L.entrances[0];
  let R = L, mirrored = false;
  if (balanced) {
    // another base for the right team: the same outline, size and column and row widths, its entrance
    // in the same cell, its main path as long within BALANCE: the first of TRIES tries that is, or the
    // mirror if none is. The budget is in tries, not time, so a seed draws the same map on any machine;
    // 9 in 10 find one in the first three, and TRIES keeps Randomize short when none does
    let best = null;
    for (let k = 1; k <= TRIES; k++) {
      let c;
      try { c = makeBase((seed * 2654435761 + k * 40503) >>> 0, { ...opt, start: eL.cell, cw: L.cw, rh: L.rh }); } catch { continue; }
      const e = c.entrances[0];
      if (c.H !== L.H || e.y !== eL.y || e.h !== eL.h || c.a.every((v, i) => v === L.a[i])) continue; // the same layout is no other
      const d = Math.abs(c.paths[0].tiles - L.paths[0].tiles) / L.paths[0].tiles;
      if (!best || d < best.d) best = { c, d };
      if (d <= BALANCE) break;
    }
    if (best && best.d <= BALANCE) R = best.c; else mirrored = true;
  }
  // the left base from x = M, the right one drawn mirrored; they share one wall column, xs
  const xs = M + L.W - 1, W = xs + R.W + M, oy = M, H = oy + Math.max(L.H, R.H) + M;
  const a = new Uint8Array(W * H).fill(1), at = (x, y) => y * W + x;
  for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W - 1; x++) if (L.a[y * L.W + x] === OPEN) a[at(M + x, oy + y)] = 0;
  for (let y = 0; y < R.H; y++) for (let x = 0; x < R.W - 1; x++) if (R.a[y * R.W + x] === OPEN) a[at(xs + R.W - 1 - x, oy + y)] = 0;
  // the one door: the shared wall opened across both entrances, and only there
  const eR = R.entrances[0], d0 = Math.max(eL.y, eR.y), d1 = Math.min(eL.y + eL.h, eR.y + eR.h);
  for (let y = d0; y < d1; y++) a[at(xs, oy + y)] = 0;

  const left = goalSpots(L), right = goalSpots(R);
  const r0 = { x: M + left.room.x, y: oy + left.room.y, w: left.room.w, h: left.room.h };
  const r1 = { x: xs + R.W - right.room.x - right.room.w, y: oy + right.room.y, w: right.room.w, h: right.room.h };
  const fx = (x) => xs + R.W - 1 - x;
  return {
    base: true, W, H, a, layout: balanced ? "balanced" : "two-bases", width, curve, wild, shape, sym: R === L ? "mirror" : "none", mirrored,
    spawns: [{ team: 0, x: M + left.sp.spawn[0], y: oy + left.sp.spawn[1], r: left.sp.r }, { team: 1, x: fx(right.sp.spawn[0]), y: oy + right.sp.spawn[1], r: right.sp.r }],
    flags: [{ team: 0, x: M + left.sp.flag[0], y: oy + left.sp.flag[1] }, { team: 1, x: fx(right.sp.flag[0]), y: oy + right.sp.flag[1] }],
    bases: [{ team: 0, ...r0 }, { team: 1, ...r1 }],
    door: { x: xs, y: oy + d0, w: 1, h: d1 - d0 },
    regions: [{ name: "Door", team: -1, rect: { x: xs - 2, y: oy + d0, w: 5, h: d1 - d0 } }],
    parts: [{ b: L, ox: M, oy, flip: false }, { b: R, ox: xs, oy, flip: true }],
  };
}

function longBase(seed, { n, width, curve, loops, wild, shape }) {
  // one base, turned 180 degrees onto itself: each half's path runs from its entrance cell (now a
  // team's goal room, closed off) to the goal room in the middle (now the middle hall)
  const b = makeBase(seed, { width, nx: 2 * n, ny: n, shape, sym: "point", loops, curve, face: 2, wild });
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
    base: true, W, H, a, layout: "long", width, curve, wild, shape, sym: "point",
    spawns: teams.map(({ t, sp }) => ({ team: t, x: sp.spawn[0], y: sp.spawn[1], r: sp.r })),
    flags: teams.map(({ t, sp }) => ({ team: t, x: sp.flag[0], y: sp.flag[1] })),
    bases: teams.map(({ t, room }) => ({ team: t, ...room })),
    hall: { x: M + g.x + (g.w - 1) / 2, y: M + g.y + (g.h - 1) / 2, r: Math.min(g.w, g.h) / 2, pillars: 0 },
    regions: [{ name: "Middle hall", team: -1, rect: { x: M + g.x, y: M + g.y, w: g.w, h: g.h } }],
    parts: [{ b, ox: M, oy: M, flip: false, closed: true }],
  };
}
