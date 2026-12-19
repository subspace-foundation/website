// Game labels in the map editor (/create/map/): team spawns, the flag spawn area, ball spawns, bases,
// flag spots and areas with rules. Labels live in the map as standard eLVL regions (elvl.js): a base or
// an area is a rectangle of tiles, a spawn or a flag spot the tile it is on. A zone reads them as regions,
// and a mode's `region` setting can name one (My zones' map placement picks a region by its tiles).
// Each region also carries an rDGM chunk, { v: 1, kind, team, index, x, y, r }, which says what the label
// is; editors that share it (the format is the zone's map editor's) open each other's labels. Regions
// with no rDGM, from other editors, are kept as they are and shown.
// Spawn labels stand for arena settings (Spawn:TeamN-X/Y/Radius, Flag:SpawnX/Y/Radius, Soccer:SpawnX...),
// which Publish can set in an arena you own (arena-send.js).
// The pure part runs in node tests; mountPanel builds the side panel (text only via textContent).
import { Elvl } from "./elvl.js";

export const N = 1024;
export const TEAMS = ["Red", "Blue", "Green", "Yellow"];
const TEAM_COLORS = ["#f87171", "#60a5fa", "#4ade80", "#facc15"];
/** Classic tiles a game reads from the map itself: flags (turf and capture) and soccer goals. */
export const FLAG_TILE = 170, GOAL_TILE = 172;

export const KINDS = [
  { id: "spawn", name: "Team spawn", hint: "Where a team's pilots appear: a point and a radius.", shape: "point" },
  { id: "flagspawn", name: "Flag spawn area", hint: "Where carried flags appear: a point and a radius.", shape: "point" },
  { id: "ballspawn", name: "Ball spawn", hint: "Where a ball starts, up to eight: a point and a radius.", shape: "point" },
  { id: "base", name: "Base", hint: "A team's base, for capture-the-flag and hold-the-base: a rectangle.", shape: "rect" },
  { id: "flagspot", name: "Flag spot", hint: "Where one flag lives in capture-the-flag: a tile.", shape: "tile" },
  { id: "area", name: "Area with rules", hint: "No weapons, no antiwarp or no flag drops inside: a rectangle.", shape: "rect" },
  // Escort, as the zone's map editor places them: the route a point at a time, and where a team starts
  // at each stage. A route the random map's Escort mode writes is one label with all its points (and
  // stops) instead: it has `points`, and is drawn and kept as a path (shapeOf).
  { id: "route", name: "Escort route point", hint: "The beacon's path in Escort, point 1 to the end in order. Scripts read it with points(\"route\").", shape: "point" },
  { id: "stage", name: "Escort spawn", hint: "Where a team starts at a stage of Escort: stage 0 first, then one for each checkpoint. Scripts read it with points(\"stage\").", shape: "point" },
];
export const kindOf = (id) => KINDS.find((k) => k.id === id);
/** A route with all its points in one label (the random map's Escort mode writes one): a path. */
const isPath = (l) => l.kind === "route" && Array.isArray(l.points);
export const RULES = [["noWeapons", "No weapons"], ["noAntiwarp", "No antiwarp"], ["noFlagDrops", "No flag drops"]];
export const shapeOf = (l) => (l.kind === "foreign" ? "foreign" : isPath(l) ? "path" : kindOf(l.kind).shape);

function bbox(tiles) {
  let x0 = N, y0 = N, x1 = -1, y1 = -1;
  for (const v of tiles) {
    const x = v % N, y = Math.floor(v / N);
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  return x1 < 0 ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const clampTile = (v) => Math.max(0, Math.min(N - 1, Math.round(+v || 0)));
// a route's bounding box, and its tiles: the line through its points, one tile wide
const pathBox = (pts) => bbox(pts.map(([x, y]) => y * N + x));
function pathTiles(pts) {
  const out = new Set();
  pts.forEach(([x, y], i) => {
    const [px, py] = i ? pts[i - 1] : [x, y], n = Math.max(1, Math.abs(x - px), Math.abs(y - py));
    for (let k = 0; k <= n; k++) out.add(Math.round(py + (y - py) * k / n) * N + Math.round(px + (x - px) * k / n));
  });
  return out;
}

/** Labels from a map's regions (Elvl.regions): ours by kind, any other region as "foreign". */
export function fromRegions(regions) {
  return regions.map((r) => {
    const m = r.meta && r.meta.v === 1 && kindOf(r.meta.kind) ? r.meta : null;
    const flags = { noWeapons: !!r.noWeapons, noAntiwarp: !!r.noAntiwarp, noFlagDrops: !!r.noFlagDrops };
    if (!m) return { kind: "foreign", name: r.name, region: r, ...flags, ...bbox(r.tiles) };
    const shape = m.kind === "route" && Array.isArray(m.points) ? "path" : kindOf(m.kind).shape;
    const l = { kind: m.kind, name: r.name };
    if (Number.isInteger(m.team)) l.team = m.team;
    if (Number.isInteger(m.index)) l.index = m.index;
    if (shape === "point") Object.assign(l, { x: clampTile(m.x), y: clampTile(m.y), r: Math.max(0, Math.round(+m.r || 0)) });
    else if (shape === "tile") Object.assign(l, { x: clampTile(m.x), y: clampTile(m.y) });
    else if (shape === "path") {
      const points = (Array.isArray(m.points) ? m.points : []).filter((p) => Array.isArray(p) && p.length === 2).map(([x, y]) => [clampTile(x), clampTile(y)]);
      const stops = (Array.isArray(m.stops) ? m.stops : []).filter((i) => Number.isInteger(i) && i >= 0 && i < points.length);
      Object.assign(l, { points, stops, ...pathBox(points) });
    }
    else Object.assign(l, bbox(r.tiles), flags);
    return l;
  });
}

/** Regions for labels, in order, with names the zone can tell apart (Elvl.uniqueNames). */
export function toRegions(labels) {
  const regs = labels.map((l) => {
    if (l.kind === "foreign") return { ...l.region, name: l.name, noWeapons: !!l.noWeapons, noAntiwarp: !!l.noAntiwarp, noFlagDrops: !!l.noFlagDrops };
    const meta = { v: 1, kind: l.kind };
    if (l.team != null) meta.team = l.team;
    if (l.index != null) meta.index = l.index;
    const shape = shapeOf(l);
    if (shape === "path") {
      meta.points = l.points; meta.stops = l.stops;
      return { name: l.name, tiles: pathTiles(l.points), meta };
    }
    if (shape === "point" || shape === "tile") {
      meta.x = l.x; meta.y = l.y;
      if (shape === "point") meta.r = l.r;
      return { name: l.name, tiles: new Set([l.y * N + l.x]), meta };
    }
    return { name: l.name, tiles: Elvl.rect(l.x, l.y, l.w, l.h), meta, base: l.kind === "base",
      noWeapons: !!l.noWeapons, noAntiwarp: !!l.noAntiwarp, noFlagDrops: !!l.noFlagDrops };
  });
  return Elvl.uniqueNames(regs);
}

/** The prefix to save: the map's own with its regions replaced by the labels'. A map that had no
    regions and has no labels keeps its prefix as it is. `bmp`: Continuum's classic tiles.bm2, for a map
    without a tileset of its own (regions ride on a tileset). Throws when that is needed and missing. */
export function prefixWith(prefix, labels, bmp) {
  if (!labels.length && !Elvl.regions(prefix).length) return prefix;
  return Elvl.withRegions(prefix, toRegions(labels), { bmp });
}

/** The arena settings the spawn labels stand for, in tiles. Balls are numbered in order (a zone stops
    reading ball spawns at the first gap). Teams 0 to 3 as the zone numbers them. */
export function spawnSettings(labels) {
  const out = {}, put = (k, v) => { out[k] = String(Math.round(+v || 0)); };
  for (const l of labels.filter((x) => x.kind === "spawn" && x.team >= 0 && x.team <= 3)) {
    put(`Spawn:Team${l.team}-X`, l.x); put(`Spawn:Team${l.team}-Y`, l.y); put(`Spawn:Team${l.team}-Radius`, l.r);
  }
  const flag = labels.find((x) => x.kind === "flagspawn");
  if (flag) { put("Flag:SpawnX", flag.x); put("Flag:SpawnY", flag.y); put("Flag:SpawnRadius", flag.r); }
  labels.filter((x) => x.kind === "ballspawn").sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).slice(0, 8).forEach((b, i) => {
    const k = i === 0 ? "" : String(i);
    put(`Soccer:SpawnX${k}`, b.x); put(`Soccer:SpawnY${k}`, b.y); put(`Soccer:SpawnRadius${k}`, b.r);
  });
  return out;
}

/** A new label of `kind` at tile (x, y), numbered after those of its kind in `labels`. */
export function create(kind, x, y, labels = []) {
  const n = (k) => labels.filter((l) => l.kind === k).length;
  if (kind === "spawn") {
    const t = [0, 1, 2, 3].find((i) => !labels.some((l) => l.kind === "spawn" && l.team === i)) ?? 0;
    return { kind, team: t, name: `${TEAMS[t]} spawn`, x, y, r: 3 };
  }
  if (kind === "flagspawn") return { kind, name: "Flag spawn area", x, y, r: 10 };
  if (kind === "ballspawn") return { kind, index: n(kind), name: `Ball ${n(kind) + 1}`, x, y, r: 2 };
  if (kind === "base") {
    const t = Math.min(3, n(kind));
    return { kind, team: t, name: `${TEAMS[t]} base`, x, y, w: 1, h: 1, noWeapons: false, noAntiwarp: false, noFlagDrops: false };
  }
  if (kind === "flagspot") { const t = Math.min(3, n(kind)); return { kind, team: t, index: n(kind), name: `${TEAMS[t]} flag`, x, y }; }
  if (kind === "route") { const k = labels.filter((l) => l.kind === "route" && !isPath(l)).length; return { kind, index: k + 1, name: `Route ${k + 1}`, x, y, r: 0 }; }
  if (kind === "stage") {
    const t = labels.filter((l) => l.kind === "stage" && (l.index ?? 0) === 0).length % 2;
    return { kind, team: t, index: 0, name: `${TEAMS[t]} stage 0`, x, y, r: 3 };
  }
  return { kind: "area", name: `Area ${n("area") + 1}`, x, y, w: 1, h: 1, noWeapons: true, noAntiwarp: false, noFlagDrops: false };
}

const segDist = (x, y, [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, t = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};

/** The topmost label at tile (x, y), or -1. */
export function hit(labels, x, y) {
  for (let i = labels.length - 1; i >= 0; i--) {
    const l = labels[i], shape = shapeOf(l);
    if (shape === "point" && Math.hypot(x - l.x, y - l.y) <= Math.max(1.5, l.r || 0)) return i;
    if (shape === "tile" && Math.abs(x - l.x) <= 1 && Math.abs(y - l.y) <= 1) return i;
    if ((shape === "rect" || shape === "foreign") && x >= l.x && y >= l.y && x < l.x + l.w && y < l.y + l.h) return i;
    if (shape === "path" && l.points.some(([px, py], k) => k && segDist(x, y, l.points[k - 1], [px, py]) <= 2)) return i;
  }
  return -1;
}

/** The map's classic flag tiles (170): where a classic map keeps its flags, as [x, y]. */
export function flagTiles(grid) {
  const out = [];
  if (grid) for (let i = 0; i < grid.length; i++) if (grid[i] === FLAG_TILE) out.push([i % N, Math.floor(i / N)]);
  return out;
}

/** Flag spots for the classic flag tiles no flag spot is on yet, numbered after the existing ones. They
    belong to no team ("Flag 1"…): a turf map's flags are anyone's; a team can be given in the form. */
export function flagSpotsFromTiles(labels, grid) {
  const have = new Set(labels.filter((l) => l.kind === "flagspot").map((l) => l.y * N + l.x));
  const out = [];
  for (const [x, y] of flagTiles(grid)) {
    if (have.has(y * N + x)) continue;
    const { team, ...l } = create("flagspot", x, y, [...labels, ...out]);
    out.push({ ...l, name: `Flag ${l.index + 1}` });
    have.add(y * N + x);
  }
  return out;
}

/** A route label's point `k` as the panel's point editor edits it: moved to (x, y), its checkpoint
    flag set or cleared. The patch for a route label: its points and stops, and the box it now spans. */
export function editRoutePoint(l, k, x, y, stop) {
  const points = l.points.map((p, j) => (j === k ? [clampTile(x), clampTile(y)] : p));
  const stops = l.stops.filter((j) => j !== k);
  if (stop) stops.push(k);
  return { points, stops: stops.sort((a, b) => a - b), ...pathBox(points) };
}

export const colorOf = (l) => (l.kind === "spawn" || l.kind === "base" || l.kind === "stage" ? TEAM_COLORS[l.team ?? 0]
  : l.kind === "flagspawn" ? "#facc15" : l.kind === "ballspawn" ? "#c4b5fd" : l.kind === "area" ? "#4ade80"
  : l.kind === "flagspot" ? "#ffcf7a" : l.kind === "route" ? (isPath(l) ? "#a78bfa" : "#f0abfc") : "#94a3b8");

/** Draws the labels over the map: s = pixels per tile, (ox, oy) = where tile 0,0 is. */
export function drawLabels(ctx, labels, s, ox, oy, sel = -1, dpr = 1) {
  ctx.save();
  ctx.font = `${Math.round(12 * dpr)}px "Inter Tight", system-ui, sans-serif`;
  ctx.textBaseline = "top";
  labels.forEach((l, i) => {
    const c = colorOf(l), on = i === sel;
    ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = (on ? 3 : 2) * dpr;
    let tx, ty;
    const shape = shapeOf(l);
    if (shape === "point") {
      const cx = ox + (l.x + 0.5) * s, cy = oy + (l.y + 0.5) * s, rad = Math.max(6 * dpr, (l.r || 0) * s);
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 3 * dpr, 0, Math.PI * 2); ctx.fill();
      tx = cx - rad; ty = cy + rad + 2;
    } else if (shape === "tile") {
      const x = ox + l.x * s, y = oy + l.y * s, z = Math.max(s, 10 * dpr);
      ctx.beginPath(); ctx.moveTo(x, y + z); ctx.lineTo(x, y); ctx.lineTo(x + z, y + z * 0.3); ctx.lineTo(x, y + z * 0.6); ctx.fill();
      tx = x; ty = y + z + 2;
    } else if (shape === "path") {
      const P = l.points.map(([x, y]) => [ox + (x + 0.5) * s, oy + (y + 0.5) * s]);
      ctx.beginPath(); P.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      for (const k of l.stops) { const [x, y] = P[k] || []; if (x != null) { ctx.beginPath(); ctx.arc(x, y, 5 * dpr, 0, Math.PI * 2); ctx.fill(); } }
      [tx, ty] = P.length ? [P[0][0] + 6, P[0][1] + 6] : [ox, oy];
    } else {
      ctx.setLineDash(shape === "foreign" ? [2 * dpr, 4 * dpr] : [6 * dpr, 4 * dpr]);
      ctx.strokeRect(ox + l.x * s, oy + l.y * s, l.w * s, l.h * s);
      ctx.setLineDash([]);
      tx = ox + l.x * s + 3; ty = oy + l.y * s + 3;
    }
    if (on) { ctx.strokeStyle = "#06070B"; ctx.lineWidth = 3 * dpr; ctx.strokeText(l.name, tx, ty); }
    ctx.fillStyle = c; ctx.fillText(l.name, tx, ty);
  });
  ctx.restore();
}

/* ------------------------------------------------------------ the panel (browser) */

/** The Game labels panel in `host`. hooks: { labels(), set(next, note), selected(), select(i),
    armed(), arm(kind), editing(), setEditing(on), grid(), redraw() }. Returns { render }. */
export function mountPanel(host, hooks) {
  const doc = host.ownerDocument;
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const editBox = el("input"); editBox.type = "checkbox"; editBox.id = "lbl-edit";
  const editLabel = el("label", "lbtoggle"); editLabel.append(editBox, " Edit labels on the map");
  const add = el("select"); add.id = "lbl-add"; add.setAttribute("aria-label", "Add a label");
  add.append(new Option("+ Add a label…", ""), ...KINDS.map((k) => new Option(k.name, k.id)));
  const list = el("ul", "lblist");
  const hint = el("p", "hint lbhint");
  const form = el("div", "lbform");
  const counts = el("p", "hint lbcounts");
  const fromFlags = el("button", "lbflags", "");
  fromFlags.type = "button";
  host.replaceChildren(editLabel, add, hint, list, form, counts, fromFlags);

  editBox.addEventListener("change", () => { hooks.setEditing(editBox.checked); if (!editBox.checked) hooks.arm(null); render(); });
  add.addEventListener("change", () => { hooks.arm(add.value || null); render(); });
  fromFlags.addEventListener("click", () => {
    const more = flagSpotsFromTiles(hooks.labels(), hooks.grid());
    if (more.length) hooks.set([...hooks.labels(), ...more], `Marked ${more.length} flag tile${more.length === 1 ? "" : "s"} as flag spots.`);
  });

  /** Replaces label i with a changed copy, as one undoable change. */
  const change = (i, patch, note) => {
    const next = hooks.labels().map((l, k) => (k === i ? { ...l, ...patch } : l));
    hooks.set(next, note);
  };

  function render() {
    const labels = hooks.labels(), sel = hooks.selected(), armed = hooks.armed();
    editBox.checked = hooks.editing();
    add.value = armed || "";
    list.replaceChildren(...labels.map((l, i) => {
      const dot = el("span", "lbdot");
      dot.style.background = colorOf(l); // a style property: the site's CSP blocks style attributes
      const b = el("button", i === sel ? "lbitem on" : "lbitem");
      b.type = "button";
      b.setAttribute("aria-pressed", String(i === sel));
      b.append(dot, el("span", "lbname", l.name), el("span", "lbkind", l.kind === "foreign" ? "Region" : isPath(l) ? "Escort route" : kindOf(l.kind).name));
      b.addEventListener("click", () => { hooks.select(i === sel ? -1 : i); render(); hooks.redraw(); });
      const li = el("li");
      li.append(b);
      return li;
    }));
    if (!labels.length) list.append(el("li", "hint", "No labels yet. Add one, then click or drag on the map."));
    const k = armed && kindOf(armed);
    hint.textContent = k ? `${k.hint} ${k.shape === "rect" ? "Drag a rectangle on the map." : k.shape === "point" ? "Click the map, then drag out its radius." : "Click the map."} Esc stops.`
      : hooks.editing() ? "Drag a label to move it. Delete removes the selected one; Undo brings it back." : "";
    renderForm(labels[sel], sel);
    const g = hooks.grid();
    let flags = 0, goals = 0;
    if (g) for (const t of g) { if (t === FLAG_TILE) flags++; else if (t === GOAL_TILE) goals++; }
    const foreign = labels.filter((l) => l.kind === "foreign").length, own = labels.length - foreign;
    counts.textContent = `On this map: ${own} label${own === 1 ? "" : "s"} · ${flags} flag tile${flags === 1 ? "" : "s"} · ${goals} goal tile${goals === 1 ? "" : "s"}`
      + (foreign ? ` · ${foreign} region${foreign === 1 ? "" : "s"} from another editor (kept)` : "");
    const unmarked = flagSpotsFromTiles(labels, g).length;
    fromFlags.hidden = !unmarked;
    fromFlags.textContent = `Mark the map's ${unmarked} flag tile${unmarked === 1 ? "" : "s"} as flag spots`;
  }

  function renderForm(l, i) {
    if (!l) { form.replaceChildren(); return; }
    const row = (label, input) => { const r = el("label", "lbrow"); r.append(el("span", "", label), input); return r; };
    const name = el("input"); name.value = l.name; name.maxLength = 40; name.setAttribute("aria-label", "Label name");
    name.addEventListener("change", () => { const v = name.value.trim(); if (v && v !== l.name) change(i, { name: v }, "Label renamed."); });
    const rows = [row("Name", name)];
    if (l.kind === "spawn" || l.kind === "base" || l.kind === "stage" || l.kind === "flagspot") {
      const team = el("select"); team.setAttribute("aria-label", "Team");
      // a flag spot may belong to no team (a turf flag, or one marked from the map's flag tiles)
      if (l.kind === "flagspot") team.append(new Option("No team", ""));
      TEAMS.forEach((t, k) => team.append(new Option(`${t} (team ${k})`, String(k))));
      team.value = l.team == null && l.kind === "flagspot" ? "" : String(l.team ?? 0);
      team.addEventListener("change", () => {
        if (team.value === "") hooks.set(hooks.labels().map((v, k) => { if (k !== i) return v; const { team: _, ...rest } = v; return rest; }), "Team changed.");
        else change(i, { team: +team.value }, "Team changed.");
      });
      rows.push(row("Team", team));
    }
    const num = (label, key, min, max) => {
      const n = el("input"); n.type = "number"; n.min = String(min); n.max = String(max); n.value = String(l[key] ?? 0);
      n.setAttribute("aria-label", label);
      n.addEventListener("change", () => change(i, { [key]: Math.max(min, Math.min(max, Math.round(+n.value) || 0)) }));
      return row(label, n);
    };
    const shape = shapeOf(l);
    if (shape === "point" && l.kind === "route") rows.push(num("Order", "index", 1, 99));
    if (l.kind === "stage") rows.push(num("Stage", "index", 0, 20));
    if (shape === "point") rows.push(num("Radius", "r", 0, 200), el("p", "hint", `At ${l.x}, ${l.y} (tiles).`));
    if (shape === "tile") rows.push(el("p", "hint", `At ${l.x}, ${l.y} (tiles).`));
    if (shape === "rect") rows.push(num("Width", "w", 1, N), num("Height", "h", 1, N), el("p", "hint", `From ${l.x}, ${l.y} (tiles).`));
    if (shape === "foreign") rows.push(el("p", "hint", `A region from another editor, ${l.w}×${l.h} tiles from ${l.x}, ${l.y}. Its shape is kept.`));
    if (shape === "path") {
      const pick = el("select");
      l.points.forEach((_, k) => pick.append(new Option(String(k + 1), String(k))));
      const x = el("input"), y = el("input"), stop = el("input");
      for (const n of [x, y]) { n.type = "number"; n.min = "0"; n.max = String(N - 1); }
      stop.type = "checkbox";
      const show = () => {
        const k = Number(pick.value);
        [x.value, y.value] = l.points[k];
        stop.checked = l.stops.includes(k);
      };
      pick.addEventListener("change", show);
      const apply = el("button", "btn btn-sm", "Update point");
      apply.type = "button";
      apply.addEventListener("click", () => {
        const k = Number(pick.value);
        change(i, editRoutePoint(l, k, x.value, y.value, stop.checked), "Route updated.");
      });
      if (l.points.length) {
        show();
        rows.push(row("Route point", pick), row("X", x), row("Y", y), row("Checkpoint", stop), apply);
      }
    }
    if (shape === "rect" || shape === "foreign") {
      const sw = el("div", "lbrules");
      for (const [key, text] of RULES) {
        const c = el("input"); c.type = "checkbox"; c.checked = !!l[key];
        c.addEventListener("change", () => change(i, { [key]: c.checked }));
        const lab = el("label", "hint"); lab.append(c, ` ${text}`);
        sw.append(lab);
      }
      const r = el("div", "lbrow"); r.append(el("span", "", "Inside"), sw);
      rows.push(r);
    }
    const del = el("button", "", "Delete label"); del.type = "button";
    del.addEventListener("click", () => { hooks.select(-1); hooks.set(hooks.labels().filter((_, k) => k !== i), "Label deleted. Undo brings it back."); });
    form.replaceChildren(...rows, del);
  }

  render();
  return { render };
}
