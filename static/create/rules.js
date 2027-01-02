// What the When tab offers: the moments a rule can wait for, the conditions and actions it can
// have, and the catalogue of what a pack can show. Every one is something the designer runtime
// already runs (static/create/designer/runtime.lua, at the version RUNTIME_VERSION in design.js
// names); nothing here adds to the runtime. No DOM, so it's tested in node.

import { ID, EVENT_TOKENS, eventTokensIn, feedTexts } from "./editor.js";
import { isBinding, bindingProblem, lookTestProblem, isLookTest, plainValue } from "./bind.js";

/**
 * Keys a pack can bind and actually get: the client refuses keys that fire, steer, thrust or
 * type in the chat line (lua-client-api "Input"), so in practice the function and editing keys.
 */
export const KEYS = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
  "Insert", "Delete", "Home", "End", "PgUp", "PgDn"];

/**
 * The moments, in the order the When tab lists them. `param` is the part of the moment's name the
 * author picks (key.F9, counter.round.end, every.5); `conds` the conditions it may have beyond the
 * counter ones every moment may have. `fires` is the live stage's event that makes it happen, if any.
 * `chain`: the moment can repeat, so a rule can count it in a row ("within S s of the last one");
 * `chainHelp` says what that count covers when it isn't plain.
 */
export const MOMENTS = [
  { id: "kill.mine", label: "I make a kill", conds: ["streak"], chain: true, fires: "kill.mine",
    help: "Your ship kills another. The pack counts your kills and streak from the kill line.",
    chainHelp: "In a row counts your own kills. Your death ends it, like your streak, and so does entering another arena: the next kill counts 1 again." },
  { id: "streak", label: "My streak goes up", conds: ["streak"], fires: "kill.mine",
    help: "Right after each of your kills, with the new streak: add “streak at least 3” for a banner at three." },
  { id: "death", label: "I die", conds: ["streak"], chain: true, fires: "death",
    help: "Your ship is killed. Its streak condition is the streak that just ended." },
  { id: "kill", label: "Any kill in the arena", conds: ["mine"], chain: true, fires: "kill",
    help: "Every kill the kill line shows, yours and everyone else's.",
    chainHelp: "In a row counts every pilot's kills together, not one pilot's: two players each making a kill within the seconds make 2 in a row. For your own kills in a row, use “I make a kill”." },
  { id: "goal", label: "A goal is scored", conds: [], chain: true, fires: "goal",
    help: "When the client announces a goal in a ball game." },
  { id: "flag_victory", label: "A flag game is won", conds: [], fires: "flag_victory",
    help: "When the client announces a flag game's winner." },
  { id: "chat.arena", label: "An arena message says…", conds: ["contains"], chain: true, fires: "arena",
    help: "An arena message (the yellow lines) that contains your text. This is how a pack follows a classic game mode: most announce rounds and wins in arena messages." },
  { id: "key", label: "I press a key", param: "key", conds: [], chain: true,
    help: "A key the pack binds. The client refuses keys that fire, steer or type, so pick a function or editing key; the player may rebind it." },
  { id: "counter", label: "A counter ends", param: "counter", conds: [],
    help: "One of the pack's counters reaches its stop value." },
  { id: "every", label: "Every few seconds", param: "seconds", conds: [],
    help: "Over and over while the pack runs. Add a counter condition to run only some of the time." },
  { id: "load", label: "The pack starts", conds: [],
    help: "Once, when the pack loads: start a counter, show a welcome." },
  { id: "arena_enter", label: "I enter an arena", conds: [],
    help: "Each time you enter an arena. Your kills, deaths and streak start again from 0." },
  { id: "arena_leave", label: "I leave the arena", conds: [], help: "As you leave an arena." },
  { id: "custom", label: "A moment from main.lua", param: "name", conds: [],
    help: "A moment of your own: scripts/main.lua makes it happen with design.fire('name', ev). Use it for what the rules can't see, like a game mode's own messages." },
];

/** What each action does, in the order an action row offers them. */
export const ACTIONS = [
  { id: "show", label: "Show", help: "Show an element that waits for a rule (Shown: When a rule shows it). It stays for its own life, then fades." },
  { id: "hide", label: "Hide", help: "Hide an element now, with its fade." },
  { id: "set", label: "Set", help: "Change one thing about an element from now on: its text, colour or opacity." },
  { id: "burst", label: "Burst", help: "A burst of particles the client moves and draws itself. At most 8 a second: the runtime skips the rest." },
  { id: "sound", label: "Sound", help: "Play one of the pack's sounds. At most 8 starts a second. Sound has the rest: pitch, and what happens when it's still playing." },
  { id: "music", label: "Music", help: "Play one of the pack's sounds as the music, looped, with a fade in and out. Music has no ten-second limit, so a long track is fine. Play nothing to stop it." },
  { id: "start", label: "Start", help: "Start a counter counting." },
  { id: "stop", label: "Stop", help: "Stop a counter where it is." },
  { id: "reset", label: "Reset", help: "Stop a counter and put it back to its start value." },
  { id: "add", label: "Add to", help: "Add a number to a counter (take one away with a minus). It doesn't start or stop it; reaching its stop value ends it." },
  { id: "setcounter", act: "set", label: "Put", help: "Put a counter at a number. It doesn't start or stop it; reaching its stop value ends it." },
];

/**
 * An action's kind as the When tab offers it: a `set` that names a counter is "setcounter" (the
 * runtime's counter set); one that names an element is the element "set".
 */
export const actionKind = (a) => (a.act === "set" && a.counter !== undefined && a.target === undefined ? "setcounter" : a.act);

/** The longest "within" a chain may have, in seconds. */
export const MAX_WITHIN = 60;

/** What a Set action may change: the field as the runtime's design.set takes it. */
export const SET_FIELDS = [
  { id: "text", label: "Text" },
  { id: "opts.color", label: "Colour" },
  { id: "opts.alpha", label: "Opacity" },
];

/** Where a burst or a sound happens: the runtime's `at` and `place`. */
export const PLACES = [
  { id: "me", label: "my ship" },
  { id: "killed", label: "the killed ship, if on screen" },
  { id: "killer", label: "the killer's ship, if on screen" },
  { id: "flag", label: "the nearest flag, if drawn" },
];

/** Burst looks to start from: oss.burst fields. The author can change each after. */
export const BURSTS = {
  sparks: { label: "Sparks", spec: { count: 24, speed: [80, 240], life: [0.3, 0.7], color: "#ffd060", blend: "add", drag: 2 } },
  ring: { label: "Ring", spec: { count: 48, speed: [160, 170], life: [0.5, 0.5], alpha: [1, 0], color: "#80c0ff", blend: "add" } },
  confetti: { label: "Confetti", spec: { count: 40, speed: [60, 200], life: [1, 2], gravity: 200, color: "#ff6080" } },
  smoke: { label: "Smoke", spec: { count: 16, speed: [10, 40], life: [1, 2], scale: [1, 4], alpha: [0.6, 0], color: "#909090" } },
};

/** What an author changes on a burst without changing its look: how many, what colour, where. */
const OWN_FIELDS = new Set(["count", "color", "at"]);

/**
 * The look a burst started from (a BURSTS key), judged by its shape: speed, life, gravity, drag,
 * scale, alpha and blend. Its count, colour and place are the author's own, so changing them keeps
 * the look. "" when the shape is no look's.
 */
export function burstLook(spec) {
  const shape = (s) => Object.keys(s || {}).filter((k) => !OWN_FIELDS.has(k));
  for (const [id, b] of Object.entries(BURSTS)) {
    const keys = shape(b.spec);
    if (shape(spec).length === keys.length && keys.every((k) => JSON.stringify(spec[k]) === JSON.stringify(b.spec[k]))) return id;
  }
  return "";
}

/**
 * Everything a design can show, and where the player already sees it: the spec's rule is that a
 * pack shows nothing the client doesn't (lua-client-api "What a pack can see"). `token` goes in a
 * text; `lua` is readable from scripts/main.lua only.
 */
export const CATALOGUE = [
  { group: "You", token: "{me.kills}", where: "Counted by the pack from the kill line, from when you enter the arena." },
  { group: "You", token: "{me.deaths}", where: "Counted by the pack from the kill line." },
  { group: "You", token: "{me.streak}", where: "Your kills since you last died, counted by the pack." },
  { group: "You", token: "{streak.title}", where: "The streak's title: DOUBLE KILL at 2, up to GODLIKE at 6 and above." },
  { group: "You", token: "{me.energy}", where: "Your HUD's energy." },
  { group: "You", token: "{me.bounty}", where: "Your HUD's bounty." },
  { group: "You", token: "{me.flags}", where: "The flags you carry, as your HUD shows them." },
  { group: "You", token: "{me.name}", where: "Your name, as the game shows it." },
  { group: "Arena", token: "{arena}", where: "The arena's name." },
  { group: "Arena", token: "{scores.timer:clock}", where: "The arena's timer, when the client's scoreboard shows one." },
  { group: "Arena", token: "{game.clock:clock}", where: "The clock of the game mode the zone runs (a round's time left, or the time played), or -:-- while there's none; {game.clock} for whole seconds. Needs runtime 1.12.0." },
  { group: "Arena", token: "{scores.teams.0}", where: "A team's score (team 0 here), when the scoreboard shows it." },
  { group: "The kill", token: "{event.killer.name}", where: "The killer's name, as the kill line shows it. In an element a kill rule shows (a kill, my kill, my streak, my death), or a line of a feed." },
  { group: "The kill", token: "{event.killed.name}", where: "The killed player's name, as the kill line shows it." },
  { group: "The kill", token: "{event.killer.freq}", where: "The killer's team (frequency), as the stat box shows it; {event.killed.freq} for the killed player's." },
  { group: "The kill", token: "{event.bounty}", where: "The bounty the kill was worth, as the kill line shows it." },
  { group: "Your pack", token: "{counter.<id>}", where: "One of your counters; add :clock for 1:05 or :int for a whole number." },
  { group: "Your pack", token: "{vars.<name>}", where: "A value the rule that showed the element gave it." },
  { group: "Your pack", token: "{chain}", where: "How many in a row the rule that showed the element counted (a rule with “within”)." },
  { group: "Your pack", token: "{chain.title}", where: "That count's title from the design's chain titles: DOUBLE KILL at 2, and so on." },
  { group: "main.lua only", lua: "oss.players()", where: "The stat box (F2) in its current view: name, team, kills." },
  { group: "main.lua only", lua: "oss.visible_players()", where: "Ships drawn on screen or on the radar; never ones out of sight." },
  { group: "main.lua only", lua: "oss.flags(), oss.balls()", where: "Flags and balls drawn on screen or on the radar." },
];

/** The moments whose event is a kill, so {event.killer.name} and the rest have a value. */
export const KILL_MOMENTS = ["kill", "kill.mine", "streak", "death"];

// An {event.…} token's name that isn't the kill's, said as a message; null when they all are.
function unknownEvent(texts) {
  const bad = texts.flatMap(eventTokensIn).find((t) => !EVENT_TOKENS.includes(t));
  return bad === undefined ? null : `{event.${bad}} isn't one of the kill's: ${EVENT_TOKENS.map((t) => `{event.${t}}`).join(", ")}.`;
}

/**
 * What a feed or a token naming the kill (runtime 1.9.0) won't do as it stands, by element id:
 * { [id]: [message, ...] }. A feed that no rule shows gets no line; a part past the third isn't
 * drawn; an {event.…} token is one of EVENT_TOKENS, and has a value only in an element a kill rule
 * shows (KILL_MOMENTS). Like ruleProblems, these say what won't happen: the design still saves.
 */
export function elementProblems(design) {
  const out = {};
  const add = (id, m) => (out[id] ??= []).push(m);
  const showers = new Map();
  for (const r of design.rules || []) for (const a of r.actions || []) if (a.act === "show" && a.target) (showers.get(a.target) ?? showers.set(a.target, []).get(a.target)).push(r);
  for (const e of design.elements || []) {
    const texts = e.kind === "feed" ? feedTexts(e) : typeof e.text === "string" ? [e.text] : [];
    const rules = showers.get(e.id) || [];
    if (e.kind === "feed") {
      // On the layer of the group it's in, as the runtime draws it.
      let top = e;
      for (let n = 0; n < 64 && top.parent; n++) top = (design.elements || []).find((p) => p.id === top.parent) ?? { layer: top.layer };
      if ((top.layer || "hud") !== "hud") add(e.id, "A feed draws on the HUD only: on the map it draws nothing.");
      if ((design.elements || []).find((p) => p.id === e.parent)?.one_at_a_time)
        add(e.id, `A feed isn't one of ${e.parent}'s turns: it stays drawn, and showing it hides none of the others. Move it out of the group.`);
      if (!rules.length) add(e.id, "No rule shows it, so it never gets a line: in When, add a Show of it to a kill rule.");
      const n = Array.isArray(e.feed?.line) ? e.feed.line.length : 0;
      if (n > 3) add(e.id, `A line has at most 3 parts: the ${n - 3 === 1 ? "last is" : `last ${n - 3} are`} left out.`);
      if (!feedTexts(e).some((t) => t.trim())) add(e.id, "Its lines have nothing in them: give a part some text.");
    }
    const bad = unknownEvent(texts);
    if (bad) add(e.id, bad);
    else if (texts.some((t) => eventTokensIn(t).length)) {
      // What a rule shows: the element, or the group it's in that a rule shows (its children are
      // filled from the group's show), or the one-at-a-time group's child it is.
      const by = e.kind === "feed" ? e : shownAt(design, e);
      const notKill = by ? (showers.get(by.id) || []).filter((r) => !KILL_MOMENTS.includes(r.when)) : [];
      if (!by) add(e.id, "It names the kill ({event.…}), which only an element a rule shows has: set Shown to When a rule shows it (or put it in a group that is), and show it from a kill rule.");
      else if (notKill.length) add(e.id, `${ruleTitle(notKill[0])} shows ${by === e ? "it" : by.id}, and isn't a kill: there its {event.…} tokens are empty.`);
    }
  }
  return out;
}

// The element a rule shows that `e` is drawn with: itself, or the nearest group above it that's
// shown by a rule; a one-at-a-time group's child is shown itself. null when it's always drawn.
function shownAt(design, e) {
  const els = design.elements || [];
  for (let x = e, n = 0; x && n < 64; x = els.find((p) => p.id === x.parent), n++) {
    const parent = els.find((p) => p.id === x.parent);
    if (x.visible === "shown" || parent?.one_at_a_time) return x;
  }
  return null;
}

/** A rule's moment, split into the MOMENTS entry and its parameter: key.F9 → { kind: "key", param: "F9" }. */
export function parseMoment(when) {
  if (typeof when !== "string") return { kind: "custom", param: "" };
  let m = when.match(/^key\.(.+)$/);
  if (m) return { kind: "key", param: m[1] };
  m = when.match(/^counter\.(.+)\.end$/);
  if (m) return { kind: "counter", param: m[1] };
  m = when.match(/^every\.(\d+(?:\.\d+)?)$/);
  if (m) return { kind: "every", param: Number(m[1]) };
  if (MOMENTS.some((x) => x.id === when && !x.param)) return { kind: when, param: null };
  return { kind: "custom", param: when };
}

/** The moment's name the runtime matches, from a kind and its parameter. */
export function momentId(kind, param) {
  if (kind === "key") return `key.${param}`;
  if (kind === "counter") return `counter.${param}.end`;
  if (kind === "every") return `every.${param}`;
  if (kind === "custom") return String(param ?? "");
  return kind;
}

/** The moment's entry in MOMENTS. */
export function momentOf(when) {
  const { kind } = parseMoment(when);
  return MOMENTS.find((x) => x.id === kind);
}

/** A rule's name in the list, made from what it does when it has no title of its own. */
export function ruleTitle(rule) {
  if (rule.title) return rule.title;
  const { kind, param } = parseMoment(rule.when);
  const c = rule.cond || {};
  let s;
  if (kind === "key") s = `Key ${param} pressed`;
  else if (kind === "counter") s = `Counter ${param} ends`;
  else if (kind === "every") s = `Every ${param} s`;
  else if (kind === "custom") s = param ? `Moment “${param}”` : "A moment from main.lua";
  else if (kind === "chat.arena") s = c.contains ? `Arena message says “${c.contains}”` : "An arena message";
  else if (kind === "streak" && c.streak_at_least) s = `My streak reaches ${c.streak_at_least} or more`;
  else if (kind === "streak" && c.streak_is) s = `My streak reaches ${c.streak_is}`;
  else if (kind === "kill" && c.mine === false) s = "A kill that isn't mine";
  else if (kind === "kill" && c.mine === true) s = "I make a kill (any kill)";
  else s = momentOf(rule.when).label;
  if (kind !== "streak") {
    if (c.streak_at_least) s += `, streak ${c.streak_at_least}+`;
    if (c.streak_is) s += `, streak ${c.streak_is}`;
  }
  if (rule.within !== undefined) {
    const n = c.chain_is ?? c.chain_at_least;
    s += n ? `, ${n}${c.chain_at_least !== undefined ? "+" : ""} in a row within ${rule.within} s` : `, in a row within ${rule.within} s`;
  }
  if (c.counter) {
    if (c.running === true) s += `, while ${c.counter} runs`;
    if (c.running === false) s += `, while ${c.counter} is stopped`;
    if (c.below !== undefined && c.above !== undefined) s += `, ${c.counter} between ${c.above} and ${c.below}`;
    else if (c.below !== undefined) s += `, ${c.counter} below ${c.below}`;
    else if (c.above !== undefined) s += `, ${c.counter} above ${c.above}`;
  }
  if (isLookTest(c.look))
    s += `, while ${c.look.look} is ${c.look.equals === true ? "on" : c.look.equals === false ? "off" : c.look.equals}`;
  return s;
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
/** A {vars.name} token (with or without a format), as the runtime's fill reads it: its name. */
const VARS_TOKEN = /\{vars\.([A-Za-z0-9_.-]+)(?::[A-Za-z]*)?\}/g;

/**
 * What's wrong with the design's rules and counters, each as { rule (index) or counter (id),
 * action (index, if one), field, message }. A rule with a problem still saves: the runtime skips
 * what points at nothing, so these say what won't happen, not what will break.
 * `sounds`: the pack paths of its sounds, to check a sound action's file. `look` (bind.js's loaded
 * look) and `paths` (the pack's files), to check one bound to a variant set.
 */
export function ruleProblems(design, { sounds = null, look = null, paths = [] } = {}) {
  const out = [];
  const elements = new Set((design.elements || []).map((e) => e.id));
  const counters = new Set((design.counters || []).map((c) => c.id));
  const seen = new Set();
  for (const c of design.counters || []) {
    const at = { counter: c.id };
    if (!ID.test(c.id || "")) out.push({ ...at, field: "id", message: "A counter's name is a lowercase letter, then letters, digits, - or _ (32 at most)." });
    else if (seen.has(c.id)) out.push({ ...at, field: "id", message: `Another counter is already called ${c.id}.` });
    seen.add(c.id);
    if (c.every !== undefined && !(isNum(c.every) && c.every >= 0.05)) out.push({ ...at, field: "every", message: "It counts every 0.05 seconds at the fastest." });
    for (const f of ["from", "step", "stop_at"])
      if (c[f] !== undefined && !isNum(c[f])) out.push({ ...at, field: f, message: "This must be a number." });
    if (c.step === 0) out.push({ ...at, field: "step", message: "A step of 0 never changes the counter." });
  }
  const ruleIds = new Set();
  (design.rules || []).forEach((r, i) => {
    const at = { rule: i };
    if (r.id !== undefined) {
      if (ruleIds.has(r.id)) out.push({ ...at, field: "id", message: `Another rule is already called ${r.id}.` });
      ruleIds.add(r.id);
    }
    const { kind, param } = parseMoment(r.when);
    if (kind === "key" && !KEYS.includes(param)) out.push({ ...at, field: "when", message: `The client won't give a pack the key ${param}: pick one of ${KEYS[0]}–${KEYS[11]} or an editing key.` });
    if (kind === "counter" && !counters.has(param)) out.push({ ...at, field: "when", message: `There's no counter called ${param}.` });
    if (kind === "every" && !(param >= 0.1)) out.push({ ...at, field: "when", message: "Every 0.1 seconds at the fastest." });
    if (kind === "custom" && !/^[a-z][a-z0-9_.-]{0,47}$/.test(param || "")) out.push({ ...at, field: "when", message: "Name the moment with lowercase letters, digits, ., - or _, starting with a letter; main.lua fires it with design.fire." });
    const c = r.cond || {};
    if (kind === "chat.arena" && !(typeof c.contains === "string" && c.contains.trim())) out.push({ ...at, field: "contains", message: "Say what the message contains, or every arena message would do it." });
    for (const f of ["streak_at_least", "streak_is"])
      if (c[f] !== undefined && !(Number.isInteger(c[f]) && c[f] >= 1)) out.push({ ...at, field: f, message: "A streak is a whole number from 1." });
    if (c.counter !== undefined) {
      if (!counters.has(c.counter)) out.push({ ...at, field: "counter", message: `There's no counter called ${c.counter}.` });
      if (c.below === undefined && c.above === undefined && c.running === undefined) out.push({ ...at, field: "counter", message: "Say whether the counter is running, stopped, or below or above a number." });
      if (isNum(c.below) && isNum(c.above) && c.below <= c.above) out.push({ ...at, field: "counter", message: `No number is above ${c.above} and below ${c.below}: this rule never runs.` });
    }
    if (r.within !== undefined) {
      if (!momentOf(r.when)?.chain) out.push({ ...at, field: "within", message: "Only a moment that repeats (a kill, a death, a goal, a key, an arena message) can count in a row." });
      else if (!(isNum(r.within) && r.within > 0 && r.within <= MAX_WITHIN)) out.push({ ...at, field: "within", message: `“Within” is more than 0 and at most ${MAX_WITHIN} seconds.` });
    }
    for (const f of ["chain_is", "chain_at_least"]) {
      if (c[f] === undefined) continue;
      if (!(Number.isInteger(c[f]) && c[f] >= 1)) out.push({ ...at, field: f, message: "A count in a row is a whole number from 1." });
      else if (r.within === undefined) out.push({ ...at, field: f, message: "Say “within how many seconds” on the moment: a count in a row needs it." });
    }
    if (c.look !== undefined) {
      const m = lookTestProblem(c.look, look);
      if (m) out.push({ ...at, field: "look", message: m });
    }
    if (!(r.actions || []).length) out.push({ ...at, field: "actions", message: "This rule does nothing yet: add what happens." });
    (r.actions || []).forEach((a, j) => {
      const aat = { rule: i, action: j };
      const where = (x) => (typeof x === "string" && x.startsWith("element:") ? x.slice(8) : null);
      const kind = actionKind(a);
      if (["show", "hide", "set"].includes(kind) && !elements.has(a.target))
        out.push({ ...aat, field: "target", message: a.target ? `There's no element called ${a.target}.` : "Pick an element." });
      if (kind === "set" && !SET_FIELDS.some((f) => f.id === a.field)) out.push({ ...aat, field: "field", message: "Pick what to change." });
      const target = (design.elements || []).find((e) => e.id === a.target);
      if (kind === "set" && target?.kind === "feed" && a.field === "text") out.push({ ...aat, field: "field", message: `${a.target} is a feed: its lines come from Show, so a Set of its text changes nothing. Its colour and opacity can be set.` });
      if (kind === "set" && typeof a.value === "string") {
        // A Set's text is drawn with the element's own show: the kill that showed it, not this rule's.
        const bad = unknownEvent([a.value]);
        if (bad) out.push({ ...aat, field: "value", message: bad });
        else if (eventTokensIn(a.value).length && target && target.kind !== "feed") {
          const by = shownAt(design, target);
          const notKill = by ? (design.rules || []).filter((x) => (x.actions || []).some((y) => y.act === "show" && y.target === by.id) && !KILL_MOMENTS.includes(x.when)) : [];
          if (!by) out.push({ ...aat, field: "value", message: `Its {event.…} tokens are filled from the kill that showed ${a.target}, and no rule shows it (it's always drawn): they're empty. Set its Shown to When a rule shows it, and show it from a kill rule.` });
          else if (notKill.length) out.push({ ...aat, field: "value", message: `Its {event.…} tokens are filled from the kill that showed ${by.id}, and ${ruleTitle(notKill[0])} shows it, which isn't a kill: there they're empty.` });
        }
      }
      if (kind === "show" && a.vars && typeof a.vars === "object") {
        const vars = Object.values(a.vars).filter((v) => typeof v === "string");
        const bad = unknownEvent(vars);
        if (bad) out.push({ ...aat, field: "vars", message: bad });
        else if (vars.some((v) => eventTokensIn(v).length) && !KILL_MOMENTS.includes(r.when))
          out.push({ ...aat, field: "vars", message: "This moment isn't a kill: its {event.…} tokens are empty here. A kill, my kill, my streak or my death has them." });
      }
      if (kind === "show" && target?.kind === "feed") {
        // A feed's line fills its {vars.…} from the show that adds it, and from nothing else.
        const given = a.vars && typeof a.vars === "object" ? a.vars : {};
        const missing = [...new Set(feedTexts(target).flatMap((t) => [...t.matchAll(VARS_TOKEN)].map((m) => m[1])))].filter((n) => given[n] === undefined && !n.startsWith("_")); // _chain and the like the runtime fills itself
        if (missing.includes("brace")) out.push({ ...aat, field: "vars", message: `${a.target}'s lines keep a { as typed with {vars.brace}, and this show gives no brace: there they draw nothing in its place. Add the var brace, set to {.` });
        else if (missing.length) out.push({ ...aat, field: "vars", message: `${a.target}'s lines use {vars.${missing[0]}}, and this show gives no ${missing[0]}: there it draws as nothing.` });
      }
      if (["start", "stop", "reset", "add", "setcounter"].includes(kind) && !counters.has(a.counter))
        out.push({ ...aat, field: "counter", message: a.counter ? `There's no counter called ${a.counter}.` : "Pick a counter." });
      if (["add", "setcounter"].includes(kind) && !isNum(a.value)) out.push({ ...aat, field: "value", message: "This must be a number." });
      if (a.act === "burst") {
        const el = where(a.spec?.at);
        if (el !== null && !elements.has(el)) out.push({ ...aat, field: "at", message: `There's no element called ${el}.` });
        const n = a.spec?.count;
        if (n !== undefined && !(isNum(n) && n >= 1 && n <= 64)) out.push({ ...aat, field: "count", message: "A burst has 1 to 64 particles." });
      }
      if (a.act === "sound") {
        if (!a.asset) out.push({ ...aat, field: "asset", message: "Pick a sound." });
        else if (isBinding(a.asset)) {
          const m = look && bindingProblem("asset", a.asset, look, paths);
          if (m) out.push({ ...aat, field: "asset", message: m });
        } else if (sounds && !sounds.includes(a.asset)) out.push({ ...aat, field: "asset", message: `The pack has no ${a.asset}.` });
        if (a.volume !== undefined && !(isNum(a.volume) && a.volume >= 0 && a.volume <= 1)) out.push({ ...aat, field: "volume", message: "Volume is 0 to 1." });
        if (a.pitch !== undefined && !(isNum(a.pitch) && a.pitch >= 0.5 && a.pitch <= 2)) out.push({ ...aat, field: "pitch", message: "Pitch is 0.5 to 2: 1 is the sound's own rate." });
        if (a.key !== undefined && !(typeof a.key === "string" && a.key.length >= 1 && new TextEncoder().encode(a.key).length <= 64)) out.push({ ...aat, field: "key", message: "A sound's name while it plays is 1 to 64 bytes." });
      }
      if (a.act === "music") {
        if (a.asset === "") out.push({ ...aat, field: "asset", message: "Pick a track to play, or stop the music." });
        else if (a.asset !== undefined && sounds && !sounds.includes(a.asset)) out.push({ ...aat, field: "asset", message: `The pack has no ${a.asset}.` });
        if (a.volume !== undefined && !(isNum(a.volume) && a.volume >= 0 && a.volume <= 1)) out.push({ ...aat, field: "volume", message: "Volume is 0 to 1." });
        for (const f of ["fade", "crossfade"])
          if (a[f] !== undefined && !(isNum(a[f]) && a[f] >= 0 && a[f] <= 10)) out.push({ ...aat, field: f, message: "A fade is 0 to 10 seconds." });
      }
    });
  });
  return out;
}

/**
 * What the client lets a pack do with sound at once (lua-client-api "Sound and music"): at most
 * SOUND_LIMITS.starts starts a second, and SOUND_LIMITS.voices of the pack's sounds held at once.
 * The client stops the oldest when a start would make a 17th, so passing these is not an error: the
 * When tab warns about them, and says what to take away.
 */
export const SOUND_LIMITS = { starts: 8, voices: 16 };

/**
 * The name a sound's voice plays under when it replaces one still playing: "sound:" and 8 hex digits
 * of an FNV-1a hash of the file's pack path. A key is 1 to 64 bytes (lua-client-api "Sound options")
 * and a path can be longer, so the path itself won't do; the same file always gets the same name.
 */
export function soundKey(path) {
  // A sound from a variant set is named after its set and file, whichever variant plays it.
  if (isBinding(path)) path = `${path.set}/${path.file}`;
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(String(path))) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return `sound:${h.toString(16).padStart(8, "0")}`;
}

/** How long a sound holds a voice when its length isn't known: the most a sound plays. */
export const UNKNOWN_SOUND_SECONDS = 10;

/**
 * How often a rule can run inside `secs` seconds at the worst moment. A rule the design repeats
 * (every N s) runs as many times as fit; one that counts exactly N in a row runs once a chain, and a
 * chain starts again only after a gap longer than its "within", so those fit too. Any other moment
 * is the game's (a kill, a key, a goal) and is counted as happening once a second: the design can't
 * know more, and the client's caps hold whatever really happens.
 */
function runsIn(r, secs) {
  const { kind, param } = parseMoment(r.when);
  if (kind === "load") return 1;
  if (kind === "every" && param > 0) return Math.ceil(secs / param - 1e-9);
  const atGameRate = Math.max(1, Math.ceil(secs - 1e-9));
  if (r.within > 0 && r.cond?.chain_is !== undefined) return Math.min(atGameRate, Math.max(1, Math.ceil(secs / r.within - 1e-9)));
  return atGameRate;
}

/**
 * How hard a design's rules press on sound at the worst moment, as { starts, voices }: `starts` the
 * most sounds its rules could start inside one second, `voices` the most of the pack's sounds they
 * could hold at once. A sound holds a voice for as long as it plays: `seconds(path)` is its length
 * (null when not known, so UNKNOWN_SOUND_SECONDS), over its pitch, and the voices it needs are the
 * starts that fit inside that time. A sound with a name while it plays (a `key`) replaces its own
 * voice, so each name holds one however often it starts. Music counts for neither: it's one track,
 * and has no such limit.
 */
export function soundUse(design, { seconds = () => null } = {}) {
  let starts = 0;
  let voices = 0;
  const named = new Set();
  for (const r of design.rules || []) {
    for (const a of r.actions || []) {
      if (a.act !== "sound" || !a.asset) continue;
      starts += runsIn(r, 1);
      if (typeof a.key === "string" && a.key) { named.add(a.key); continue; }
      const len = seconds(plainValue(a.asset));
      const pitch = isNum(a.pitch) && a.pitch > 0 ? a.pitch : 1;
      const plays = Math.min(isNum(len) && len > 0 ? len : UNKNOWN_SOUND_SECONDS, UNKNOWN_SOUND_SECONDS) / pitch;
      voices += runsIn(r, plays);
    }
  }
  return { starts, voices: voices + named.size };
}

/** Elements no rule shows though they wait for one: they'd never appear. */
export function neverShown(design) {
  const shown = new Set();
  for (const r of design.rules || []) for (const a of r.actions || []) if (a.act === "show") shown.add(a.target);
  return (design.elements || []).filter((e) => (e.visible === "shown" || e.kind === "feed") && !shown.has(e.id)).map((e) => e.id);
}

/** A new rule's starting point for a moment kind. */
export function newRule(kind, design) {
  const ids = new Set((design.rules || []).map((r) => r.id));
  let n = (design.rules || []).length + 1;
  while (ids.has(`r${n}`)) n++;
  const param = kind === "key" ? "F9" : kind === "every" ? 5 : kind === "counter" ? (design.counters?.[0]?.id ?? "") : kind === "custom" ? "my_moment" : null;
  const rule = { id: `r${n}`, when: momentId(kind, param), actions: [] };
  if (kind === "streak") rule.cond = { streak_at_least: 2 };
  if (kind === "chat.arena") rule.cond = { contains: "" };
  return rule;
}

/** A new action of a kind, filled in from what the design has. */
export function newAction(act, design) {
  const firstShown = (design.elements || []).find((e) => e.visible === "shown") || (design.elements || [])[0];
  const firstCounter = design.counters?.[0]?.id;
  if (act === "show" || act === "hide") return { act, target: firstShown?.id ?? "" };
  if (act === "set") return { act, target: firstShown?.id ?? "", field: "text", value: "" };
  if (act === "burst") return { act, spec: { ...structuredClone(BURSTS.sparks.spec), at: "me" } };
  if (act === "sound") return { act, asset: "", volume: 0.8 };
  if (act === "music") return { act, asset: "", volume: 1, loop: true };
  if (act === "add") return { act, counter: firstCounter ?? "", value: 1 };
  if (act === "setcounter") return { act: "set", counter: firstCounter ?? "", value: 0 };
  return { act, counter: firstCounter ?? "" };
}

/**
 * The live stage's events (stage.js `fire` kinds and their argument) that make a rule's moment
 * happen, or null when the stage can't: keys, counters, every and main.lua moments run on their own.
 * A streak rule gets as many kills as its streak needs; a chain rule ("in a row"), as many of its
 * moment as the chain needs, at once, so all fall within its seconds; an arena-message rule, its text.
 */
export function trySteps(rule) {
  const { kind } = parseMoment(rule.when);
  const c = rule.cond || {};
  const times = (n, cap) => Math.min(Math.max(n || 1, 1), cap);
  const rep = (step, n) => Array.from({ length: n }, () => step);
  const chain = rule.within !== undefined ? times(c.chain_is ?? c.chain_at_least, 10) : 1;
  const kills = (n) => rep(["kill.mine", ""], Math.max(times(n, 8), chain));
  switch (kind) {
    case "kill.mine": case "streak": return kills(c.streak_at_least ?? c.streak_is ?? 1);
    case "death": return [...(c.streak_at_least || c.streak_is ? kills(c.streak_at_least ?? c.streak_is) : []), ...rep(["death", ""], chain)];
    case "kill": return rep([c.mine === true ? "kill.mine" : "kill", ""], chain);
    case "goal": return rep(["goal", "0"], chain);
    case "flag_victory": return [["flag_victory", "0 1000"]];
    case "chat.arena": return c.contains ? rep(["arena", c.contains], chain) : null;
    default: return null;
  }
}
