/* Single icons (website#296): an Armory item of the HUD item icons sheet (`icons`) that holds only
   some of its cells. Its picture is still the whole sheet's size; the site service lists the cells
   each such item holds (GET /api/me/armory/slots, `cells`) and the worn ones in order (`patches`,
   later on top). Worn, one goes over whatever icons sheet is in use and changes only its cells.

   Pure: the Armory page composes what a pilot wears with these from decoded pixels
   ({ width, height, rgba }). Rewritten from the maintainer's Dare zone Armory (armory-icons.js). */

/** The sheets that hold single cells: the item icons, 26×24 cells, 9 to a row, 54 in all. */
export const GRIDS = Object.freeze({ icons: Object.freeze({ w: 26, h: 24, cols: 9, count: 54, width: 234, height: 144 }) });
export const gridOf = (sheet) => GRIDS[sheet] || null;

/** The cells `item` holds, from the wearing answer's `cells`: [] for a whole sheet. A list of all
    54 is the whole sheet too. */
export function cellsOf(wearing, item) {
  const c = wearing && wearing.cells && item ? wearing.cells[item.id] : null;
  if (!Array.isArray(c) || !gridOf(item.sheet)) return [];
  return c.length >= gridOf(item.sheet).count ? [] : c.slice();
}

/** Whether `item` is single icons rather than a whole sheet. */
export const isPatch = (wearing, item) => cellsOf(wearing, item).length > 0;

/** Whether single-icon item `id` is worn now. */
export const wearsOver = (wearing, id) => !!(wearing && Array.isArray(wearing.patches) && wearing.patches.some((p) => p && p.item === id));

/** "1 icon" or "3 icons". */
export const describe = (cells) => (cells.length === 1 ? "1 icon" : `${cells.length} icons`);

/** The worn single icons, bottom first: [{ item, cells }] whose item is in `items`. */
export function wornPatches(wearing, items) {
  const ids = new Set((items || []).map((i) => i.id));
  return (wearing && Array.isArray(wearing.patches) ? wearing.patches : []).filter((p) => p && ids.has(p.item) && Array.isArray(p.cells));
}

/** Copies cells `cells` of `from` into `into` exactly (both RGBA, `width` pixels wide). */
export function copyCells(into, from, width, grid, cells) {
  for (const i of cells) {
    if (!Number.isInteger(i) || i < 0 || i >= grid.count) continue;
    const x0 = (i % grid.cols) * grid.w, y0 = Math.floor(i / grid.cols) * grid.h;
    for (let y = y0; y < y0 + grid.h; y++) {
      const a = (y * width + x0) * 4;
      into.set(from.subarray(a, a + grid.w * 4), a);
    }
  }
  return into;
}

/** A sheet with only `cells` kept and the rest black (see-through): what a single-icon item holds. */
export const keepCells = (rgba, width, grid, cells) => copyCells(new Uint8ClampedArray(rgba.length), rgba, width, grid, cells);

/** `base` with each layer's cells laid over it in turn ({ rgba, cells } each): a later one wins a cell. */
export function layOver(base, width, grid, layers) {
  const out = new Uint8ClampedArray(base);
  for (const l of layers) copyCells(out, l.rgba, width, grid, l.cells);
  return out;
}

/** The cell each patched icon comes from: { cell: item id }, the later patch winning. */
export function cellOwners(patches) {
  const out = {};
  for (const p of patches || []) for (const c of p.cells || []) out[c] = p.item;
  return out;
}

/** The icons sheet a pilot sees: `base` (decoded pixels of the worn sheet, or null for a blank one)
    with `layers` ([{ image, cells }], decoded pixels) over it, in order. Throws for a picture that
    is not the icons sheet's size. */
export function compose(base, layers, grid = GRIDS.icons) {
  const fits = (img) => img && img.width === grid.width && img.height === grid.height;
  if (base && !fits(base)) throw new Error("That sheet isn't the size its icons are cut from.");
  const rgba = base ? base.rgba : new Uint8ClampedArray(grid.width * grid.height * 4);
  const ok = layers.filter((l) => fits(l.image)).map((l) => ({ rgba: l.image.rgba, cells: l.cells }));
  return { width: grid.width, height: grid.height, rgba: layOver(rgba, grid.width, grid, ok) };
}
