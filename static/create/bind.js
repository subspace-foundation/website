// Values a design takes from the pack's look (pack-format 0.5.0's [[setting]] and [[variant]]): an
// element's field, its shown_if or a sound action's asset may hold a binding instead of a value.
//
//   { look = "<setting key>", default = <the setting's default> }   colour, text, opacity, size, anchor
//   { look = "<key>", team = 1, default = {...} }                    a per_team setting's team 1 (else mine)
//   shown_if = { look = "<key>", equals = <value>, default = <the setting's default> }
//   a rule's cond.look, or an element state's test.look, the same: the rule runs, or the state
//   applies, only while equal (runtime 1.10.0)
//   { set = "<variant set>", file = "flag.png", default = "<the default variant's path>" }
//
// The setting's default is written beside each binding, so design.lua stays plain data and the
// runtime (1.7.0) draws it on a client without oss.look. No DOM here.

/** What each bindable field takes: setting types, or a variant set's files (`set`). */
export const BIND = {
  text: { types: ["text"] },
  title: { types: ["text"] },
  "opts.color": { types: ["color"] },
  "opts.tint": { types: ["color"] },
  "opts.alpha": { types: ["number", "scale"] },
  "opts.scale": { types: ["number", "scale"] },
  anchor: { types: ["anchor"] },
  asset: { set: "image" },
  shown_if: { types: ["bool", "choice", "variant"] },
};
/** A sound action's asset, bound to a variant set's sounds. */
export const SOUND_BIND = { set: "sound" };

/** The runtime that draws bindings. */
export const BIND_RUNTIME = "1.7.0";

const IMAGE = /\.(png|bmp)$/;
const SOUND = /\.(wav|wa2|ogg)$/;

/** Whether `v` is a binding: a table with a setting's `look`, or a variant `set` and `file`. */
export function isBinding(v) {
  return !!v && typeof v === "object" && !Array.isArray(v)
    && (typeof v.look === "string" || (typeof v.set === "string" && typeof v.file === "string"));
}

// A look value as plain JSON: TOML floats (look.js keeps them) as numbers, lists and anchors too.
function plain(v) {
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") {
    if (typeof v.valueOf() === "number") return Number(v);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  }
  return v;
}

/**
 * A value as the stage draws it while the look keeps its defaults: a binding's default (a per_team
 * one for `team`, or team 0), else the value itself.
 */
export function plainValue(v, team = 0) {
  if (!isBinding(v)) return v;
  const d = v.default;
  if (Array.isArray(d)) return d[Math.min(Math.max(0, v.team ?? team), d.length - 1)];
  return d;
}

/** The settings of the look a field can take its value from. */
export function settingsFor(key, look) {
  const types = BIND[key]?.types;
  // A shown_if equals one value, and a per_team setting has one for each team (pack-format's own
  // show_if refuses them too).
  return types ? look.settings.filter((s) => types.includes(s.type) && !(key === "shown_if" && s.per_team)) : [];
}

/** A binding of `key` to setting `s` (`team` picks a per_team setting's team; omitted, mine). */
export function bindTo(s, team = null) {
  return { look: s.key, ...(s.per_team && team !== null ? { team } : {}), default: plain(s.default) };
}

/**
 * The fields to set when a bound field is set here instead: the value it drew while the look kept
 * its defaults, as the field takes it. An anchor becomes its anchor's name, its dx and dy moved into
 * x and y; a text's look tokens become the design's own ({team} is {me.freq}, {player} {me.name};
 * {score}, which the design has no token for, is left out). A panel title fills no tokens, so it
 * drops all three. `e` is the element. { path: value }.
 */
export function unbound(key, b, e) {
  const d = plainValue(b);
  if (key === "anchor") {
    const a = d && typeof d === "object" ? d : {};
    const out = { anchor: anchorName(a) === "top-left" ? undefined : anchorName(a), x: (e.x || 0) + (a.dx || 0), y: (e.y || 0) + (a.dy || 0) };
    // A line's end is from the same base as its start, so the offset moves both.
    if (e.kind === "line") Object.assign(out, { x2: (e.x2 || 0) + (a.dx || 0), y2: (e.y2 || 0) + (a.dy || 0) });
    return out;
  }
  if ((key === "text" || key === "title") && typeof d === "string") {
    return { [key]: d.replace(/\{(team|player|score)\}/g, (_, t) => (key === "title" ? "" : t === "team" ? "{me.freq}" : t === "player" ? "{me.name}" : "")) };
  }
  return { [key]: d };
}

/** shown_if for setting `s`: drawn while its value equals `equals`. */
export function bindShown(s, equals) {
  return { look: s.key, equals, default: plain(s.default) };
}

/** The default (first) variant of `set`, or undefined. */
const defaultOf = (set, look) => look.variants.find((v) => v.set === set);

/**
 * The files a binding of `kind` ("image" or "sound") can pick in each variant set: those of the
 * set's default variant's folder (not in a folder under it), by name. [{ set, file, path }].
 */
export function variantFiles(kind, look, paths) {
  const want = kind === "sound" ? SOUND : IMAGE;
  const out = [];
  for (const set of new Set(look.variants.map((v) => v.set))) {
    const dir = `${defaultOf(set, look).dir}/`;
    for (const p of paths) {
      const file = p.slice(dir.length);
      if (p.startsWith(dir) && !file.includes("/") && want.test(file)) out.push({ set, file, path: p });
    }
  }
  return out;
}

/** A binding to `file` in the variant chosen for `set`, its default the default variant's file. */
export function bindVariant(set, file, look) {
  return { set, file, default: `${defaultOf(set, look).dir}/${file}` };
}

const opt = (key) => key.startsWith("opts.") ? key.slice(5) : null;
const valueAt = (e, key) => (opt(key) ? e.opts?.[opt(key)] : e[key]);

/**
 * Every binding in `design`: [{ id, key, b }] for an element's field (`key` as BIND names it),
 * [{ rule, action, key: "asset", b }] for a sound action's.
 */
export function bindingsOf(design) {
  const out = [];
  for (const e of design.elements || []) {
    for (const key of Object.keys(BIND)) {
      const b = valueAt(e, key);
      if (isBinding(b)) out.push({ id: e.id, key, b });
    }
  }
  (design.rules || []).forEach((r, i) => (r.actions || []).forEach((a, j) => {
    if (a.act === "sound" && isBinding(a.asset)) out.push({ rule: i, action: j, key: "asset", b: a.asset });
  }));
  return out;
}

const TYPE_WORDS = { color: "colour", text: "text", number: "number", scale: "scale", anchor: "anchor",
  bool: "on/off", choice: "choice", variant: "variant", int: "whole number", volume: "volume" };
const a = (word) => `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;
const listOf = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}`);

/**
 * Why a binding of `key` can't take its value from the look now, or null: its setting removed or
 * of another type, its shown_if value no longer one of the setting's, its variant set gone or
 * without the file. `paths` are the pack's files. The runtime then draws the default written.
 */
export function bindingProblem(key, b, look, paths) {
  // A look with a row that doesn't load has no settings to check against: the Look tab says why.
  if (look.problems?.length) return null;
  if (b.set !== undefined) {
    const def = defaultOf(b.set, look);
    if (!def) return `The look has no variant set ${b.set} now, so this draws ${b.default}.`;
    if (!paths.includes(`${def.dir}/${b.file}`)) return `${b.set}'s default variant (${def.dir}) has no ${b.file} now, so this draws ${b.default}.`;
    return null;
  }
  const s = look.settings.find((x) => x.key === b.look);
  if (!s) return `The look has no setting ${b.look} now, so this draws its default.`;
  const types = BIND[key]?.types ?? [];
  if (!types.includes(s.type))
    return `${b.look} is ${a(TYPE_WORDS[s.type])} setting now, and this takes ${a(listOf(types.map((t) => TYPE_WORDS[t])))} one: it draws its default.`;
  if (key === "shown_if" && s.per_team)
    return `${b.look} has a value for each team now, so it can't say whether this shows: pick another setting.`;
  if (b.team !== undefined && !(s.per_team > b.team))
    return `${b.look} has ${s.per_team ? `teams 0 to ${s.per_team - 1}` : "one value for every team"} now, not team ${b.team}: pick the team again.`;
  if (key === "shown_if" && !shownValues(s, look).some((v) => v.value === b.equals))
    return `${b.look} can't be ${JSON.stringify(b.equals)} now: pick what it shows for again.`;
  return null;
}

/** Whether `b` is a look test the runtime can pass: it names a setting and a value. */
export const isLookTest = (b) => !!b && typeof b === "object" && !Array.isArray(b)
  && typeof b.look === "string" && b.look !== "" && b.equals !== undefined && b.equals !== null;

/**
 * Why a look test (a rule's cond.look, or with `what` "state" a state's test.look, shaped as a
 * shown_if) won't test what it says now, or null: not a test of one setting's value, its setting
 * removed, retyped or given a value for each team, or its value no longer one of the setting's.
 * The runtime then tests the default written, or for a test of no setting or value never passes.
 */
export function lookTestProblem(b, look, what = "rule") {
  const runs = what === "state" ? "this state applies" : "this rule runs";
  if (!isLookTest(b))
    return "Pick a look setting and the value it must have.";
  if (!look || look.problems?.length) return null;
  const s = look.settings.find((x) => x.key === b.look);
  if (!s) return `The look has no setting ${b.look} now, so this tests the default written with it.`;
  if (!BIND.shown_if.types.includes(s.type))
    return `${b.look} is ${a(TYPE_WORDS[s.type])} setting now, and a ${what} tests an on/off, choice or variant one: it tests the default written with it.`;
  if (s.per_team) return `${b.look} has a value for each team now, so it can't say whether ${runs}: pick another setting.`;
  if (!shownValues(s, look).some((v) => v.value === b.equals)) return `${b.look} can't be ${JSON.stringify(b.equals)} now: pick the value again.`;
  return null;
}

/** The values a shown_if can be equal to for setting `s`: [{ value, name }]. */
export function shownValues(s, look) {
  if (s.type === "bool") return [{ value: true, name: "on" }, { value: false, name: "off" }];
  if (s.type === "choice") return s.choices.map((c) => ({ value: c.id, name: c.name }));
  if (s.type === "variant") return look.variants.filter((v) => v.set === s.from).map((v) => ({ value: v.id, name: v.name }));
  return [];
}

/**
 * Every binding's problem: [{ id | rule, action, key, message }], and each element state's look
 * test's ({ id, key: "states", state, message }).
 */
export function bindingProblems(design, look, paths) {
  const out = [];
  for (const { b, ...at } of bindingsOf(design)) {
    const message = bindingProblem(at.key, b, look, paths);
    if (message) out.push({ ...at, message });
  }
  for (const e of design.elements || []) {
    (Array.isArray(e.states) ? e.states : []).forEach((st, state) => {
      if (st?.test?.look === undefined) return;
      const message = lookTestProblem(st.test.look, look, "state");
      if (message) out.push({ id: e.id, key: "states", state, message });
    });
  }
  return out;
}

/**
 * Binding `b` of field `key` with its setting's (or variant set's) default now; one whose setting
 * is gone or of another type keeps the default it has.
 */
export function freshBinding(key, b, look) {
  if (b.set !== undefined) {
    const def = defaultOf(b.set, look);
    return def ? { ...b, default: `${def.dir}/${b.file}` } : b;
  }
  const s = look.settings.find((x) => x.key === b.look);
  return s && (BIND[key]?.types ?? []).includes(s.type) ? { ...b, default: plain(s.default) } : b;
}

/**
 * `design` with each binding's default set to its setting's (or variant's) default now, as it is
 * written: a binding whose setting is gone or retyped keeps the default it has, and so does a look
 * test of no setting or value. A copy.
 */
export function withLookDefaults(design, look) {
  const d = structuredClone(design);
  const fresh = (key, b) => freshBinding(key, b, look);
  for (const e of d.elements || []) {
    for (const key of Object.keys(BIND)) {
      const b = valueAt(e, key);
      if (!isBinding(b)) continue;
      if (opt(key)) e.opts[opt(key)] = fresh(key, b);
      else e[key] = fresh(key, b);
    }
    // A state's test can test the look as a rule's does.
    for (const st of Array.isArray(e.states) ? e.states : []) {
      if (isLookTest(st?.test?.look)) st.test.look = fresh("shown_if", st.test.look);
    }
  }
  for (const r of d.rules || []) {
    for (const a of r.actions || []) if (a.act === "sound" && isBinding(a.asset)) a.asset = fresh("asset", a.asset);
    if (isLookTest(r.cond?.look)) r.cond.look = fresh("shown_if", r.cond.look);
  }
  return d;
}

/**
 * `design` as the stage lays it out while the look keeps its defaults: each binding replaced by its
 * default (shown_if dropped: the stage shows every element). A copy; elements only.
 */
export function withDefaults(design) {
  const elements = (design.elements || []).map((e) => {
    if (!bindingsOf({ elements: [e] }).length) return e;
    const out = { ...e, opts: e.opts ? { ...e.opts } : e.opts };
    for (const key of Object.keys(BIND)) {
      const b = valueAt(e, key);
      if (!isBinding(b)) continue;
      if (key === "shown_if") delete out.shown_if;
      else if (opt(key)) out.opts[opt(key)] = plainValue(b);
      else out[key] = key === "anchor" ? anchorName(plainValue(b)) : plainValue(b);
    }
    if (isBinding(e.anchor)) {
      const a = plainValue(e.anchor);
      out.x = (e.x || 0) + (a?.dx || 0);
      out.y = (e.y || 0) + (a?.dy || 0);
      if (e.kind === "line") {
        out.x2 = (e.x2 || 0) + (a?.dx || 0);
        out.y2 = (e.y2 || 0) + (a?.dy || 0);
      }
    }
    return out;
  });
  return { ...design, elements };
}

/** A look anchor's code as the design's anchor name (tl → top-left), or top-left. */
export const ANCHOR_CODES = {
  tl: "top-left", tc: "top", tr: "top-right", ml: "left", mc: "center", mr: "right",
  bl: "bottom-left", bc: "bottom", br: "bottom-right",
};
export const anchorName = (a) => ANCHOR_CODES[a?.anchor] ?? "top-left";

/** Whether `design` has a binding: it then needs runtime 1.7.0. */
export const hasBindings = (design) => bindingsOf(design).length > 0;
