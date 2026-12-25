// Wall auto-tiling for the map editor: once it is decided which cells are wall, each wall cell gets
// the tile for its role, from which neighbours are wall too:
//  - lines (one tile thick): lone, ends, straight bars, corners, tees and crosses, so a line holds,
//    turns properly and ends with a cap;
//  - shapes (two or more tiles thick): outer corners, edges, inner corners and fill, so a block's
//    outline is continuous.
// A tile layout maps role -> tile (or a list of variants). Layouts are data and swappable:
// Autotile.register(layout) adds one, and the editor lists them. A layout may leave roles out:
// each role falls back to a plainer one (inner corner -> fill -> cross, edge -> tee, block corner ->
// line corner, anything -> fallback tile).
// A layout from a version 2 file (docs/tile-layout.md) also has `pieces`: canonical neighbour mask ->
// tile (or variants). Those are used first, so each of the 47 kinds of wall cell gets its own piece;
// a mask a set lacks falls back to the roles.
// Works in the browser (window.Autotile) and in Node (for tests).
// The tile layout file format.
const LAYOUT_FORMATS = ["subspace-tile-layout"];

export const Autotile = (() => {
  const N = 1024;

  // neighbour bits: the four sides, then the four diagonals
  const B = { n: 1, e: 2, s: 4, w: 8, ne: 16, se: 32, sw: 64, nw: 128 };
  const SIDES = ["n", "e", "s", "w"];

  // the sides in a mask, as a canonical id ("nes", "sw", ...): always in n, e, s, w order
  const sidesOf = (m) => SIDES.filter((d) => m & B[d]).join("");

  // Every role, with a short description (shown in the editor and in the preview tileset).
  // Line roles are named by the sides they connect to: "end-n" connects north only (the bottom cap
  // of a vertical bar), "corner-es" connects east and south (the top-left corner, like ┌).
  // Shape roles are named by where the solid block is: "block-es" is a block's top-left outer
  // corner (solid to the east and south); "edge-n" is a block's top edge (open to the north);
  // "inner-ne" is fill with only the north-east diagonal open (an inside corner).
  const ROLES = {
    "lone": "a single wall tile on its own",
    "end-n": "end of a vertical bar (bar goes up)", "end-s": "end of a vertical bar (bar goes down)",
    "end-e": "end of a horizontal bar (bar goes right)", "end-w": "end of a horizontal bar (bar goes left)",
    "bar-v": "middle of a vertical bar", "bar-h": "middle of a horizontal bar",
    "corner-ne": "line turn └", "corner-es": "line turn ┌", "corner-sw": "line turn ┐", "corner-nw": "line turn ┘",
    "tee-nes": "junction ├", "tee-esw": "junction ┬", "tee-nsw": "junction ┤", "tee-new": "junction ┴",
    "cross": "junction ┼",
    "block-es": "block corner, top-left", "block-sw": "block corner, top-right",
    "block-nw": "block corner, bottom-right", "block-ne": "block corner, bottom-left",
    "edge-n": "block edge, top", "edge-s": "block edge, bottom", "edge-w": "block edge, left", "edge-e": "block edge, right",
    "calm-n": "block edge, top, solid wall behind it", "calm-s": "block edge, bottom, solid wall behind it",
    "calm-w": "block edge, left, solid wall behind it", "calm-e": "block edge, right, solid wall behind it",
    "fill": "inside of a block",
    "inner-ne": "inside corner (open to the top-right)", "inner-se": "inside corner (open to the bottom-right)",
    "inner-sw": "inside corner (open to the bottom-left)", "inner-nw": "inside corner (open to the top-left)",
    "calmin-ne": "inside corner, solid wall behind it (top-right open)", "calmin-se": "inside corner, solid wall behind it (bottom-right open)",
    "calmin-sw": "inside corner, solid wall behind it (bottom-left open)", "calmin-nw": "inside corner, solid wall behind it (top-left open)",
  };

  // the sides a role's tile connects to (open edges), for drawing previews and checking layouts
  function roleSides(role) {
    if (role === "lone") return "";
    if (role === "bar-v") return "ns";
    if (role === "bar-h") return "ew";
    if (role === "cross" || role === "fill" || role.startsWith("inner-") || role.startsWith("calmin-")) return "nesw";
    if (role.startsWith("edge-") || role.startsWith("calm-")) return "nesw".replace(role.slice(5), "");
    return role.split("-")[1];
  }

  /**
   * The role of a wall cell from its neighbour mask (B bits; diagonals count only where they
   * matter). Returns the most specific role; resolve() walks the fallbacks.
   */
  function roleOf(mask) {
    const m = mask & 15, sides = sidesOf(m);
    const has = (d) => (mask & B[d]) !== 0;
    switch (sides.length) {
      case 0: return "lone";
      case 1: return "end-" + sides;
      case 2:
        if (sides === "ns") return "bar-v";
        if (sides === "ew") return "bar-h";
        // a turn; if the diagonal between the two sides is wall too it's a block's outer corner
        { const diag = sides === "es" ? "se" : sides; // ne, se, sw, nw
          return (has(diag) ? "block-" : "corner-") + sides; }
      case 3: {
        // a tee, or a block's edge when both diagonals on the connected side are wall
        const open = SIDES.find((d) => !(m & B[d]));
        const diags = { n: ["se", "sw"], s: ["ne", "nw"], e: ["nw", "sw"], w: ["ne", "se"] }[open];
        return diags.every(has) ? "edge-" + open : "tee-" + sides;
      }
      default: {
        const missing = ["ne", "se", "sw", "nw"].filter((d) => !has(d));
        if (missing.length === 0) return "fill";
        if (missing.length === 1) return "inner-" + missing[0];
        return "cross";
      }
    }
  }

  function fallbacks(role) {
    const out = [role];
    if (role.startsWith("calmin-")) out.push("inner-" + role.slice(7), "fill", "cross");
    else if (role.startsWith("calm-")) out.push("edge-" + role.slice(5), "tee-" + "nesw".replace(role.slice(5), ""), "cross");
    else if (role.startsWith("inner-")) out.push("fill", "cross");
    else if (role === "fill") out.push("cross");
    else if (role.startsWith("edge-")) {
      const open = role.slice(5);
      out.push("tee-" + "nesw".replace(open, ""), "cross");
    } else if (role.startsWith("block-")) out.push("corner-" + role.slice(6));
    else if (role.startsWith("tee-")) out.push("cross");
    else if (role.startsWith("end-")) out.push(role[4] === "n" || role[4] === "s" ? "bar-v" : "bar-h", "lone");
    return out;
  }

  // a cheap, stable hash of a cell, to pick among a role's variants without visible repeats
  const cellHash = (x, y) => {
    let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return (h ^ (h >>> 13)) >>> 0;
  };
  // how rock is filled (website#332): "flat", every inside tile (wall all round) the plain piece, its
  // list's first entry, or "details", the list's other pieces scattered among it by the cell's hash.
  // "panels" (website#217) is flat with the set's motif laid on some of the rock (motifAt). Other
  // pieces' variants are always scattered
  let fillMode = "flat";
  /** Sets the fill: "details", "panels", or anything else for flat. Returns the mode now in use. */
  function setFill(mode) { fillMode = mode === "details" || mode === "panels" ? mode : "flat"; return fillMode; }
  const pick = (v, x, y, fill) => (fill && fillMode !== "details" ? v[0] : v[cellHash(x, y) % v.length]);

  // Panels: a layout's first motif (w x h tiles) goes on blocks of an aligned grid, one block in
  // PANEL_EVERY by the hash of its corner, where every cell of the block is wall all round and, in
  // this pass, is drawn in this layout or keeps the panel's own tile. `target(i)` says which layout
  // cell i is drawn in by the pass under way (undefined: the pass leaves it as it is). Each cell
  // decides alone, from the walls as they are, so the order of retiling doesn't matter and the same
  // map always gets the same panels; unbreak() then takes back any panel a pass left part laid.
  const PANEL_EVERY = 6;
  const NO_TARGET = () => undefined;
  /** The motif tile for (x, y) in layout, or undefined. */
  function motifAt(layout, grid, x, y, target) {
    const mo = fillMode === "panels" && layout.motifs && layout.motifs[0];
    if (!mo) return undefined;
    const bx = x - (x % mo.w), by = y - (y % mo.h);
    if (bx + mo.w > N || by + mo.h > N || cellHash(bx, by) % PANEL_EVERY) return undefined;
    for (let j = 0; j < mo.h; j++) for (let k = 0; k < mo.w; k++) {
      const cx = bx + k, cy = by + j, ci = cy * N + cx, c = grid[ci];
      if (!isPlainWall(c) || canon(maskAt(grid, cx, cy)) !== 255) return undefined;
      const l = target(ci);
      if (l !== layout && !(l === undefined && c === mo.tiles[j * mo.w + k])) return undefined;
    }
    return mo.tiles[(y - by) * mo.w + (x - bx)];
  }
  // every registered layout's motif tiles: tile -> { l, mo }; and the widest motif (for tidyCells)
  let motifOwners = null, motifReach = 1;
  function motifIndex() {
    if (!motifOwners) {
      motifOwners = new Map(); motifReach = 1;
      for (const l of layouts.values()) for (const mo of l.motifs || []) {
        motifReach = Math.max(motifReach, mo.w, mo.h);
        for (const v of mo.tiles) if (!motifOwners.has(v)) motifOwners.set(v, { l, mo });
      }
    }
    return motifOwners;
  }
  /**
   * After a pass: a motif near a changed cell that is no longer whole (a tile missing or out of
   * place, or a cell no longer wall all round) goes back to its layout's plain pieces, so no pass
   * leaves part of a panel. Adds to `changes` [index, old, new] and to grid; returns changes.
   */
  function unbreak(grid, changes) {
    const idx = motifIndex();
    if (!changes.length || !idx.size) return changes;
    const at = new Map(changes.map((c) => [c[0], c])), seen = new Set(), r = motifReach - 1;
    for (const [i] of changes.slice()) {
      const x = i % N, y = (i - x) / N;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const m = idx.get(grid[ny * N + nx]);
        if (!m) continue;
        const { l, mo } = m, bx = nx - (nx % mo.w), by = ny - (ny % mo.h), key = `${by * N + bx}:${l.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        let whole = bx + mo.w <= N && by + mo.h <= N;
        for (let j = 0; whole && j < mo.h; j++) for (let k = 0; whole && k < mo.w; k++) {
          const cx = bx + k, cy = by + j;
          whole = grid[cy * N + cx] === mo.tiles[j * mo.w + k] && canon(maskAt(grid, cx, cy)) === 255;
        }
        if (whole) continue;
        const back = [];
        for (let j = 0; j < mo.h; j++) for (let k = 0; k < mo.w; k++) {
          const cx = bx + k, cy = by + j, ci = cy * N + cx;
          if (cx >= N || cy >= N) continue;
          const o = idx.get(grid[ci]);
          if (o && o.l === l) back.push([ci, pieceAt(l, grid, cx, cy, NO_TARGET, false)]);
        }
        for (const [ci, next] of back) {
          const c = at.get(ci);
          if (c) c[2] = next; else { const n = [ci, grid[ci], next]; changes.push(n); at.set(ci, n); }
          grid[ci] = next;
        }
      }
    }
    return changes.filter((c) => c[1] !== c[2]);
  }

  /** The mask with the diagonals that can't matter dropped: a diagonal counts only when both sides
      beside it are wall too. 47 masks are left (the keys of a version 2 layout's pieces). */
  function canon(mask) {
    let m = mask & 15;
    for (const [d, a, b] of [[B.ne, B.n, B.e], [B.se, B.s, B.e], [B.sw, B.s, B.w], [B.nw, B.n, B.w]])
      if (mask & d && mask & a && mask & b) m |= d;
    return m;
  }

  /** The tile for a role in a layout at (x, y), following fallbacks. */
  function resolve(layout, role, x = 0, y = 0) {
    for (const r of fallbacks(role)) {
      const t = layout.roles[r];
      if (t === undefined || t === null) continue;
      if (Array.isArray(t)) { if (t.length) return pick(t, x, y, r === "fill"); continue; }
      return t;
    }
    return layout.fallback ?? 1;
  }

  // Plain wall tiles (what tidying retiles). Doors connect to walls but keep their own tile.
  const isPlainWall = (t) => t >= 1 && t <= 161;
  const connects = (t) => t >= 1 && t <= 169;

  /** The neighbour mask of (x, y) in a 1024x1024 tile grid. */
  function maskAt(grid, x, y, joins = connects) {
    let m = 0;
    const at = (dx, dy) => {
      const nx = x + dx, ny = y + dy;
      return nx >= 0 && ny >= 0 && nx < N && ny < N && joins(grid[ny * N + nx]);
    };
    if (at(0, -1)) m |= B.n; if (at(1, 0)) m |= B.e; if (at(0, 1)) m |= B.s; if (at(-1, 0)) m |= B.w;
    if (at(1, -1)) m |= B.ne; if (at(1, 1)) m |= B.se; if (at(-1, 1)) m |= B.sw; if (at(-1, -1)) m |= B.nw;
    return m;
  }

  // the cell one step inward from an edge (the side opposite its open side)
  const INWARD = { n: [0, 1], s: [0, -1], e: [-1, 0], w: [1, 0] };
  /**
   * The role of the wall at (x, y) in the grid: roleOf its neighbours, and an edge whose inner side
   * is solid wall (the cell behind it has wall all round) is a calm edge: no half motif cut off
   * against the plain interior.
   */
  function roleAt(grid, x, y) {
    const role = roleOf(maskAt(grid, x, y));
    if (role.startsWith("inner-")) {
      // an inside corner with solid wall behind it (the cell diagonally away from its open corner)
      const d = role.slice(6), dx = d.includes("e") ? -1 : 1, dy = d.includes("n") ? 1 : -1;
      return maskAt(grid, x + dx, y + dy) === 255 ? "calmin-" + d : role;
    }
    if (!role.startsWith("edge-")) return role;
    const side = role.slice(5), [dx, dy] = INWARD[side];
    return maskAt(grid, x + dx, y + dy) === 255 ? "calm-" + side : role;
  }

  /** The tile layout gives the wall at (x, y): by its canonical mask when the layout has pieces for
      it (version 2), else by its role. */
  function pieceAt(layout, grid, x, y, target = (i) => owner(grid[i]) || undefined, motifs = true) {
    const m = canon(maskAt(grid, x, y)), v = layout.pieces && layout.pieces[m];
    if (m === 255 && motifs) { const p = motifAt(layout, grid, x, y, target); if (p !== undefined) return p; }
    if (Array.isArray(v) ? v.length : v !== undefined && v !== null) return Array.isArray(v) ? pick(v, x, y, m === 255) : v;
    return resolve(layout, roleAt(grid, x, y), x, y);
  }

  /**
   * Retile the plain walls of grid (1024x1024) inside [x0, x1] x [y0, y1] (inclusive; default the
   * whole map) with layout. Neighbours outside the area still count. Returns the changes as
   * [index, old, new] (for undo), already applied to grid.
   */
  function tidy(grid, layout, area = null) {
    const [x0, y0, x1, y1] = area ? area.map((v, i) => Math.max(0, Math.min(N - 1, v))) : [0, 0, N - 1, N - 1];
    const changes = [];
    const target = (i) => { const x = i % N, y = (i - x) / N; return x >= x0 && x <= x1 && y >= y0 && y <= y1 ? layout : undefined; };
    // decide every tile from the walls as they are, then write, so the order doesn't matter
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * N + x, t = grid[i];
      if (!isPlainWall(t)) continue;
      const next = pieceAt(layout, grid, x, y, target);
      if (next !== t) changes.push([i, t, next]);
    }
    for (const [i, , t] of changes) grid[i] = t;
    return unbreak(grid, changes);
  }

  /**
   * Retile some cells (indices into the 1024x1024 grid) after drawing: `cells` get `layout`'s
   * pieces (plain walls only); with `ring`, the walls next to them are re-joined too, each in the
   * layout its tile already belongs to (walls in no known layout are left as they are: decor, text).
   * Returns the changes [index, old, new], applied.
   */
  function tidyCells(grid, layout, cells, ring = true) {
    const todo = new Map(); // index -> layout
    for (const i of cells) if (isPlainWall(grid[i])) todo.set(i, layout);
    motifIndex();
    // two deep: a change can make a neighbour interior, which calms the edge beyond it; and as deep as
    // the widest motif, so a panel beside the change is decided again
    const reach = Math.max(2, motifReach);
    if (ring) for (const i of cells) {
      const x = i % N, y = (i - x) / N;
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
        const nx = x + dx, ny = y + dy, j = ny * N + nx;
        if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= N || ny >= N || todo.has(j)) continue;
        const own = owner(grid[j]);
        if (own) todo.set(j, own);
      }
    }
    const changes = [], target = (i) => todo.get(i);
    for (const [i, l] of todo) {
      const x = i % N, y = (i - x) / N, t = grid[i];
      const next = pieceAt(l, grid, x, y, target);
      if (next !== t) changes.push([i, t, next]);
    }
    for (const [i, , t] of changes) grid[i] = t;
    return unbreak(grid, changes);
  }

  /**
   * Retile the walls drawn in some wall sets with others: every plain wall whose tile belongs to
   * from[k] gets to[map(k)]'s piece for where it stands (by default to[k % to.length]; map may return
   * null to leave set k's walls as they are). Walls in none of `from` (decor, text, hand-picked tiles)
   * are left as they are. Every tile is decided from the walls as they are, then written. Returns the
   * changes [index, old, new], applied to grid.
   */
  function retile(grid, from, to, map = (k) => k % to.length) {
    if (!from.length || !to.length) return [];
    const setOf = new Map();
    from.forEach((l, k) => { for (const v of tilesOf(l)) if (!setOf.has(v)) setOf.set(v, k); });
    const changes = [];
    /** The layout cell i is drawn in by this retile, or undefined. */
    const target = (i) => {
      const k = isPlainWall(grid[i]) ? setOf.get(grid[i]) : undefined;
      if (k === undefined) return undefined;
      const m = map(k);
      return (m === null || m === undefined ? null : to[m]) || undefined;
    };
    for (let i = 0; i < N * N; i++) {
      const t = grid[i];
      if (!t || !isPlainWall(t)) continue;
      const l = target(i);
      if (!l) continue;
      const x = i % N, next = pieceAt(l, grid, x, (i - x) / N, target);
      if (next !== t) changes.push([i, t, next]);
    }
    for (const [i, , t] of changes) grid[i] = t;
    return unbreak(grid, changes);
  }

  /** Every tile a layout draws: its pieces, its roles and its motifs' tiles. */
  const tilesOf = (l) => [...Object.values(l.pieces || {}), ...Object.values(l.roles || {}), ...(l.motifs || []).map((mo) => mo.tiles)].flat();
  // the registered layout a tile belongs to (the stand-in only when no real layout claims it)
  let owners = null;
  function owner(t) {
    if (!isPlainWall(t)) return null;
    if (!owners) {
      owners = new Map();
      const all = [...layouts.values()].sort((a, b) => (a === STAND_IN) - (b === STAND_IN));
      for (const l of all) for (const v of tilesOf(l)) if (!owners.has(v)) owners.set(v, l);
    }
    return owners.get(t) || null;
  }

  /** Errors in a layout (unknown roles, tiles out of range), as strings; [] when it's usable. */
  function check(layout) {
    const errs = [];
    if (!layout || typeof layout !== "object" || !layout.roles) return ["a layout needs roles"];
    for (const [role, t] of Object.entries(layout.roles)) {
      if (!(role in ROLES)) errs.push(`unknown role ${role}`);
      for (const v of Array.isArray(t) ? t : [t]) if (!Number.isInteger(v) || v < 1 || v > 161) errs.push(`${role}: tile ${v} is not a wall tile (1-161)`);
    }
    return errs;
  }

  // ---- layouts -----------------------------------------------------------------------------------
  // A role preview: every role on its own tile, in rows of the 19-wide tileset, so previewTileset can
  // show each one. Not registered: the editor uses real layouts (version 2, from the tileset's own
  // layout file); tests register it to see roles by tile.
  const STAND_IN = {
    id: "standin",
    name: "Role preview (stand-in)",
    fallback: 1,
    roles: Object.fromEntries(Object.keys(ROLES).map((r, i) => [r, i + 1])),
  };

  /**
   * Layouts from a standard tile layout file (format "subspace-tile-layout"): one
   * per pack, id "<pack id>". Roles are matched by their open edges, never by name (a layout may
   * rename them). A role the pack has no piece for drops open edges until one exists (most edges
   * kept first, a straight bar before a corner), else single, else fill: the spec's own rule.
   * Returns { layouts, errors }.
   */
  function fromSpec(spec) {
    const errors = [];
    if (!spec || !LAYOUT_FORMATS.includes(spec.format)) return { layouts: [], errors: ['not a "subspace-tile-layout" file'] };
    if (spec.version === 2) return fromSpecV2(spec);
    const norm = (o) => "NESW".split("").filter((e) => String(o || "").toUpperCase().includes(e)).join("");
    const nameByOpen = new Map();
    for (const [name, r] of Object.entries(spec.roles || {})) if (r && typeof r.open === "string") nameByOpen.set(norm(r.open), name);
    const out = [];
    for (const p of Array.isArray(spec.packs) ? spec.packs : []) {
      if (!p || !p.id || !p.tiles) continue;
      const ok = (t) => Number.isInteger(t) && t >= 1 && t <= 161;
      const tileFor = (o) => {
        const n = nameByOpen.get(o), t = n && p.tiles[n];
        if (Array.isArray(t)) return t.length && t.every(ok) ? t : undefined; // variants
        return ok(t) ? t : undefined;
      };
      const pick = (open) => {
        let t = tileFor(open);
        if (t) return t;
        const subsets = [];
        for (let m = (1 << open.length) - 2; m >= 0; m--) subsets.push(open.split("").filter((_, i) => m & (1 << i)).join(""));
        const straight = (o) => (o === "NS" || o === "EW" ? 0 : 1);
        subsets.sort((a, b) => b.length - a.length || straight(a) - straight(b));
        for (const o of subsets) if ((t = tileFor(o))) return t;
        return tileFor("NESW");
      };
      const roles = {};
      for (const role of Object.keys(ROLES)) {
        if (role.startsWith("calm-") || role.startsWith("calmin-")) continue; // only from the pack's own pieces (below)
        const t = pick(norm(roleSides(role)));
        if (t) roles[role] = t;
      }
      // a plain interior piece (optional): where every neighbour is wall, so thick walls read as
      // one solid wall rather than a grid of the pack's decorated fill pieces
      if (ok(p.interior) || (Array.isArray(p.interior) && p.interior.length && p.interior.every(ok))) {
        // inside corners keep the pack's decorated fill: they sit among the edge pieces
        for (const d of ["ne", "se", "sw", "nw"]) { roles["inner-" + d] = roles.fill; roles["calmin-" + d] = p.interior; }
        roles.fill = p.interior;
      }
      // inside corners (optional): keyed by the open diagonal (NE, SE, SW, NW). The piece carries the
      // two edges' rims round the corner, so it serves with solid wall behind it or without
      if (p.inner && typeof p.inner === "object") for (const [k, t] of Object.entries(p.inner)) {
        const d = String(k).toLowerCase();
        if (!["ne", "se", "sw", "nw"].includes(d) || !(ok(t) || (Array.isArray(t) && t.length && t.every(ok)))) continue;
        roles["inner-" + d] = t; roles["calmin-" + d] = t;
      }
      // calm edges (optional): keyed by open edges like the roles; an edge open to one side only
      if (p.calm && typeof p.calm === "object") for (const [o, t] of Object.entries(p.calm)) {
        const open = norm(o);
        if (open.length !== 3 || !(ok(t) || (Array.isArray(t) && t.length && t.every(ok)))) continue;
        roles["calm-" + "nesw".split("").find((d) => !open.includes(d.toUpperCase()))] = t;
      }
      const layout = { id: p.id, name: `${spec.name ? spec.name.replace(/\s*\(.*\)$/, "") + ": " : ""}${p.name || p.id}`, roles, fallback: [roles.lone, roles.fill, 1].find(Number.isInteger), spec: true };
      const errs = check(layout);
      if (errs.length || !Object.keys(roles).length) { errors.push(`pack ${p.id}: ${errs.join("; ") || "no usable tiles"}`); continue; }
      out.push(layout);
    }
    if (!out.length && !errors.length) errors.push("no packs");
    return { layouts: out, errors };
  }

  /**
   * Version 2 (docs/tile-layout.md): one layout per set. Its `pieces` are kept as they are (canonical
   * mask -> tile or variants); its `roles` are read from them (the plainest mask of each role), for
   * the fallbacks and the role preview. Returns { layouts, errors }.
   */
  function fromSpecV2(spec) {
    const errors = [], out = [], seen = new Map();
    const ok = (t) => Number.isInteger(t) && t >= 1 && t <= 161;
    const base = spec.name ? String(spec.name).replace(/\s*\(.*\)$/, "") + ": " : "";
    (Array.isArray(spec.sets) ? spec.sets : []).forEach((set, si) => {
      const id = set && typeof set.id === "string" && set.id ? set.id : `set-${si + 1}`;
      if (!set || !set.pieces || typeof set.pieces !== "object") { errors.push(`set ${id}: no pieces`); return; }
      const pieces = {}, bad = [];
      for (const [key, v] of Object.entries(set.pieces)) {
        const m = Number(key), tiles = Array.isArray(v) ? v : [v];
        if (!/^\d+$/.test(key) || m > 255 || canon(m) !== m) { bad.push(`${key} is not a canonical mask`); continue; }
        if (!tiles.length || !tiles.every(ok)) { bad.push(`mask ${key}: not wall tiles (1-161)`); continue; }
        const clash = tiles.find((t) => seen.has(t) && seen.get(t) !== si);
        if (clash !== undefined) { bad.push(`tile ${clash} is also in another set`); continue; }
        tiles.forEach((t) => seen.set(t, si));
        pieces[m] = Array.isArray(v) ? [...v] : v;
      }
      if (bad.length) { errors.push(`set ${id}: ${bad.join("; ")}`); return; }
      const masks = Object.keys(pieces).map(Number).sort((a, b) => a - b);
      if (!masks.length) { errors.push(`set ${id}: no pieces`); return; }
      const roles = {};
      for (const m of masks) { const r = roleOf(m); if (!(r in roles)) roles[r] = pieces[m]; }
      const plain = (v) => (Array.isArray(v) ? v[0] : v);
      // motifs (website#217): kept when well formed, with tiles of their own; a bad one is left out
      // (the set still auto tiles) and said
      const motifs = [];
      if (Array.isArray(set.motifs)) set.motifs.forEach((mo, k) => {
        const size = mo && Array.isArray(mo.size) ? mo.size : [];
        const [w, h] = size, tiles = mo && Array.isArray(mo.tiles) ? mo.tiles : [];
        const fits = size.length === 2 && [w, h].every((v) => Number.isInteger(v) && v >= 1 && v <= 8) && w * h >= 2 && tiles.length === w * h;
        const own = fits && tiles.every((t) => ok(t) && !(seen.has(t)) && tiles.indexOf(t) === tiles.lastIndexOf(t));
        if (!own) { errors.push(`set ${id}: motif ${k + 1} left out (its size or tiles don't fit)`); return; }
        tiles.forEach((t) => seen.set(t, si));
        motifs.push({ w, h, tiles: [...tiles] });
      });
      out.push({ id, name: `${base}${set.name || id}`, roles, pieces, spec: true, version: 2,
        fallback: [plain(pieces[0]), plain(pieces[255]), plain(pieces[masks[0]])].find(Number.isInteger), ...(motifs.length ? { motifs } : {}) });
    });
    if (!out.length && !errors.length) errors.push("no sets");
    return { layouts: out, errors };
  }

  const layouts = new Map();
  function register(layout) {
    const errs = check(layout);
    if (errs.length) throw new Error(`tile layout ${layout && layout.id}: ${errs.join("; ")}`);
    layouts.set(layout.id, layout);
    owners = null; motifOwners = null;
    return layout;
  }
  /** Forget every registered layout (the editor's tileset changed: its tile numbers mean other pieces). */
  function clear() { layouts.clear(); owners = null; motifOwners = null; }

  /**
   * A tileset canvas (304x160, the 19x10 grid of 16px tiles) that draws each of a layout's tiles as
   * its role: lines along the open edges, block parts as filled panels. Lets you see the auto-tiling
   * without real art. Browser only.
   */
  function previewTileset(layout) {
    const c = document.createElement("canvas");
    c.width = 304; c.height = 160;
    const ctx = c.getContext("2d");
    const drawn = new Set();
    for (const role of Object.keys(ROLES)) {
      const t = layout.roles[role];
      for (const v of Array.isArray(t) ? t : t ? [t] : []) {
        if (drawn.has(v)) continue;
        drawn.add(v);
        const i = v - 1, x = (i % 19) * 16, y = Math.floor(i / 19) * 16;
        drawRole(ctx, role, x, y);
      }
    }
    return c;
  }
  function drawRole(ctx, role, x, y) {
    const shape = role === "fill" || /^(block|edge|calm|calmin|inner)-/.test(role);
    if (shape) {
      // a panel: solid where the block is, a bright rim on the open sides
      ctx.fillStyle = "#1f4d63"; ctx.fillRect(x, y, 16, 16);
      ctx.fillStyle = "#67e8f9";
      const open = "nesw".split("").filter((d) => !roleSides(role).includes(d));
      for (const d of open) {
        if (d === "n") ctx.fillRect(x, y, 16, 2);
        if (d === "s") ctx.fillRect(x, y + 14, 16, 2);
        if (d === "w") ctx.fillRect(x, y, 2, 16);
        if (d === "e") ctx.fillRect(x + 14, y, 2, 16);
      }
      if (role.startsWith("inner-")) {
        const d = role.slice(6);
        ctx.fillRect(x + (d.includes("e") ? 13 : 0), y + (d.includes("s") ? 13 : 0), 3, 3);
      }
      return;
    }
    // a line: a bar from the centre to each connected side, with a round cap on ends
    ctx.fillStyle = "#0b2230"; ctx.fillRect(x, y, 16, 16);
    ctx.fillStyle = "#22d3ee";
    const sides = roleSides(role);
    ctx.fillRect(x + 5, y + 5, 6, 6);
    if (sides.includes("n")) ctx.fillRect(x + 5, y, 6, 6);
    if (sides.includes("s")) ctx.fillRect(x + 5, y + 10, 6, 6);
    if (sides.includes("w")) ctx.fillRect(x, y + 5, 6, 6);
    if (sides.includes("e")) ctx.fillRect(x + 10, y + 5, 6, 6);
    if (sides.length <= 1) { ctx.fillStyle = "#facc15"; ctx.fillRect(x + 6, y + 6, 4, 4); }
  }

  return {
    B, ROLES, STAND_IN, layouts, register, clear, check, fromSpec, roleOf, roleSides, fallbacks, resolve,
    canon, maskAt, roleAt, pieceAt, tidy, tidyCells, retile, owner, isPlainWall, previewTileset, setFill,
  };
})();
