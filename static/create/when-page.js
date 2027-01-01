// The editor's When tab: the rules list and counters on the left, the selected rule over the
// stage, and on the right the catalogue of what a pack can show. The model is editor.js (rules and
// counters) and rules.js (what's offered and its checks); every change goes through the editor, so
// it saves and the live stage reloads like any other. Pack text only ever goes into textContent.

import {
  MOMENTS, ACTIONS, KEYS, SET_FIELDS, PLACES, BURSTS, burstLook, CATALOGUE, parseMoment, momentId, momentOf,
  ruleTitle, ruleProblems, neverShown, newRule, newAction, trySteps, actionKind, MAX_WITHIN,
  SOUND_LIMITS, soundUse, UNKNOWN_SOUND_SECONDS, soundKey,
} from "./rules.js";
import { WARN_AT, tryPlan, clampTimed } from "./stage.js";
import { isBinding, bindVariant, variantFiles, settingsFor, bindShown, shownValues } from "./bind.js";

/** How rules run, said once under the list: order matters when two rules share a moment. */
export const RULE_ORDER_HELP = "Every rule whose moment and test match runs, top to bottom; each action takes effect at once, so a later rule sees what an earlier one changed.";

/**
 * `ed()` is the open editor; `sounds()` the pack's sound paths; `soundSeconds(path)` a sound's length
 * in seconds, or null when the page can't tell; `luaSounds()` the oss.sound and
 * oss.music calls in the pack's own scripts; `fire(plan)` plays a plan's events (stage.js tryPlan)
 * on the live stage, `canFire()` says whether it's running and `timed()` gives the stage's
 * timed-kill settings, { n, every }.
 */
export function createWhenView({ $, el, ed, sounds, soundSeconds = () => null, luaSounds = () => [], addSounds = async () => [], fire, canFire,
  look = () => ({ settings: [], variants: [] }), paths = () => [],
  timed = () => clampTimed() }) {
  let lastText = null; // the text field a catalogue token goes into
  let msg = "";
  let typing = false; // a change from a field being typed in: keep that field, redraw the rest later
  let stepNumbers = true; // Duplicate steps the numbers in the copy's names (t2 → t3)
  const typed = (fn) => (v) => { typing = true; try { fn(v); } finally { typing = false; } };

  const btn = (text, onclick, extra = {}) => el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: text, onclick, ...extra });
  const ADD_SOUND = "\u0000add"; // the picker's "Add a sound…": no pack path can be this
  const STOP_MUSIC = "\u0000stop"; // the music picker's "stop the music": no pack path can be this
  const LOOK_SOUND = "\u0000look:"; // a variant set's sound, then "<set>/<file>": no pack path starts so
  const opt = (choices, value) => {
    const s = el("select", { class: "c2-in" }, ...choices.map(([v, t]) => el("option", { value: String(v), textContent: t })));
    s.value = String(value ?? "");
    return s;
  };
  /**
   * Asks the user for a sound file, adds it to the pack and hands its path to `onPicked`. A WAV, WA2
   * or Ogg Vorbis file is checked against the pack's sound limits first.
   */
  const pickSound = (onPicked) => {
    const pick = el("input", { type: "file", accept: ".wav,.wa2,.ogg,audio/wav,audio/x-wav,audio/ogg", hidden: true });
    pick.addEventListener("change", async () => {
      const added = await addSounds([...pick.files]);
      pick.remove();
      if (added.length) onPicked(added[0]);
    });
    pick.addEventListener("cancel", () => pick.remove());
    document.body.append(pick);
    pick.click();
  };
  const textIn = (value, onInput, attrs = {}) => {
    const i = el("input", { class: "c2-in", value: value ?? "", spellcheck: false, autocomplete: "off", ...attrs });
    i.addEventListener("input", () => typed(onInput)(i.value));
    i.addEventListener("change", () => render());
    i.addEventListener("focus", () => { lastText = i; });
    return i;
  };
  const numIn = (value, onInput, attrs = {}) => {
    const i = el("input", { type: "number", class: "c2-in c2-num", value: value ?? "", step: "any", ...attrs });
    i.addEventListener("input", () => typed(onInput)(i.value.trim() === "" ? undefined : Number(i.value)));
    i.addEventListener("change", () => render());
    return i;
  };
  const problemsFor = (all, where) => all.filter((p) => Object.entries(where).every(([k, v]) => p[k] === v));

  // ---- the left column: rules and counters --------------------------------------------------------

  function renderList(problems) {
    const e = ed();
    const rows = e.rules.map((r, i) => {
      const bad = problems.some((p) => p.rule === i);
      return el("li", {},
        el("button", { type: "button", class: `c2-rule${e.selectedRule === i ? " on" : ""}`, "aria-current": e.selectedRule === i ? "true" : "false",
          onclick: () => e.selectRule(i) },
          el("span", { textContent: ruleTitle(r) }),
          el("span", { class: bad ? "c2-count err" : "c2-count", textContent: bad ? "!" : String((r.actions || []).length),
            title: bad ? "This rule has a problem" : "Actions" })));
    });
    const add = opt([["", "Add a rule…"], ...MOMENTS.map((m) => [m.id, m.label])], "");
    add.setAttribute("aria-label", "Add a rule for a moment");
    add.addEventListener("change", () => { if (add.value) e.addRule(newRule(add.value, e.design)); });

    const counters = e.counters.map((c) => counterRow(c, problems));
    const lost = neverShown(e.design);
    $("w-list").replaceChildren(
      el("h2", { class: "c2-sub c2-first", textContent: "Rules" }),
      rows.length ? el("ol", { class: "c2-rules" }, ...rows) : el("p", { class: "c2-note", textContent: "No rules yet. A rule says what happens when a moment comes: a kill, a death, an arena message." }),
      el("p", {}, add),
      ...(rows.length > 1 ? [el("p", { class: "c2-note", id: "w-order", textContent: RULE_ORDER_HELP })] : []),
      ...(lost.length ? [el("p", { class: "c2-msg err", textContent: `Waiting for a rule that never shows ${lost.length > 1 ? "them" : "it"}: ${lost.join(", ")}.` })] : []),
      el("h2", { class: "c2-sub", textContent: "Counters" }),
      el("p", { class: "c2-note", textContent: "Numbers the pack keeps: a round clock, a countdown. Show one with {counter.name}." }),
      ...counters,
      el("p", {}, btn("Add a counter", () => e.addCounter())),
      ...soundSection(),
      el("p", { class: "c2-msg", role: "status", id: "w-listmsg", textContent: msg }));
  }

  /**
   * Sound under the counters: how hard the rules press on what the client allows (its own meters,
   * as the live stage's are), and what the pack's own Lua does with sound. Read-only: the designer
   * never changes a script, so a call it lists is the author's to change.
   */
  function soundSection() {
    const use = soundUse(ed().design, { seconds: soundSeconds });
    const level = (v, cap) => (v / cap >= 0.9 ? "c2-over" : v / cap >= WARN_AT ? "c2-warn" : "");
    const shown = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
    const calls = luaSounds();
    const have = sounds();
    return [
      el("h2", { class: "c2-sub", textContent: "Sound" }),
      el("p", { class: "c2-note", textContent: `The client lets a pack start ${SOUND_LIMITS.starts} sounds a second and hold ${SOUND_LIMITS.voices} at once; past that it skips the start or stops the oldest. The meters are your rules at their busiest.` }),
      el("p", { class: "c2-note", textContent: `A repeating rule counts each run in a second, a kill or a key once a second. A sound holds its place while it plays (${UNKNOWN_SOUND_SECONDS} s if the page can't tell). Music is one track, with no such limit.` }),
      el("p", { class: "c2-meters" },
        el("span", { class: level(use.starts, SOUND_LIMITS.starts), textContent: `Sound starts ${shown(use.starts)} / ${SOUND_LIMITS.starts} a second` }),
        " · ",
        el("span", { class: level(use.voices, SOUND_LIMITS.voices), textContent: `Sounds held ${Math.round(use.voices)} / ${SOUND_LIMITS.voices}` })),
      el("h3", { class: "c2-cath", textContent: "Sound in your scripts" }),
      ...(calls.length
        ? [el("p", { class: "c2-note", textContent: "Your own Lua plays sound too. The designer never changes these: they're here so you can see all the pack's sound together." }),
           el("ul", { class: "c2-luasounds", "aria-label": "Sound in your scripts" }, ...calls.map((c) => el("li", {},
             el("code", { textContent: `${c.path}:${c.line}` }), " ",
             el("code", { textContent: `oss.${c.fn}(${c.arg})` }),
             ...(c.asset && !have.includes(c.asset)
               ? [el("span", { class: "c2-warn", textContent: ` The pack has no ${c.asset}.` })] : []))))]
        : [el("p", { class: "c2-note", textContent: "No script of yours plays a sound or music." })]),
    ];
  }

  function counterRow(c, problems) {
    const e = ed();
    const name = textIn(c.id, () => {}, { class: "c2-in c2-mono", maxLength: 32, "aria-label": "Counter name" });
    name.addEventListener("change", () => { const p = e.renameCounter(c.id, name.value.trim()); if (p) { msg = p; renderList(ruleProblems(e.design)); } });
    const f = (key, label, attrs) => el("label", { class: "c2-cf" }, el("span", { class: "muted", textContent: label }),
      numIn(c[key], (v) => e.setCounter(c.id, key, v), attrs));
    const bad = problemsFor(problems, { counter: c.id });
    return el("div", { class: "c2-counter" },
      el("div", { class: "c2-irow" }, name, btn("Remove", () => { msg = e.removeCounter(c.id) || ""; renderList(ruleProblems(e.design)); }, { "aria-label": `Remove counter ${c.id}` })),
      el("div", { class: "c2-cfs" }, f("from", "from"), f("step", "by"), f("every", "every s", { min: "0.05" }), f("stop_at", "stops at")),
      el("label", { class: "c2-check" }, (() => {
        const cb = el("input", { type: "checkbox", checked: !!c.remember });
        cb.addEventListener("change", () => e.setCounter(c.id, "remember", cb.checked || undefined));
        return cb;
      })(), " Remember it between sessions"),
      ...bad.map((p) => el("p", { class: "c2-msg err", textContent: p.message })));
  }

  // ---- the centre: the selected rule ----------------------------------------------------------------

  function renderRule(problems) {
    const e = ed();
    const i = e.selectedRule;
    const r = i == null ? null : e.rules[i];
    if (!r) {
      $("w-rule").replaceChildren(el("h2", { class: "c2-sub c2-first", textContent: "When" }),
        el("p", { class: "c2-note", textContent: "Pick a rule on the left, or add one. Rules say what happens on a moment the game shows the player; each one is a few lines in scripts/designer/design.lua." }));
      return;
    }
    const { kind, param } = parseMoment(r.when);
    const m = momentOf(r.when);
    const mine = problemsFor(problems, { rule: i });
    const fieldMsg = (field, action) => mine.filter((p) => p.field === field && p.action === action)
      .map((p) => el("p", { class: "c2-msg err", textContent: p.message }));

    // When: the moment, its parameter, and its conditions
    const moment = opt(MOMENTS.map((x) => [x.id, x.label]), kind);
    moment.setAttribute("aria-label", "Moment");
    moment.addEventListener("change", () => {
      // What tests the moment goes with it; a look test doesn't depend on the moment, so it stays.
      const fresh = newRule(moment.value, e.design);
      const look = r.cond?.look;
      e.setMoment(i, fresh.when, look !== undefined ? { ...fresh.cond, look } : fresh.cond);
    });
    const when = [moment];
    if (kind === "key") {
      const k = opt(KEYS.map((x) => [x, x]), param);
      k.setAttribute("aria-label", "Key");
      k.addEventListener("change", () => e.setRule(i, "when", momentId("key", k.value)));
      when.push(k);
    } else if (kind === "counter") {
      const k = opt([["", "pick a counter"], ...e.counters.map((c) => [c.id, c.id])], param);
      k.setAttribute("aria-label", "Counter");
      k.addEventListener("change", () => e.setRule(i, "when", momentId("counter", k.value)));
      when.push(k);
    } else if (kind === "every") {
      when.push(numIn(param, (v) => { if (v > 0) e.setRule(i, "when", momentId("every", v)); }, { min: "0.1", "aria-label": "Seconds" }), el("span", { textContent: "s" }));
    } else if (kind === "custom") {
      when.push(textIn(param, (v) => e.setRule(i, "when", v.trim()), { class: "c2-in c2-mono", "aria-label": "Moment name", maxLength: 48 }));
    }
    const c = r.cond || {};
    const setCond = (patch) => e.setCond(i, { ...c, ...patch });
    const conds = [];
    // In a row: a moment that repeats can count itself, each within so many seconds of the last.
    if (m.chain) {
      const row = opt([["", "each time"], ["within", "in a row, each within"]], r.within !== undefined ? "within" : "");
      row.setAttribute("aria-label", "Each time or in a row");
      row.addEventListener("change", () => {
        if (row.value) e.setRule(i, "within", r.within ?? 3);
        else { e.setRule(i, "within", undefined); setCond({ chain_is: undefined, chain_at_least: undefined }); }
      });
      when.push(row);
      if (r.within !== undefined) {
        when.push(numIn(r.within, (v) => { if (v > 0) e.setRule(i, "within", v); }, { min: "0.1", max: String(MAX_WITHIN), step: "0.1", "aria-label": "Within seconds" }),
          el("span", { textContent: "s of the last one" }));
        const how = opt([["", "any count"], ["is", "count is"], ["at_least", "count at least"]],
          c.chain_is !== undefined ? "is" : c.chain_at_least !== undefined ? "at_least" : "");
        how.setAttribute("aria-label", "Count in a row");
        const n = numIn(c.chain_is ?? c.chain_at_least, (v) => setCond(how.value === "is" ? { chain_is: v, chain_at_least: undefined } : { chain_at_least: v, chain_is: undefined }), { min: "1", step: "1", "aria-label": "Count" });
        n.hidden = !how.value;
        how.addEventListener("change", () => setCond(how.value === "" ? { chain_is: undefined, chain_at_least: undefined }
          : how.value === "is" ? { chain_is: c.chain_at_least ?? c.chain_is ?? 2, chain_at_least: undefined }
            : { chain_at_least: c.chain_is ?? c.chain_at_least ?? 2, chain_is: undefined }));
        conds.push(how, n);
      }
    }
    if (m.conds.includes("streak")) {
      const how = opt([["", "any streak"], ["at_least", "streak at least"], ["is", "streak exactly"]],
        c.streak_at_least !== undefined ? "at_least" : c.streak_is !== undefined ? "is" : "");
      how.setAttribute("aria-label", "Streak condition");
      const n = numIn(c.streak_at_least ?? c.streak_is, (v) => setCond(how.value === "is" ? { streak_is: v, streak_at_least: undefined } : { streak_at_least: v, streak_is: undefined }), { min: "1", step: "1", "aria-label": "Streak" });
      n.hidden = !how.value;
      how.addEventListener("change", () => setCond(how.value === "" ? { streak_at_least: undefined, streak_is: undefined }
        : how.value === "is" ? { streak_is: c.streak_at_least ?? c.streak_is ?? 2, streak_at_least: undefined }
          : { streak_at_least: c.streak_is ?? c.streak_at_least ?? 2, streak_is: undefined }));
      conds.push(how, n);
    }
    if (m.conds.includes("mine")) {
      const who = opt([["", "anyone's"], ["false", "not mine"], ["true", "mine"]], c.mine === undefined ? "" : String(c.mine));
      who.setAttribute("aria-label", "Whose kill");
      who.addEventListener("change", () => setCond({ mine: who.value === "" ? undefined : who.value === "true" }));
      conds.push(el("span", { textContent: "kill:" }), who);
    }
    if (m.conds.includes("contains")) {
      conds.push(el("span", { textContent: "contains" }), textIn(c.contains, (v) => e.setRule(i, "cond.contains", v), { "aria-label": "Message contains", maxLength: 200, placeholder: "round over" }));
    }
    const ctr = opt([["", "no counter test"], ...e.counters.map((x) => [x.id, `while ${x.id}`])], c.counter ?? "");
    ctr.setAttribute("aria-label", "Counter condition");
    const noTest = { counter: undefined, below: undefined, above: undefined, running: undefined };
    ctr.addEventListener("change", () => setCond(ctr.value
      ? { counter: ctr.value, ...(c.below === undefined && c.above === undefined && c.running === undefined ? { below: 10 } : {}) }
      : noTest));
    const ctrBits = [ctr];
    if (c.counter) {
      const sideOf = c.running === true ? "running" : c.running === false ? "stopped"
        : c.above !== undefined && c.below !== undefined ? "between" : c.above !== undefined ? "above" : "below";
      const side = opt([["below", "is below"], ["above", "is above"], ["between", "is between"], ["running", "is running"], ["stopped", "is stopped"]], sideOf);
      side.setAttribute("aria-label", "Counter test");
      const v = c.above ?? c.below ?? 10;
      side.addEventListener("change", () => {
        const base = { ...noTest, counter: c.counter };
        if (side.value === "running" || side.value === "stopped") setCond({ ...base, running: side.value === "running" });
        else if (side.value === "between") setCond({ ...base, above: v, below: v + 10 }); // from the number it had, 10 wide
        else setCond({ ...base, [side.value]: v });
      });
      ctrBits.push(side);
      if (sideOf === "between") {
        ctrBits.push(numIn(c.above, (n) => setCond({ above: n }), { "aria-label": "Above" }), el("span", { textContent: "and" }),
          numIn(c.below, (n) => setCond({ below: n }), { "aria-label": "Below" }));
      } else if (sideOf === "below" || sideOf === "above") {
        ctrBits.push(numIn(v, (n) => setCond({ [sideOf]: n }), { "aria-label": "Counter value" }));
      }
    }

    // A look test (runtime 1.10.0): the rule runs only while an on/off, choice or variant setting
    // of the pack's look has a value, which the zone, an arena's owner or the Try the look strip sets.
    const lk = look();
    const testable = settingsFor("shown_if", lk);
    const lookBits = [];
    if (testable.length || c.look !== undefined) {
      const key = typeof c.look?.look === "string" ? c.look.look : "";
      const choices = [["", "no look test"], ...testable.map((x) => [x.key, `while ${x.name || x.key}`])];
      if (key && !testable.some((x) => x.key === key)) choices.push([key, `while ${key}`]);
      const BROKEN = "\u0000broken"; // a test naming no setting (written by hand): no key is this
      if (!key && c.look !== undefined) choices.push([BROKEN, "a test to fix"]);
      const which = opt(choices, key || (c.look !== undefined ? BROKEN : ""));
      which.setAttribute("aria-label", "Look condition");
      which.addEventListener("change", () => {
        const x = testable.find((t) => t.key === which.value);
        const first = x && shownValues(x, lk)[0];
        setCond({ look: first ? bindShown(x, first.value) : undefined });
      });
      if (c.counter) lookBits.push(el("span", { textContent: "and" }));
      lookBits.push(which);
      const set = testable.find((t) => t.key === key);
      if (set) {
        const vals = shownValues(set, lk);
        const at = vals.findIndex((v) => v.value === c.look.equals);
        const none = c.look.equals === undefined || c.look.equals === null;
        const is = opt([...(at < 0 ? [["", none ? "pick a value" : String(c.look.equals)]] : []), ...vals.map((v, n) => [n, v.name])], at < 0 ? "" : at);
        is.setAttribute("aria-label", `Value of ${key}`);
        is.addEventListener("change", () => { const v = vals[Number(is.value)]; if (is.value !== "" && v) setCond({ look: bindShown(set, v.value) }); });
        lookBits.push(el("span", { textContent: "is" }), is);
      }
    }

    const rows = [
      el("div", { class: "c2-wrow" }, el("span", { class: "c2-wk", textContent: "When" }), el("span", { class: "c2-wv" }, ...when, ...(conds.length ? [el("span", { textContent: "and" }), ...conds] : []))),
      ...fieldMsg("when", undefined), ...fieldMsg("within", undefined), ...fieldMsg("contains", undefined), ...fieldMsg("streak_at_least", undefined), ...fieldMsg("streak_is", undefined),
      ...fieldMsg("chain_is", undefined), ...fieldMsg("chain_at_least", undefined),
      el("div", { class: "c2-wrow" }, el("span", { class: "c2-wk", textContent: "Only" }), el("span", { class: "c2-wv" }, ...ctrBits, ...lookBits)),
      ...fieldMsg("counter", undefined), ...fieldMsg("look", undefined),
      el("p", { class: "c2-note", textContent: m.help }),
      ...(r.within !== undefined && m.chainHelp ? [el("p", { class: "c2-note", textContent: m.chainHelp })] : []),
      ...(r.actions || []).map((a, j) => actionRow(i, j, a, mine)),
      ...fieldMsg("actions", undefined),
    ];
    const addAct = opt([["", "Add what happens…"], ...ACTIONS.map((x) => [x.id, x.label])], "");
    addAct.setAttribute("aria-label", "Add an action");
    addAct.addEventListener("change", () => { if (addAct.value) e.addAction(i, newAction(addAct.value, e.design)); });

    const steps = trySteps(r);
    // The timed-kill settings are read when it's clicked, as the stage's controls say then.
    const counted = !!(steps && tryPlan(r, steps, timed()).timed);
    const tryBtn = btn("Try it on the stage", () => fire(tryPlan(r, steps, timed())), { disabled: !steps || !canFire(),
      title: !steps ? "The stage can't make this moment happen; press the key or wait in the game."
        : !canFire() ? "Start the live client first."
          : counted && r.within !== undefined ? `Makes its moment happen as many times as the stage's "I kill ×N, every T s" says (at least as many as the chain needs), T seconds apart, or closer if the chain's ${r.within} s needs it.`
          : counted ? "Makes its moment happen as many times, and as far apart, as the stage's \"I kill ×N, every T s\" says, so your other rules can move the counter into range."
            : "Your streak on the stage keeps counting from one try to the next; I die starts it again." });
    const title = textIn(r.title, (v) => e.setRule(i, "title", v), { "aria-label": "Rule name", placeholder: ruleTitle({ ...r, title: undefined }), maxLength: 80 });

    $("w-rule").replaceChildren(
      el("div", { class: "c2-wtitle" }, title,
        btn("↑", () => e.moveRule(i, "up"), { "aria-label": "Move rule up", disabled: i === 0 }),
        btn("↓", () => e.moveRule(i, "down"), { "aria-label": "Move rule down", disabled: i === e.rules.length - 1 }),
        btn("Duplicate", () => e.duplicateRule(i, { step: stepNumbers }), { title: "Copy this rule just below it" }),
        el("label", { class: "c2-check-l", title: "In the copy, names ending in a number step on: x3 → x4, key F2 → F3. Conditions (counts in a row, streaks, counter values) stay as they are." },
          el("input", { type: "checkbox", class: "c2-check", checked: stepNumbers, onchange: (ev) => { stepNumbers = ev.target.checked; } }),
          " step numbers"),
        btn("Remove", () => e.removeRule(i))),
      el("div", { class: "c2-wbox" }, ...rows, el("div", { class: "c2-wrow" }, el("span", { class: "c2-wk" }), el("span", { class: "c2-wv" }, addAct, tryBtn))),
      el("p", { class: "c2-note c2-wlua" }, "Need something the rules can't say? Add a hook in ", el("code", { textContent: "scripts/main.lua" }), ": ",
        el("code", { textContent: `design.on('${r.when}', function(ev) … end)` }), ". It runs after this rule, and the designer never rewrites that file."));
  }

  function actionRow(i, j, a, mine) {
    const e = ed();
    const act = actionKind(a);
    const kind = opt(ACTIONS.map((x) => [x.id, x.label]), act);
    kind.setAttribute("aria-label", "Action");
    kind.addEventListener("change", () => e.replaceAction(i, j, newAction(kind.value, e.design)));
    const set = (path) => (v) => e.setAction(i, j, path, v);
    const elementPick = (value, path, label) => {
      const s = opt([["", "pick an element"], ...e.design.elements.map((x) => [x.id, x.id])], value);
      s.setAttribute("aria-label", label);
      s.addEventListener("change", () => set(path)(s.value));
      return s;
    };
    const parts = [];
    if (act === "show") {
      parts.push(elementPick(a.target, "target", "Element to show"));
      const how = opt([["replace", "a new one replaces it"], ["keep", "keeps the one showing"]], a.mode ?? "replace");
      how.setAttribute("aria-label", "If it's already showing");
      how.addEventListener("change", () => set("mode")(how.value === "replace" ? undefined : how.value));
      parts.push(how);
      const target = e.element(a.target);
      if (target && target.visible !== "shown" && target.kind !== "feed") parts.push(el("span", { class: "c2-msg err", textContent: "It's always shown: set its Shown to “When a rule shows it”." }));
    } else if (act === "hide") {
      parts.push(elementPick(a.target, "target", "Element to hide"));
    } else if (act === "set") {
      parts.push(elementPick(a.target, "target", "Element to change"));
      const f = opt(SET_FIELDS.map((x) => [x.id, x.label]), a.field);
      f.setAttribute("aria-label", "What to change");
      f.addEventListener("change", () => set("field")(f.value));
      parts.push(f, el("span", { textContent: "to" }));
      if (a.field === "opts.alpha") parts.push(numIn(a.value, set("value"), { min: "0", max: "1", step: "0.05", "aria-label": "Opacity" }));
      else parts.push(textIn(a.value, set("value"), { "aria-label": "New value", placeholder: a.field === "opts.color" ? "#ffd060" : "{streak.title}" }));
    } else if (act === "burst") {
      const look = opt([["", "custom"], ...Object.entries(BURSTS).map(([k, b]) => [k, b.label])], burstLook(a.spec));
      look.setAttribute("aria-label", "Burst look");
      look.addEventListener("change", () => { if (look.value) e.setAction(i, j, "spec", { ...structuredClone(BURSTS[look.value].spec), at: a.spec?.at ?? "me" }); });
      const at = opt([...PLACES.map((p) => [p.id, p.label]), ...e.design.elements.map((x) => [`element:${x.id}`, `the ${x.id} element`])], a.spec?.at ?? "me");
      at.setAttribute("aria-label", "Where");
      at.addEventListener("change", () => set("spec.at")(at.value));
      parts.push(look, el("span", { textContent: "at" }), at,
        numIn(a.spec?.count, set("spec.count"), { min: "1", max: "64", step: "1", "aria-label": "Particles", title: "Particles, 1 to 64" }),
        el("span", { class: "muted", textContent: "particles" }),
        textIn(a.spec?.color, set("spec.color"), { class: "c2-in c2-mono c2-short", "aria-label": "Colour", placeholder: "#ffffff" }));
    } else if (act === "sound" || act === "music") {
      const list = sounds();
      const music = act === "music";
      // Music has no place, pitch or voice to replace: it's one track, and stopping it is a choice.
      // A new Music action has no track yet (asset ""): that's "pick a track", which can't be chosen
      // back, and it's not "stop the music" (no asset at all), which can.
      const start = music
        ? [...(a.asset === "" ? [["", "pick a track"]] : []), [STOP_MUSIC, "stop the music"]]
        : [["", list.length ? "pick a sound" : "the pack has no sounds yet"]];
      // A sound can also be a file of a variant set, played from the variant the look picks.
      const fromLook = music ? [] : variantFiles("sound", look(), paths()).map((f) => [`${LOOK_SOUND}${f.set}/${f.file}`,
        `${f.file} from the ${f.set} variants (the look picks)`]);
      const bound = isBinding(a.asset) ? `${LOOK_SOUND}${a.asset.set}/${a.asset.file}` : null;
      if (bound && !fromLook.some(([v]) => v === bound)) fromLook.push([bound, `${a.asset.file} from the ${a.asset.set} variants (not in the look now)`]);
      const tracks = start.concat(list.map((p) => [p, p.replace(/^sounds\//, "")]), fromLook, [[ADD_SOUND, "Add a sound…"]]);
      const shownAsset = music && a.asset === undefined ? STOP_MUSIC : bound ?? a.asset;
      const s = opt(tracks, shownAsset);
      if (music) for (const o of s.children) if (o.value === "") o.disabled = true;
      s.setAttribute("aria-label", music ? "Music track" : "Sound");
      // A sound that replaces its own voice is keyed by its file, so a new file gets the new file's
      // key in the same step. The action is read again here: the file picker may have taken a while.
      const setAsset = (p) => {
        const cur = e.rules[i]?.actions?.[j];
        // Only the key this row made follows the file: a name given by hand ('voice', shared by
        // several sounds so each replaces the others) is the author's, and stays. With no file
        // (it was emptied), a key in the row's own form was the row's.
        const made = cur?.asset ? cur?.key === soundKey(cur.asset) : /^sound:[0-9a-f]{8}$/.test(cur?.key ?? "");
        if (!music && cur?.key && p && made) e.replaceAction(i, j, { ...cur, asset: p, key: soundKey(p) });
        else e.setAction(i, j, "asset", p);
      };
      s.addEventListener("change", () => {
        if (s.value === ADD_SOUND) { s.value = shownAsset ?? ""; pickSound(setAsset); return; }
        if (music && s.value === "") { s.value = shownAsset ?? ""; return; }
        if (s.value.startsWith(LOOK_SOUND)) {
          const [set, file] = s.value.slice(LOOK_SOUND.length).split(/\/(.*)/);
          setAsset(bindVariant(set, file, look()));
          return;
        }
        setAsset(music && s.value === STOP_MUSIC ? undefined : s.value);
      });
      if (music && a.asset === undefined) {
        // Stopping takes only a fade: the track falls to silence over it (volume, loop and
        // crossfade belong to a track that starts, so they aren't offered).
        parts.push(s, el("span", { class: "muted", textContent: "fading out over" }),
          numIn(a.fade, set("fade"), { min: "0", max: "10", step: "0.5", "aria-label": "Fade out", title: "Fade out over 0 to 10 seconds" }),
          el("span", { class: "muted", textContent: "s" }));
      } else if (music) {
        const loop = el("input", { type: "checkbox", class: "c2-check", checked: a.loop !== false,
          onchange: (ev) => e.setAction(i, j, "loop", ev.target.checked) });
        parts.push(s, el("span", { class: "muted", textContent: "volume" }),
          numIn(a.volume, set("volume"), { min: "0", max: "1", step: "0.05", "aria-label": "Volume" }),
          el("label", { class: "c2-check-l" }, loop, " loop"),
          numIn(a.fade, set("fade"), { min: "0", max: "10", step: "0.5", "aria-label": "Fade in", title: "Fade in over 0 to 10 seconds" }),
          el("span", { class: "muted", textContent: "s in" }),
          numIn(a.crossfade, set("crossfade"), { min: "0", max: "10", step: "0.5", "aria-label": "Crossfade", title: "Crossfade from the track before, over 0 to 10 seconds" }),
          el("span", { class: "muted", textContent: "s over" }));
      } else {
        const place = opt([["", "not placed"], ...PLACES.map((p) => [p.id, `at ${p.label}`])], a.place ?? "");
        place.setAttribute("aria-label", "Where it plays");
        place.addEventListener("change", () => set("place")(place.value));
        const over = opt([["", "a new one overlaps it"], ["replace", "it replaces one still playing"]], a.key ? "replace" : "");
        over.setAttribute("aria-label", "If it's still playing");
        // A voice is named after the file it plays (a short hash: a key is at most 64 bytes): a sound
        // fired again and again then replaces its own voice instead of stacking new ones.
        over.addEventListener("change", () => set("key")(over.value && a.asset ? soundKey(a.asset) : undefined));
        parts.push(s, el("span", { class: "muted", textContent: "volume" }),
          numIn(a.volume, set("volume"), { min: "0", max: "1", step: "0.05", "aria-label": "Volume" }),
          el("span", { class: "muted", textContent: "pitch" }),
          numIn(a.pitch, set("pitch"), { min: "0.5", max: "2", step: "0.05", "aria-label": "Pitch", title: "0.5 to 2: 1 is the sound's own rate" }),
          place, over);
      }
    } else {
      const s = opt([["", "pick a counter"], ...e.counters.map((x) => [x.id, x.id])], a.counter);
      s.setAttribute("aria-label", "Counter");
      s.addEventListener("change", () => set("counter")(s.value));
      parts.push(s);
      if (act === "add") parts.push(numIn(a.value, set("value"), { step: "any", "aria-label": "Amount", title: "Take away with a minus" }));
      if (act === "setcounter") parts.push(el("span", { textContent: "at" }), numIn(a.value, set("value"), { step: "any", "aria-label": "Counter value" }));
    }
    const errs = mine.filter((p) => p.action === j).map((p) => el("p", { class: "c2-msg err", textContent: p.message }));
    return el("div", { class: "c2-wact" },
      el("div", { class: "c2-wrow" }, el("span", { class: "c2-wk" }, kind),
        el("span", { class: "c2-wv" }, ...parts),
        el("span", { class: "c2-wbtns" },
          btn("↑", () => e.moveAction(i, j, "up"), { "aria-label": "Move action up", disabled: j === 0 }),
          btn("✕", () => e.removeAction(i, j), { "aria-label": "Remove action" }))),
      ...errs);
  }

  // ---- the right column: the catalogue ------------------------------------------------------------

  function renderCatalogue() {
    const groups = [...new Set(CATALOGUE.map((c) => c.group))];
    const e = ed();
    $("w-cat").replaceChildren(
      el("h2", { class: "c2-sub c2-first", textContent: "What you can show" }),
      el("p", { class: "c2-note", textContent: "Only what the player can already see, and where they see it: a pack shows nothing the game hides. Click a token to put it in the text you were editing." }),
      ...groups.flatMap((g) => [
        el("h3", { class: "c2-cath", textContent: g }),
        ...CATALOGUE.filter((c) => c.group === g).map((c) => el("div", { class: "c2-cat" },
          c.token
            ? el("button", { type: "button", class: "c2-token", textContent: tokenFor(c.token, e), onclick: () => insert(tokenFor(c.token, e)) })
            : el("code", { class: "c2-token", textContent: c.lua }),
          el("p", { class: "c2-note", textContent: c.where })))]));
  }

  const tokenFor = (t, e) => t.replace("<id>", e.counters[0]?.id ?? "name").replace("<name>", "name");

  function insert(token) {
    const t = lastText;
    if (!t || !t.isConnected) { navigator.clipboard?.writeText(token).catch(() => {}); return; }
    const at = t.selectionStart ?? t.value.length;
    t.value = t.value.slice(0, at) + token + t.value.slice(t.selectionEnd ?? at);
    t.dispatchEvent(new Event("input"));
    t.focus();
    t.setSelectionRange(at + token.length, at + token.length);
  }

  function render() {
    const e = ed();
    if (!e) return;
    if (typing) return; // the field's change event redraws once the typing is done
    // Redrawing replaces the controls: put the keyboard back on the one that had it.
    const had = document.activeElement;
    const label = had && $("editor").contains(had) ? had.getAttribute("aria-label") : null;
    const problems = ruleProblems(e.design, { sounds: sounds(), look: look(), paths: paths() });
    renderList(problems);
    renderRule(problems);
    renderCatalogue();
    if (label && !had.isConnected) {
      const again = [...document.querySelectorAll("#w-list [aria-label], #w-rule [aria-label]")].find((x) => x.getAttribute("aria-label") === label);
      again?.focus();
    }
  }

  return { render };
}
