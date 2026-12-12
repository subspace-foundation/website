// The checks a pen-drawn base (basegen.js, website#265) must pass, in the shape of check.js's:
// { id, name, ok, value }. Base duel and Base pack use them in place of the cave checks' "no
// accidental chokes": a base is corridors by design.
import { OPEN, WALL, OUTSIDE, minGap } from "./basegen.js";

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/**
 * Where a ship of the narrowest allowed gap gets to: the m x m squares that fit the open space and join
 * up, starting from the first entrance. Returns a W x H map, 1 where such a square covers the tile.
 */
export function flyable(b, m = minGap(b.width)) {
  const { W, H, a } = b, P = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    P[(y + 1) * (W + 1) + x + 1] = (a[y * W + x] !== OPEN ? 1 : 0) + P[y * (W + 1) + x + 1] + P[(y + 1) * (W + 1) + x] - P[y * (W + 1) + x];
  const PW = W - m + 1, PH = H - m + 1;
  const fits = (x, y) => x >= 0 && y >= 0 && x < PW && y < PH && P[(y + m) * (W + 1) + x + m] - P[y * (W + 1) + x + m] - P[(y + m) * (W + 1) + x] + P[y * (W + 1) + x] === 0;
  const seen = new Uint8Array(Math.max(0, PW * PH)), q = [];
  // start: every fitting square that covers the first entrance's gap
  const e = b.entrances[0];
  for (let y = e.y - m + 1; y <= e.y + e.h - 1; y++) for (let x = e.x - m + 1; x <= e.x + e.w - 1; x++)
    if (fits(x, y) && !seen[y * PW + x]) { seen[y * PW + x] = 1; q.push(y * PW + x); }
  while (q.length) {
    const i = q.pop(), x = i % PW, y = (i / PW) | 0;
    for (const [dx, dy] of DIRS) if (fits(x + dx, y + dy) && !seen[(y + dy) * PW + x + dx]) { seen[(y + dy) * PW + x + dx] = 1; q.push((y + dy) * PW + x + dx); }
  }
  const cover = new Uint8Array(W * H);
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) if (seen[y * PW + x])
    for (let yy = y; yy < y + m; yy++) cover.fill(1, yy * W + x, yy * W + x + m);
  return cover;
}

/** The base checks, and a few measurements; ok when every check passes. */
export function checkBase(b) {
  const { W, H, a, nx, X0, Y0 } = b, checks = [], at = (x, y) => y * W + x;
  const add = (id, name, ok, value) => checks.push({ id, name, ok: !!ok, value });
  const m = minGap(b.width), tileOf = (c) => b.centre(c).map(Math.floor);

  // every cell a ship must reach: the paths, the alcoves, the goal room and the entrances
  const cover = flyable(b, m), must = new Set([...b.paths.flatMap((p) => p.cells), ...b.alcoves.flat(), ...b.goal.cells]);
  let short = 0;
  const cellReached = (c) => { const cx = c % nx, cy = Math.floor(c / nx); for (let y = Y0[cy] + 1; y < Y0[cy + 1]; y++) for (let x = X0[cx] + 1; x < X0[cx + 1]; x++) if (cover[at(x, y)]) return true; return false; };
  for (const c of must) if (!cellReached(c)) short++;
  for (const e of b.entrances) if (!cover[at(e.x, e.y)]) short++;
  add("width", m < 6 ? `Wide enough to fly: no gap under ${m} tiles (the width set)` : "Wide enough to fly: no gap under 6 tiles", short === 0,
    short ? `${short} places a ${m}-tile ship can't reach` : `corridors ${Math.min(...b.cw, ...b.rh)} to ${Math.max(...b.cw, ...b.rh)} tiles`);

  // closed: open space touches the outside only in its entrances
  const inEntrance = (x, y) => b.entrances.some((e) => x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h);
  let leaks = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[at(x, y)] === OPEN && !inEntrance(x, y))
    if (DIRS.some(([dx, dy]) => { const X = x + dx, Y = y + dy; return X < 0 || Y < 0 || X >= W || Y >= H || a[at(X, Y)] === OUTSIDE; })) leaks++;
  add("closed", "Closed by its own wall, open only at its entrances", leaks === 0, leaks ? `${leaks} tiles open to the outside` : `${b.entrances.length} entrance${b.entrances.length > 1 ? "s" : ""}`);

  // the walls between cells the plan keeps apart are there, a tile thick
  const linked = (c1, c2) => b.open.has(c1 < c2 ? `${c1}|${c2}` : `${c2}|${c1}`), inMask = (x, y) => x >= 0 && y >= 0 && x < nx && y < b.ny && b.mask[y * nx + x];
  let holes = 0;
  for (let cy = 0; cy < b.ny; cy++) for (let cx = 0; cx < nx; cx++) if (inMask(cx, cy)) {
    const c = cy * nx + cx;
    if (inMask(cx + 1, cy) && !linked(c, c + 1)) for (let y = Y0[cy] + 1; y < Y0[cy + 1]; y++) if (a[at(X0[cx + 1], y)] !== WALL) holes++;
    if (inMask(cx, cy + 1) && !linked(c, c + nx)) for (let x = X0[cx] + 1; x < X0[cx + 1]; x++) if (a[at(x, Y0[cy + 1])] !== WALL) holes++;
  }
  add("walls", "Walls between passes: at least 1 tile", holes === 0, holes ? `${holes} gaps` : "1 tile");

  // everything open joins up
  const seen = new Uint8Array(W * H), e0 = b.entrances[0], q = [at(e0.x, e0.y)];
  seen[q[0]] = 1;
  let open = 0, reached = 0;
  while (q.length) {
    const i = q.pop(); reached++;
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of DIRS) { const X = x + dx, Y = y + dy, j = at(X, Y); if (X >= 0 && Y >= 0 && X < W && Y < H && a[j] === OPEN && !seen[j]) { seen[j] = 1; q.push(j); } }
  }
  for (let i = 0; i < W * H; i++) if (a[i] === OPEN) open++;
  add("connected", "Every corridor connects", reached === open, `${reached} of ${open} open tiles reached`);

  // one main path from each entrance to the goal room, each step through an opened wall
  const goal = new Set(b.goal.cells);
  const bad = b.paths.filter((p, i) => {
    const c = p.cells, last = c[c.length - 1];
    const steps = c.every((v, k) => k === 0 || linked(c[k - 1], v));
    const ends = goal.has(last) || b.goal.cells.some((g) => linked(g, last));
    return c[0] !== b.entrances[i].cell || !steps || !ends;
  }).length;
  add("path", b.paths.length > 1 ? "One main path from each entrance to the goal room" : "One main path from the entrance to the goal room", bad === 0,
    b.paths.map((p) => `${p.tiles}`).join(" + ") + " tiles");

  if (b.paths.length > 1) {
    const ls = b.paths.map((p) => p.tiles);
    add("fair", "Fair: the paths' lengths match", Math.max(...ls) === Math.min(...ls), ls.join(" / ") + " tiles");
  }
  let cells = 0;
  for (let i = 0; i < b.mask.length; i++) if (b.mask[i]) cells++;
  const onPath = new Set([...b.paths.flatMap((p) => p.cells), ...b.goal.cells]).size;
  const stats = [["Size", `${W} × ${H} tiles`], ["On the main path", `${Math.round((100 * onPath) / cells)}% of cells`], ["Alcoves", String(b.alcoves.length)], ["Extra links", String(b.links.length)]];
  return { checks, stats, ok: checks.every((c) => c.ok), coverage: onPath / cells };
}

const SPEED = 14; // tiles a second, about a ship's cruising speed, for journey times

/** Tile distances (4-way) over a map's open tiles from (x, y); -1 where it can't get. */
function distances(W, H, open, x, y) {
  const d = new Int32Array(W * H).fill(-1), q = new Int32Array(W * H);
  let h = 0, t = 0;
  if (!open[y * W + x]) return d;
  d[y * W + x] = 0; q[t++] = y * W + x;
  while (h < t) {
    const i = q[h++], cx = i % W, cy = (i / W) | 0;
    for (const [dx, dy] of DIRS) {
      const X = cx + dx, Y = cy + dy, j = Y * W + X;
      if (X >= 0 && Y >= 0 && X < W && Y < H && open[j] && d[j] < 0) { d[j] = d[i] + 1; q[t++] = j; }
    }
  }
  return d;
}

/**
 * A placed base as its own grid again, read back from the map's final tiles: what the map has open
 * is open, the base's outside stays outside, everything else is wall. A closed base (Long base) has
 * its entrance cells in place of the walled-up entrances, so the checks start inside.
 */
function readBack(p, open, W) {
  const { b, ox, oy, flip } = p, a = new Uint8Array(b.W * b.H);
  for (let y = 0; y < b.H; y++) for (let x = 0; x < b.W; x++) {
    const X = ox + (flip ? b.W - 1 - x : x), i = y * b.W + x;
    a[i] = b.a[i] === OUTSIDE ? OUTSIDE : open[(oy + y) * W + X] ? OPEN : WALL;
  }
  const entrances = p.closed ? b.entrances.map((e) => {
    const cx = e.cell % b.nx, cy = Math.floor(e.cell / b.nx);
    return { ...e, x: b.X0[cx] + 1, y: b.Y0[cy] + 1, w: b.cw[cx], h: b.rh[cy] };
  }) : b.entrances;
  return { ...b, a, entrances };
}

/**
 * The checks for a map made of bases (Base duel, Base pack), on its final tiles: `open` is the map's
 * W x H tiles, 1 where open (a flag tile is open). Each base is checked as part 1 checks a base
 * (width, closed, walls, connected, path, fair), read back from the map; then the map as a whole:
 * everything connects, a ship of the narrowest allowed gap gets from each team's spawn to the other
 * team's flag, the spawns stand on open space, and both teams' journeys match within 5%.
 */
export function checkBaseMap(m, open) {
  const { W, H } = m, checks = [], add = (id, name, ok, value) => checks.push({ id, name, ok: !!ok, value });
  const per = m.parts.map((p) => checkBase(readBack(p, open, W)));
  const of = (id) => per.map((r) => r.checks.find((c) => c.id === id)).filter(Boolean);
  const all = (id) => of(id).every((c) => c.ok), bad = (id) => of(id).filter((c) => !c.ok).map((c) => c.value).join("; ");
  const gap = minGap(m.width), s0 = m.spawns[0], s1 = m.spawns[1], f0 = m.flags.find((f) => f.team === 0), f1 = m.flags.find((f) => f.team === 1);

  // the ship of the narrowest allowed gap, from team 0's spawn, reaches the other goal room and flag
  const grid = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) grid[i] = open[i] ? OPEN : WALL;
  const cover = flyable({ W, H, a: grid, entrances: [{ x: s0.x, y: s0.y, w: 1, h: 1 }] }, gap);
  const through = [s1, f1, f0].every((p) => cover[p.y * W + p.x]);
  const cw = m.parts.flatMap((p) => [...p.b.cw, ...p.b.rh]);
  add("width", gap < 6 ? `Wide enough to fly: no gap under ${gap} tiles (the width set)` : "Wide enough to fly: no gap under 6 tiles", all("width") && through,
    !through ? `a ${gap}-tile ship can't get from goal room to goal room` : all("width") ? `corridors ${Math.min(...cw)} to ${Math.max(...cw)} tiles` : bad("width"));
  add("closed", m.parts.length > 1 ? "Each base closed by its own wall, open only at its entrance" : "The base closed by its own wall", all("closed"), all("closed") ? "yes" : bad("closed"));
  add("walls", "Walls between passes: at least 1 tile", all("walls"), all("walls") ? "1 tile, as drawn" : bad("walls"));

  const d0 = distances(W, H, open, s0.x, s0.y);
  let tiles = 0, reached = 0;
  for (let i = 0; i < W * H; i++) if (open[i]) { tiles++; if (d0[i] >= 0) reached++; }
  add("connected", "Every corridor connects", reached === tiles, `${reached} of ${tiles} open tiles reached`);
  add("path", m.layout === "long" ? "One main path from goal room to goal room, through the middle hall" : m.door ? "One main path from each goal room to the door" : "One main path from each goal room to the middle hall",
    all("path") && (m.layout !== "long" || all("fair")), of("path").map((c) => c.value).join(" / "));
  add("spawns", "Spawns on open space, in the goal rooms", m.spawns.every((s) => open[s.y * W + s.x]) && m.flags.every((f) => open[f.y * W + f.x]), m.spawns.map((s) => `r ${s.r}`).join(" / "));

  const a = d0[f1.y * W + f1.x], b = distances(W, H, open, s1.x, s1.y)[f0.y * W + f0.x];
  add("journey", "Journey to the target", a > 0, a > 0 ? `${a} tiles, about ${Math.round(a / SPEED)} s` : "no way there");
  add("fair", "Fair: both teams' journeys match", a > 0 && b > 0 && Math.abs(a - b) <= Math.max(1, a * 0.05), `${a} / ${b} tiles`);

  const b0 = m.parts[0].b, pathTiles = b0.paths.map((p) => p.tiles);
  const stats = [["Size", `${W} × ${H} tiles`], [m.layout === "long" ? "Main path, each half" : "Main path, each base", `${pathTiles.join(" + ")} tiles`],
    ["Flag to flag", `${a} tiles`], ["Corridors", `${Math.min(...cw)} to ${Math.max(...cw)} tiles`], ...per[0].stats.slice(1)];
  return { checks, stats, ok: checks.every((c) => c.ok) };
}
