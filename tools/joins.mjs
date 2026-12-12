// The join check for a sheet in the band layout (static/tiles/tilegen.js): random straight-walled maps,
// one wall set to each third, auto-tiled from the sheet, every join of two wall tiles of one set
// measured. Across a join the step in brightness should stay near the steps inside the tiles; a
// missing or mismatched rim shows as a jump. tools/tilesets.mjs and tools/classic_tilesets.mjs run it
// over STRESS_SEEDS maps, and tests/tiles checks every sheet breaks none (website#359).
import { TS, COLS, SHEET_W, SETS, tileOf, canon, maskAt, rng } from "../static/tiles/tilegen.js";

/** How many random maps the stress run draws (seeds 1 to this): seed 1 is the original join-check map. */
export const STRESS_SEEDS = 40;

function tilePx(rgba, t) {
  const sx = ((t - 1) % COLS) * TS, sy = Math.floor((t - 1) / COLS) * TS, o = new Uint8Array(TS * TS * 4);
  for (let y = 0; y < TS; y++) o.set(rgba.subarray(((sy + y) * SHEET_W + sx) * 4, ((sy + y) * SHEET_W + sx + TS) * 4), y * TS * 4);
  return o;
}

/**
 * One join-check map (seed): { joins, broken, byStyle, where } (byStyle[i]: the broken joins in set i's
 * third; where: each broken join as [x, y, dx, dy, its two masks]).
 */
/** Stress map `seed`: { MW, MH, isW } (isW(x, y): wall; outside the map counts as wall). */
export function stressMap(seed = 1) {
  const MW = 48, MH = 30, wall = new Uint8Array(MW * MH), rnd = rng(seed);
  for (let x = 0; x < MW; x++) wall[x] = wall[(MH - 1) * MW + x] = 1;
  for (let y = 0; y < MH; y++) wall[y * MW] = wall[y * MW + MW - 1] = 1;
  const rect = (x0, y0, w, h, v = 1) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x > 0 && y > 0 && x < MW - 1 && y < MH - 1) wall[y * MW + x] = v; };
  for (let k = 0; k < 9; k++) {
    const w = 3 + Math.floor(rnd() * 8), h = 3 + Math.floor(rnd() * 6), x = 2 + Math.floor(rnd() * (MW - w - 4)), y = 2 + Math.floor(rnd() * (MH - h - 4));
    rect(x, y, w, h); if (rnd() < 0.5) rect(x + 1, y + 1, w - 2, h - 2, 0);
  }
  for (let k = 0; k < 10; k++) { const hor = rnd() < 0.5, L = 4 + Math.floor(rnd() * 12); rect(2 + Math.floor(rnd() * (MW - 4)), 2 + Math.floor(rnd() * (MH - 4)), hor ? L : 1, hor ? 1 : L); }
  for (let k = 0; k < 6; k++) rect(2 + Math.floor(rnd() * (MW - 4)), 2 + Math.floor(rnd() * (MH - 4)), 1, 1);
  const isW = (x, y) => x < 0 || y < 0 || x >= MW || y >= MH || wall[y * MW + x] === 1;
  return { MW, MH, isW };
}

export function joinCheck(rgba, seed = 1) {
  const { MW, MH, isW } = stressMap(seed);
  const PW = MW * TS, mp = new Uint8Array(PW * MH * TS * 4);
  const third = (x) => Math.min(SETS - 1, Math.floor((x * SETS) / MW));
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (isW(x, y)) {
    const px = tilePx(rgba, tileOf(third(x), canon(maskAt(isW, x, y))));
    for (let yy = 0; yy < TS; yy++) mp.set(px.subarray(yy * TS * 4, (yy + 1) * TS * 4), ((y * TS + yy) * PW + x * TS) * 4);
  }
  const lum = (i) => 0.3 * mp[i] + 0.59 * mp[i + 1] + 0.11 * mp[i + 2], I = (x, y) => (y * PW + x) * 4;
  let joins = 0, broken = 0;
  const byStyle = Array(SETS).fill(0), where = [];
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    if (!isW(x, y) || !isW(x + dx, y + dy) || x + dx >= MW - 1 || y + dy >= MH - 1 || third(x) !== third(x + dx)) continue;
    joins++;
    let across = 0, inside = 0;
    for (let k = 0; k < TS; k++) {
      const ax = dx ? (x + 1) * TS - 1 : x * TS + k, ay = dy ? (y + 1) * TS - 1 : y * TS + k;
      across += Math.abs(lum(I(ax, ay)) - lum(I(ax + dx, ay + dy)));
      inside += (Math.abs(lum(I(ax - dx, ay - dy)) - lum(I(ax, ay))) + Math.abs(lum(I(ax + dx, ay + dy)) - lum(I(ax + 2 * dx, ay + 2 * dy)))) / 2;
    }
    if (across / TS > (inside / TS) * 1.6 + 14) {
      broken++; byStyle[third(x)]++;
      where.push([x, y, dx, dy, canon(maskAt(isW, x, y)), canon(maskAt(isW, x + dx, y + dy))]);
    }
  }
  return { joins, broken, byStyle, where };
}

/** The join check over the stress maps (seeds 1 to `seeds`), summed: { joins, broken, byStyle, bySeed }. */
export function joinStress(rgba, seeds = STRESS_SEEDS) {
  const out = { joins: 0, broken: 0, byStyle: Array(SETS).fill(0), bySeed: [] };
  for (let s = 1; s <= seeds; s++) {
    const r = joinCheck(rgba, s);
    out.joins += r.joins; out.broken += r.broken; r.byStyle.forEach((n, i) => (out.byStyle[i] += n));
    out.bySeed.push(r.broken);
  }
  return out;
}
