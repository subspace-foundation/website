/* Placing map-bound settings on an arena's map: shared by My zones' Features tab (the zone-wide
   form, static/zone-features.js) and an arena owner's feature form (static/zone-owner-features.js).

   A map-bound setting (spec zone-link, "Settings") names part of an arena's map: a region of the
   map's own, a list of them, a tile, a path of tiles, or stops on a path. An owner's `region` may
   also be a rectangle of tiles, `rect:tx1,ty1,tx2,ty2` (zone-link, "Owner feature settings"), so
   an owner can mark a base on any map, and since zone-link 0.13.0 so may each name in a stage of
   an owner's `staged_regions` (spawns that move on as a game goes). Clicks pick tiles and regions;
   a drag draws a rectangle.

   The map comes from the zone's get_map (a .lvl as base64, eLVL regions included), read with
   lvl-view.js and map/elvl.js. Every value can also be typed; the zone checks them all again. */

import { decodeLvl, drawLvl, tileKind, MAP_TILES } from "./lvl-view.js";
import { Elvl } from "./map/elvl.js";

/** Types whose values name parts of an arena's map. */
export const MAP_BOUND = new Set(["region", "regions", "staged_regions", "point", "path", "stops"]);

/* ------------------------------------------------------------ pure parts */

/** What a map-bound field asks of a click on the map, in words. `rect`: a region may also be a
    rectangle (an owner's). */
export function mapHint(s, { rect = false } = {}) {
  if (s && s.type === "region" && rect) return "Click a region on the map to pick it, or drag a rectangle to mark the tiles yourself.";
  if (s && s.type === "staged_regions" && rect) return "Click regions, or drag rectangles, to add them to the stage picked under the box; Next stage starts another.";
  return {
    point: "Click the map to set this tile.",
    path: "Click the map to add points, in order. Each snaps to the middle of its tile.",
    stops: "Click a point of the path to make it a stop, or click it again to undo.",
    region: "Click a region on the map to pick it.",
    regions: "Click regions on the map to add or remove them.",
    staged_regions: "Click regions to add them to the last stage.",
  }[s && s.type] || "";
}

/** A click on tile (x, y) applied to a map-bound field's text: the new text. `regionAt(x, y)` names
    the region there (or ""); `values` holds the form's values, for a stops setting's path. */
export function clickText(s, text, x, y, { regionAt = () => "", values = {}, stage = -1 } = {}) {
  const t = String(text || "").trim();
  const split = (str, sep) => (str ? str.split(sep).map((p) => p.trim()).filter(Boolean) : []);
  switch (s.type) {
    case "point": return `${x}, ${y}`;
    case "path": return t ? `${t}; ${x}, ${y}` : `${x}, ${y}`;
    case "stops": {
      const path = values[s.path];
      if (!Array.isArray(path) || !path.length) return t;
      let best = -1, bestD = 13 * 13;
      path.forEach(([px, py], i) => {
        const d = (px - x) ** 2 + (py - y) ** 2;
        if (d < bestD) { best = i; bestD = d; }
      });
      if (best < 0) return t;
      const set = new Set(split(t, ",").map(Number).filter(Number.isInteger));
      if (set.has(best)) set.delete(best); else set.add(best);
      return Array.from(set).sort((a, b) => a - b).join(", ");
    }
    case "region": return regionAt(x, y) || t;
    case "regions": {
      const name = regionAt(x, y);
      if (!name) return t;
      const list = split(t, ",");
      return (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]).join(", ");
    }
    case "staged_regions": {
      const name = regionAt(x, y);
      if (!name) return t;
      const stages = stagedNames(t).map((st) => st.filter(Boolean));
      if (!stages.length) stages.push([]);
      const at = stage >= 0 && stage < stages.length ? stage : stages.length - 1;
      const list = stages[at];
      stages[at] = list.includes(name) ? list.filter((n) => n !== name) : [...list, name];
      return stagedText(stages);
    }
    default: return t;
  }
}

const RECT = /^rect:(0|[1-9]\d{0,3}),(0|[1-9]\d{0,3}),(0|[1-9]\d{0,3}),(0|[1-9]\d{0,3})$/;

/** Whether a region's text is meant as a rectangle (it starts with `rect:`). */
export const isRectText = (text) => /^\s*rect:/i.test(String(text ?? ""));

/** A rectangle's text as the spec writes it, read: [tx1, ty1, tx2, ty2], or null when it is not one
    (no spaces, no leading zeros, each 0 to 1023, tx1 ≤ tx2 and ty1 ≤ ty2). */
export function parseRect(text) {
  const m = RECT.exec(String(text ?? ""));
  if (!m) return null;
  const [x1, y1, x2, y2] = m.slice(1).map(Number);
  if ([x1, y1, x2, y2].some((v) => v >= MAP_TILES) || x1 > x2 || y1 > y2) return null;
  return [x1, y1, x2, y2];
}

/** The text of the rectangle with corners (ax, ay) and (bx, by), in either order, both included. */
export function rectText(ax, ay, bx, by) {
  const c = (v) => Math.min(MAP_TILES - 1, Math.max(0, Math.round(v)));
  const [x1, x2] = [c(ax), c(bx)].sort((a, b) => a - b);
  const [y1, y2] = [c(ay), c(by)].sort((a, b) => a - b);
  return `rect:${x1},${y1},${x2},${y2}`;
}

/** A `staged_regions` text's stages, each a list of its names, trimmed, split as the zone splits
    an owner's (zone-link 0.13.0, "Owner feature settings"): at `;`, then at `,`, except that a name
    beginning `rect:` runs to the third `,` after it, so a rectangle stays one name. [] when empty. */
export function stagedNames(text) {
  const t = String(text ?? "");
  if (!t.trim()) return [];
  return t.split(";").map((stage) => {
    const pieces = stage.split(",");
    const out = [];
    for (let i = 0; i < pieces.length; i++) {
      const first = pieces[i].trimStart();
      if (first.startsWith("rect:") && i + 3 < pieces.length) {
        out.push([first, pieces[i + 1], pieces[i + 2], pieces[i + 3].trimEnd()].join(","));
        i += 3;
      } else {
        out.push(pieces[i].trim());
      }
    }
    return out;
  });
}

/** Stages of names back to a `staged_regions` text. */
export const stagedText = (stages) => stages.map((st) => st.join(", ")).join("; ");

/** A dragged rectangle added to stage `stage` (from 0; the last when not given or not there) of a
    `staged_regions` text. */
export function stagedAddRect(text, rect, stage = -1) {
  const stages = stagedNames(text).map((st) => st.filter(Boolean));
  if (!stages.length) stages.push([]);
  const list = stages[stage >= 0 && stage < stages.length ? stage : stages.length - 1];
  if (!list.includes(rect)) list.push(rect);
  return stagedText(stages);
}

/** Stops as an owner sees and types them: route points numbered from 1, where the zone stores
    them from 0. `stopsShown("0, 3")` is "1, 4" and `stopsStored("1, 4")` is "0, 3". Text that is
    not a list of such numbers is left as it is, so the check can say what is wrong with it. */
export function stopsShown(text) {
  return shiftStops(text, 1, 0);
}
export function stopsStored(text) {
  return shiftStops(text, -1, 1);
}
function shiftStops(text, by, least) {
  const t = String(text ?? "").trim();
  if (!t) return t;
  const parts = t.split(",").map((x) => x.trim());
  if (parts.some((x) => !/^\d+$/.test(x) || Number(x) < least)) return t;
  return parts.map((x) => Number(x) + by).join(", ");
}

/** What is wrong with an owner's stops text, numbered from 1 (stopsShown), or "": as parseSetting
    checks it, said in the owner's numbering. `path` is the path's value, if read. */
export function stopsProblem(s, text, path) {
  const t = String(text ?? "").trim();
  if (!t) return "";
  const parts = t.split(",").map((x) => x.trim());
  if (parts.some((x) => !/^\d+$/.test(x) || Number(x) < 1)) return "Point numbers from 1, separated by commas, like 1, 4.";
  const v = parts.map(Number);
  if (v.some((n, i) => i > 0 && n <= v[i - 1])) return "In increasing order, each once.";
  const lo = Number.isInteger(s && s.min) ? s.min : 0, hi = Number.isInteger(s && s.max) ? s.max : 16;
  const many = (n) => `${n} ${n === 1 ? "stop" : "stops"}`;
  if (v.length < lo) return `At least ${many(lo)}.`;
  if (v.length > hi) return `At most ${many(hi)}.`;
  if (!Array.isArray(path)) return "Set its path first.";
  if (v.some((n) => n > path.length)) return `The path has points 1 to ${path.length}.`;
  return "";
}

/** Whether a stops setting's mode ends the round at the last point of its path, listed or not, as
    its own help says (Escort's: "The last route point is always one: it ends the round"). The zone
    link has no flag for it, so the site says it only where the mode does. */
export function endsAtLastPoint(s) {
  return Boolean(s && s.type === "stops" && typeof s.help === "string" &&
    /\blast (?:route |path )?point\b[^.]*\b(?:always|ends?)\b/i.test(s.help));
}

/** The number of the point where the round ends, from 1, for a stops setting whose mode ends it
    at the path's last point (endsAtLastPoint) and whose path is in `values`; else 0. */
export function lastPointOf(s, values) {
  const path = endsAtLastPoint(s) && values ? values[s.path] : null;
  return Array.isArray(path) ? path.length : 0;
}

/** Stops in words, numbered from 1: "points 2, 3 of the path". `v` the stored list (from 0).
    `last` (from lastPointOf), when not 0 and not listed, is named after them as where the round
    ends. */
export function stopsWords(v, { last = 0 } = {}) {
  const list = Array.isArray(v) ? v : [];
  const end = `point ${last}, where the round ends`;
  if (!list.length) return last ? `only ${end}` : "none";
  const words = `${list.length === 1 ? "point" : "points"} ${list.map((i) => i + 1).join(", ")} of the path`;
  return last && !list.includes(last - 1) ? `${words}, and ${end}` : words;
}

/** A `staged_regions` text with a new, empty last stage for the next clicks; unchanged when the
    last stage is empty already. */
export function stagedNextStage(text) {
  const stages = stagedNames(text);
  if (!stages.length || !stages[stages.length - 1].filter(Boolean).length) return String(text ?? "").trim();
  return `${stagedText(stages.map((st) => st.filter(Boolean)))};`;
}

/** An owner's `staged_regions` text read: { value } with each stage a list of region names and
    rectangles ([tx1, ty1, tx2, ty2]), or { error }. Stage counts as setting `s` allows (`min`,
    `max`, default 1 and 16), 1 to 8 names a stage, none twice in one; names checked against
    `regions` (a Set) when given. */
export function parseStaged(s, text, { regions = null } = {}) {
  const stages = stagedNames(text);
  const lo = Number.isInteger(s && s.min) ? s.min : 1, hi = Number.isInteger(s && s.max) ? s.max : 16;
  if (stages.length < lo) return { error: lo === 1 ? "At least one stage." : `At least ${lo} stages.` };
  if (stages.length > hi) return { error: `At most ${hi} ${hi === 1 ? "stage" : "stages"}.` };
  const out = [];
  for (let i = 0; i < stages.length; i++) {
    const at = `Stage ${i + 1}: `;
    const names = stages[i];
    if (!names.length || names.some((n) => !n)) return { error: `${at}a name is missing (names are separated by commas, stages by semicolons).` };
    if (names.length > 8) return { error: `${at}at most 8 names.` };
    if (new Set(names).size !== names.length) return { error: `${at}a name is there twice.` };
    const stage = [];
    for (const n of names) {
      if (n.startsWith("rect:")) {
        const r = parseRect(n);
        if (!r) return { error: `${at}a rectangle is rect: and four tile numbers, like rect:10,20,30,40 (each 0 to 1023, the first corner top left).` };
        stage.push(r);
      } else {
        if (regions && !regions.has(n)) return { error: `${at}the map has no region “${n}”.` };
        stage.push(n);
      }
    }
    out.push(stage);
  }
  return { value: out };
}

/** Read stages in words: "stage 1: the region A and a rectangle, tiles …; stage 2: …". With
    `step`, the checkpoints between stages (stageWhen), each says when it opens: "stage 2, from
    checkpoint 2: …". */
export function stagedWords(stages, step = 0) {
  if (!Array.isArray(stages) || !stages.length) return "";
  const one = (n) => (Array.isArray(n) ? `a rectangle, ${rectWords(n)}` : `the region ${n}`);
  const and = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
  return stages.map((st, i) => `${stageWhen(i, step).replace(/^S/, "s")}: ${and(st.map(one))}`).join("; ");
}

/** A rectangle in words: its corners and size. */
export function rectWords([x1, y1, x2, y2]) {
  return `tiles ${x1}, ${y1} to ${x2}, ${y2} (${x2 - x1 + 1} × ${y2 - y1 + 1})`;
}

/** The tile under a pointer event on a canvas showing the whole map, clamped to the map. */
export function tileOf(canvas, ev) {
  if (!canvas || !canvas.getBoundingClientRect || !ev) return null;
  const r = canvas.getBoundingClientRect();
  if (!r || !r.width || !r.height) return null;
  const at = (v, lo, size) => Math.min(MAP_TILES - 1, Math.max(0, Math.floor(((v - lo) / size) * MAP_TILES)));
  return [at(ev.clientX, r.left, r.width), at(ev.clientY, r.top, r.height)];
}

/** A path's length in tiles, centre to centre. */
export function pathLength(path) {
  let n = 0;
  for (let i = 1; i < (Array.isArray(path) ? path.length : 0); i++) {
    n += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  }
  return n;
}

/** The tiles a straight line from tile a to tile b passes through, ends included. */
export function lineTiles([ax, ay], [bx, by]) {
  const out = [];
  let x = ax, y = ay;
  const dx = Math.abs(bx - ax), dy = -Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push([x, y]);
    if (x === bx && y === by) return out;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

/** The wall tiles of a map's packed tile entries, as a Set of y * 1024 + x. */
export function wallSet(tiles) {
  const out = new Set();
  for (const v of tiles || []) if (tileKind(v >>> 24) === "wall") out.add(((v >>> 12) & 0xfff) * MAP_TILES + (v & 0xfff));
  return out;
}

/** The wall tiles under a path's straight legs, each once, in order along the path. */
export function pathWalls(path, walls) {
  const hit = [], seen = new Set();
  if (!Array.isArray(path) || !walls || !walls.size) return hit;
  for (let i = 0; i < path.length; i++) {
    const leg = i ? lineTiles(path[i - 1], path[i]) : [path[0]];
    for (const [x, y] of leg) {
      const t = y * MAP_TILES + x;
      if (walls.has(t) && !seen.has(t)) { seen.add(t); hit.push([x, y]); }
    }
  }
  return hit;
}

/** The wall tiles within `margin` tiles (across or diagonally) of a path's straight legs but not
    under them, each once, in order along the path: where ships escorting along it brush a wall. */
export function pathNearWalls(path, walls, margin = PATH_MARGIN) {
  const hit = [], seen = new Set();
  if (!Array.isArray(path) || !path.length || !walls || !walls.size || margin < 1) return hit;
  const under = new Set();
  const legs = [];
  for (let i = 0; i < path.length; i++) {
    const leg = i ? lineTiles(path[i - 1], path[i]) : [path[0]];
    for (const [x, y] of leg) { under.add(y * MAP_TILES + x); legs.push([x, y]); }
  }
  for (const [x, y] of legs) {
    for (let dy = -margin; dy <= margin; dy++) {
      for (let dx = -margin; dx <= margin; dx++) {
        const tx = x + dx, ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= MAP_TILES || ty >= MAP_TILES) continue;
        const t = ty * MAP_TILES + tx;
        if (walls.has(t) && !under.has(t) && !seen.has(t)) { seen.add(t); hit.push([tx, ty]); }
      }
    }
  }
  return hit;
}

/** How near a wall a path may run, in tiles, before the site says so: a ship is about two tiles
    across, so a leg a tile from a wall has its escorts scraping it. */
export const PATH_MARGIN = 1;

/** Pixels in a tile: a mode's speeds are in pixels a second. */
export const TILE_PX = 16;

/** The seconds a path takes to push from end to end: { one, full, most } for one attacker and for
    `most` of them, each adding `bonus` of the speed beyond the first (Escort's Speed, PusherBonus
    and MaxPushers). Null when the pace is not known or the path has no length. */
export function pushSecs(path, pace) {
  const len = pathLength(path) * TILE_PX;
  const speed = pace && Number(pace.speed);
  if (!len || !(speed > 0)) return null;
  const most = pace && Number.isInteger(pace.most) && pace.most > 1 ? pace.most : 1;
  const bonus = pace && Number(pace.bonus) > 0 ? Number(pace.bonus) : 0;
  return { one: len / speed, full: len / (speed * (1 + bonus * (most - 1))), most };
}

/** Seconds in words, rounded: "45 s", "2 min 10 s", "3 min". */
export function secsWords(secs) {
  const s = Math.max(1, Math.round(secs));
  const m = Math.floor(s / 60), r = s % 60;
  if (!m) return `${s} s`;
  return r ? `${m} min ${r} s` : `${m} min`;
}

/** A path's push time in words: "About 1 min 20 s to push with one attacker, 53 s with 3." */
export function pushWords(path, pace) {
  const t = pushSecs(path, pace);
  if (!t) return "";
  const one = `About ${secsWords(t.one)} to push with one attacker`;
  return t.most > 1 && Math.round(t.full) !== Math.round(t.one) ? `${one}, ${secsWords(t.full)} with ${t.most}.` : `${one}.`;
}

/** A path in words: its points and length, how long it takes to push when `pace` is known
    (pushWords), and, when the map is known, the walls under it and those it runs close to. */
export function pathWords(path, walls = null, { pace = null } = {}) {
  if (!Array.isArray(path) || !path.length) return "";
  const n = path.length;
  const len = Math.round(pathLength(path));
  let s = `${n} ${n === 1 ? "point" : "points"}, ${len} ${len === 1 ? "tile" : "tiles"} long.`;
  const push = pushWords(path, pace);
  if (push) s += ` ${push}`;
  if (walls) {
    const w = pathWalls(path, walls);
    if (w.length) s += ` It crosses ${w.length} wall ${w.length === 1 ? "tile" : "tiles"}, first at ${w[0][0]}, ${w[0][1]}: ships can't fly through.`;
    // a path through a wall is told that first; the wall's own sides beside it are not news
    const near = w.length ? [] : pathNearWalls(path, walls);
    if (near.length) s += ` ${nearWords(near)}`;
  }
  return s;
}

/** Walls beside a path (pathNearWalls) in words, a sentence starting with `subject`. */
export function nearWords(near, subject = "It") {
  return `${subject} runs within a tile of ${near.length === 1 ? "a wall" : `${near.length} wall tiles`}, first at ${near[0][0]}, ${near[0][1]}: ships escorting it will scrape ${near.length === 1 ? "it" : "them"}.`;
}

/** How many tiles of a region of map `m` (by name, any case) or of a rectangle ([tx1, ty1, tx2,
    ty2]) are open, not wall, counting up to `enough`: 0 means ships can't be put there. Null for
    a name the map has no region of. */
export function openTiles(m, area, enough = 1) {
  const walls = m && m.walls ? m.walls : new Set();
  let n = 0;
  if (Array.isArray(area)) {
    const [x1, y1, x2, y2] = area;
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) if (!walls.has(y * MAP_TILES + x) && ++n >= enough) return n;
    }
    return n;
  }
  const want = String(area ?? "").trim().toLowerCase();
  const r = m && Array.isArray(m.regions) ? m.regions.find((x) => String(x.name).toLowerCase() === want) : null;
  if (!r) return null;
  for (const t of r.tiles || []) if (!walls.has(t) && ++n >= enough) return n;
  return n;
}

/** The checkpoint at which stage `i` (from 0) of a staged setting opens, when each stage opens
    `step` checkpoints after the one before (stage 0 at the start): `i * step`. */
export const stageOpensAt = (i, step) => i * step;

/** When stage `i` (from 0) opens, in words: "from the start", "from checkpoint 2"; just the
    stage's number when `step` is not known. */
export function stageWhen(i, step) {
  if (!(Number.isInteger(step) && step > 0)) return `Stage ${i + 1}`;
  const at = stageOpensAt(i, step);
  return `Stage ${i + 1}, ${at ? `from checkpoint ${at}` : "from the start"}`;
}

/** A `staged_regions` text with stage `i` (from 0) ready for clicks: the stages before it that
    are missing are copied from the last one there is (spawns stay where they were until then),
    and stage `i` is added empty when it is new. Unchanged when stage `i` is there already. */
export function stagedAt(text, i) {
  const stages = stagedNames(text).map((st) => st.filter(Boolean));
  if (i < stages.length) return String(text ?? "").trim();
  if (!stages.length) return "";
  while (stages.length < i) stages.push([...stages[stages.length - 1]]);
  return `${stagedText(stages)};`;
}

/** The name of the map region at tile (x, y), or "". */
export function regionAt(m, x, y) {
  const t = y * MAP_TILES + x;
  const hit = m && Array.isArray(m.regions) ? m.regions.find((r) => r.tiles && r.tiles.has(t)) : null;
  return hit ? hit.name : "";
}

/** Base64 to bytes, or null. */
export function fromB64(b64) {
  if (typeof b64 !== "string") return null;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** A map from a .lvl's bytes: { tiles, regions, walls }, or null when they are not a map. */
export function mapOf(raw) {
  const lvl = raw && decodeLvl(raw);
  if (!lvl) return null;
  let regions = [];
  try { regions = Elvl.regions(raw); } catch { regions = []; }
  return { tiles: lvl.tiles, regions, walls: wallSet(lvl.tiles) };
}

/** Reads arena `arena`'s map with get_map: { map, r } where map is null when it could not be read
    and r is the op's answer (for its refusal). `ask(op, args)` asks the zone. */
export async function readMap(ask, arena) {
  const r = await ask("get_map", { arena });
  if (!r) return { map: null, r: null };
  const raw = r.ok && r.data && r.data.ok && r.data.ok.map ? fromB64(r.data.ok.map.data) : null;
  return { map: mapOf(raw), r };
}

/* ------------------------------------------------------------ drawing */

function dot(g, x, y, colour, size) {
  g.fillStyle = colour;
  g.fillRect(x - size / 2 + 0.5, y - size / 2 + 0.5, size, size);
}

/** Draws map `m` and the settings on it. `fields` are the settings shown, `values` their read
    values; `active` the key of the field being placed; `drag` a rectangle being dragged
    ([x1, y1, x2, y2]) or null. False when the canvas cannot draw. */
export function drawPlacement(canvas, m, fields, values, { active = "", drag = null } = {}) {
  if (!m || !drawLvl(canvas, m.tiles)) return false;
  const g = canvas.getContext && canvas.getContext("2d");
  if (!g) return false;
  const chosen = new Set();
  const rects = [];
  for (const s of fields) {
    const v = values[s.key];
    if (s.type === "region" && Array.isArray(v)) rects.push({ r: v, hot: active === s.key, label: s.label || s.key });
    else if (s.type === "region" && v) chosen.add(v);
    if (s.type === "regions" && Array.isArray(v)) v.forEach((n) => chosen.add(n));
    if (s.type === "staged_regions" && Array.isArray(v)) {
      for (const n of v.flat()) {
        if (Array.isArray(n)) rects.push({ r: n, hot: active === s.key, label: s.label || s.key });
        else chosen.add(n);
      }
    }
  }
  for (const r of m.regions || []) {
    g.fillStyle = chosen.has(r.name) ? "rgba(80, 220, 230, .55)" : "rgba(80, 220, 230, .14)";
    for (const t of r.tiles) g.fillRect(t % MAP_TILES, Math.floor(t / MAP_TILES), 1, 1);
  }
  const box = ([x1, y1, x2, y2], fill, stroke) => {
    g.fillStyle = fill;
    g.fillRect(x1, y1, x2 - x1 + 1, y2 - y1 + 1);
    g.strokeStyle = stroke;
    g.lineWidth = 2;
    if (g.strokeRect) g.strokeRect(x1, y1, x2 - x1 + 1, y2 - y1 + 1);
  };
  for (const { r, hot } of rects) box(r, "rgba(80, 220, 230, .45)", hot ? "#ffd24a" : "#f0f3f8");
  if (drag) box(drag, "rgba(255, 210, 74, .30)", "#ffd24a");
  for (const s of fields) {
    const v = values[s.key];
    const hot = active === s.key;
    if (s.type === "point" && Array.isArray(v)) dot(g, v[0], v[1], hot ? "#ffd24a" : "#f0f3f8", 7);
    if (s.type === "path" && Array.isArray(v)) {
      g.strokeStyle = hot ? "#ffd24a" : "#f0f3f8";
      g.lineWidth = 3;
      g.beginPath();
      v.forEach(([x, y], i) => (i ? g.lineTo(x + 0.5, y + 0.5) : g.moveTo(x + 0.5, y + 0.5)));
      g.stroke();
      v.forEach(([x, y]) => dot(g, x, y, g.strokeStyle, 6));
      for (const [x, y] of pathNearWalls(v, m.walls)) dot(g, x, y, "#ff8a3d", 4);
      for (const [x, y] of pathWalls(v, m.walls)) dot(g, x, y, "#ff4d4d", 5);
    }
    if (s.type === "stops" && Array.isArray(v) && Array.isArray(values[s.path])) {
      for (const i of v) { const p = values[s.path][i]; if (p) dot(g, p[0], p[1], "#ff8a3d", 12); }
    }
  }
  return true;
}

/* ------------------------------------------------------------ pointer */

/** Listens on `canvas` for placing: a click on a tile calls `onTile(x, y)`; a press and release on
    different tiles, when `canDrag()` says the field takes a rectangle, calls `onRect(text)` with
    the rectangle's text instead. While dragging, `onDrag([x1, y1, x2, y2] | null)` is called so the
    form can draw it. */
export function listenForPlacing(canvas, { onTile, onRect = () => {}, onDrag = () => {}, canDrag = () => false }) {
  // A press is a drag only once the pointer has moved DRAG_PX screen pixels: a map shown at about
  // two tiles a pixel puts the pointerdown (fractional coordinates) and the click (whole ones) of
  // a plain click on different tiles, and a hand shakes by a pixel or two.
  const DRAG_PX = 3;
  let start = null, from = null;
  const moved = (ev) => Boolean(from) && Math.hypot(ev.clientX - from[0], ev.clientY - from[1]) >= DRAG_PX;
  const box = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  canvas.addEventListener("pointerdown", (ev) => {
    start = canDrag() ? tileOf(canvas, ev) : null;
    from = start ? [ev.clientX, ev.clientY] : null;
    if (start && canvas.setPointerCapture && ev.pointerId !== undefined) canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!start || !moved(ev)) return;
    const at = tileOf(canvas, ev);
    if (at) onDrag(box(start, at));
  });
  canvas.addEventListener("click", (ev) => {
    const at = tileOf(canvas, ev);
    const first = start, drag = moved(ev);
    start = null;
    from = null;
    if (!at) return;
    if (first && drag && (first[0] !== at[0] || first[1] !== at[1])) {
      onDrag(null);
      onRect(rectText(first[0], first[1], at[0], at[1]));
      return;
    }
    onDrag(null);
    onTile(at[0], at[1]);
  });
}
