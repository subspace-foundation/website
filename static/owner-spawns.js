/* Team spawns an arena owner places on the arena's map, in the Settings editor's Spawns panel
   (owner-settings.js). When the zone's owner_settings list Spawn:TeamN-X, -Y and -Radius, the
   arena's map (get_map) shows a ring per team: pick a team, press where it should spawn, and drag
   out to size the ring (its radius, in tiles). Each value is kept inside that setting's own range
   from owner_settings, and goes into the editor's box for it, which stays editable; nothing is sent
   until the owner saves and applies. An empty X or Y (or 0) means the team has no spawn of its own,
   so it isn't drawn. Text goes in with textContent only. */

import { drawLvl } from "./lvl-view.js";
import { readMap, tileOf } from "./map-place.js";

const KEY = /^team([0-9]+)-(x|y|radius)$/i;
export const COLOURS = ["#ffd24a", "#5ad1ff", "#ff6fa8", "#8be07a", "#c59bff", "#ff9a4d", "#f0f3f8", "#4de0c0"];

/** The teams whose spawn the zone lets owners set: [{team, x, y, radius}], each the setting (or
    undefined) for that part, in team order. Only int settings in section Spawn count. */
export function spawnTeams(settings) {
  const by = new Map();
  for (const s of settings) {
    if (!s || String(s.section).toLowerCase() !== "spawn" || !s.type || s.type.type !== "int") continue;
    const m = KEY.exec(String(s.key));
    if (!m) continue;
    const team = Number(m[1]);
    if (!by.has(team)) by.set(team, { team });
    by.get(team)[m[2].toLowerCase()] = s;
  }
  return [...by.values()].filter((t) => t.x || t.y || t.radius).sort((a, b) => a.team - b.team);
}

/** Whether a setting is one of the spawn settings this panel places. */
export const isSpawnSetting = (s) => !!s && String(s.section).toLowerCase() === "spawn" && KEY.test(String(s.key));

/** `v` kept inside an int setting's range (a whole number); `v` as is when there's no setting. */
export function within(s, v) {
  const n = Math.round(Number(v));
  if (!s || !s.type || s.type.type !== "int") return n;
  return Math.max(s.type.min, Math.min(s.type.max, n));
}

/** The values a press at tile (x, y) and a release at (rx, ry) give a team: {X, Y, Radius} as text,
    each within its setting's range; Radius only when the team has one and the pointer moved. Parts
    the zone doesn't list are left out. */
export function placeTeam(t, [x, y], release = null) {
  const out = {};
  if (t.x) out.X = String(within(t.x, x));
  if (t.y) out.Y = String(within(t.y, y));
  if (t.radius && release && (release[0] !== x || release[1] !== y)) {
    out.Radius = String(within(t.radius, Math.hypot(release[0] - x, release[1] - y)));
  }
  return out;
}

/** A team's ring from the editor's values: {x, y, r} or null when it has no spawn of its own. */
export function ringOf(t, value) {
  const num = (s) => {
    if (!s) return null;
    const v = value(`${s.section}:${s.key}`);
    return v === "" || v === null || v === undefined || !/^-?[0-9]+$/.test(String(v)) ? null : Number(v);
  };
  const x = num(t.x), y = num(t.y);
  if (!x || !y) return null;
  return { x, y, r: Math.max(0, num(t.radius) ?? 0) };
}

/** Words for a team's spawn. */
export function spawnWords(t, ring) {
  if (!ring) return `Team ${t.team}: no spawn of its own (the zone's default).`;
  return `Team ${t.team}: tile ${ring.x}, ${ring.y}${t.radius ? `, radius ${ring.r} ${ring.r === 1 ? "tile" : "tiles"}` : ""}.`;
}

/** The Spawns panel's placer. ctx: { el, id, button, name (the arena), ask(op, args),
    editor: { get(id), set(section, key, v), watch(fn) } }. Returns the box. */
export function spawnPlacer(settings, ctx) {
  const { el, button, editor } = ctx;
  const teams = spawnTeams(settings);
  const box = el("div", "sp");
  box.append(el("p", "hint", "Pick a team, then press on the map where it spawns and drag out to size its ring. The boxes below fill in; change any value before you save."));
  let active = teams[0];
  const picks = el("div", "sp-teams");
  picks.setAttribute("role", "group");
  picks.setAttribute("aria-label", "Team to place");
  const pickButtons = teams.map((t) => {
    const b = button(`Team ${t.team}`, "btn sp-team");
    b.dataset.team = String(t.team);
    b.style && (b.style.borderColor = COLOURS[t.team % COLOURS.length]);
    b.addEventListener("click", () => { active = t; mark(); });
    return b;
  });
  picks.append(...pickButtons);
  const canvas = el("canvas", "fx-canvas sp-canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `The map of ${ctx.name}, with each team's spawn drawn on it`);
  canvas.hidden = true;
  const note = el("p", "hint sp-note", "Reading the arena's map…");
  const list = el("ul", "sp-list");
  box.append(picks, canvas, note, list);

  let map = null, press = null, drag = null;
  const value = (k) => editor.get(k);

  function mark() {
    for (const b of pickButtons) b.setAttribute("aria-pressed", active && b.dataset.team === String(active.team) ? "true" : "false");
    draw();
  }
  function draw() {
    list.replaceChildren(...teams.map((t) => el("li", "", spawnWords(t, ringOf(t, value)))));
    if (!map || !drawLvl(canvas, map.tiles)) return;
    const g = canvas.getContext && canvas.getContext("2d");
    if (!g || !g.arc) return;
    for (const t of teams) {
      const ring = t === active && drag ? drag : ringOf(t, value);
      if (!ring) continue;
      const c = COLOURS[t.team % COLOURS.length];
      g.strokeStyle = c;
      g.fillStyle = c;
      g.lineWidth = t === active ? 3 : 2;
      g.beginPath();
      g.arc(ring.x + 0.5, ring.y + 0.5, Math.max(ring.r, 1.5), 0, Math.PI * 2);
      g.stroke();
      g.fillRect(ring.x - 2, ring.y - 2, 5, 5);
    }
  }
  const put = (vals) => {
    for (const [part, v] of Object.entries(vals)) {
      const s = active[part.toLowerCase()];
      if (s) editor.set(s.section, s.key, v);
    }
  };

  canvas.addEventListener("pointerdown", (ev) => {
    if (!active) return;
    press = tileOf(canvas, ev);
    if (press && canvas.setPointerCapture && ev.pointerId !== undefined) canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!press) return;
    const at = tileOf(canvas, ev);
    if (!at) return;
    const v = placeTeam(active, press, at);
    drag = { x: Number(v.X ?? press[0]), y: Number(v.Y ?? press[1]), r: Number(v.Radius ?? 0) };
    draw();
  });
  canvas.addEventListener("pointerup", (ev) => {
    if (!press || !active) return;
    const at = tileOf(canvas, ev) || press;
    put(placeTeam(active, press, at));
    press = null; drag = null;
    draw();
  });
  editor.watch(() => draw());

  readMap(ctx.ask, ctx.name).then(({ map: m }) => {
    map = m;
    canvas.hidden = !m;
    note.textContent = m ? `The map of ${ctx.name}.` : "The arena's map could not be read, so type the values below.";
    draw();
  });
  mark();
  return box;
}
