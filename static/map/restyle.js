// Restyle in place: redraws the art of the wall slots a map uses, in a built-in theme's style, without
// changing a single tile number. It sits beside Auto tile (autotile.js), which does the opposite: it
// changes the walls' tile numbers to a tile layout's pieces.
//
// Old maps place wall slots their own way (tile 1 for every wall, say, or a tileset's own scheme).
// Restyling looks at how the map uses each slot: the neighbour mask of each placement, and the
// commonest one. The slot is redrawn as the generated piece for that mask (static/tiles/tilegen.js),
// so walls join wherever a slot is always placed the same way. Slots whose tiles touch in the map make
// one structure, and a structure keeps one wall set: the biggest structures take the theme's sets in turn.
// On a map that already follows the theme's tile layout (most placements of the slots the layout names
// have the sides the layout means), those slots keep their pieces and only the others are redrawn.
//
// The tile art beyond the wall slots (specials, 162-190) is kept from the tileset the map shows, so
// nothing but walls changes, when that art may go into a map: the map's own tileset, one handed over
// from the Tileset tool, or the Foundry (CC0). Continuum's classic tiles and the Classic community
// sheets are never copied into a map (Download adds none of them), so a restyle from them starts from
// the theme's whole sheet, specials included, and the result holds no pixel of theirs. No DOM: sheets are 304 x 160 RGBA arrays. Ported from the Foundation zone's
// tile-art tool (usage, groups, restylePlan, blankPlan); masks use the map editor's bits (autotile.js).
import { TS, COLS, SHEET_W, SHEET_H, WALL_LAST, THEMES, maskAt, piece, sheet, layout, makeStyle } from "../tiles/tilegen.js";
import { Bmp } from "./tiles.js";
import { prefixFor, wallSets } from "./tilesets.js";

const N4 = 15; // the four sides' bits: N=1 E=2 S=4 W=8
export const isWall = (t) => t >= 1 && t <= WALL_LAST;

/** For every wall slot the map places: Map(t -> { mask, count, masks: Map(mask -> n) }), mask the
    commonest canonical neighbour mask (the lowest on a tie). */
export function usage(grid, n = 1024) {
  const out = new Map();
  const wall = (x, y) => x >= 0 && y >= 0 && x < n && y < n && isWall(grid[y * n + x]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const t = grid[y * n + x];
    if (!isWall(t)) continue;
    const m = maskAt(wall, x, y);
    let u = out.get(t);
    if (!u) out.set(t, u = { mask: 0, count: 0, masks: new Map() });
    u.count++;
    u.masks.set(m, (u.masks.get(m) || 0) + 1);
  }
  for (const u of out.values()) {
    let best = -1;
    for (const [m, k] of u.masks) if (k > best || (k === best && m < u.mask)) { best = k; u.mask = m; }
  }
  return out;
}

/** Slots whose tiles touch (side by side) in the map, as sorted arrays: the biggest structure (most
    tiles) first. Only slots in `use` count. */
export function groups(grid, use, n = 1024) {
  const parent = new Map();
  const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a); } return a; };
  for (const t of use.keys()) parent.set(t, t);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const t = grid[y * n + x];
    if (!parent.has(t)) continue;
    for (const [u, v] of [[x + 1, y], [x, y + 1]]) {
      if (u >= n || v >= n) continue;
      const o = grid[v * n + u];
      if (o !== t && parent.has(o)) { const a = find(t), b = find(o); if (a !== b) parent.set(a, b); }
    }
  }
  const sets = new Map();
  for (const t of use.keys()) { const r = find(t); if (!sets.has(r)) sets.set(r, []); sets.get(r).push(t); }
  const weight = (g) => g.reduce((s, t) => s + use.get(t).count, 0);
  return [...sets.values()].map((g) => g.sort((a, b) => a - b)).sort((a, b) => weight(b) - weight(a) || a[0] - b[0]);
}

/** The wall slots a v2 tile layout names: Map(t -> Set of the four-side masks it stands for). */
export function layoutSlots(spec) {
  const out = new Map();
  for (const s of (spec && spec.sets) || []) for (const [m, v] of Object.entries(s.pieces || {})) {
    for (const t of Array.isArray(v) ? v : [v]) {
      if (!isWall(t)) continue;
      if (!out.has(t)) out.set(t, new Set());
      out.get(t).add(Number(m) & N4);
    }
  }
  return out;
}

/** Whether the map places the layout's slots as the layout means them: at least 60% of the placements
    of named slots have the sides (diagonals aside) the layout gives that slot. */
export function followsLayout(use, spec) {
  const named = layoutSlots(spec);
  let hit = 0, all = 0;
  for (const [t, u] of use) {
    const sides = named.get(t);
    if (!sides) continue;
    for (const [m, k] of u.masks) { all += k; if (sides.has(m & N4)) hit += k; }
  }
  return all > 0 && hit / all >= 0.6;
}

/** Whether slot t of a sheet holds one flat colour (black, an empty slot, included): no art to keep. */
export function isBlank(rgba, t) {
  const x0 = ((t - 1) % COLS) * TS, y0 = Math.floor((t - 1) / COLS) * TS, i0 = (y0 * SHEET_W + x0) * 4;
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const i = ((y0 + y) * SHEET_W + x0 + x) * 4;
    if (rgba[i] !== rgba[i0] || rgba[i + 1] !== rgba[i0 + 1] || rgba[i + 2] !== rgba[i0 + 2]) return false;
  }
  return true;
}

/** The wall slots the map uses whose art in `rgba` is one flat colour: Set of t. */
export function blankUsed(rgba, use) {
  return new Set([...use.keys()].filter((t) => isBlank(rgba, t)));
}

function blit(rgba, t, px) {
  const sx = ((t - 1) % COLS) * TS, sy = Math.floor((t - 1) / COLS) * TS;
  for (let y = 0; y < TS; y++) rgba.set(px.subarray(y * TS * 4, (y + 1) * TS * 4), ((sy + y) * SHEET_W + sx) * 4);
}

function copySlot(to, from, t) {
  const sx = ((t - 1) % COLS) * TS, sy = Math.floor((t - 1) / COLS) * TS;
  for (let y = 0; y < TS; y++) {
    const i = ((sy + y) * SHEET_W + sx) * 4;
    to.set(from.subarray(i, i + TS * 4), i);
  }
}

function themeOf(id) {
  const th = THEMES[id];
  if (!th) throw new Error(`no theme ${id}`);
  return th;
}

/** A whole RGBA sheet the size of a tileset, from `base` (any RGBA of 304 x 160, or null: black). */
function startFrom(base) {
  const out = new Uint8ClampedArray(SHEET_W * SHEET_H * 4);
  if (base && base.length === out.length) out.set(base);
  else for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return out;
}

/**
 * Restyles the map's walls in theme `themeId` (a key of THEMES). `base` is the RGBA of the tileset
 * the map shows now: its specials (162-190) are kept; null: the theme's own specials. Returns
 *   { rgba, plan: Map(t -> { set, mask }), follows, structures, redrawn }
 * where plan lists the slots redrawn from how the map uses them, follows says the map follows the
 * theme's layout (its named slots kept their pieces), structures counts the structures restyled.
 */
export function restyle(grid, base, themeId, n = 1024) {
  const th = themeOf(themeId), styles = th.sets.map(makeStyle);
  const fresh = sheet(th.sets).rgba, out = startFrom(base || fresh);
  for (let t = 1; t <= WALL_LAST; t++) copySlot(out, fresh, t);
  const use = usage(grid, n);
  const follows = followsLayout(use, layout(th.sets));
  const named = follows ? layoutSlots(layout(th.sets)) : new Map();
  const free = new Map([...use].filter(([t]) => !named.has(t)));
  const plan = new Map();
  const gs = groups(grid, free, n);
  gs.forEach((g, i) => { for (const t of g) plan.set(t, { set: i % styles.length, mask: free.get(t).mask }); });
  for (const [t, p] of plan) blit(out, t, piece(styles[p.set], p.mask));
  return { rgba: out, plan, follows, structures: gs.length, redrawn: plan.size };
}

/**
 * Fills the wall slots the map uses whose art is one flat colour (blank) in `base`, each as the piece
 * its walls call for in theme `themeId`; every other slot keeps its art. A structure keeps one set.
 * Returns { rgba, plan: Map(t -> { set, mask }), structures }.
 */
export function fillBlank(grid, base, themeId, n = 1024) {
  const th = themeOf(themeId), styles = th.sets.map(makeStyle);
  const out = startFrom(base), use = usage(grid, n);
  const blank = blankUsed(out, use);
  const mine = new Map([...use].filter(([t]) => blank.has(t)));
  const plan = new Map();
  const gs = groups(grid, mine, n);
  gs.forEach((g, i) => { for (const t of g) plan.set(t, { set: i % styles.length, mask: mine.get(t).mask }); });
  for (const [t, p] of plan) blit(out, t, piece(styles[p.set], p.mask));
  return { rgba: out, plan, structures: gs.length };
}

/** The built-in themes restyling can use: [{ id, name }]. */
export const THEME_CHOICES = Object.entries(THEMES).map(([id, t]) => ({ id, name: t.name }));

/** The wall sets of a theme's layout, for Auto tile after a restyle (only when the map followed it). */
export const themeLayout = (themeId) => layout(themeOf(themeId).sets, { name: themeOf(themeId).name });

/** Whether the art of the tileset a map shows may be carried into the map's own tileset: the map's
    own, one handed over from the Tileset tool, the Foundry (CC0). Never the classic tiles ("classic")
    or a Classic community sheet ("classic:<id>"). */
export const keepsArt = (choice) => choice === "own" || choice === "handoff" || choice === "foundry";

/** The written result of a restyle or a fill: the 8-bit tileset and the map's new prefix (eLVL kept). */
function written(r, prefix) {
  const bmp = Bmp.write(Bmp.quantize(r.rgba, SHEET_W, SHEET_H));
  return { bmp, prefix: prefixFor(prefix, "restyled", bmp) };
}

/**
 * Restyle in place, as the map editor's Restyle button does it: `shown` is the RGBA of the tileset the
 * map shows and `choice` which one it is (tilesets.js). Returns the restyle's figures plus
 * { changed, keptArt, bmp, prefix, sets }: sets are the theme's wall sets for Auto tile when the map
 * followed its layout (else null); changed is false, with no bmp, when the map has no walls.
 */
export function restyleMap({ grid, prefix, shown, choice, themeId, n = 1024 }) {
  const keptArt = keepsArt(choice) && !!shown;
  const r = restyle(grid, keptArt ? shown : null, themeId, n);
  if (!r.redrawn && !r.follows) return { ...r, changed: false, keptArt };
  return { ...r, changed: true, keptArt, ...written(r, prefix), sets: r.follows ? wallSets(themeLayout(themeId)).sets : null };
}

/** Fill them, as the map editor does it: the map's own tileset (`own`, RGBA) with its blank used wall
    slots drawn. Returns fillBlank's figures plus { changed, bmp, prefix }. */
export function fillMap({ grid, prefix, own, themeId, n = 1024 }) {
  const r = fillBlank(grid, own, themeId, n);
  if (!r.plan.size) return { ...r, changed: false };
  return { ...r, changed: true, ...written(r, prefix) };
}
