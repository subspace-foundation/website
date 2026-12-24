/* The arena builder's Place it (website#476): a game mode's missing spot placed right on the
   builder's map, in Map and modes.

   Place it on a checklist line (arena-builder/modes.js showChecklist) picks the label tool that
   spot needs (a team spawn, a base, a flag spot, the Escort route, an Escort spawn), zooms the map
   in place to where the spot belongs, fades the labels the mode does not use, and says to click
   the map, with Done to stop. A route takes its points in order. What is placed is a label of the
   map's own (map/labels.js, the one place a spot lives), so the checklists read it at once. It is a
   draft until Put on sends the labelled map to the arena (set_arena_map, as the map editor's Put on
   does with map/library.js putOnArena); Discard drops it.

   Where a spot belongs: the mirror of its twin when the map has the other team's (a mirrored mode
   gives both teams the same spot, as the random map does, mapgen/index.js mirrorPlan), or else
   where the random map's generator puts that spot (mapgen/modes.js and duel.js), on the part of
   the map that has tiles.

   The pure part (no DOM) runs in node tests (tests/zones/arena-builder-place.test.mjs). builderMap
   draws; text from a zone or a map is only set as textContent. */

import { TEAMS, kindOf, drawLabels, prefixWith, shapeOf, colorOf, spawnSettings } from "../map/labels.js";
import { Lvl } from "../map/lvl.js";
import { drawLvl, MAP_TILES } from "../lvl-view.js";

const N = MAP_TILES;
const lower = (s) => String(s || "").toLowerCase();
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* ------------------------------------------------------------ which tool */

/** The label tool a missing checklist line of mode `mode` needs (a feature id; `row` a
    modeChecklist line, { key, label, type }), as #472's mapping reads the labels back
    (mode-wizard.js labelTexts): { mode, key, what, kind, shape, team?, many? }, or null for a spot
    the map's labels do not hold (the mode's settings place it). `shape`: "point" (a spawn, with a
    radius), "tile" (a flag spot), "rect" (a base: a click or a drag), "path" (the Escort route, its
    points in order), "stops" (the route's checkpoints) or "stage" (an Escort spawn, one a stage).
    `many`: the spot takes more than one click, so placing goes on until Done. */
export function placeTool(mode, row) {
  if (!row || typeof row !== "object") return null;
  const key = lower(row.key), type = row.type, what = String(row.label || row.key || "");
  const team = key.endsWith("b") ? 1 : 0;
  const tool = (t) => ({ mode, key: row.key, what, ...t });
  if (mode === "foundation.escort") {
    if (type === "path" && key === "route") return tool({ kind: "route", shape: "path", many: true });
    if (type === "stops") return tool({ kind: "route", shape: "stops", many: true });
    if (type === "staged_regions" && /^(attacker|defender)spawns$/.test(key)) {
      return tool({ kind: "stage", shape: "stage", team: key === "attackerspawns" ? 0 : 1, many: true });
    }
  }
  if (mode === "foundation.duel" && /^spawn[ab]$/.test(key)) return tool({ kind: "spawn", shape: "point", team });
  if (mode === "foundation.hold-base") {
    if (key === "base") return tool({ kind: "base", shape: "rect" });
    if (key === "bases" && type === "regions") return tool({ kind: "base", shape: "rect", many: true });
  }
  if (mode === "foundation.ctf" && /^base[ab]$/.test(key)) return tool({ kind: "base", shape: "rect", team });
  if (mode === "foundation.ctf" && /^flag[ab]$/.test(key)) return tool({ kind: "flagspot", shape: "tile", team });
  return null;
}

/** The label kinds mode `mode` reads its spots from: the rest fade while one of its spots is placed. */
const MODE_KINDS = {
  "foundation.escort": ["route", "stage"],
  "foundation.duel": ["spawn"],
  "foundation.hold-base": ["base"],
  "foundation.ctf": ["base", "flagspot"],
};
export const modeKinds = (mode) => new Set(MODE_KINDS[mode] || []);

/** The tool in words, as the map editor's label tools name it: "Team spawn, Blue". */
export function toolWords(tool) {
  if (!tool) return "";
  const k = kindOf(tool.kind);
  const name = tool.shape === "stops" ? "Escort checkpoint" : tool.shape === "path" ? "Escort route" : k ? k.name : tool.kind;
  return tool.team == null ? name : `${name}, ${TEAMS[tool.team]}`;
}

/** What to do on the map, in words, for the note above it. */
export function placeHint(tool) {
  if (!tool) return "";
  switch (tool.shape) {
    case "path": return "Click the map to add the route's points in order, from where the beacon starts to where it ends. Done when it reaches the end.";
    case "stops": return "Click a point of the route to make it a checkpoint, or click it again to undo. Done when they are all marked.";
    case "stage": return "Click the map where the team starts: stage 0 first, then one for each checkpoint. Done when each stage has one.";
    case "rect": return tool.many ? "Click the map for a base, or drag a rectangle to mark its tiles. Each one adds a base; Done when they are all there." : "Click the map for the base, or drag a rectangle to mark its tiles.";
    case "tile": return "Click the tile the flag stands on.";
    default: return "Click the map where the team's ships appear.";
  }
}

/* ------------------------------------------------------------ where it goes */

/** The part of the map that has tiles: { x0, y0, x1, y1 } in tiles, inclusive (the whole map when
    it has none). `tiles`: the map's tiles as lvl-view.js decodeLvl has them (x | y << 12 | t << 24). */
export function mapBounds(tiles) {
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (const v of tiles || []) {
    const x = v & 0xfff, y = (v >>> 12) & 0xfff;
    if (x >= N || y >= N) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? { x0: 0, y0: 0, x1: N - 1, y1: N - 1 } : { x0, y0, x1, y1 };
}

/** Where the random map's generator puts each spot, as fractions of the map's width and height
    (team 0's; a mirrored mode's team 1 is its mirror):
    - Capture the flag (mapgen/modes.js ctf): the flag room near the end, about 0.067 across, and the
      base, where the team spawns, 0.18 across, both at mid height.
    - Duel (mapgen/duel.js): each team's spawn in the goal room of its own base, one base each side.
    - Hold the base (mapgen/modes.js base): the flag room in the middle at the top.
    - Escort (mapgen/modes.js escort): the beacon starts 0.07 across and ends 0.93 across, with the
      checkpoints 0.27, 0.50 and 0.73 across; the attackers start at the start, the defenders by the
      next checkpoint. */
function generatorSpot(tool, labels) {
  const n = (kind, team) => labels.filter((l) => l.kind === kind && (team == null || l.team === team)).length;
  switch (`${tool.mode} ${tool.kind}`) {
    case "foundation.ctf base": return [0.18, 0.5];
    case "foundation.ctf flagspot": return [0.067, 0.5];
    case "foundation.duel spawn": return [0.2, 0.5];
    case "foundation.hold-base base": return [0.5, 0.09];
    case "foundation.escort route": return [0.07, 0.5];
    case "foundation.escort stage": {
      const k = n("stage", tool.team);
      const at = tool.team === 0 ? (k === 0 ? 0.07 : 0.27 + 0.23 * (k - 1)) : 0.27 + 0.23 * k;
      return [Math.min(at, 0.93), 0.5];
    }
    default: return [0.5, 0.5];
  }
}

/** A label's middle, in tiles. */
function middle(l) {
  if (Array.isArray(l.points) && l.points.length) return l.points[0];
  if (Number.isFinite(l.w) && Number.isFinite(l.h) && l.kind !== "spawn") return [l.x + (l.w - 1) / 2, l.y + (l.h - 1) / 2];
  return [l.x, l.y];
}

/** The square of the map shown while placing: { x, y, span } in tiles, kept on the map. */
function viewAt(cx, cy, span) {
  const s = clamp(Math.round(span), 24, N);
  return { x: clamp(Math.round(cx - s / 2), 0, N - s), y: clamp(Math.round(cy - s / 2), 0, N - s), span: s };
}

/** The whole map's view: a square round the part with tiles, with a little room. */
export function wholeView(bounds) {
  const w = bounds.x1 - bounds.x0 + 1, h = bounds.y1 - bounds.y0 + 1;
  return viewAt((bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2, Math.max(w, h) + 16);
}

/** Where tool `tool` zooms the map to, on a map with `labels` and tiles in `bounds`: { x, y, view,
    from }. (x, y) is the tile the spot belongs on: from "twin", the mirror across the map's middle of
    the other team's spot of the same kind; else from "generator", where the random map puts it (a
    route and its checkpoints show the whole map, as they run across it). `view`: the square shown. */
export function zoomTarget(tool, labels, bounds) {
  const list = Array.isArray(labels) ? labels : [];
  const b = bounds || { x0: 0, y0: 0, x1: N - 1, y1: N - 1 };
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
  const mirrored = tool.mode !== "foundation.escort" && tool.team != null;
  const twin = mirrored ? list.find((l) => l.kind === tool.kind && l.team === 1 - tool.team) : null;
  let x, y, from;
  if (twin) {
    const [mx, my] = middle(twin);
    x = Math.round(b.x0 + b.x1 - mx); y = Math.round(my); from = "twin";
  } else {
    const [fx, fy] = generatorSpot(tool, list);
    const side = mirrored && tool.team === 1 ? 1 - fx : fx; // Escort is not mirrored: its teams keep their places
    x = Math.round(b.x0 + side * (w - 1)); y = Math.round(b.y0 + fy * (h - 1)); from = "generator";
  }
  x = clamp(x, 0, N - 1); y = clamp(y, 0, N - 1);
  if (tool.shape === "path" || tool.shape === "stops") return { x, y, view: wholeView(b), from };
  // a base gets room round the base a click makes (its twin's size, baseAt), to see it and drag one
  let span = 64;
  if (tool.shape === "rect") {
    const [x1, y1, x2, y2] = baseAt(tool, list, x, y);
    span = Math.max(96, Math.round(Math.max(x2 - x1 + 1, y2 - y1 + 1) * 1.8));
  }
  return { x, y, view: viewAt(x, y, Math.min(span, Math.max(w, h) + 16)), from };
}

/** The tile under a pointer at (cx, cy) on a canvas whose box is `rect` ({ left, top, width,
    height }) showing `view`, or null off the map. */
export function tileInView(view, rect, cx, cy) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
  const fx = (cx - rect.left) / rect.width, fy = (cy - rect.top) / rect.height;
  if (fx < 0 || fy < 0 || fx >= 1 || fy >= 1) return null;
  return [clamp(Math.floor(view.x + fx * view.span), 0, N - 1), clamp(Math.floor(view.y + fy * view.span), 0, N - 1)];
}

/* ------------------------------------------------------------ placing */

/** A base's side when a click (not a drag) places it, in tiles. */
export const BASE_SIDE = 9;

const NO_RULES = { noWeapons: false, noAntiwarp: false, noFlagDrops: false };
/** The box a route's points span. */
function pathBox(points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 };
}
const isPath = (l) => l.kind === "route" && Array.isArray(l.points);

/** The labels with the route as one path (as the random map writes it): the route's single points
    (the map editor places them a point at a time) put together in order, when there is no path. */
function withPath(labels) {
  if (labels.some(isPath)) return labels;
  const pts = labels.filter((l) => l.kind === "route" && !isPath(l)).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  if (pts.length < 2) return labels;
  const points = pts.map((l) => [l.x, l.y]);
  const rest = labels.filter((l) => !(l.kind === "route" && !isPath(l)));
  return [...rest, { kind: "route", name: "Escort route", points, stops: [], ...pathBox(points) }];
}

/** A base of tool `tool` over the tiles [x1, y1, x2, y2], named as the map editor names them. */
function baseLabel(tool, labels, [x1, y1, x2, y2]) {
  const x = clamp(Math.min(x1, x2), 0, N - 1), y = clamp(Math.min(y1, y2), 0, N - 1);
  const w = clamp(Math.abs(x2 - x1) + 1, 1, N - x), h = clamp(Math.abs(y2 - y1) + 1, 1, N - y);
  if (tool.team != null) return { kind: "base", team: tool.team, name: `${TEAMS[tool.team]} base`, x, y, w, h, ...NO_RULES };
  const n = labels.filter((l) => l.kind === "base").length;
  return { kind: "base", name: tool.many ? `Base ${n + 1}` : "Base", x, y, w, h, ...NO_RULES };
}

/** The tiles [x1, y1, x2, y2] a click on (x, y) makes a base of: the size of the other team's base
    where the map has it (the two match, as the random map's mirrored bases do), else a square of
    BASE_SIDE, centred on the click. */
export function baseAt(tool, labels, x, y) {
  const twin = tool.team != null ? (labels || []).find((l) => l.kind === "base" && l.team === 1 - tool.team && l.w > 0 && l.h > 0) : null;
  const w = twin ? twin.w : BASE_SIDE, h = twin ? twin.h : BASE_SIDE;
  const x1 = x - Math.floor((w - 1) / 2), y1 = y - Math.floor((h - 1) / 2);
  return [x1, y1, x1 + w - 1, y1 + h - 1];
}

/** A click on tile (x, y) with tool `tool`, on the draft `labels`: { labels, done, say }. `labels`
    is the new list (the one given when the click places nothing); `done` when the spot is placed and
    placing stops by itself (a spot of one click); `say` what happened, in words. */
export function placeClick(tool, labels, x, y) {
  const list = Array.isArray(labels) ? labels : [];
  x = clamp(Math.round(x), 0, N - 1); y = clamp(Math.round(y), 0, N - 1);
  const at = `${x}, ${y}`;
  switch (tool.shape) {
    case "point": {
      const l = { kind: tool.kind, team: tool.team, name: `${TEAMS[tool.team]} spawn`, x, y, r: 3 };
      return { labels: [...list, l], done: true, say: `${l.name} placed at ${at}.` };
    }
    case "tile": {
      const l = { kind: "flagspot", team: tool.team, index: tool.team, name: `${TEAMS[tool.team]} flag`, x, y };
      return { labels: [...list, l], done: true, say: `${l.name} placed at ${at}.` };
    }
    case "rect": return placeRect(tool, list, baseAt(tool, list, x, y));
    case "stage": {
      const k = list.filter((l) => l.kind === "stage" && l.team === tool.team).length;
      const l = { kind: "stage", team: tool.team, index: k, name: `${TEAMS[tool.team]} stage ${k}`, x, y, r: 3 };
      return { labels: [...list, l], done: false, say: `${tool.what}: stage ${k} placed at ${at}.` };
    }
    case "path": {
      const i = list.findIndex(isPath);
      if (i < 0) {
        // a route started a point at a time keeps those points, in order, as the path's first ones
        const singles = list.filter((l) => l.kind === "route").sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        const points = [...singles.map((l) => [l.x, l.y]), [x, y]];
        const rest = list.filter((l) => l.kind !== "route");
        const l = { kind: "route", name: "Escort route", points, stops: [], ...pathBox(points) };
        return { labels: [...rest, l], done: false, say: `Route point ${points.length} at ${at}.` };
      }
      const old = list[i], last = old.points[old.points.length - 1];
      if (last && last[0] === x && last[1] === y) return { labels: list, done: false, say: "That is the route's last point already." };
      const points = [...old.points, [x, y]];
      const next = list.slice();
      next[i] = { ...old, points, ...pathBox(points) };
      return { labels: next, done: false, say: `Route point ${points.length} at ${at}.` };
    }
    case "stops": {
      const merged = withPath(list);
      const i = merged.findIndex(isPath);
      if (i < 0) return { labels: list, done: false, say: "Place the route first: its checkpoints are points of it." };
      const route = merged[i];
      let best = -1, dist = Infinity;
      route.points.forEach(([px, py], k) => { const d = Math.hypot(px - x, py - y); if (d < dist) { dist = d; best = k; } });
      if (best < 0 || dist > 3) return { labels: list, done: false, say: "Click on one of the route's points." };
      const on = route.stops.includes(best);
      const stops = on ? route.stops.filter((k) => k !== best) : [...route.stops, best].sort((a, b) => a - b);
      const next = merged.slice();
      next[i] = { ...route, stops };
      return { labels: next, done: false, say: on ? `Point ${best + 1} is no longer a checkpoint.` : `Point ${best + 1} is a checkpoint.` };
    }
    default: return { labels: list, done: false, say: "" };
  }
}

/** A dragged rectangle [x1, y1, x2, y2] with a base tool: { labels, done, say }, as placeClick. */
export function placeRect(tool, labels, rect) {
  const list = Array.isArray(labels) ? labels : [];
  const l = baseLabel(tool, list, rect);
  return { labels: [...list, l], done: !tool.many, say: `${l.name} placed: ${l.w} by ${l.h} tiles at ${l.x}, ${l.y}.` };
}

/** Whether two label lists say the same: the draft against what the arena has. */
export function sameLabels(a, b) {
  return JSON.stringify(a || []) === JSON.stringify(b || []);
}

/** The map's bytes with its labels replaced by `labels`, as the map editor saves them (labels.js
    prefixWith): the tiles kept. `bmp`: Continuum's classic tiles.bm2, for a map without a tileset of
    its own to keep its labels on. Throws when that is needed and not given. */
export function mapWithLabels(bytes, labels, bmp = null) {
  const { grid, prefix } = Lvl.parse(bytes);
  return Lvl.serialize(grid, prefixWith(prefix, labels, bmp));
}

/** The arena's spawn settings a Put on should set: only those of the spawn labels (team spawns, the
    flag spawn area, the balls) that `after` added or moved from `before`, as labels.js spawnSettings
    names them. A spawn the draft left alone, or one set in the arena with no label, is not touched,
    and nothing is reset: an owner's own spawn settings stay. { settings: { "Section:Key": value },
    names: the spawns in words, as the player knows them } */
export function spawnChanges(before, after) {
  const was = spawnSettings(Array.isArray(before) ? before : []);
  const now = spawnSettings(Array.isArray(after) ? after : []);
  const settings = {}, names = [];
  for (const [k, v] of Object.entries(now)) {
    if (was[k] === v) continue;
    settings[k] = v;
    const n = spawnName(k);
    if (!names.includes(n)) names.push(n);
  }
  return { settings, names };
}

/** A spawn setting's spawn in words: "Spawn:Team1-X" → "Blue spawn". */
export function spawnName(key) {
  const k = String(key);
  const team = /^Spawn:Team(\d)-/i.exec(k);
  if (team) return `${TEAMS[+team[1]] || `Team ${team[1]}`} spawn`;
  if (/^Flag:Spawn/i.test(k)) return "flag spawn area";
  const ball = /^Soccer:Spawn(?:X|Y|Radius)(\d*)$/i.exec(k);
  if (ball) return `ball ${(+ball[1] || 0) + 1} spawn`;
  return k;
}

/** Where each label's name goes on a canvas `W` pixels wide, so that names don't cover each other
    and none runs off the edge: labels.js drawLabels puts each name at one spot, which on a whole
    map puts a base's, its spawn's and its flag's names on top of each other. Each label gets the
    first of its candidate spots (under a point, above it, beside it; inside a base's corner, above
    it) that stays on the canvas and overlaps no name laid out before it, else the one that overlaps
    least, moved inside the canvas. Points are laid out first, as they are the smaller marks. A label
    whose mark is off the canvas gets no name.
    `measure(text)` → its width; `h`, a line's height. [{ label, x, y, w, h }], top-left corners. */
export function nameSpots(labels, s, ox, oy, W, measure, h, dpr = 1) {
  const out = [];
  const order = labels.map((l, i) => ({ l, i, shape: shapeOf(l) }))
    .sort((a, b) => (a.shape === "rect" || a.shape === "foreign") - (b.shape === "rect" || b.shape === "foreign") || a.i - b.i);
  // inside the frame with room for the text's outline (3 px wide) and a little air, at any scale
  const pad = 6 * dpr;
  const fit = (x, y, w) => [Math.max(pad, Math.min(W - w - pad, x)), Math.max(pad, Math.min(W - h - pad, y))];
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  for (const { l, shape } of order) {
    const name = String(l.name || "");
    if (!name) continue;
    const w = measure(name);
    let c, mark;
    if (shape === "point") {
      const cx = ox + (l.x + 0.5) * s, cy = oy + (l.y + 0.5) * s, rad = Math.max(6 * dpr, (l.r || 0) * s);
      mark = [cx - rad, cy - rad, cx + rad, cy + rad];
      c = [[cx - w / 2, cy + rad + 2], [cx - w / 2, cy - rad - 2 - h], [cx + rad + 3, cy - h / 2], [cx - rad - 3 - w, cy - h / 2]];
    } else if (shape === "tile") {
      const x = ox + l.x * s, y = oy + l.y * s, z = Math.max(s, 10 * dpr);
      mark = [x, y, x + z, y + z];
      c = [[x, y + z + 2], [x, y - h - 2], [x + z + 3, y], [x - w - 3, y]];
    } else if (shape === "path") {
      const [px, py] = l.points && l.points.length ? [ox + (l.points[0][0] + 0.5) * s, oy + (l.points[0][1] + 0.5) * s] : [ox, oy];
      mark = [px - 1, py - 1, px + 1, py + 1];
      c = [[px + 6, py + 6], [px + 6, py - h - 6], [px - w - 6, py + 6]];
    } else {
      const x = ox + l.x * s, y = oy + l.y * s, bw = (l.w || 1) * s, bh = (l.h || 1) * s;
      mark = [x, y, x + bw, y + bh];
      c = [[x + 3, y + 3], [x, y - h - 2], [x + 3, y + bh - h - 3], [x, y + bh + 2], [x + bw + 3, y]];
    }
    // a mark off the canvas (zoomed in elsewhere) gets no name: one pulled to the edge would mislead
    if (mark[2] < 0 || mark[3] < 0 || mark[0] > W || mark[1] > W) continue;
    let best = null, least = Infinity;
    for (const [x0, y0] of c) {
      const [x, y] = fit(x0, y0, w);
      const moved = x !== x0 || y !== y0;
      const box = { label: l, x, y, w, h };
      const hit = out.reduce((n, o) => n + overlap(box, o), 0) + (moved ? 0.5 : 0);
      if (hit < least) { least = hit; best = box; }
      if (hit === 0) break;
    }
    out.push(best);
  }
  return out;
}

/* ------------------------------------------------------------ the builder's map (browser) */

/** The canvas's drawing size, in pixels: sharp on a phone's and a desktop's screen alike. */
const VIEW_PX = 768;

/** The builder's map in `host`: the arena's map drawn with its labels, Place it in place, and the
    draft with Put on and Discard. `kit`: { el, button, status, say, arena, mapName, bytes, map
    (map-place.js mapOf: tiles, regions), labels (labels.js fromRegions), putOn(bytes) →
    Promise<{ ok, pending, words } | null>, classicBmp() → Promise<Uint8Array | null>, ownCopyWords
    (the question before the first Put on of an arena that shares the zone's map, or ""),
    onPut(res) }. Returns { place(mode, row), askOwnCopy(words), labels(), dirty(),
    watch(fn), stop(), placing(), tap(x, y) }. */
export function builderMap(host, kit) {
  const { el, button, status, say } = kit;
  const doc = kit.doc || host.ownerDocument || host.doc || globalThis.document;
  let bytes = kit.bytes;
  let saved = (kit.labels || []).slice(); // what the arena has
  let labels = saved.slice(); // the draft
  let tool = null, target = null, undo = [], drag = null, ownAsked = false, ownWords = kit.ownCopyWords || "";
  // the keyboard's cursor while placing (arrow keys move it, Enter places), shown once a key moved it
  let cur = null, keyed = false;
  // Put on waits for what the arena has to be known (ready()); a map pending that this page did not
  // put on holds placing and Put on (hold(words)), as a Put on would replace it unseen
  let isReady = kit.ready !== false, held = "", sending = false, declined = null;
  // Put on waits, with words, while: this page's own map is pending (wait(words): a second Put on
  // would replace it unseen), a settings write is running (writing(): an old write mustn't race a
  // new map's), or the new map on show can't go on as it is (draftMap's `blocked`)
  let waiting = "", writes = 0;
  const stopped = () => waiting || (writes ? `Saving the game modes' spots on ${kit.arena}… Put on waits for it.` : "") || (fresh && fresh.blocked) || "";
  let mapNow = kit.map;
  // a whole new map here (draftMap: a random map), not on the arena yet: { bytes, name }; the
  // arena's map, its name and its labels stay in `bytes`, `arenaMap`, `arenaName` and `saved`
  let fresh = null, arenaMap = kit.map, arenaName = kit.mapName;
  const changedHere = () => !!fresh || !sameLabels(labels, saved);
  let bounds = mapBounds(mapNow && mapNow.tiles);
  let whole = wholeView(bounds);
  let view = whole;
  const watchers = new Set();
  const changed = () => { draw(); showDraft(); for (const w of watchers) w(labels); };

  const fig = el("figure", "ab-bmap");
  const canvas = doc.createElement("canvas");
  canvas.className = "ab-map";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `The map of ${kit.arena}, with its labels`);
  canvas.width = VIEW_PX;
  canvas.height = VIEW_PX;
  const mapWords = `The map of ${kit.arena}, with its labels`;
  const caption = el("figcaption", "hint", `${kit.mapName} · the map with its labels`);
  fig.append(canvas, caption);

  // placing: the note, Undo and Done
  const note = el("div", "ab-placing");
  note.hidden = true;
  note.setAttribute("role", "group");
  const noteHead = el("p", "ab-placing-head");
  const noteHint = el("p", "hint");
  const noteMsg = status();
  const undoB = button("Undo", "btn btn-secondary btn-sm");
  const doneB = button("Done", "btn btn-primary btn-sm");
  const noteActs = el("div", "acts");
  noteActs.append(undoB, doneB);
  note.append(noteHead, noteHint, noteActs, noteMsg);

  // the draft: Put on and Discard
  const draft = el("div", "ab-draft");
  draft.hidden = true;
  const draftHead = el("p", "ab-draft-head");
  const putB = button(`Put on ${kit.arena}`, "btn btn-primary btn-sm");
  const dropB = button("Discard changes", "btn btn-text btn-sm");
  const draftActs = el("div", "acts");
  draftActs.append(putB, dropB);
  const confirm = el("div", "ab-confirm");
  const draftMsg = status();
  // why Put on waits (stopped()), said in the draft, not only on the button's title
  const waitNote = el("p", "ab-wait hint");
  waitNote.hidden = true;
  draft.append(draftHead, waitNote, draftActs, confirm);
  const holdNote = el("p", "ab-held");
  holdNote.hidden = true;
  holdNote.setAttribute("role", "status");
  holdNote.setAttribute("tabindex", "-1");
  // the arena's map changed elsewhere while a draft is here: load it, or keep the draft for now
  const reloadBox = el("div", "ab-confirm ab-reload");
  const after = el("div", "ab-after");
  // an action offered once something has happened (offer): a new map gone in moves the modes' spots
  const offerBox = el("div", "ab-confirm ab-offer");
  host.append(fig, holdNote, reloadBox, offerBox, note, draft, draftMsg, after); // what Put on did stays in view once the draft is the arena's

  /* drawing */
  let src = null;
  function source() {
    if (src || !mapNow) return src;
    const c = doc.createElement("canvas");
    if (drawLvl(c, mapNow.tiles)) src = c;
    return src;
  }
  function draw() {
    const g = canvas.getContext && canvas.getContext("2d");
    const s0 = source();
    if (!g || !s0) return;
    const W = canvas.width, s = W / view.span;
    g.imageSmoothingEnabled = false;
    g.fillStyle = "#06070B";
    g.fillRect(0, 0, W, W);
    g.drawImage(s0, view.x, view.y, view.span, view.span, 0, 0, W, W);
    const shown = canvas.clientWidth || W;
    const dpr = W / shown;
    const mine = tool ? modeKinds(tool.mode) : null;
    const faded = mine ? labels.filter((l) => !mine.has(l.kind)) : [];
    const lit = mine ? labels.filter((l) => mine.has(l.kind)) : labels;
    // the marks as the map editor draws them, the names laid out apart (nameSpots)
    const bare = (list) => list.map((l) => ({ ...l, name: "" }));
    if (faded.length) { g.save(); g.globalAlpha = 0.28; drawLabels(g, bare(faded), s, -view.x * s, -view.y * s, -1, dpr); g.restore(); }
    drawLabels(g, bare(lit), s, -view.x * s, -view.y * s, -1, dpr);
    g.save();
    g.font = `${Math.round(12 * dpr)}px "Inter Tight", system-ui, sans-serif`;
    g.textBaseline = "top"; g.lineJoin = "round";
    const lineH = Math.round(14 * dpr);
    const fadedSet = new Set(faded);
    for (const n of nameSpots([...lit, ...faded], s, -view.x * s, -view.y * s, W, (t) => g.measureText(t).width, lineH, dpr)) {
      g.globalAlpha = fadedSet.has(n.label) ? 0.28 : 1;
      g.strokeStyle = "#06070B"; g.lineWidth = 3 * dpr;
      g.strokeText(n.label.name, n.x, n.y);
      g.fillStyle = colorOf(n.label);
      g.fillText(n.label.name, n.x, n.y);
    }
    g.restore();
    const ghost = keyed ? cur : !undo.length ? target : null;
    if (tool && ghost) {
      // where the spot belongs: a ring to click in, or for a base the base a click there makes; with
      // the keyboard, where Enter places it
      const cx = (ghost.x + 0.5 - view.x) * s, cy = (ghost.y + 0.5 - view.y) * s;
      g.save();
      g.strokeStyle = "#F5B94A"; g.fillStyle = "#F5B94A"; g.lineWidth = 2 * dpr;
      g.setLineDash([5 * dpr, 4 * dpr]);
      let lx, ly;
      if (tool.shape === "rect") {
        const [x1, y1, x2, y2] = baseAt(tool, labels, ghost.x, ghost.y);
        const px = (x1 - view.x) * s, py = (y1 - view.y) * s, pw = (x2 - x1 + 1) * s, ph = (y2 - y1 + 1) * s;
        g.fillStyle = "rgba(245, 185, 74, .12)"; g.fillRect(px, py, pw, ph);
        g.strokeRect(px, py, pw, ph);
        g.fillStyle = "#F5B94A";
        lx = px; ly = py - 4 * dpr;
      } else {
        const rad = Math.max(14 * dpr, 4 * s);
        g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.stroke();
        lx = cx - rad; ly = cy - rad - 4 * dpr;
      }
      g.setLineDash([]);
      g.font = `600 ${Math.round(12 * dpr)}px "Inter Tight", system-ui, sans-serif`;
      g.textBaseline = "bottom";
      // outlined in the ground's colour, as the map editor does a picked label, to read on rock too
      g.strokeStyle = "#06070B"; g.lineWidth = 3 * dpr; g.lineJoin = "round";
      const ask = keyed ? `${tool.what} at ${ghost.x}, ${ghost.y}: Enter` : `${tool.what} here?`;
      [lx, ly] = [Math.max(2, Math.min(W - g.measureText(ask).width - 2, lx)), Math.max(Math.round(14 * dpr), ly)];
      g.strokeText(ask, lx, ly);
      g.fillText(ask, lx, ly);
      g.restore();
    }
    if (drag) {
      const [x1, y1, x2, y2] = drag;
      g.save();
      g.fillStyle = "rgba(245, 185, 74, .25)"; g.strokeStyle = "#F5B94A"; g.lineWidth = 2 * dpr;
      g.fillRect((x1 - view.x) * s, (y1 - view.y) * s, (x2 - x1 + 1) * s, (y2 - y1 + 1) * s);
      g.strokeRect((x1 - view.x) * s, (y1 - view.y) * s, (x2 - x1 + 1) * s, (y2 - y1 + 1) * s);
      g.restore();
    }
  }

  /* the pointer: a click places; with a base tool, a drag marks a rectangle */
  const DRAG_PX = 4;
  let start = null, from = null;
  const tileOf = (ev) => tileInView(view, canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null, ev.clientX, ev.clientY);
  const box = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  /** Forgets a gesture under way: a drag the browser took over (pointercancel) places nothing. */
  const forget = () => { const had = !!drag; start = null; from = null; drag = null; if (had) draw(); };
  canvas.addEventListener("pointercancel", forget);
  canvas.addEventListener("pointerdown", (ev) => {
    forget(); // a gesture left over is never placed by this one
    if (!tool || tool.shape !== "rect") return;
    start = tileOf(ev);
    from = start ? [ev.clientX, ev.clientY] : null;
    if (start && canvas.setPointerCapture && ev.pointerId !== undefined) canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!start || !from || Math.hypot(ev.clientX - from[0], ev.clientY - from[1]) < DRAG_PX) return;
    const at = tileOf(ev);
    if (at) { drag = box(start, at); draw(); }
  });
  canvas.addEventListener("click", (ev) => {
    const at = tileOf(ev);
    const first = start, dragged = drag;
    start = null; from = null; drag = null;
    if (!tool || !at) { draw(); return; }
    if (first && dragged) apply(placeRect(tool, labels, dragged));
    else apply(placeClick(tool, labels, at[0], at[1]));
  });

  // the keyboard: while placing, the map takes focus; arrows move the cursor (Shift: 8 tiles), Enter
  // or Space places there, Escape is Done
  canvas.addEventListener("keydown", (ev) => {
    if (!tool || !cur) return;
    const step = ev.shiftKey ? 8 : 1;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
    if (move) {
      ev.preventDefault?.();
      cur = { x: Math.max(0, Math.min(MAP_TILES - 1, cur.x + move[0])), y: Math.max(0, Math.min(MAP_TILES - 1, cur.y + move[1])) };
      keyed = true;
      // the view follows the cursor out of it
      if (cur.x < view.x || cur.y < view.y || cur.x >= view.x + view.span || cur.y >= view.y + view.span) {
        const half = Math.floor(view.span / 2);
        view = { ...view, x: Math.max(0, Math.min(MAP_TILES - view.span, cur.x - half)), y: Math.max(0, Math.min(MAP_TILES - view.span, cur.y - half)) };
      }
      canvas.setAttribute("aria-label", `${mapWords}. Placing ${tool.what}: the cursor is at tile ${cur.x}, ${cur.y}. Enter places it there.`);
      draw();
    } else if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault?.();
      keyed = true;
      apply(placeClick(tool, labels, cur.x, cur.y));
    } else if (ev.key === "Escape") {
      ev.preventDefault?.();
      finish();
    }
  });

  /** A placement's result: the draft, the note and the checklists brought up to date. */
  function apply(res) {
    if (res.labels !== labels) { undo.push(labels); labels = res.labels; }
    undoB.disabled = !undo.length;
    changed();
    if (res.done) { stop(); say(draftMsg, `${res.say} Put on sends it to ${kit.arena}.`, "ok"); return; }
    say(noteMsg, res.say, "info");
  }

  undoB.addEventListener("click", () => {
    if (!undo.length) return;
    labels = undo.pop();
    undoB.disabled = !undo.length;
    say(noteMsg, "Took the last one back.", "info");
    changed();
  });
  function finish() {
    const placed = undo.length;
    stop();
    say(draftMsg, placed ? `Placed. Put on sends it to ${kit.arena}.` : "Nothing placed.", placed ? "ok" : "info");
  }
  doneB.addEventListener("click", finish);

  /** Ends placing: the whole map again, every label at full strength. */
  function stop() {
    if (!tool) return;
    tool = null; target = null; undo = []; drag = null; cur = null; keyed = false;
    view = whole;
    note.hidden = true;
    delete fig.dataset.placing;
    canvas.setAttribute("tabindex", "-1");
    canvas.setAttribute("aria-label", mapWords);
    draw();
    showDraft();
    for (const w of watchers) w(labels);
    if (!draft.hidden) putB.focus?.();
  }

  function showDraft() {
    const dirty = changedHere();
    draft.hidden = !dirty || !!tool;
    if (dirty) draftHead.textContent = fresh
      ? `${fresh.name} is a new map here, not on ${kit.arena}. ${kit.arena} keeps its map until you put this one on. Put on also moves the game modes' spots to this map's.`
      : `The map's labels have changed here. ${kit.arena} keeps its map until you put this one on.`;
    if (!dirty) confirm.replaceChildren();
    const stop = stopped();
    putB.disabled = !isReady || !!held || sending || !!stop;
    putB.title = held || stop || (isReady ? "" : `Reading what ${kit.arena} has…`);
    waitNote.hidden = !dirty || !stop;
    waitNote.textContent = dirty ? stop : "";
  }

  /** Shows map `m` (mapOf) with its caption. */
  function showMap(m, words) {
    if (tool) stop();
    mapNow = m;
    src = null;
    bounds = mapBounds(mapNow && mapNow.tiles);
    whole = wholeView(bounds);
    view = whole;
    caption.textContent = words;
  }

  dropB.addEventListener("click", () => {
    if (fresh) { fresh = null; showMap(arenaMap, `${arenaName} · the map with its labels`); }
    labels = saved.slice();
    confirm.replaceChildren();
    say(draftMsg, "Changes discarded: the map is as the arena has it.", "info");
    changed();
  });

  async function send() {
    if (!isReady || held || sending || stopped()) return;
    sending = true;
    putB.disabled = true; dropB.disabled = true;
    // the draft as it is now is what goes on: a change meanwhile (none can be a new map: draftMap
    // waits for this send) stays a draft over it
    const sentFresh = fresh, sentMap = mapNow, sent = labels.slice(), before = saved;
    const done = () => { sending = false; dropB.disabled = false; showDraft(); };
    // the arena's map as it is now: changed elsewhere since this page read it, a Put on would undo that
    if (kit.check) {
      say(draftMsg, `Checking ${kit.arena}'s map…`, "info");
      const why = await kit.check(bytes);
      if (why) { done(); say(draftMsg, why); draftMsg.focus?.(); return; }
    }
    say(draftMsg, `Sending the map to ${kit.arena}… The zone fetches and checks it, which can take a little while.`, "info");
    let out;
    try {
      let bmp = null;
      const from = sentFresh ? sentFresh.bytes : bytes;
      try { out = mapWithLabels(from, sent); } catch {
        bmp = await kit.classicBmp();
        if (!bmp) throw new Error("The classic tiles that keep this map's labels haven't loaded. Try again in a moment.");
        out = mapWithLabels(from, sent, bmp);
      }
    } catch (err) {
      done();
      say(draftMsg, err && err.message ? err.message : "The map could not be written.");
      draftMsg.focus?.();
      return;
    }
    // a whole new map: the modes' spots on the arena move to its labels (the old map's are gone)
    const res = await kit.putOn(out, sent, before, { whole: !!sentFresh });
    if (!res) { done(); return; }
    if (!res.ok) { done(); say(draftMsg, res.words); draftMsg.focus?.(); return; }
    bytes = out;
    saved = sent.slice();
    // a new map goes on under the arena's own file name, as any Put on does
    // nothing swaps the draft while sending (draftMap, Load it and Discard wait), so the new map
    // sent is the one on show
    if (sentFresh) { arenaMap = sentMap; fresh = null; caption.textContent = `${arenaName} · the map with its labels`; }
    ownAsked = true;
    done();
    for (const w of watchers) w(labels); // the draft is the arena's: the checklists may offer Use it
    say(draftMsg, res.words, "ok");
    draftMsg.focus?.();
    if (kit.onPut) kit.onPut(res, out);
  }

  putB.addEventListener("click", () => {
    if (!isReady || held || sending || stopped()) return;
    if (ownWords && !ownAsked) {
      if (confirm.children.length) return;
      const yes = button(`Put on ${kit.arena}`, "btn btn-primary btn-sm");
      const no = button("Cancel", "btn btn-text btn-sm");
      const acts = el("div", "acts");
      acts.append(yes, no);
      confirm.replaceChildren(el("p", "", ownWords), acts);
      yes.focus?.();
      no.addEventListener("click", () => { confirm.replaceChildren(); putB.focus?.(); });
      yes.addEventListener("click", () => { confirm.replaceChildren(); ownAsked = true; void send(); });
      return;
    }
    void send();
  });

  draw();

  return {
    /** Starts placing the spot of checklist line `row` for mode `mode`: false when the map's labels
        don't hold it (the mode's settings do). */
    place(mode, row) {
      const t = placeTool(mode, row);
      if (!t) return false;
      if (held) {
        // nothing is placed on a map that a pending one replaces: the note under the map says why
        holdNote.focus?.();
        holdNote.scrollIntoView?.({ block: "center", behavior: "smooth" });
        return true;
      }
      if (tool) stop();
      tool = t;
      undo = [];
      target = zoomTarget(t, labels, bounds);
      view = target.view;
      cur = { x: target.x, y: target.y }; keyed = false;
      noteHead.replaceChildren("Placing ", el("b", "", t.what), `: click the map. Tool: ${toolWords(t)}.`);
      const zoom = t.shape === "path" || t.shape === "stops" ? "The whole map, as the route runs across it."
        : target.from === "twin" ? "It zoomed to the mirror of the other team's." : "It zoomed to where the spot belongs.";
      noteHint.textContent = `${zoom} ${placeHint(t)} With the keyboard: arrow keys on the map, then Enter.`;
      say(noteMsg, "", "info");
      say(draftMsg, "", "info"); // what an earlier Put on said is done with
      undoB.disabled = true;
      note.hidden = false;
      draft.hidden = true;
      // a base's rectangle is dragged: the page doesn't pan under the finger then (arena-page.css)
      fig.dataset.placing = t.shape === "rect" ? "rect" : "point";
      canvas.setAttribute("tabindex", "0");
      canvas.setAttribute("aria-label", `${mapWords}. Placing ${t.what}: arrow keys move the cursor, Enter places it.`);
      draw();
      fig.scrollIntoView?.({ block: "center", behavior: "smooth" });
      canvas.focus?.();
      return true;
    },
    /** What the arena has is known: Put on may go (until then it waits, so the own-copy question
        can't be skipped). */
    ready() { isReady = true; showDraft(); },
    /** Holds placing and Put on with `words` (a map pending that this page didn't put on), or lets
        them go again with "". */
    hold(words) {
      held = String(words || "");
      holdNote.hidden = !held;
      holdNote.textContent = held;
      if (held && tool) stop();
      showDraft();
    },
    /** The arena's map changed: `next` { bytes, map (mapOf), labels, name }. The draft is dropped;
        the caller asks first when there is one. */
    reload(next) {
      if (tool) stop();
      bytes = next.bytes;
      mapNow = next.map;
      arenaMap = next.map;
      if (next.name) arenaName = next.name;
      fresh = null;
      src = null;
      bounds = mapBounds(mapNow && mapNow.tiles);
      whole = wholeView(bounds);
      view = whole;
      saved = (next.labels || []).slice();
      labels = saved.slice();
      confirm.replaceChildren();
      if (next.name) caption.textContent = `${next.name} · the map with its labels`;
      changed();
    },
    /** The arena's map changed elsewhere (`words` says so): `next` is loaded at once with no
        draft here; over a draft, the player is asked first (Load it drops the draft; Keep leaves
        it, and Put on asks again). */
    offerReload(next, words, ask = false) {
      const load = () => {
        // a Put on under way sends the draft it started with: loading over it waits for it
        if (sending) { say(draftMsg, `A Put on to ${kit.arena} is under way: load the arena's map once it's done.`, "info"); return; }
        declined = null;
        this.reload(next);
        reloadBox.replaceChildren();
        say(draftMsg, `${words} The map here is the arena's now.`, "info");
        if (kit.onLoad) kit.onLoad(next);
      };
      if (!tool && !changedHere()) { load(); return true; }
      // kept over this very map: not asked again (on coming back to the page) until it changes, or
      // until Put on (`ask`)
      const sameMap = declined && next.bytes && declined.length === next.bytes.length && declined.every((v, i) => v === next.bytes[i]);
      if (sameMap && !ask) return false;
      const yes = button("Load it", "btn btn-primary btn-sm");
      const no = button("Keep my changes for now", "btn btn-text btn-sm");
      const acts = el("div", "acts");
      acts.append(yes, no);
      reloadBox.replaceChildren(el("p", "", `${words} Load it here? The changes on this page aren't on it, and go.`), acts);
      yes.addEventListener("click", load);
      no.addEventListener("click", () => { declined = next.bytes; reloadBox.replaceChildren(); putB.focus?.(); });
      yes.focus?.();
      return false;
    },
    /** The checklists hear of the labels again (what they may offer changed: Use it). */
    notify() { for (const w of watchers) w(labels); },
    /** Says `words` under the map (what came after a Put on). */
    say(words) { say(draftMsg, words, "info"); },
    /** The map's bytes as this page has them: the arena's, or what Put on last sent. */
    bytes: () => bytes,
    /** The question to ask before the first Put on (map/library.js ownCopyWords), once the arena's
        content says it shares the zone's map. */
    askOwnCopy(words) { ownWords = String(words || ""); },
    labels: () => labels,
    dirty: () => changedHere(),
    /** Whether a Put on is under way (its check included). */
    sending: () => sending,
    /** The map drawn here (mapOf), the arena's or a new one: where the checklists look for rock. */
    shown: () => mapNow,
    /** This page's own map is pending (`words` say so; "" once it's in): Put on waits for it. */
    wait(words) { waiting = String(words || ""); showDraft(); },
    /** A settings write starts: Put on waits until the function returned is called. */
    writing() {
      writes++;
      showDraft();
      let done = false;
      return () => { if (done) return; done = true; writes--; showDraft(); };
    },
    /** Offers one action: `words`, and a button `label` whose `run()` answers the words for what it
        did. offer("") takes it away. */
    offer(words, label, run) {
      offerBox.replaceChildren();
      if (!words) return;
      const go = button(label, "btn btn-primary btn-sm");
      const acts = el("div", "acts");
      acts.append(go);
      offerBox.append(el("p", "", words), acts);
      go.addEventListener("click", async () => {
        go.disabled = true;
        let out = "";
        try { out = await run(); } catch (err) { out = `Nothing was moved: ${err && err.message ? err.message : "something went wrong"}.`; }
        offerBox.replaceChildren();
        say(draftMsg, out || "", "info");
        draftMsg.focus?.();
      });
    },
    /** A whole new map here, as a draft: `next` { bytes (a .lvl, its labels aside), map (mapOf),
        labels, name, words } (a random map). Put on sends it with its labels, as for any draft;
        Discard goes back to the arena's map. Over a change here, the player is asked first: false
        then, true when it is drawn at once, null while a Put on is sending (it isn't drawn). */
    draftMap(next) {
      // a Put on under way sends the draft it started with: a new map waits for it
      if (sending) {
        say(draftMsg, `A Put on to ${kit.arena} is under way: make a new map once it's done.`, "info");
        return null;
      }
      const go = () => {
        reloadBox.replaceChildren();
        if (sending) { say(draftMsg, `A Put on to ${kit.arena} is under way: make a new map once it's done.`, "info"); return; }
        fresh = { bytes: next.bytes, name: next.name, blocked: next.blocked || "" };
        showMap(next.map, `${next.name} · a new map, not on ${kit.arena} yet`);
        labels = (next.labels || []).slice();
        confirm.replaceChildren();
        changed();
        say(draftMsg, next.words || "", "info");
        if (!draft.hidden) putB.focus?.();
      };
      if (!changedHere()) { go(); return true; }
      const yes = button("Use the new map", "btn btn-primary btn-sm");
      const no = button("Keep my changes", "btn btn-text btn-sm");
      const acts = el("div", "acts");
      acts.append(yes, no);
      reloadBox.replaceChildren(el("p", "", `A new map here replaces the changes on this page, which aren't on ${kit.arena}.`), acts);
      yes.addEventListener("click", go);
      no.addEventListener("click", () => { reloadBox.replaceChildren(); putB.focus?.(); });
      yes.focus?.();
      return false;
    },
    placing: () => tool,
    watch(fn) { watchers.add(fn); return () => watchers.delete(fn); },
    stop,
    /** For tests: a click on tile (x, y) while placing. */
    tap(x, y) { if (tool) apply(placeClick(tool, labels, x, y)); },
  };
}
