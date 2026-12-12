// Base pack (website#267): many small classic bases (basegen.js, website#265) packed in a grid of
// slots round a central round arena, with open space between them, like the classic base-collection
// maps. Each base gets two regions, Bnn_0 (team 0, the defenders: its goal room) and Bnn_1 (team 1,
// the attackers: just outside its entrance), so a zone can run a base game in any of them.
//
// Like Base duel it works in tiles: the plan's `a` is the map, 0 open and 1 wall. Unlike it, the space
// round the bases is open, so a base stands free, closed by its own 1-tile wall.
import { makeBase, minGap, OPEN, WALL, OUTSIDE } from "./basegen.js";
import { checkBase, flyable } from "./basecheck.js";
import { rng } from "./grid.js";

/** The map's span in tiles at each size (as the size select says). */
const SPAN = { small: 300, medium: 420, large: 600, huge: 900 };
const EDGE = 2; // the wall round the map
const MIN_PATH = 100; // tiles: a base's main path is at least this long

/** One pick from [[value, weight], ...]. */
const pick = (rand, list) => { let r = rand() * list.reduce((s, [, w]) => s + w, 0); for (const [v, w] of list) if ((r -= w) < 0) return v; return list[0][0]; };

/**
 * A base for one slot: drawn with the slot's own seed, and redrawn (another seed, then fewer cells,
 * then as a rectangle) until it fits the slot, its main path is long enough and it passes part 1's
 * checks on its own.
 */
function slotBase(seed, rand, { width, loops, curve, face, sym, shape, room }) {
  const n = 4 + Math.floor(rand() * 3), fits = (b) => b.W <= room && b.H <= room && checkBase(b).ok;
  const long = (b) => b.paths.reduce((t, p) => t + p.tiles, 0) >= MIN_PATH;
  // its own shape and symmetry, fewer cells each time it doesn't fit; then a rectangle; then a free
  // rectangle of 5 cells, then 4, which always fit a slot
  const tries = [];
  for (let k = 0; k < 12; k++) tries.push({ shape, sym, nx: Math.max(3, n - (k >> 2)) });
  for (let k = 0; k < 8; k++) tries.push({ shape: "rect", sym, nx: Math.max(4, n - (k >> 2)) });
  for (let k = 0; k < 30; k++) tries.push({ shape: "rect", sym: "free", nx: k < 20 ? 5 : 4 });
  let last = null;
  for (const [k, t] of tries.entries()) {
    const b = makeBase((seed + k * 7919) >>> 0, { width, loops, curve, face, sym: t.sym, shape: t.shape, nx: t.nx, ny: t.nx, tries: 60 });
    if (fits(b) && long(b)) return b;
    if (fits(b)) last = b;
  }
  return last || makeBase(seed, { width, loops, curve, face, shape: "rect", nx: 4, ny: 4 });
}

/**
 * The plan for one map. options: size small|medium|large|huge; width 5-10 (default 6); loops
 * none|rare|some; curve 0 (straight) to 1: each base straight or rounded, more rounded further along.
 * Returns { base: true, pack: true, W, H, a, width, curve, slot, arena, bases: [], spawns: [], flags: [],
 * packed: [{ name, b, ox, oy, slot, entrance, goal, out }], regions, check } in tiles.
 */
export function pack(seed, options = {}) {
  const rand = rng((seed >>> 0) ^ 0x6a09e667), width = Math.max(5, Math.min(10, Math.round(options.width ?? 6)));
  const curve = options.curve ?? 0, loops = options.loops ?? "rare", gap = minGap(width);
  // a slot holds a base of up to 6 cells and the open space beside it: 58 tiles at width 6
  const slot = Math.round((58 * (width + 1)) / 7), room = slot - gap;
  const n = Math.max(3, Math.floor((SPAN[options.size] ?? SPAN.medium) / slot)), k = n >= 5 ? (n % 2 ? 3 : 2) : n % 2 ? 1 : 2;
  const pad = EDGE + Math.ceil(gap / 2), W = n * slot + 2 * pad, H = W;
  const a = new Uint8Array(W * H), at = (x, y) => y * W + x;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < EDGE || y < EDGE || x >= W - EDGE || y >= H - EDGE) a[at(x, y)] = 1;
  const k0 = Math.floor((n - k) / 2), inArena = (i, j) => i >= k0 && i < k0 + k && j >= k0 && j < k0 + k;
  const mid = (W - 1) / 2;

  // the arena: a ring wall two tiles thick with four gaps, round (or an octagon when straight), and a
  // centrepiece
  const round = curve >= 0.5, R = (k * slot) / 2 - Math.max(4, Math.ceil(gap / 2)), gw = Math.max(2 * width, 12) / 2;
  const inside = (dx, dy, r) => (round ? dx * dx + dy * dy <= r * r : Math.max(Math.abs(dx), Math.abs(dy)) <= r && Math.abs(dx) + Math.abs(dy) <= r * 1.4);
  const cp = Math.max(3, Math.round(k * slot * 0.06)) + 0.5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - mid, dy = y - mid;
    if (inside(dx, dy, R) && !inside(dx, dy, R - 2) && Math.abs(dx) > gw && Math.abs(dy) > gw) a[at(x, y)] = 1;
    if (round ? dx * dx + dy * dy <= cp * cp : Math.abs(dx) <= cp && Math.abs(dy) <= cp) a[at(x, y)] = 1;
  }

  // the bases, in reading order
  const packed = [], slots = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (!inArena(i, j)) slots.push([i, j]);
  const digits = Math.max(2, String(slots.length).length);
  for (const [i, j] of slots) {
    const sx = pad + i * slot, sy = pad + j * slot, dx = sx + slot / 2 - mid, dy = sy + slot / 2 - mid;
    const level = Math.abs(dy) < slot / 2; // in the arena's own rows: only left or right faces it
    let sym = pick(rand, [["mirror", 6], ["point", 2], ["free", 2]]);
    // a mirrored base's two entrances are on one side only when that side is its top or bottom
    if (sym === "mirror" && level) sym = rand() < 0.5 ? "point" : "free";
    const face = sym === "mirror" || (!level && Math.abs(dy) >= Math.abs(dx)) ? (dy < 0 ? 1 : 3) : dx < 0 ? 0 : 2;
    const shape = pick(rand, [["rect", 6], ["round", 2], ["oct", 2], ["heart", 1]]);
    const bseed = (Math.floor(rand() * 2 ** 32) ^ (seed >>> 0)) >>> 0;
    const b = slotBase(bseed, rand, { width, loops, curve: rand() < curve ? 1 : 0, face, sym, shape, room });
    const ox = sx + Math.floor((slot - b.W) / 2), oy = sy + Math.floor((slot - b.H) / 2);
    for (let y = 0; y < b.H; y++) for (let x = 0; x < b.W; x++) {
      const v = b.a[y * b.W + x];
      if (v !== OUTSIDE) a[at(ox + x, oy + y)] = v === WALL ? 1 : 0;
    }
    const name = `B${String(packed.length + 1).padStart(digits, "0")}`;
    // the entrance that faces the arena, and the space just outside it (team 1's region)
    const e = b.entrances.find((q) => q.side === face) || b.entrances[0], [ex, ey] = [[1, 0], [0, 1], [-1, 0], [0, -1]][e.side], depth = 4;
    const out = e.side % 2 === 0
      ? { x: ox + (ex > 0 ? e.x + 1 : e.x - depth), y: oy + e.y, w: depth, h: e.h }
      : { x: ox + e.x, y: oy + (ey > 0 ? e.y + 1 : e.y - depth), w: e.w, h: depth };
    packed.push({ name, b, ox, oy, slot: [i, j], entrance: { x: ox + e.x, y: oy + e.y, w: e.w, h: e.h }, goal: { x: ox + b.goal.x, y: oy + b.goal.y, w: b.goal.w, h: b.goal.h }, out });
  }
  // a rounded base's cut outer corner can leave two wall tiles meeting only at a corner where nothing
  // was cut inside it: put the corner back (it is outside the base, in the open space)
  for (const p of packed) {
    const { b, ox, oy } = p;
    for (let y = 0; y < b.H; y++) for (let x = 0; x < b.W; x++) {
      if (b.a[y * b.W + x] !== OUTSIDE) continue;
      const X = ox + x, Y = oy + y, wall = (u, v) => a[at(u, v)] === 1;
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (wall(X + sx, Y) && wall(X, Y + sy) && !wall(X + sx, Y + sy)) a[at(X, Y)] = 1;
    }
  }
  const regions = packed.flatMap((p) => [{ name: `${p.name}_0`, team: 0, rect: p.goal }, { name: `${p.name}_1`, team: 1, rect: p.out }]);
  const m = { base: true, pack: true, W, H, a, width, curve, slot, arena: { x: mid, y: mid, r: R, k, round }, bases: [], spawns: [], flags: [], packed, regions };
  m.check = (open) => checkPack(m, open);
  return m;
}

/** A packed base as its own grid again, read back from the map's final tiles (see basecheck.js). */
function readBack(p, open, W) {
  const { b, ox, oy } = p, a = new Uint8Array(b.W * b.H);
  for (let y = 0; y < b.H; y++) for (let x = 0; x < b.W; x++) {
    const i = y * b.W + x;
    a[i] = b.a[i] === OUTSIDE ? OUTSIDE : open[(oy + y) * W + ox + x] ? OPEN : WALL;
  }
  return { ...b, a };
}

/**
 * The checks for a Base pack on its final tiles (`open`: W x H, 1 where open): every base passes part
 * 1's checks; the open space joins every base's entrance to the arena, wide enough for a ship of the
 * narrowest allowed gap; no base touches another or the map's edge; two regions per base.
 */
export function checkPack(m, open) {
  const { W, H, packed } = m, checks = [], add = (id, name, ok, value) => checks.push({ id, name, ok: !!ok, value });
  const gap = minGap(m.width), per = packed.map((p) => checkBase(readBack(p, open, W)));
  const failing = (id) => packed.filter((p, i) => !per[i].checks.find((c) => c.id === id).ok).map((p) => p.name);
  const cw = packed.flatMap((p) => [...p.b.cw, ...p.b.rh]);

  // from the arena's open space (just inside its ring, beside a gap), where a ship can get
  const start = { x: Math.round(m.arena.x - (m.arena.r - 4)), y: Math.round(m.arena.y) };
  while (!open[start.y * W + start.x] && start.x < W - 1) start.x++;
  const grid = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) grid[i] = open[i] ? OPEN : WALL;
  const cover = flyable({ W, H, a: grid, entrances: [{ x: start.x, y: start.y, w: 1, h: 1 }] }, gap);
  const unreached = packed.filter((p) => !cover[p.entrance.y * W + p.entrance.x]).map((p) => p.name);
  const narrow = failing("width");
  add("width", gap < 6 ? `Wide enough to fly: no gap under ${gap} tiles (the width set)` : "Wide enough to fly: no gap under 6 tiles", !narrow.length && !unreached.length,
    narrow.length ? `inside ${narrow.join(", ")}` : unreached.length ? `a ${gap}-tile ship can't reach ${unreached.slice(0, 6).join(", ")}${unreached.length > 6 ? "…" : ""}` : `corridors ${Math.min(...cw)} to ${Math.max(...cw)} tiles; every entrance from the arena`);
  const bad = packed.filter((p, i) => !per[i].ok).map((p) => p.name);
  add("bases", "Every base passes the base checks", !bad.length, bad.length ? bad.slice(0, 6).join(", ") : `${packed.length} bases`);
  add("walls", "Walls between passes: at least 1 tile", !failing("walls").length, failing("walls").length ? failing("walls").join(", ") : "1 tile, as drawn");

  // everything open joins up, from the arena
  const seen = new Uint8Array(W * H), q = [start.y * W + start.x];
  seen[q[0]] = 1;
  let reached = 0, tiles = 0, far = 0;
  const dist = new Int32Array(W * H);
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % W, y = (i / W) | 0;
    reached++;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy, j = Y * W + X;
      if (X >= 0 && Y >= 0 && X < W && Y < H && open[j] && !seen[j]) { seen[j] = 1; dist[j] = dist[i] + 1; q.push(j); }
    }
  }
  for (let i = 0; i < W * H; i++) if (open[i]) tiles++;
  add("connected", "Every base and the arena connect", reached === tiles, `${reached} of ${tiles} open tiles reached`);
  for (const p of packed) far = Math.max(far, dist[p.entrance.y * W + p.entrance.x]);
  add("journey", "Journey from the arena to the farthest base", far > 0 && !unreached.length, `${far} tiles, about ${Math.round(far / 14)} s`);

  // apart: each base's tiles stay inside its slot, at least the narrowest gap from the next and the edge
  let close = 0;
  for (const p of packed) {
    const x0 = p.ox, y0 = p.oy, x1 = p.ox + p.b.W - 1, y1 = p.oy + p.b.H - 1;
    for (const o of packed) if (o !== p && Math.abs(o.slot[0] - p.slot[0]) + Math.abs(o.slot[1] - p.slot[1]) === 1) {
      const gx = Math.max(o.ox - x1, x0 - (o.ox + o.b.W - 1)) - 1, gy = Math.max(o.oy - y1, y0 - (o.oy + o.b.H - 1)) - 1;
      if (Math.max(gx, gy) < gap) close++;
    }
    if (x0 - EDGE < gap || y0 - EDGE < gap || W - EDGE - 1 - x1 < gap || H - EDGE - 1 - y1 < gap) close++;
  }
  add("apart", "No base touches another or the map's edge", close === 0, close ? `${close} too close` : `at least ${gap} tiles apart`);
  const names = new Set(m.regions.map((r) => r.name));
  add("regions", "Two regions per base: its goal room (_0) and outside its entrance (_1)", names.size === 2 * packed.length && m.regions.length === names.size, `${m.regions.length} regions`);

  const shapes = new Set(packed.map((p) => p.b.shape)), syms = new Set(packed.map((p) => p.b.sym));
  const paths = packed.map((p) => p.b.paths.reduce((t, q) => t + q.tiles, 0));
  const stats = [["Size", `${W} × ${H} tiles`], ["Bases", `${packed.length}, in ${m.slot}-tile slots`], ["Shapes", [...shapes].join(", ")], ["Symmetries", [...syms].join(", ")],
    ["Main paths", `${Math.min(...paths)} to ${Math.max(...paths)} tiles`], ["Rounded bases", String(packed.filter((p) => p.b.curve >= 0.5).length)]];
  return { checks, stats, ok: checks.every((c) => c.ok) };
}
