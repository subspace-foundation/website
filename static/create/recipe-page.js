// A recipe's steps in the design editor, beside the live stage (recipes.js has the recipes). Each
// answer rebuilds the recipe's parts in the design at once, so the stage shows the result as the
// author goes; Back and Next move between the steps, and Finish ends with the Made list: what the
// recipe made and where each part now lives. The design is a normal one throughout: the editor
// saves it as it changes, and Undo takes back a change.

import { applyRecipe, partIds, stepsFor, timerStyles, digitFont, lastSecondsParts, timerSoundRoles, TIMER_COUNTS, TIMER_MOMENTS, TIMER_SHAPES, TIMER_SIZES, TIMER_SOUNDS, ANCHOR_WORDS } from "./recipes.js";
import { KEYS } from "./rules.js";
import { ANCHORS } from "./editor.js";
import { TONES, wavBytes, wavePlayer, soundPath, oggPath } from "./sounds.js";

const SAMPLE = "1:23";
// The tone each sound starts with: a bell to start, a blip a second, the alarm at the end.
const TONE_FOR = { start: "ding", tick: "blip", end: "alarm" };

/**
 * The recipe panel. `host` is the column it draws in; `ed()` the editor. The rest come from the
 * editor page: `putFiles(list)` and `dropFiles(paths)` change the pack's files, `fonts()` lists the
 * pack's grid fonts ({ path, width, height }), `fileBytes(path)` reads one, `sounds()` lists the
 * pack's sounds, `addSounds(files)` adds the author's own (resolving to their paths), `canFire()`
 * says whether the live stage runs this pack, `fire(plan)` makes moments happen on it,
 * `restart()` saves and reloads the pack on it, `tryDesign(design)` runs a design on it without
 * keeping it, `onDone(made)` closes the panel, `alive()` says whether the panel is still open on
 * the pack it was made for (a build that finishes after another pack opened is dropped), and
 * `packOpen()` whether the editor still shows that pack (the recipe's files follow its design until
 * it doesn't).
 */
export function createRecipePanel({ el, host, recipe, ed, putFiles, dropFiles, fonts, fileBytes, paths = () => [], sounds, addSounds,
  canFire, fire, restart, tryDesign, onDone, alive = () => true, packOpen = () => true }) {
  let answers = recipe.start(ed().design);
  let parts = null; // the last build, as put in the design
  const builds = []; // every build put in the design, oldest first: Undo can bring any of them back
  let at = 0; // the step shown, an index into stepsFor(...)
  let finished = false;
  let trying = false; // the stage runs "Jump to the last seconds", not the design
  let gen = 0;
  let busy = Promise.resolve();
  const player = wavePlayer();
  const fontPixels = new Map(); // style id -> { width, height, data } or null while loading

  const steps = () => stepsFor(recipe, answers);

  const KINDS = ["elements", "counters", "rules"];
  // A build's parts as forms by id, and its files' bytes by path (worked out once a build).
  const formsOf = (b) => (b.forms ??= {
    ...Object.fromEntries(KINDS.map((k) => [k, new Map(b[k].map((x) => [x.id, canon(x)]))])),
    files: new Map(b.files.map((x) => [x.path, x.data])),
  });
  // The same parts (and so the same file paths): a tone made again at its path is the newer's.
  const sameBuild = (a, b) => KINDS.every((k) => canon(a[k]) === canon(b[k]));

  /**
   * The build the design shows, and of it the ids and files there as the recipe made them.
   * - Undo, Redo or nothing since: every part of a build is there just as it made it, and no other
   *   part of the recipe's (any part of the newest build, or another build's part as that build
   *   made it). The newest such build.
   * - Otherwise the newest build, less what was deleted since. Any of its parts there in another
   *   form, or a file of its holding bytes no build wrote, means the author changed it by hand.
   * Parts with ids only other builds had are someone else's: a rule the author adds later may take
   * such an id.
   */
  function match() {
    const d = ed().design;
    const now = Object.fromEntries(KINDS.map((k) => [k, new Map((d[k] || []).map((x) => [x.id, x]))]));
    const canonNow = new Map();
    const formNow = (k, x) => { const key = `${k}:${x.id}`; if (!canonNow.has(key)) canonNow.set(key, canon(x)); return canonNow.get(key); };
    const asMade = (b, k, id) => { const x = now[k].get(id); return !!x && formNow(k, x) === formsOf(b)[k].get(id); };
    // A recipe file holding what any build wrote at its path is still the recipe's (a tone changed
    // at the same path, then undone): only bytes no build wrote are the author's.
    const anyBuild = (path, bytes) => builds.some((b) => b.files.some((x) => x.path === path && sameBytes(bytes, x.data)));
    const result = (b, changed, exact) => ({
      build: b, changed, exact,
      ...Object.fromEntries(KINDS.map((k) => [k, [...formsOf(b)[k].keys()].filter((id) => asMade(b, k, id))])),
      files: b.files.filter((x) => fileBytes(x.path)).map((x) => x.path), // bytes no build wrote make it changed
    });
    const latest = builds.at(-1);
    for (let i = builds.length - 1; i >= 0; i--) {
      const b = builds[i], f = formsOf(b);
      if (!KINDS.every((k) => [...f[k].keys()].every((id) => asMade(b, k, id)))) continue;
      const other = KINDS.some((k) => [...now[k].keys()].some((id) => !f[k].has(id)
        && (formsOf(latest)[k].has(id) || builds.some((o) => o !== b && formsOf(o)[k].has(id) && asMade(o, k, id)))));
      if (other) continue;
      const foreign = b.files.some((x) => { const bytes = fileBytes(x.path); return bytes && !anyBuild(x.path, bytes); });
      return result(b, foreign, !foreign);
    }
    const f = formsOf(latest);
    const changed = KINDS.some((k) => [...f[k].keys()].some((id) => now[k].has(id) && !asMade(latest, k, id)))
      || latest.files.some((x) => { const bytes = fileBytes(x.path); return bytes && !anyBuild(x.path, bytes); });
    return result(latest, changed, false);
  }

  /**
   * The ids and files in the design that are still the recipe's, as partIds. A part deleted since
   * is simply made again. A part or file changed by hand (or a rule deleted and a new one given its
   * id) makes all of it the author's: the next build takes none of its places, ids or files, and
   * makes a new timer beside it.
   */
  function ours() {
    const m = builds.length ? match() : null;
    if (!m) return null;
    if (m.changed) return { elements: [], counters: [], rules: [], files: [], changed: true };
    return { elements: m.elements, counters: m.counters, rules: m.rules, files: m.files };
  }

  /** Whether the design holds the last build just as it was made, its files included. */
  function showsLastBuild() {
    const m = builds.length ? match() : null;
    return !!m && m.exact && m.build === parts && parts.files.every((x) => sameBytes(fileBytes(x.path), x.data));
  }

  // Every path a build of the recipe wrote.
  const madePaths = () => new Set(builds.flatMap((b) => b.files.map((x) => x.path)));

  /**
   * While the panel is open the recipe's files follow the design: one the build it shows names
   * that has gone or holds what another build wrote (after an Undo, say) gets that build's bytes
   * back, and one neither the design nor the pack's scripts name goes, if it is still as one of the
   * recipe's builds made it.
   */
  function syncFiles() {
    if (!packOpen()) { stopSync(); return; }
    const used = JSON.stringify([ed().design, ed().scripts ?? {}]);
    const m = match();
    const back = m ? [...formsOf(m.build).files].filter(([path, data]) => {
      if (!used.includes(path)) return false;
      const bytes = fileBytes(path);
      return !bytes || (!sameBytes(bytes, data) && builds.some((b) => b.files.some((x) => x.path === path && sameBytes(bytes, x.data))));
    }).map(([path, data]) => ({ path, data })) : [];
    const gone = new Set();
    for (const b of builds) for (const x of b.files) {
      const bytes = fileBytes(x.path);
      if (bytes && !used.includes(x.path) && sameBytes(bytes, x.data)) gone.add(x.path);
    }
    if (back.length) putFiles(back);
    if (gone.size) dropFiles([...gone]);
  }
  const stopSync = ed().onChange((kind) => { if (kind === "design") syncFiles(); });
  let split = null; // the id of a last build left to the author, for the note
  // The pack's grid fonts, less the one this recipe made (offered as its number style already).
  const packFonts = () => { const mine = ours()?.files || []; return fonts().map((f) => f.path).filter((p) => !mine.includes(p)); };
  const problems = () => recipe.problems(answers);

  /** Builds the parts for the answers and puts them in the design, in place of the last build's. */
  function rebuild() {
    const g = ++gen;
    busy = busy.then(async () => {
      if (g !== gen || Object.keys(problems()).length) return;
      const before = ours();
      const p = await recipe.build(answers, ed().design, { before, fonts: Object.fromEntries(fonts().map((f) => [f.path, f])), paths: paths() });
      if (g !== gen || !alive()) return;
      if (p.files.length) putFiles(p.files);
      trying = false; // the change's save runs the design on the stage again
      // What was left to the author is theirs: only builds from here on are the recipe's.
      if (before?.changed) builds.length = 0;
      // A build like one kept already takes its place, so going back and forth keeps one copy.
      const same = builds.findIndex((b) => sameBuild(b, p));
      if (same >= 0) builds.splice(same, 1);
      builds.push(p);
      ed().change((d) => {
        const next = applyRecipe(d, p, before);
        for (const k of Object.keys(d)) delete d[k];
        Object.assign(d, next);
      }, { merge: `recipe:${recipe.id}` }); // its change event brings the files into line (syncFiles)
      const splitNow = before?.changed ? parts.elements[0]?.id ?? null : null;
      parts = p;
      // The note on a timer left to the author is new: draw the step again to show it.
      if (splitNow) { split = splitNow; render(); } else refresh();
    }).catch((e) => say(`The recipe couldn't make that: ${e.message}`, true));
    return busy;
  }

  function set(key, value, { redraw = false } = {}) {
    const path = key.split(".");
    let o = answers;
    for (const k of path.slice(0, -1)) o = o[k];
    o[path.at(-1)] = value;
    if (redraw) render(); else refresh();
    rebuild();
  }

  // ---- drawing ----------------------------------------------------------------------------

  let msg = null;
  let nextBtn = null;
  function say(text, isError = false) {
    if (!msg) return;
    msg.textContent = text;
    msg.className = isError ? "c2-msg err" : "c2-msg";
  }

  /** The problem line and Next, without drawing the questions again (so typing keeps its place). */
  function refresh() {
    if (finished || !nextBtn) return;
    const step = steps()[at];
    const p = problems();
    const mine = p[step.id];
    // A later step can't be reached past a problem in this one; one in another step is shown too.
    const other = Object.entries(p).find(([k]) => k !== step.id);
    say(mine || (other ? `${steps().find((s) => s.id === other[0])?.title ?? "Another step"}: ${other[1]}` : ""), !!(mine || other));
    nextBtn.disabled = !!mine;
  }

  const seg = (label, list, value, onPick) => el("div", { class: "c2-seg c2-rseg", role: "group", "aria-label": label },
    ...list.map((o) => el("button", {
      type: "button", class: "btn btn-secondary btn-sm", textContent: o.label, title: o.help || "",
      "aria-pressed": o.id === value ? "true" : "false", onclick: () => onPick(o.id),
    })));
  const field = (label, control, note) => el("div", { class: "c2-rfield" },
    el("span", { class: "c2-rlabel", textContent: label }), control, note ? el("p", { class: "c2-note", textContent: note }) : null);
  const input = (props, onInput) => {
    const i = el("input", { class: "c2-in", autocomplete: "off", spellcheck: false, ...props });
    i.addEventListener("input", () => onInput(i.value));
    return i;
  };
  const select = (label, list, value, onPick) => {
    const s = el("select", { class: "c2-in", "aria-label": label },
      ...list.map((o) => el("option", { value: o.id, textContent: o.label, selected: o.id === value })));
    s.addEventListener("change", () => onPick(s.value));
    return s;
  };
  const colour = (label, key) => {
    const i = el("input", { type: "color", class: "c2-rcolour", value: answers[key], "aria-label": label });
    i.addEventListener("input", () => { set(key, i.value); drawGallery(); });
    return el("label", { class: "c2-rinline" }, i, el("span", { textContent: label }));
  };

  // A clock sample in a number style, tinted with the timer's colour as the client tints a grid font.
  function sample(style) {
    if (style.id === "client") {
      // Through the style property: the site's CSP refuses style attributes.
      const s = el("span", { class: "c2-rclient", textContent: SAMPLE });
      if (s.style) s.style.color = answers.color;
      return s;
    }
    const c = el("canvas", { class: "c2-rsample", width: SAMPLE.length * 16, height: 24, "aria-hidden": "true", "data-style": style.id });
    paint(c, style);
    return c;
  }

  function paint(c, style) {
    const pic = fontPixels.get(style.id);
    if (pic === undefined) { loadFont(style); return; }
    const g = pic && c.getContext?.("2d");
    if (!g) return; // still loading, or no canvas to draw on
    const cw = Math.floor(pic.width / 16), ch = Math.floor(pic.height / 6);
    c.width = SAMPLE.length * cw;
    c.height = ch;
    const img = g.createImageData(c.width, c.height);
    const tint = [1, 3, 5].map((i) => parseInt(answers.color.slice(i, i + 2), 16) / 255);
    [...SAMPLE].forEach((chr, n) => {
      const i = chr.charCodeAt(0) - 32, sx = (i % 16) * cw, sy = Math.floor(i / 16) * ch;
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          const s = ((sy + y) * pic.width + sx + x) * 4, d = (y * c.width + n * cw + x) * 4;
          const r = pic.data[s], gg = pic.data[s + 1], b = pic.data[s + 2];
          if (!r && !gg && !b) continue; // black is see-through in the game
          img.data[d] = r * tint[0]; img.data[d + 1] = gg * tint[1]; img.data[d + 2] = b * tint[2]; img.data[d + 3] = 255;
        }
    });
    g.putImageData(img, 0, 0);
  }

  async function loadFont(style) {
    fontPixels.set(style.id, null);
    try {
      if (style.format) fontPixels.set(style.id, digitFont(style.format));
      else {
        const bytes = fileBytes(style.path);
        const bmp = await createImageBitmap(new Blob([bytes]));
        const c = el("canvas", { width: bmp.width, height: bmp.height });
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(bmp, 0, 0);
        fontPixels.set(style.id, g.getImageData(0, 0, bmp.width, bmp.height));
      }
    } catch { /* no sample for a font the browser can't read */ }
    drawGallery();
  }

  function drawGallery() {
    if (typeof host.querySelectorAll !== "function") return;
    const styles = timerStyles(packFonts());
    for (const c of host.querySelectorAll("canvas.c2-rsample")) {
      const style = styles.find((s) => s.id === c.getAttribute("data-style"));
      if (style && fontPixels.get(style.id)) paint(c, style);
    }
    for (const s of host.querySelectorAll(".c2-rclient")) s.style.color = answers.color;
  }

  function momentRow(role, label) {
    const m = answers[role];
    const extra = m.kind === "chat.arena"
      ? input({ value: m.text, maxLength: 120, placeholder: "round starts", "aria-label": `${label}: the arena message contains` }, (v) => set(`${role}.text`, v))
      : m.kind === "key" ? select(`${label}: the key`, KEYS.map((k) => ({ id: k, label: k })), m.key, (v) => set(`${role}.key`, v)) : null;
    return field(label, el("div", { class: "c2-rinline" },
      select(label, TIMER_MOMENTS[role], m.kind, (v) => set(`${role}.kind`, v, { redraw: true })), extra));
  }

  function soundRow(s) {
    const v = answers.sounds[s.id];
    const kinds = [{ id: "none", label: "None" }, { id: "tone", label: "A tone made here" },
      { id: "pack", label: "One of the pack's sounds" }, { id: "own", label: "A file of your own…" }];
    const pick = (kind) => {
      // The file picker answers later, if at all: until then the row shows the answer as it is.
      if (kind === "own") { kindSel.value = v.kind; file.click(); return; }
      const next = { kind };
      if (kind === "tone") next.tone = TONE_FOR[s.id];
      if (kind === "pack") next.path = sounds()[0] ?? "";
      set(`sounds.${s.id}`, next, { redraw: true });
    };
    const file = el("input", { type: "file", class: "c2-file", accept: ".wav,.wa2,.ogg,audio/wav,audio/x-wav,audio/ogg", "aria-label": `${s.label}: your own sound` });
    file.addEventListener("change", async () => {
      let f = file.files?.[0];
      if (!f) return;
      // A file named like one the recipe made (timer-tick.wav) would take its place: it gets a
      // name of its own.
      const pathOf = (name) => (/\.ogg$/i.test(name) ? oggPath(name) : soundPath(name));
      const mine = madePaths();
      if (mine.has(pathOf(f.name)) && typeof File === "function") {
        const dot = f.name.lastIndexOf(".");
        const [stem, ext] = dot > 0 ? [f.name.slice(0, dot), f.name.slice(dot)] : [f.name, ""];
        const taken = new Set(paths());
        const free = (name) => !taken.has(pathOf(name)) && !mine.has(pathOf(name));
        let name = `${stem}-own${ext}`;
        for (let n = 2; !free(name); n++) name = `${stem}-own-${n}${ext}`;
        f = new File([f], name, { type: f.type });
      }
      const [path] = await addSounds([f]);
      if (path) set(`sounds.${s.id}`, { kind: "pack", path }, { redraw: true });
      else say("That sound couldn't be added: the assets column says why.", true);
    });
    const extra = v.kind === "tone"
      ? el("span", { class: "c2-rinline" },
        select(`${s.label}: the tone`, Object.entries(TONES).map(([id, t]) => ({ id, label: t.label })), v.tone, (t) => set(`sounds.${s.id}.tone`, t)),
        el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Play",
          onclick: () => player(wavBytes(TONES[answers.sounds[s.id].tone].make())) }))
      : v.kind === "pack"
        ? select(`${s.label}: the sound`, sounds().map((p) => ({ id: p, label: p.replace(/^sounds\//, "") })), v.path, (p) => set(`sounds.${s.id}.path`, p))
        : null;
    const kindSel = select(s.label, kinds, v.kind, pick);
    return field(s.label, el("div", { class: "c2-rinline" }, kindSel, extra, file));
  }

  // ---- the steps -------------------------------------------------------------------------------

  const QUESTIONS = {
    count: () => {
      const counting = answers.count !== "arena";
      const help = TIMER_COUNTS.find((c) => c.id === answers.count)?.help;
      const mins = Math.floor(Number(answers.seconds) / 60) || 0, secs = Number(answers.seconds) % 60 || 0;
      const time = () => set("seconds", Number(m.value || 0) * 60 + Number(s.value || 0));
      const m = el("input", { class: "c2-in c2-num", type: "number", min: 0, max: 99, value: mins, inputMode: "numeric", "aria-label": "Minutes" });
      const s = el("input", { class: "c2-in c2-num", type: "number", min: 0, max: 59, value: secs, inputMode: "numeric", "aria-label": "Seconds" });
      m.addEventListener("input", time);
      s.addEventListener("input", time);
      return [
        field("It counts", seg("It counts", TIMER_COUNTS, answers.count, (v) => set("count", v, { redraw: true })), help),
        counting ? field(answers.count === "down" ? "From" : "Up to", el("div", { class: "c2-rinline" }, m, el("span", { textContent: "min" }), s, el("span", { textContent: "s" })),
          answers.count === "up" ? "0:00 counts up for ever." : null) : null,
        answers.count === "arena" ? el("p", { class: "c2-note", textContent: "The game mode's own clock (a round's time in a game mode the server runs) comes when the client lets packs read it." }) : null,
      ];
    },
    moments: () => [
      momentRow("start", "Start"),
      momentRow("stop", "Stop"),
      momentRow("reset", "Reset"),
      el("p", { class: "c2-note", textContent: "Arena messages are the yellow lines; most classic game modes announce rounds in them. A key is one the client lets packs bind; players can rebind it." }),
    ],
    look: () => {
      const counting = answers.count !== "arena";
      const styles = timerStyles(packFonts());
      return [
        field("Shape", seg("Shape", TIMER_SHAPES, answers.shape, (v) => set("shape", v, { redraw: true })), TIMER_SHAPES.find((s) => s.id === answers.shape)?.help),
        answers.shape === "titled" ? field("Title", input({ value: answers.title, maxLength: 24, "aria-label": "Title" }, (v) => set("title", v))) : null,
        field("Number style", el("div", { class: "c2-rgallery", role: "group", "aria-label": "Number style" },
          ...styles.map((st) => el("button", {
            type: "button", class: "c2-rstyle", "aria-pressed": st.id === answers.style ? "true" : "false", title: st.label,
            onclick: () => set("style", st.id, { redraw: true }),
          }, sample(st), el("span", { textContent: st.label })))),
        styles.length > 6 ? null : "The pack's own grid fonts show here too."),
        field("Colours", el("div", { class: "c2-rinline" }, colour("Numbers", "color"), answers.shape === "plain" ? null : colour("Box", "back"))),
        counting ? field("Last seconds", el("div", { class: "c2-rinline" },
          el("label", { class: "c2-rinline" }, (() => {
            const c = el("input", { type: "checkbox", class: "c2-check", checked: !!answers.warn, "aria-label": "Warn in the last seconds" });
            c.addEventListener("change", () => set("warn", c.checked, { redraw: true }));
            return c;
          })(), el("span", { textContent: "Turn" })),
          answers.warn ? colour("for the last", "warnColor") : null,
          answers.warn ? input({ type: "number", class: "c2-in c2-num", min: 1, max: 60, value: answers.warnAt, inputMode: "numeric", "aria-label": "How many seconds" }, (v) => set("warnAt", Number(v))) : null,
          answers.warn ? el("span", { textContent: "seconds" }) : null)) : null,
      ];
    },
    place: () => [
      field("Starts at", el("div", { class: "c2-rgrid", role: "group", "aria-label": "Where it starts" },
        ...ANCHORS.map((a) => el("button", {
          type: "button", class: "btn btn-secondary btn-sm", "aria-label": ANCHOR_WORDS[a], title: ANCHOR_WORDS[a],
          "aria-pressed": a === answers.anchor ? "true" : "false", onclick: () => set("anchor", a, { redraw: true }),
        }, el("span", { class: "c2-rdot", "aria-hidden": "true" })))),
      `The ${ANCHOR_WORDS[answers.anchor]} of the screen, 8 units in from the edges. Where a part of the client's own HUD is there, the client moves the box to the nearest free place along that edge.`),
      field("Size", seg("Size", TIMER_SIZES, answers.size, (v) => set("size", v, { redraw: true })),
        "Players can make it up to four times bigger, or smaller, in the client's layout editor."),
    ],
    sounds: () => {
      const counting = answers.count !== "arena";
      if (!counting) return [el("p", { class: "c2-note", textContent: "The arena's timer starts and stops on its own, so this timer has no moments to play sounds at. Rules in the When tab can play sounds at other moments." })];
      const roles = timerSoundRoles(answers);
      return TIMER_SOUNDS.filter((s) => roles.includes(s.id)).map(soundRow);
    },
    try: () => tryRows(),
  };

  function tryRows() {
    if (!canFire()) {
      return [el("p", { class: "c2-msg", textContent: "Turn on the live client to try it here: set the stage to Live client. The design is saved either way." })];
    }
    const rows = [];
    const act = (label, onclick, note) => rows.push(el("p", { class: "c2-rinline" },
      el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: label, onclick }), note ? el("span", { class: "muted", textContent: note }) : null));
    const moment = (role, verb) => {
      const m = answers[role];
      if (m.kind === "none") return;
      if (m.kind === "load" || m.kind === "arena_enter") act(`${verb}: restart the pack`, () => restart(), "the pack starts again in the arena");
      else if (m.kind === "chat.arena") act(`${verb}: arena message`, () => fire({ steps: [["arena", m.text]], every: 0.25 }), `“${m.text}”`);
      else if (m.kind === "death") act(`${verb}: I die`, () => fire({ steps: [["death", ""]], every: 0.25 }));
      else if (m.kind === "key") rows.push(el("p", { class: "c2-note", textContent: `${verb}: click the stage, then press ${m.key}.` }));
      else if (m.kind === "arena_leave") rows.push(el("p", { class: "c2-note", textContent: `${verb} happens as you leave the arena, which the stage doesn't do.` }));
    };
    if (answers.count === "arena") {
      rows.push(el("p", { class: "c2-note", textContent: "The stage's built-in arena runs no timer, so the timer shows nothing here. In an arena with a timer it shows the time left." }));
      return rows;
    }
    moment("start", "Start");
    moment("stop", "Stop");
    moment("reset", "Reset");
    const last = parts && lastSecondsParts(parts, answers);
    if (last) {
      act("Jump to the last seconds", () => { trying = true; tryDesign(applyRecipe(ed().design, last, ours())); },
        "runs it from just before the warning; the timer as designed comes back when you leave this step");
    }
    return rows;
  }

  // The design back on the stage after "Jump to the last seconds".
  function untry() {
    if (!trying) return;
    trying = false;
    restart();
  }

  // A redraw replaces every control: the one that had focus gets it back, found by what it is.
  const focusKey = (e) => e && `${e.tagName}|${e.getAttribute?.("aria-label") ?? ""}|${e.getAttribute?.("aria-label") ? "" : e.textContent}`;
  function keepFocus(draw) {
    const had = typeof document !== "undefined" && document.activeElement && host.contains(document.activeElement) ? focusKey(document.activeElement) : null;
    draw();
    if (!had || typeof host.querySelectorAll !== "function") return;
    const again = [...host.querySelectorAll("button, select, input")].find((e) => !e.disabled && focusKey(e) === had)
      ?? host.querySelector("h2");
    again?.focus?.();
  }

  function render() {
    if (finished || steps()[at]?.id !== "try") untry();
    if (finished) return keepFocus(renderMade);
    keepFocus(renderSteps);
  }

  function renderSteps() {
    const list = steps();
    at = Math.min(at, list.length - 1);
    const step = list[at];
    const body = QUESTIONS[step.id]?.() ?? [];
    msg = el("p", { class: "c2-msg", role: "status" });
    const back = el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Back", disabled: at === 0,
      onclick: () => { at--; render(); } });
    const last = at === list.length - 1;
    nextBtn = el("button", { type: "button", class: "btn btn-primary btn-sm", textContent: last ? "Finish" : "Next",
      onclick: async () => {
        if (problems()[step.id]) return;
        if (last) {
          await busy;
          // Parts undone, deleted or changed since the last build are made again from the answers,
          // so the Made list is true.
          if (parts && !showsLastBuild()) await rebuild();
          finished = true;
          render();
          return;
        }
        at++;
        render();
      } });
    host.replaceChildren(
      el("p", { class: "c2-rkicker muted", textContent: `Recipe: ${recipe.title}` }),
      el("ol", { class: "c2-rsteps", "aria-label": "Steps" }, ...list.map((s, i) => el("li",
        i === at ? { class: "c2-now", "aria-current": "step" } : { class: i < at ? "c2-done" : "" },
        el("button", { type: "button", class: "c2-rstep", textContent: s.title, disabled: i > at && Object.keys(problems()).length > 0,
        onclick: () => { at = i; render(); } })))),
      el("h2", { class: "c2-sub c2-first", id: "r-step-title", tabindex: "-1", textContent: `${at + 1}. ${step.title}` }),
      el("p", { class: "c2-note", textContent: step.help }),
      el("div", { class: "c2-rbody", role: "group", "aria-labelledby": "r-step-title" }, ...body.filter(Boolean)),
      msg,
      el("p", { class: "c2-rnav" }, back, nextBtn),
      ...(split ? [el("p", { class: "c2-note", textContent: `${split} was changed by hand, so it's yours now: these answers make a new timer beside it. Delete one in the Design tab if you don't want both.` })] : []),
      el("p", { class: "c2-note", textContent: "The timer's parts are rebuilt from these answers, so finish here before changing them by hand." }),
    );
    refresh();
  }

  function renderMade() {
    const list = parts?.made ?? [];
    host.replaceChildren(
      el("p", { class: "c2-rkicker muted", textContent: `Recipe: ${recipe.title}` }),
      el("h2", { class: "c2-sub c2-first", tabindex: "-1", textContent: "Made" }),
      el("p", { class: "c2-note", textContent: "Everything the recipe made is a normal part of the design now: change any of it in the editor." }),
      el("ul", { class: "c2-rmade" }, ...list.map((m) => el("li", {}, el("strong", { textContent: m.what }), el("span", { class: "muted", textContent: m.where })))),
      el("p", { class: "c2-rnav" },
        el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Change the answers", onclick: () => { finished = false; render(); } }),
        el("button", { type: "button", class: "btn btn-primary btn-sm", textContent: "Back to the editor", onclick: () => { stopSync(); onDone(list, parts); } })),
    );
  }

  rebuild();
  render();
  return {
    render,
    /** What the last build made (for tests and the editor). */
    get parts() { return parts; },
    get answers() { return answers; },
    /** How many builds Undo could bring back (for tests). */
    get buildsKept() { return builds.length; },
    settled: () => busy,
  };
}

// Key-order-free JSON, to tell whether a part is still as the recipe built it.
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

function sameBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
