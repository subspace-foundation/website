// The Classic community tilesets: wall styles from tilesets players made for zones' maps in the classic
// game, re-sorted into the band layout (docs/tile-layout.md) by tools/classic_tilesets.mjs. Their art
// is never kept in this repository (docs/classic-tilesets.md): the sheets live in a private repository
// that sources.toml pins, the build copies them to /create/tiles/classic/ and marks the Tileset tool's
// and the map editor's pages, and the two pickers list them in a group of their own with this notice.
// A build without them has no such group. No DOM here: node tests import it.

export const POLICY = "https://github.com/subspace-foundation/website/blob/main/ASSET_POLICY.md";

export const CLASSIC = {
  dir: "/create/tiles/classic/",
  index: "/create/tiles/classic/index.json",
  label: "Classic community tilesets (rights unverified)",
  // the notice the maintainer approved (website#255): word for word
  notice: "Classic community tilesets. These wall styles come from tilesets that players of SubSpace and " +
    "Continuum made for their zones' maps, gathered in a 2016 collection of sheets dated 2003 and 2014. " +
    "Most of their creators are unknown; where a sheet names a zone or an author, that name is shown with " +
    "it. The SubSpace Foundation has not been able to verify who holds the rights in them and grants no " +
    "licence to them: they are not open source, not CC0, and not covered by the Foundation's software " +
    "licences. Some pieces have been adapted to fit the Foundation's tile layout (inside corners, turns and " +
    "similar pieces made from each style's own edges). The Foundation offers them, without charge, so that " +
    "the game's community art stays in use in SubSpace maps. If you made one of these tilesets, or know who " +
    `did, you can ask for credit, a correction or its removal: ${POLICY}`,
};

const num = (file) => (String(file).match(/(\d{4})/) || [, file])[1];

/**
 * The short credit for a sheet made from these sources ([{ file, year, text? }], text: the zone or
 * author text the source sheet carries, as written on it):
 * "Classic community tileset (sheet 0009, 2003; creator unknown). Rights unverified, no licence
 * granted. Credit, corrections, removal: <policy>."
 */
export function shortCredit(sources) {
  const one = (s) => `sheet ${num(s.file)}, ${s.year}${s.text ? `, marked "${s.text}"` : ""}`;
  const list = sources.map(one);
  const sheets = list.length > 1 ? `${list.slice(0, -1).join("; ")} and ${list[list.length - 1]}` : list[0];
  return `Classic community tileset (${sheets}; creator unknown). Rights unverified, no licence granted. ` +
    `Credit, corrections, removal: ${POLICY}.`;
}

/** Whether a page was built with the Classic community tilesets: the build sets data-classic="1". */
export const classicBuilt = (el) => !!el && el.dataset.classic === "1";

/**
 * The collection's index (index.json, as the tool writes it) checked and cut to what the pickers
 * use: [{ id, name, bmp, layout, sets: [name], sources: [{ file, year, text }], credit }], with bmp
 * and layout as addresses under CLASSIC.dir. Anything malformed is left out.
 */
export function readIndex(j) {
  if (!j || !Array.isArray(j.sheets)) return [];
  const ok = (s) => typeof s === "string" && /^[a-z0-9-]{1,40}$/.test(s);
  const str = (s, n) => (typeof s === "string" ? s.slice(0, n) : null);
  return j.sheets.filter((s) => s && ok(s.id) && typeof s.name === "string" && Array.isArray(s.sets)).map((s) => {
    const sources = (Array.isArray(s.sources) ? s.sources : [])
      .filter((x) => x && typeof x.file === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(x.file))
      .map((x) => ({ file: x.file, year: str(x.year, 4) || "?", text: str(x.text, 80) }));
    return {
      id: s.id,
      name: s.name.slice(0, 60),
      bmp: `${CLASSIC.dir}${s.id}.bmp`,
      layout: `${CLASSIC.dir}${s.id}.json`,
      sets: s.sets.filter((n) => typeof n === "string").map((n) => n.slice(0, 60)),
      sources,
      credit: sources.length ? shortCredit(sources) : null,
    };
  });
}

/** One line for a sheet in a picker: its sources and years, and any zone or author text on them. */
export function sourceLine(sheet) {
  return sheet.sources.map((s) => `${s.file.replace(/\.bmp$/i, "")} (${s.year})${s.text ? `, marked "${s.text}"` : ""}`).join(", ");
}

/**
 * The index's legacy table (website#359): the collection's sheets from when a sheet held four styles,
 * each as its art's fingerprint and where each of its four styles went, [{ hash, name, sets: [{ sheet,
 * set, name }] x4 }], `sheet` the new sheet's address without .bmp / .json. Anything malformed is left out.
 */
export function readLegacy(j) {
  if (!j || !Array.isArray(j.legacy)) return [];
  const ok = (s) => typeof s === "string" && /^[a-z0-9-]{1,40}$/.test(s);
  return j.legacy.filter((e) => e && typeof e.hash === "string" && /^[0-9a-f]{16}$/.test(e.hash) && Array.isArray(e.sets) && e.sets.length === 4
    && e.sets.every((x) => x && ok(x.sheet) && Number.isInteger(x.set) && x.set >= 0 && x.set < 3)).map((e) => ({
    hash: e.hash,
    name: typeof e.name === "string" ? e.name.slice(0, 60) : "an old sheet",
    sets: e.sets.map((x) => ({ sheet: `${CLASSIC.dir}${x.sheet}`, set: x.set, name: typeof x.name === "string" ? x.name.slice(0, 60) : `set ${x.set + 1}` })),
  }));
}

/** Fetches the index: { sheets (readIndex), legacy (readLegacy) }, both [] when the build has none. */
export async function loadCollection(fetchFn = fetch) {
  try {
    const r = await fetchFn(CLASSIC.index);
    if (!r.ok) return { sheets: [], legacy: [] };
    const j = await r.json();
    return { sheets: readIndex(j), legacy: readLegacy(j) };
  } catch { return { sheets: [], legacy: [] }; }
}

/** Fetches the index; [] when the build has none or it can't be read. */
export async function loadIndex(fetchFn = fetch) {
  return (await loadCollection(fetchFn)).sheets;
}
