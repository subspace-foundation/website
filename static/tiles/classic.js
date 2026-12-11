// The Classic community tilesets: wall styles from tilesets players made for zones' maps in the classic
// game, re-sorted into the band layout (docs/tile-layout.md) by tools/classic_tilesets.mjs. Their art
// is never kept in this repository: when sources.toml names where it is, the build writes the sheets to
// /create/tiles/classic/ and marks the Tileset tool's and the map editor's pages, and the two pickers
// list them as their own group with this notice. A build without them has no such group. No DOM here:
// node tests import it.

export const CLASSIC = {
  dir: "/create/tiles/classic/",
  index: "/create/tiles/classic/index.json",
  label: "Classic community tilesets: rights unverified",
  notice: "Wall styles from tilesets players made for zones' maps in the classic game, gathered in 2016. " +
    "Who made them isn't recorded and the rights to them haven't been verified: they are not CC0, and " +
    "may be withdrawn. Pieces the classic sets didn't have (inside corners, turns, tees) are made from " +
    "each style's own art, and every layout file says which tiles are moved and which are made.",
};

/** Whether a page was built with the Classic community tilesets: the build sets data-classic="1". */
export const classicBuilt = (el) => !!el && el.dataset.classic === "1";

/**
 * The collection's index (index.json, as the build writes it) checked and cut to what the pickers
 * use: [{ id, name, bmp, layout, sets: [name] }], with bmp and layout as addresses under CLASSIC.dir.
 * Anything malformed is left out.
 */
export function readIndex(j) {
  if (!j || !Array.isArray(j.sheets)) return [];
  const ok = (s) => typeof s === "string" && /^[a-z0-9-]{1,40}$/.test(s);
  return j.sheets.filter((s) => s && ok(s.id) && typeof s.name === "string" && Array.isArray(s.sets)).map((s) => ({
    id: s.id,
    name: s.name.slice(0, 60),
    bmp: `${CLASSIC.dir}${s.id}.bmp`,
    layout: `${CLASSIC.dir}${s.id}.json`,
    sets: s.sets.filter((n) => typeof n === "string").map((n) => n.slice(0, 60)),
  }));
}

/** Fetches the index; [] when the build has none or it can't be read. */
export async function loadIndex(fetchFn = fetch) {
  try {
    const r = await fetchFn(CLASSIC.index);
    return r.ok ? readIndex(await r.json()) : [];
  } catch { return []; }
}
