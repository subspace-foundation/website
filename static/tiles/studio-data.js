// Tile Studio's data, with no DOM: node tests import it (tests/tiles/studio.test.mjs).
//   Roles in the file: a tileset kept in the Armory carries its roles (its tile layout, version 1) in
//   the file itself, as an eLVL block inside the BMP with one TLAY chunk of layout JSON, the way a .lvl
//   carries its eLVL data. The BMP's own length covers the block, so it is still one 304 x 160, 8-bit
//   tileset to the site, the map editor and the game; readers that don't know the chunk skip it.
//   Layouts: the Foundation's themes and the Classic community sheets use version 2 (pieces by
//   neighbour mask); the studio shows and edits roles (version 1), so a sheet's sets become packs.
//   Lists: the tilesets in an Armory listing, and the stock sheets the Open menu offers.
import { Bmp, LvlFile, TileLayout } from "../map/tiles.js";

export const ROLES_CHUNK = "TLAY";
/** The largest tileset file the Armory keeps (site-service: 64 KiB). */
export const TILESET_MAX = 64 * 1024;
const u32 = (b, p) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
const put32 = (b, p, v) => { b[p] = v & 255; b[p + 1] = (v >>> 8) & 255; b[p + 2] = (v >>> 16) & 255; b[p + 3] = (v >>> 24) & 255; };
const typeAt = (b, p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);

/** The eLVL chunks of a block: [{ type, data }]. */
function chunksOf(elvl) {
  const out = [], end = Math.min(elvl.length, u32(elvl, 4));
  for (let p = 12; p + 8 <= end;) {
    const type = typeAt(elvl, p), size = u32(elvl, p + 4);
    if (p + 8 + size > end) break;
    out.push({ type, data: elvl.subarray(p + 8, p + 8 + size) });
    p += 8 + size + ((4 - (size & 3)) & 3);
  }
  return out;
}

/** An eLVL block of these chunks. */
function block(chunks) {
  const size = 12 + chunks.reduce((n, c) => n + 8 + c.data.length + ((4 - (c.data.length & 3)) & 3), 0);
  const out = new Uint8Array(size);
  out.set([0x65, 0x6c, 0x76, 0x6c], 0); put32(out, 4, size);
  let p = 12;
  for (const c of chunks) {
    for (let i = 0; i < 4; i++) out[p + i] = c.type.charCodeAt(i) & 0x7f;
    put32(out, p + 4, c.data.length); out.set(c.data, p + 8);
    p += 8 + c.data.length + ((4 - (c.data.length & 3)) & 3);
  }
  return out;
}

/** A tileset file: `bmp` (an 8-bit tileset BMP, any eLVL block in it dropped) with `rolesJson` (a
    version 1 layout's JSON) in a TLAY chunk; just the BMP when there are no roles. */
export function withRoles(bmp, rolesJson) {
  const s = LvlFile.split(bmp);
  const plain = s.bmp || bmp;
  if (!rolesJson) return LvlFile.join(plain, null, new Uint8Array(0));
  let text = rolesJson;
  try { text = JSON.stringify(JSON.parse(rolesJson)); } catch { /* kept as given */ }
  return LvlFile.join(plain, block([{ type: ROLES_CHUNK, data: new TextEncoder().encode(text) }]), new Uint8Array(0));
}

/** The roles JSON a tileset file carries, or null. */
export function rolesOf(bytes) {
  try {
    const { elvl } = LvlFile.split(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    if (!elvl || elvl.length < 12) return null;
    const c = chunksOf(elvl).find((x) => x.type === ROLES_CHUNK);
    return c ? new TextDecoder().decode(c.data) : null;
  } catch { return null; }
}

/** The tileset image in a tileset file or a map (its 304 x 160 sheet), as Bmp.read gives it; throws
    in plain words when there is none. */
export function sheetOf(bytes, name = "That file") {
  const s = LvlFile.split(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  if (!s.bmp) throw new Error(`${name} uses the game's classic tiles (it has none of its own). Open a .bmp, or start a new one, then put it into the map.`);
  return Bmp.fitSheet(Bmp.read(s.bmp));
}

// ---- version 2 layouts as packs ------------------------------------------------------------------
// Bits as docs/tile-layout.md: N=1 E=2 S=4 W=8 NE=16 SE=32 SW=64 NW=128.
const BIT = { N: 1, E: 2, S: 4, W: 8 };
const cardinal = (open) => [...open].reduce((m, c) => m | BIT[c], 0);
// a thick wall's edge piece (open on three sides, so both diagonals between them are wall too)
const CALM = { ESW: 2 | 4 | 8 | 32 | 64, NES: 1 | 2 | 4 | 16 | 32, NSW: 1 | 4 | 8 | 64 | 128, NEW: 1 | 2 | 8 | 16 | 128 };
// an inside corner: wall all round but the one diagonal
const INNER = { NE: 255 - 16, SE: 255 - 32, SW: 255 - 64, NW: 255 - 128 };
const first = (v) => (Array.isArray(v) ? v[0] : v);

/** A version 1 layout (the studio's roles) for a version 2 sheet: each set a pack, each role the
    set's piece for that role's open edges with no diagonals, plus its interior, calm edges and inside
    corners. `standard` (a parsed version 1 layout) gives the roles. Returns { layout, errors }. */
export function packsOfV2(spec, standard) {
  let j = spec;
  if (typeof spec === "string") { try { j = JSON.parse(spec); } catch { return { layout: null, errors: ["not JSON"] }; } }
  if (!j || j.version !== 2 || !Array.isArray(j.sets)) return { layout: null, errors: ["not a version 2 layout"] };
  const roles = {};
  for (const r of standard.roles.values()) roles[r.name] = { open: r.open, label: r.label };
  const packs = j.sets.map((s, i) => {
    const pieces = (s && s.pieces) || {}, at = (m) => { const t = first(pieces[String(m)]); return Number.isInteger(t) ? t : null; };
    const tiles = {}, used = new Set();
    const take = (t) => (t && !used.has(t) ? (used.add(t), t) : null);
    for (const r of standard.roles.values()) { const t = take(at(cardinal(r.open))); if (t) tiles[r.name] = t; }
    const p = { id: (s && typeof s.id === "string" && s.id) || `set${i + 1}`, name: (s && typeof s.name === "string" && s.name) || `Set ${i + 1}`, tiles };
    const interior = take(at(255)); if (interior) p.interior = interior;
    const calm = {}; for (const [k, m] of Object.entries(CALM)) { const t = take(at(m)); if (t) calm[k] = t; }
    if (Object.keys(calm).length) p.calm = calm;
    const inner = {}; for (const [k, m] of Object.entries(INNER)) { const t = take(at(m)); if (t) inner[k] = t; }
    if (Object.keys(inner).length) p.inner = inner;
    return p;
  });
  const out = { format: "subspace-tile-layout", version: 1, name: typeof j.name === "string" ? j.name : "Tile layout", roles, packs };
  if (standard.template) out.packTemplate = { size: standard.template.size, cells: Object.fromEntries(standard.template.cells) };
  return TileLayout.parse(out);
}

/** Any layout file (version 1 or 2) as the studio's roles: { layout, errors }. */
export function readRoles(text, standard) {
  let j;
  try { j = typeof text === "string" ? JSON.parse(text) : text; } catch (e) { return { layout: null, errors: ["not JSON: " + e.message] }; }
  return j && j.version === 2 ? packsOfV2(j, standard) : TileLayout.parse(j);
}

// ---- lists ---------------------------------------------------------------------------------------

/** The tilesets among an Armory listing, last changed first: [{ id, name, updated_at }]. */
export function tilesetsOf(r) {
  const items = r && r.ok && r.data && Array.isArray(r.data.items) ? r.data.items : [];
  return items.filter((it) => it && it.kind === "tileset" && typeof it.id === "string" && typeof it.name === "string")
    .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
}

/** The Foundation's built-in themes (static/tiles/themes, CC0): [id, name]. */
export const THEME_SHEETS = [["foundry", "Foundry"], ["annex", "Annex"], ["crimson-works", "Crimson Works"], ["ruins", "Ruins"], ["station", "Station"]];
export const themeBmp = (id) => `/static/tiles/themes/${id}.bmp`;
export const themeLayout = (id) => `/static/tiles/themes/${id}.json`;

/** The Open menu's stock sheets: [value, label] in groups { label, items }. `classic` the Classic
    community sheets (classic.js readIndex), [] when the build has none. */
export function stockGroups(classic = []) {
  const groups = [{ label: "Built-in", items: [["std:", "Classic tiles (what players see in a map with none)"], ...THEME_SHEETS.map(([id, n]) => ["theme:" + id, `${n} (CC0)`])] }];
  if (classic.length) groups.push({ label: "Classic community tilesets (rights unverified)", items: classic.map((s) => ["classic:" + s.id, s.name]) });
  return groups;
}

/** A name for a copy: "Name copy", within `max` characters. */
export const copyName = (name, max = 48) => `${String(name).slice(0, max - 5).trim()} copy`;
