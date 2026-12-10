/* The game mode wizard: how an arena's owner adds a game mode, or any feature the zone lists for
   owners, to their arena (My zones → Owned arenas → Change an arena → Features → Add).

   It opens with "First time?":
   - Yes: one step at a time;
   - No: every step on one page;
   - "I know what I'm doing": the full form, as the Add part has always had it.

   The steps:
   - the mode, a picture and a line each, from those the arena may take (the operator's owner list
     and the catalogue);
   - a step for each of the module's setting groups, the settings its publisher lets owners set;
   - the Map step, only when the mode has map-bound settings: the arena's own map, from
     map-place.js, as the owner form places them, with a check of the map before install;
   - a Review, a plain summary of what will be set, then Install.

   zone-owner-features.js shows it and gives it its form (fieldsForm), the arena's map and the
   install. The pure parts below have no DOM. Text from a zone or the catalogue is only ever set as
   textContent. */

import { defaultText } from "./zone-features.js";
import { pathWalls, parseRect, rectWords, stagedNames, stagedWords } from "./map-place.js";
import { valueWords, placedValues, placedWords, needsPlacing } from "./zone-owner-features.js";

/* ------------------------------------------------------------ pure parts */

/** The opening question's answers, in order: { id, label, words }. */
export const EXPERIENCES = [
  { id: "steps", label: "Yes", words: "One step at a time, with what each choice does. Every setting starts at the mode's own value." },
  { id: "page", label: "No", words: "Every step on one page, defaults filled in." },
  { id: "full", label: "I know what I'm doing", words: "The full form: every setting at once." },
];

/** The pictures the site has for game modes, by feature id; any other feature gets the plain one. */
const PICTURES = {
  "foundation.ctf": "ctf",
  "foundation.duel": "duel",
  "foundation.hold-base": "hold-base",
  "foundation.escort": "escort",
};

/** The picture of a mode: a path under /static/modes/. */
export function modePicture(id) {
  return `/static/modes/${PICTURES[id] || "mode"}.svg`;
}

/** A step's question, by the module's group name; another group is asked by its own name. */
const QUESTIONS = {
  teams: "Who plays against whom?",
  rules: "How is a round won?",
  timing: "How long does each part take?",
  time: "How long does each part take?",
  scoring: "What scores?",
  map: "Where on the map?",
};

/** The steps for a mode's owner fields: one per group, in the order the module first uses each,
    then the Map step: { id, title, question, fields, map }. The Map step has the map-bound fields
    and the rest of the module's "Map" group, and is there only when some field is map-bound. A
    field with no group is in "Settings". Advanced fields come last in their step. */
export function modeSteps(fields) {
  const list = Array.isArray(fields) ? fields : [];
  const hasMap = list.some((f) => f && f.map);
  const groups = new Map();
  const mapStep = { id: "map", title: "Map", question: QUESTIONS.map, fields: [], map: true };
  for (const f of list) {
    if (!f) continue;
    const g = typeof f.group === "string" && f.group.trim() ? f.group.trim() : "Settings";
    if (hasMap && (f.map || g.toLowerCase() === "map")) { mapStep.fields.push(f); continue; }
    const id = `g-${g.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "settings"}`;
    if (!groups.has(id)) groups.set(id, { id, title: g, question: QUESTIONS[g.toLowerCase()] || g, fields: [], map: false });
    groups.get(id).fields.push(f);
  }
  const later = (s) => ({ ...s, fields: [...s.fields.filter((f) => !f.advanced), ...s.fields.filter((f) => f.advanced)] });
  const steps = [...groups.values()].map(later);
  if (hasMap) steps.push(later(mapStep));
  return steps;
}

/** The step names shown above the steps: "Mode", each step's title, then "Review". Before a mode
    is picked (`steps` null), its steps are not known yet: "Settings" stands for them. */
export function stepNames(steps) {
  if (!steps) return ["Mode", "Settings", "Review"];
  return ["Mode", ...steps.map((s) => s.title), "Review"];
}

const lower = (s) => String(s).toLowerCase();

/** The map's region named `name` (any case), or null. */
function regionNamed(map, name) {
  const n = lower(String(name || "").trim());
  return n && map && Array.isArray(map.regions) ? map.regions.find((r) => lower(r.name) === n) || null : null;
}

/** A region of the map that matches a field by name (its key or its label, any case): the one an
    owner probably means when the box is empty, or null. */
export function matchingRegion(f, map) {
  return regionNamed(map, f && f.key) || regionNamed(map, f && f.label);
}

/** The map check before install: what is wrong on the arena's map with the placed fields, each
    { key, label, kind, say, region? }. kind "unplaced": a region the mode needs with no region of
    the map and no rectangle (`region` names a map region that matches it by name, to offer);
    "no_region": a name the map has no region of; "walls": a path through walls, said where;
    "wall": a tile on a wall. `texts` are the fields' box texts; `now` the arena's own settings (a
    stops field's path). No map, nothing to check: the zone checks the values against it. */
export function mapProblems(fields, texts, map, now = {}) {
  const out = [];
  if (!map) return out;
  const list = (Array.isArray(fields) ? fields : []).filter((f) => f && f.map);
  const values = placedValues(list, texts || {}, now);
  for (const f of list) {
    const label = f.label || f.key;
    const t = String((texts || {})[f.key] ?? "").trim() || defaultText(f);
    if (f.type === "region") {
      if (!t) {
        if (!needsPlacing(f)) continue;
        const m = matchingRegion(f, map);
        out.push({
          key: f.key, label, kind: "unplaced", region: m ? m.name : "",
          say: m
            ? `${label} is not set. This map has a region called ${m.name}: use it, or drag a rectangle on the map.`
            : map.regions.length
              ? `${label} is not set, and no region of this map is picked for it. Click one, or drag a rectangle on the map.`
              : `${label} is not set, and this map has no regions. Drag a rectangle on the map to mark it.`,
        });
      } else if (!parseRect(t) && !/^\s*rect:/i.test(t) && !regionNamed(map, t)) {
        out.push({ key: f.key, label, kind: "no_region", say: `${label}: this map has no region called ${t}. Pick one of its regions, or drag a rectangle.` });
      }
    }
    if (f.type === "staged_regions") {
      if (!t) {
        if (!needsPlacing(f)) continue;
        const m = matchingRegion(f, map);
        out.push({
          key: f.key, label, kind: "unplaced", region: m ? m.name : "",
          say: m
            ? `${label} is not set. This map has a region called ${m.name}: use it, or click regions and drag rectangles on the map, a stage at a time.`
            : `${label} is not set. Click regions or drag rectangles on the map, a stage at a time.`,
        });
        continue;
      }
      const missing = stagedNames(t).flat().filter((n) => n && !n.startsWith("rect:") && !regionNamed(map, n));
      if (missing.length) out.push({ key: f.key, label, kind: "no_region", say: `${label}: this map has no ${missing.length === 1 ? "region" : "regions"} called ${missing.join(", ")}. Pick its regions, or drag rectangles.` });
    }
    if (f.type === "regions" && t) {
      const missing = t.split(",").map((n) => n.trim()).filter((n) => n && !regionNamed(map, n));
      if (missing.length) out.push({ key: f.key, label, kind: "no_region", say: `${label}: this map has no ${missing.length === 1 ? "region" : "regions"} called ${missing.join(", ")}.` });
    }
    if (f.type === "path" && Array.isArray(values[f.key])) {
      const w = pathWalls(values[f.key], map.walls);
      if (w.length) {
        out.push({
          key: f.key, label, kind: "walls",
          say: `${label} crosses ${w.length} wall ${w.length === 1 ? "tile" : "tiles"}, first at ${w[0][0]}, ${w[0][1]}: ships can't fly through. Move a point so each leg goes round the walls.`,
        });
      }
    }
    if (f.type === "point" && Array.isArray(values[f.key])) {
      const [x, y] = values[f.key];
      if (map.walls && map.walls.has(y * 1024 + x)) out.push({ key: f.key, label, kind: "wall", say: `${label} is on a wall tile, at ${x}, ${y}. Pick an open tile.` });
    }
  }
  return out;
}

/** Whether a map problem stops the install: a region the mode needs, or one the map lacks. Walls
    under a path are said, and the owner may go on (the zone has the last word). */
export const stopsInstall = (p) => p.kind === "unplaced" || p.kind === "no_region";

/** One field's line in the summary: "Label: value", its default said as such, a placed one in
    words (a rectangle's tiles, a path's length). */
export function summaryLine(f, text, value, walls = null) {
  const label = f.label || f.key;
  const t = String(text ?? "").trim();
  if (!t) {
    const d = defaultText(f);
    return d ? `${label}: ${valueWords(f, d)} (the mode's own)` : `${label}: not set`;
  }
  if (f.map) {
    const r = f.type === "region" ? parseRect(t) : null;
    if (r) return `${label}: a rectangle, ${rectWords(r)}`;
    const placed = placedWords(f, value, walls);
    if (f.type === "path" && placed) return `${label}: ${placed}`;
    if (f.type === "region") return `${label}: the region ${t}`;
    if (f.type === "staged_regions" && Array.isArray(value)) {
      return `${label}: ${value.length === 1 ? "one stage" : `${value.length} stages`}, ${stagedWords(value)}`;
    }
    if (f.type === "point" && Array.isArray(value)) return `${label}: tile ${value[0]}, ${value[1]}`;
    if (f.type === "stops" && Array.isArray(value)) return `${label}: ${value.length === 1 ? "point" : "points"} ${value.map((i) => i + 1).join(", ")} of the path`;
  }
  return `${label}: ${valueWords(f, t)}`;
}

/** The Review's summary: a lead sentence and, for each step, its lines. `texts` the fields' box
    texts. { lead, parts: [{ title, lines }], changed } where `changed` counts the settings set
    away from the mode's own values. */
export function modeSummary(entry, steps, texts, { arena = "", walls = null, now = {} } = {}) {
  const name = (entry && (entry.name || entry.id)) || "This mode";
  const all = (steps || []).flatMap((s) => s.fields);
  const values = placedValues(all, texts || {}, now);
  let changed = 0;
  const parts = (steps || []).map((s) => ({
    title: s.title,
    lines: s.fields.map((f) => {
      const t = String((texts || {})[f.key] ?? "").trim();
      if (t && t !== defaultText(f)) changed++;
      return summaryLine(f, t, values[f.key], walls);
    }),
  })).filter((p) => p.lines.length);
  const set = changed === 0 ? "every setting at the mode's own value" : `${changed} ${changed === 1 ? "setting" : "settings"} of yours, the rest at the mode's own values`;
  const lead = `${name}${arena ? ` in ${arena}` : ""}, with ${set}.${entry && entry.summary ? ` ${entry.summary}` : ""}`;
  return { lead, parts, changed };
}

/* ------------------------------------------------------------ the wizard */

/** Shows the wizard in `box` (the Features part's Add). `ctx`:
    - el(tag, cls, text), button(text, cls?), say(node, text, kind?), msg: the part's status line;
    - arena: the arena's name; entries: the catalogue entries the owner may add;
    - fieldsOf(entry) → { fields, elsewhere } | null: its owner fields;
    - fieldsForm(fields, now, idPrefix, { required }) → { form, read() → { typed, bad }, inputOf(key) };
    - arenaMap() → Promise<{ map, note }>;
    - install(entry, typed, fields, buttonEl) → Promise: asks the zone and says how it went;
    - full(box, preselect): draws the full form (the answer "I know what I'm doing").
    Returns { pick(id) }: picks that mode, as the hidden picker (a link's "&add=") does. */
export function showModeWizard(box, ctx) {
  const { el, button, say, msg, arena, entries } = ctx;
  const state = { how: "", entry: null, step: 0, forms: [], warned: "" };
  const top = el("div", "mw");
  // The deep link's picker: openOwnerPart (zone-owner.js) picks the feature an "&add=" link names
  // with the Add part's first <select>. Hidden; the cards are what people use.
  const hook = el("select", "mw-hook");
  hook.hidden = true;
  hook.setAttribute("aria-hidden", "true");
  hook.tabIndex = -1;
  for (const e of entries) {
    const o = el("option", "", e.name || e.id);
    o.value = e.id;
    hook.append(o);
  }
  hook.addEventListener("change", () => pick(hook.value));
  const body = el("div", "mw-body");
  box.append(hook, top, body);

  const entryOf = (id) => entries.find((e) => e.id === id) || null;

  function pick(id) {
    const e = entryOf(id);
    if (!e) return;
    state.entry = e;
    state.forms = [];
    if (!state.how) { ask(); return; }
    if (state.how === "full") { showFull(); return; }
    state.step = 1;
    draw();
  }

  /** The opening question. */
  function ask() {
    top.replaceChildren();
    body.replaceChildren();
    const q = el("div", "mw-ask");
    const h = el("h5", "h3", "First time adding a game mode?");
    h.setAttribute("tabindex", "-1");
    q.append(h);
    if (state.entry) q.append(el("p", "hint", `You picked ${state.entry.name || state.entry.id}.`));
    const opts = el("div", "mw-how");
    for (const x of EXPERIENCES) {
      const b = button(x.label, "mw-how-btn");
      b.append(el("span", "mw-how-words", x.words));
      b.setAttribute("aria-label", `${x.label}: ${x.words}`);
      b.addEventListener("click", () => choose(x.id));
      opts.append(b);
    }
    q.append(opts, el("p", "hint", "You can change this as you go."));
    body.append(q);
  }

  function choose(how) {
    state.how = how;
    state.forms = [];
    if (how === "full") { showFull(); return; }
    state.step = state.entry ? 1 : 0;
    draw();
  }

  /** The switch under the title: the other two ways. */
  function switcher() {
    const p = el("p", "mw-switch");
    const other = EXPERIENCES.filter((x) => x.id !== state.how);
    p.append(el("span", "hint", "Show it "));
    other.forEach((x, i) => {
      const b = button({ steps: "a step at a time", page: "on one page", full: "as the full form" }[x.id], "btn btn-text mw-switch-btn");
      b.addEventListener("click", () => choose(x.id));
      if (i) p.append(el("span", "hint", " or "));
      p.append(b);
    });
    return p;
  }

  function showFull() {
    top.replaceChildren(switcher());
    body.replaceChildren();
    ctx.full(body, state.entry ? state.entry.id : "");
  }

  /** The steps of the picked mode, or none before one is picked. */
  const steps = () => {
    const of = state.entry ? ctx.fieldsOf(state.entry) : null;
    return of ? modeSteps(of.fields) : [];
  };
  const elsewhere = () => {
    const of = state.entry ? ctx.fieldsOf(state.entry) : null;
    return of ? of.elsewhere : [];
  };

  /** Each step's form, made once per mode so what was typed stays as the owner moves about. */
  function formOf(i, s) {
    if (!state.forms[i]) {
      const idp = `mw-${state.entry.id.replace(/[^a-z0-9]+/gi, "-")}-${s.id}`;
      state.forms[i] = ctx.fieldsForm(s.fields, {}, idp, { required: true });
    }
    return state.forms[i];
  }
  const typedAll = () => Object.assign({}, ...state.forms.filter(Boolean).map((f) => f.read().typed));

  function draw() {
    top.replaceChildren(switcher());
    body.replaceChildren();
    if (state.how === "page") drawPage(); else drawStep();
  }

  /** The step names, the current one marked. */
  function stepper(list, at) {
    const ol = el("ol", "mw-steps");
    stepNames(state.entry ? list : null).forEach((n, i) => {
      const li = el("li", i === at ? "mw-step mw-on" : i < at ? "mw-step mw-done" : "mw-step");
      li.append(el("span", "mw-num", String(i + 1)), el("span", "mw-name", n));
      if (i === at) li.setAttribute("aria-current", "step");
      ol.append(li);
    });
    return ol;
  }

  /** The mode cards. `then` runs after a pick. */
  function modeCards(then) {
    const wrap = el("div", "mw-modes");
    wrap.setAttribute("role", "list");
    for (const e of entries) {
      const card = button("", "mw-card");
      card.setAttribute("role", "listitem");
      card.setAttribute("aria-pressed", state.entry && state.entry.id === e.id ? "true" : "false");
      card.setAttribute("aria-label", `${e.name || e.id}${e.summary ? `: ${e.summary}` : ""}`);
      const img = el("img", "mw-pic");
      img.setAttribute("src", modePicture(e.id));
      img.setAttribute("alt", "");
      img.setAttribute("width", "160");
      img.setAttribute("height", "90");
      card.append(img, el("span", "mw-card-name", e.name || e.id), el("span", "mw-card-line", e.summary || ""));
      card.addEventListener("click", () => {
        state.entry = e;
        state.forms = [];
        then();
      });
      wrap.append(card);
    }
    return wrap;
  }

  /** One step at a time. */
  function drawStep() {
    const list = steps();
    const at = Math.min(state.step, list.length + 1);
    body.append(stepper(list, at));
    const sec = el("div", "mw-page");
    body.append(sec);
    const h = el("h5", "h3");
    h.setAttribute("tabindex", "-1");
    sec.append(h);
    const acts = el("div", "acts mw-acts");
    const back = button("Back", "btn btn-text");
    back.addEventListener("click", () => {
      if (at === 0) { state.how = ""; ask(); return; }
      state.step = at - 1;
      draw();
    });
    if (at === 0) {
      h.textContent = "Which game?";
      sec.append(el("p", "hint", `The modes ${arena} can have, from those the zone's operator lists for owners.`));
      sec.append(modeCards(() => { state.step = 1; draw(); }));
      acts.append(back);
      sec.append(acts);
      h.focus?.();
      return;
    }
    if (at <= list.length) {
      const s = list[at - 1];
      h.textContent = s.question;
      if (s.map) sec.append(el("p", "hint", `Place what ${state.entry.name || state.entry.id} needs on the map of ${arena}. Click a box below, then click or drag on the map.`));
      const { form } = formOf(at - 1, s);
      sec.append(form);
      if (s.fields.some((f) => f.advanced)) sec.append(el("p", "hint", "The last ones are for fine-tuning: most arenas leave them as they are."));
      const checks = el("div", "mw-checks");
      sec.append(checks);
      const next = button(at === list.length ? "Next: Review" : `Next: ${list[at].title}`, "btn btn-primary");
      acts.append(back, next);
      sec.append(acts);
      next.addEventListener("click", async () => {
        const { bad } = formOf(at - 1, s).read();
        // On the Map step the check runs either way, for its ways to fix what is wrong.
        const ok = s.map ? await mapCheck(s, checks) : true;
        if (bad) { say(msg, bad); return; }
        if (!ok) return;
        say(msg, "", "info");
        state.step = at + 1;
        draw();
      });
      h.focus?.();
      return;
    }
    h.textContent = "Ready to add";
    review(sec, list, acts, back);
    h.focus?.();
  }

  /** Every step on one page. */
  function drawPage() {
    const list = steps();
    const page = el("div", "mw-page mw-all");
    body.append(page);
    const h = el("h5", "h3", "Which game?");
    h.setAttribute("tabindex", "-1");
    page.append(h, modeCards(draw));
    if (!state.entry) { h.focus?.(); return; }
    let mapChecks = null, mapStep = null;
    list.forEach((s, i) => {
      const sec = el("section", "mw-sec");
      sec.append(el("h5", "h3", s.question));
      sec.append(formOf(i, s).form);
      if (s.map) { mapChecks = el("div", "mw-checks"); mapStep = s; sec.append(mapChecks); }
      page.append(sec);
    });
    const end = el("section", "mw-sec");
    const go = button("Review", "btn btn-primary");
    const acts = el("div", "acts mw-acts");
    acts.append(go);
    end.append(acts);
    page.append(end);
    go.addEventListener("click", async () => {
      const bad = state.forms.map((f) => f.read().bad).find(Boolean);
      const ok = mapStep ? await mapCheck(mapStep, mapChecks) : true;
      if (bad) { say(msg, bad); return; }
      if (!ok) return;
      say(msg, "", "info");
      const r = el("div", "mw-review");
      const rh = el("h5", "h3", "Ready to add");
      rh.setAttribute("tabindex", "-1");
      r.append(rh);
      end.replaceChildren(r);
      const back = button("Change something", "btn btn-text");
      back.addEventListener("click", () => draw());
      review(r, list, el("div", "acts mw-acts"), back);
      rh.focus?.();
    });
  }

  /** The map check: says each problem in `into`, with a way to fix it. False when one stops the
      install, or when it has just said a warning (walls under a path): the owner goes on with the
      next press, having seen it. */
  async function mapCheck(s, into) {
    const { map } = await ctx.arenaMap();
    const typed = typedAll();
    const probs = mapProblems(s.fields, typed, map);
    into.replaceChildren();
    const seen = probs.map((p) => p.say).join("\n");
    if (!probs.length) { state.warned = ""; return true; }
    const ul = el("ul", "mw-problems");
    for (const p of probs) {
      const li = el("li", stopsInstall(p) ? "mw-problem mw-stop" : "mw-problem");
      li.append(el("span", "", p.say));
      const input = findInput(p.key);
      if (p.kind === "unplaced" && p.region && input) {
        const use = button(`Use ${p.region}`, "btn btn-sm");
        use.addEventListener("click", () => {
          input.value = p.region;
          input.dispatchEvent(new Event("input"));
          into.replaceChildren();
        });
        li.append(use);
      }
      if (input && p.kind !== "walls") {
        const draw = button(p.kind === "wall" ? "Pick another tile" : "Draw it on the map", "btn btn-sm");
        draw.addEventListener("click", () => {
          place(input);
          li.className = "mw-problem mw-doing";
          li.replaceChildren(el("span", "", p.kind === "wall"
            ? `Click an open tile on the map for ${p.label}, then go on.`
            : `Drag a rectangle on the map for ${p.label}, or click one of its regions, then go on.`));
        });
        li.append(draw);
      } else if (input) {
        const fix = button(`Move ${p.label}`, "btn btn-sm");
        fix.addEventListener("click", () => place(input));
        li.append(fix);
      }
      ul.append(li);
    }
    into.append(ul);
    const stop = probs.some(stopsInstall);
    if (stop) { say(msg, "The map needs a look first: see under the map."); state.warned = ""; return false; }
    into.append(el("p", "hint", "You can go on as it is; the zone checks it again. Press the button again to go on."));
    if (state.warned === seen) return true;
    state.warned = seen;
    return false;
  }

  /** The box of field `key` in the wizard's forms. */
  function findInput(key) {
    for (const f of state.forms.filter(Boolean)) {
      const box = f.inputOf ? f.inputOf(key) : null;
      if (box) return box;
    }
    return null;
  }

  /** Makes `input` the box map clicks set, and brings the map into view. */
  function place(input) {
    input.focus?.();
    input.dispatchEvent(new Event("focus"));
    input.closest?.("form")?.querySelector?.("canvas")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }

  /** The Review: the summary and Install. */
  function review(sec, list, acts, back) {
    const typed = typedAll();
    ctx.arenaMap().then(({ map }) => {
      const sum = modeSummary(state.entry, list, typed, { arena, walls: map ? map.walls : null });
      sec.append(el("p", "mw-lead", sum.lead));
      for (const p of sum.parts) {
        const d = el("div", "mw-part");
        d.append(el("h6", "mw-part-title", p.title));
        const ul = el("ul", "mw-lines");
        for (const l of p.lines) ul.append(el("li", "", l));
        d.append(ul);
        sec.append(d);
      }
      const away = elsewhere();
      if (away.length) sec.append(el("p", "hint", `Set on the zone, not here: ${away.join(", ")}.`));
      sec.append(el("p", "hint", "You can change these settings later from the arena's feature list."));
      const go = button(`Install ${state.entry.name || state.entry.id} in ${arena}`, "btn btn-primary");
      acts.append(back, go);
      sec.append(acts);
      const fields = list.flatMap((s) => s.fields);
      go.addEventListener("click", () => ctx.install(state.entry, typed, fields, go));
    });
  }

  ask();
  return { pick };
}
