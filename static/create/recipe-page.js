// A recipe's steps in the design editor, beside the live stage (recipes.js has the recipes). Each
// answer rebuilds the recipe's parts in the design at once, so the stage shows the result as the
// author goes; Back and Next move between the steps, and Finish ends with the Made list: what the
// recipe made and where each part now lives. The design is a normal one throughout: the editor
// saves it as it changes, and Undo takes back a change.

import { applyRecipe, partIds, stepsFor, digitFont, lastSecondsParts, timerSoundRoles, timerCounting, TIMER_COUNTS, TIMER_MOMENTS, TIMER_SHAPES, TIMER_SIZES, TIMER_SOUNDS, ANCHOR_WORDS, stackCorner,
  STREAK_TIERS, UNDER_ENERGY, BANNER_SHAPES, BANNER_SIZES, BANNER_SOUNDS, BANNER_BURSTS, bannerSoundRoles, bannerTiers,
  SCORE_LAYOUTS, SCORE_SHAPES, SCORE_SIZES, SCORE_SOUNDS, SAMPLE_SCORES, MAX_TEAMS, NAME_MAX, FREQ_MAX, TEAM_COLORS,
  sampleScoreParts, sampleGoalText, boardShows, FEED_KILLS, FEED_NEWEST, FEED_SIZES, FEED_SOUNDS, FEED_WORD_MAX, FEED_TOP_RIGHT,
  EVENT_MOMENTS, EVENT_STREAK, EVENT_VOLUME, EVENT_TEXT_MAX, EVENT_MAX, eventsOn, eventRule, eventName,
  AURA_SHAPES, AURA_WHEN, AURA_PULSES, AURA_SPINS, AURA_SIZE, AURA_OPACITY, AURA_SECONDS, AURA_STREAK, auraPicture,
  MULTI_TIERS, MULTI_TOP, MULTI_WITHIN, MULTI_SOUNDS, multiTiers, multiBurstWords,
  SETTING_NAME, settingParts, settingWants, settingKeys, settingName, patchHolds } from "./recipes.js";
import { KEYS, trySteps } from "./rules.js";
import { ANCHORS } from "./editor.js";
import { TONES, wavBytes, wavePlayer, soundPath, oggPath, risingNote } from "./sounds.js";

// The tone each sound starts with: a bell to start, a blip a second, the alarm at the end; a rising
// tone with a banner, a falling one when the streak ends, a chime for a goal.
const TONE_FOR = { start: "ding", tick: "blip", end: "alarm", kill: "up", ended: "down", goal: "chime",
  mykill: "up", mydeath: "down", streak: "chime", otherkill: "blip", flag: "chime", enter: "ding", message: "ding", key: "blip" };

// The look keys a design binds, worked out once per design (each settings run's listener asks).
const boundKeys = new WeakMap();
function lookKeysOf(design) {
  if (!boundKeys.has(design)) boundKeys.set(design, new Set([...JSON.stringify(design).matchAll(/"look":"([^"]+)"/g)].map((m) => m[1])));
  return boundKeys.get(design);
}
// Each panel's own undo step: a second run straight after the first is a step of its own.
let panels = 0;

/**
 * The recipe panel. `host` is the column it draws in; `ed()` the editor. The rest come from the
 * editor page: `putFiles(list)` and `dropFiles(paths)` change the pack's files, `fonts()` lists the
 * pack's grid fonts ({ path, width, height }), `fileBytes(path)` reads one, `paths()` lists every
 * file of the pack (the files the recipe makes keep clear of them), `sounds()` lists the pack's sounds, `addSounds(files)` adds the author's own (resolving to their paths), `canFire()`
 * says whether the live stage runs this pack, `fire(plan)` makes moments happen on it,
 * `restart()` saves and reloads the pack on it, `tryDesign(design)` runs a design on it without
 * keeping it, `onDone(made)` closes the panel, `alive()` says whether the panel is still open on
 * the pack it was made for (a build that finishes after another pack opened is dropped), and
 * `packOpen()` whether the editor still shows that pack (the recipe's files follow its design until
 * it doesn't). `lookRows()` gives the look's rows ({ settings, variants }, settings null while
 * manifest.toml's can't be read), and `putSettings(rows)` (each in place of the row with its key, or
 * at the end) and `dropSettings(keys)` change its settings: a settings recipe's rows follow its
 * design as its files do. `droppedRows` (key -> row) holds the rows taken away for Redo to bring
 * back: one map for every panel on the pack, so the last run's row is the one that comes back.
 */
export function createRecipePanel({ el, host, recipe, ed, putFiles, dropFiles, fonts, fileBytes, paths = () => [], sounds, addSounds,
  canFire, fire, restart, tryDesign, onDone, alive = () => true, packOpen = () => true,
  lookRows = () => null, putSettings = () => {}, dropSettings = () => {}, droppedRows = new Map() }) {
  let answers = recipe.start(ed().design);
  let parts = null; // the last build, as put in the design
  const builds = []; // the builds a kept state shows or whose files are in the pack, each once, oldest first
  let at = 0; // the step shown, an index into stepsFor(...)
  let finished = false;
  let kept = null; // the build Finish left as the author changed it, for the Made list
  let behind = false; // the last answers' build gave up: the design holds an earlier one
  let note = ""; // an error that stays until the next answer or build: the recipe gave up, a sound wasn't added
  let madeWarn = null; // the warning line of the Made list
  let trying = false; // the stage runs a stand-in ("Jump to the last seconds", sample scores), not the design
  let tryBoard = null; // on the scoreboard's Try step, not trying: whether the board it offers has its group
  let tryTeams = []; // the teams whose scores the sample board runs ({ freq, name }), in its goal rules' order
  // The parts left to the author at each split: their ids by kind, and `pre`, the design's state
  // where the split's undo step starts. While the split is done (`pre` in the past, or fallen off
  // its far end) what the author no longer has of those ids isn't the answers' doing, whichever build
  // made them. Undo past the split (`pre` now, or ahead in Redo) gives them back. Undone, it is done
  // again only by Redo, to `redo`, the state Redo went to from `pre`: any other change from `pre`
  // (which takes Redo away, and puts `pre` in the past too) ends the split for good. Run on every
  // change of the design, so each step of Undo and Redo is seen.
  let handed = [];
  const handedIds = (k) => new Set(handed.filter((h) => !h.undone).flatMap((h) => [...h[k]]));
  function followSplits() {
    const e = ed();
    const now = e.snapshot(), past = e.past ?? [], future = e.future ?? [];
    handed = handed.filter((h) => {
      // Undo or Redo to `pre` leaves Redo there; a hand change back to that same state leaves none.
      if (h.pre === now && future.length) { h.undone = true; h.redo = future.at(-1); return true; }
      if (future.includes(h.pre)) { h.undone = true; return true; }
      if (past.includes(h.pre)) {
        if (h.undone && !(past.at(-1) === h.pre && now === h.redo)) return false; // not Redo: a change
        h.undone = false;
        return true;
      }
      return !h.undone; // undone, then Redo went: gone; done, it fell off the past
    });
  }
  let gen = 0;
  let busy = Promise.resolve();
  let started = 0;
  // Waits for every build asked for, those a build asks for again included.
  const idle = async () => { let b; do { b = busy; await b; } while (b !== busy); };
  const player = wavePlayer();
  const fontPixels = new Map(); // style id -> { width, height, data } or null while loading

  const steps = () => stepsFor(recipe, answers);

  const KINDS = ["elements", "counters", "rules"];
  // A build's parts as forms by id, and its files' bytes by path (worked out once a build).
  const formsOf = (b) => (b.forms ??= {
    ...Object.fromEntries(KINDS.map((k) => [k, new Map(b[k].map((x) => [x.id, canon(x)]))])),
    files: new Map(b.files.map((x) => [x.path, x.data])),
  });
  // The same parts and files: going back to answers brings back the build they made before.
  const sameBuild = (a, b) => KINDS.every((k) => canon(a[k]) === canon(b[k]))
    && canon(a.settings ?? []) === canon(b.settings ?? []) && canon(a.patch ?? []) === canon(b.patch ?? [])
    && a.files.length === b.files.length && a.files.every((x, i) => x.path === b.files[i].path && sameBytes(x.data, b.files[i].data));
  // Whether a build of the recipe wrote these bytes at this path.
  const anyBuild = (path, bytes) => builds.some((b) => b.files.some((x) => x.path === path && sameBytes(bytes, x.data)));
  const usedText = () => JSON.stringify([ed().design, ed().scripts ?? {}]);

  /*
   * Which build the design shows is followed, not guessed. Each design state seen while the panel is
   * open is kept with the build it shows, while Undo or Redo can still reach it (see forget). A
   * build puts its state there. Undo and Redo come back to a state seen before, and show its build. Any other change is a hand edit to the state before it,
   * and shows the same build. Of that build, a part there in another form (changed, or deleted and a
   * new part given its id) is a hand change; a part deleted is simply made again; and a part with
   * an id the build doesn't have is someone else's, whatever other build had it.
   */
  const seen = new Map(); // ed().snapshot() -> the build it shows
  let cur = null; // the build the design shows; null before the first build
  let applying = false; // a rebuild is putting its build in the design
  function remember(build, key = ed().snapshot()) {
    seen.set(key, build);
    cur = build;
    forget();
  }
  /**
   * Keeps only the states Undo and Redo can still reach (the editor's own history), and the builds
   * those states show or whose files are in the pack as they made them. A drag or typing makes a
   * state for every step but one undo step, so the states in between go.
   */
  function forget() {
    const e = ed();
    const past = e.past ?? [], future = e.future ?? [];
    if (seen.size <= past.length + future.length + 1 + 32) return;
    const reach = new Set([...past, ...future, e.snapshot()]);
    for (const key of [...seen.keys()]) if (!reach.has(key)) seen.delete(key);
    const keep = new Set([...seen.values(), cur, parts]);
    for (let i = builds.length - 1; i >= 0; i--) {
      const b = builds[i];
      if (!keep.has(b) && !b.files.some((x) => sameBytes(fileBytes(x.path), x.data))) builds.splice(i, 1);
    }
  }
  function partsEdited(b) {
    const d = ed().design, f = formsOf(b);
    return KINDS.some((k) => (d[k] || []).some((x) => f[k].has(x.id) && f[k].get(x.id) !== canon(x)));
  }
  function track() {
    followSplits();
    const key = ed().snapshot();
    const known = seen.get(key);
    if (known || cur) remember(known ?? cur, key);
    // Undo or Redo back to a build of the answers as they are: the build the recipe gave up on is there.
    if (behind && known?.answers?.has(JSON.stringify(answers))) {
      behind = false;
      note = "";
      parts = known;
    }
  }
  // A file of the build that the design or the pack's scripts still name, holding bytes no build wrote.
  const filesEdited = (b, used = usedText()) => b.files.some((x) => {
    const bytes = fileBytes(x.path);
    return bytes && used.includes(x.path) && !anyBuild(x.path, bytes);
  });

  /**
   * The ids and files in the design that are still the recipe's, as partIds: those of the build the
   * design shows. A part or a used file of it changed by hand makes all of it the author's: the next
   * build takes none of its places, ids or files, and makes a new one beside it.
   */
  function ours() {
    if (!cur) return null;
    const b = cur;
    if (partsEdited(b) || filesEdited(b)) return { elements: [], counters: [], rules: [], files: [], changed: true };
    const d = ed().design;
    const there = (k) => { const ids = new Set((d[k] || []).map((x) => x.id)); return [...formsOf(b)[k].keys()].filter((id) => ids.has(id)); };
    return {
      elements: there("elements"), counters: there("counters"), rules: there("rules"),
      files: b.files.filter((x) => { const bytes = fileBytes(x.path); return bytes && anyBuild(x.path, bytes); }).map((x) => x.path),
      ...(b.patch?.length ? { patch: b.patch } : {}),
      // The look's rows a build of this run made, still as made (one changed on the Look tab since is
      // the author's, used as theirs), whichever build the design shows: the next build makes them again.
      ...(() => {
        const settings = (lookRows()?.settings ?? []).filter((now) => now && builds.some((o) => (o.settings ?? []).some((x) => x.key === now.key && canon(x) === canon(now))))
          .map((r) => r.key);
        return settings.length ? { settings } : {};
      })(),
    };
  }

  /** Whether the design holds the last build whole, just as it was made, its files included. */
  // A build that puts nothing in the design (answers that ask for nothing).
  const isEmptyBuild = (b) => KINDS.every((k) => !b[k].length) && !b.files.length && !b.patch?.length && !b.settings?.length;
  // Whether two editor snapshots differ at most in the design's runtime (and in an empty list a
  // build adds where the design had none: the editor drops the key with its last entry).
  function sameButRuntime(a, b) {
    const strip = (s) => {
      const o = JSON.parse(s);
      delete o.design.runtime;
      for (const k of ["elements", "counters", "rules"]) if (Array.isArray(o.design[k]) && !o.design[k].length) delete o.design[k];
      return JSON.stringify(o);
    };
    return strip(a) === strip(b);
  }

  function showsLastBuild() {
    const o = ours();
    return !!o && !o.changed && cur === parts
      && KINDS.every((k) => o[k].length === parts[k].length)
      && (parts.patch ?? []).every((x) => patchHolds(ed().design, x))
      && parts.files.every((x) => sameBytes(fileBytes(x.path), x.data));
  }

  // Every path a build of the recipe wrote.
  const madePaths = () => new Set(builds.flatMap((b) => b.files.map((x) => x.path)));

  /**
   * While the panel is open the recipe's files follow the design: one the build it shows names
   * that has gone or holds what another build wrote (after an Undo, say) gets that build's bytes
   * back, and one neither the design nor the pack's scripts name goes, if it is still as one of the
   * recipe's builds made it. Bytes no build wrote are never touched.
   */
  function syncFiles() {
    if (!packOpen()) { stopSync(); return; }
    const used = usedText();
    const back = cur ? cur.files.filter(({ path, data }) => {
      if (!used.includes(path)) return false;
      const bytes = fileBytes(path);
      return !bytes || (!sameBytes(bytes, data) && anyBuild(path, bytes));
    }) : [];
    const gone = new Set();
    for (const b of builds) for (const x of b.files) {
      const bytes = fileBytes(x.path);
      if (bytes && !used.includes(x.path) && sameBytes(bytes, x.data)) gone.add(x.path);
    }
    if (back.length) putFiles(back.map(({ path, data }) => ({ path, data })));
    if (gone.size) dropFiles([...gone]);
  }

  /**
   * Likewise the look's rows a settings build made (the `[[setting]]` tables): one the design no
   * longer binds goes, if it is still as a build made it (Undo past the build, or an answer that
   * doesn't want it) and nothing else names it (another setting's Show if, or the pack's own Lua);
   * one the recipe took away comes back when the design binds it again (Redo). A row the author
   * made, or changed on the Look tab, is never touched.
   */
  function syncSettings() {
    const rows = lookRows()?.settings;
    if (!rows) return;
    // Nothing of this recipe's in the look or waiting for Redo (a closed run, long after): nothing to do.
    const keys = new Set(builds.flatMap((b) => (b.settings ?? []).map((r) => r.key)));
    if (!rows.some((r) => keys.has(r?.key)) && ![...droppedRows.keys()].some((k) => keys.has(k))) return;
    const bound = lookKeysOf(ed().design);
    const have = new Map(rows.map((r) => [r?.key, r]));
    const shownIf = new Set(rows.map((r) => r?.show_if?.key).filter((k) => typeof k === "string"));
    const lua = Object.values(ed().scripts ?? {}).filter((x) => typeof x === "string").join("\n");
    const named = (k) => bound.has(k) || shownIf.has(k) || new RegExp(`\\b${k}\\b`).test(lua);
    const drop = new Set();
    for (const b of builds) for (const r of b.settings ?? []) {
      const now = have.get(r.key);
      if (now && !named(r.key) && canon(now) === canon(r)) { drop.add(r.key); droppedRows.set(r.key, r); }
    }
    // One the look has again (the author's own, say) is no longer waiting for Redo.
    for (const k of [...droppedRows.keys()]) if (have.has(k) && !drop.has(k)) droppedRows.delete(k);
    const add = [...droppedRows].filter(([k]) => bound.has(k) && !have.has(k)).map(([, r]) => r);
    for (const r of add) droppedRows.delete(r.key);
    if (drop.size) dropSettings([...drop]);
    if (add.length) putSettings(add);
  }
  // Once the panel is closed, a settings recipe's rows still follow Undo and Redo, until another pack opens.
  function keepRows() {
    if (!builds.some((b) => b.settings?.length)) return;
    const stop = ed().onChange((kind) => {
      if (kind !== "design") return;
      if (!packOpen()) { stop(); return; }
      syncSettings();
    });
  }
  const undoKey = `recipe:${recipe.id}:${++panels}`;
  const stopSync = ed().onChange((kind) => {
    if (kind !== "design") return;
    if (applying) return; // the rebuild records its state and brings its own files in
    track();
    syncFiles();
    syncSettings();
    if (split && !finished && (splitShown !== splitOn() || (splitShown && splitRules && splitSaid !== splitNote()))) render(); // Undo past the split, or back; one of its rules deleted
    else if (!finished && tryBoard !== null && tryBoard !== hasBoard()) render(); // the board's group came back, or went
    else if (finished && madeWarn) { madeWarn.textContent = stillNamed(); madeWarn.hidden = !madeWarn.textContent; }
    else refresh(); // the warning, as the design now is
  });
  let split = null; // the id of a last build left to the author, for the note: its first part, or its first rule when it has no parts
  let splitRules = null; // a build with no parts: the ids of all its rules, any of which the author may have changed
  let splitShown = false;
  // The note shows while the design holds that part (one of those rules) and the build it shows
  // isn't it (Undo past the split gives it back to the recipe).
  const firstOf = (b) => (b?.elements.length ? b.elements[0].id : b?.rules[0]?.id ?? null);
  const splitOn = () => {
    if (!split) return false;
    if (!splitRules) return (ed().design.elements || []).some((e) => e.id === split) && firstOf(cur) !== split;
    return splitLeft().length > 0;
  };
  // Those of the split set's rules still in the design and not the build's it shows (a new build
  // may take the id of one the author deleted).
  const splitLeft = () => {
    const mine = new Set((cur?.rules || []).map((r) => r.id));
    const there = new Set((ed().design.rules || []).map((r) => r.id));
    return (splitRules || []).filter((id) => there.has(id) && !mine.has(id));
  };
  // The note for a split set of rules: "rule r2 is", "rules r1 and r2 are", "rules r1, r2 and r3 are".
  const splitNote = () => {
    const left = splitLeft();
    const list = left.length > 1 ? `rules ${left.slice(0, -1).join(", ")} and ${left.at(-1)} are` : `rule ${left[0]} is`;
    return `The ${recipe.noun}'s rules were changed by hand, so ${list} yours now: these answers make new rules beside ${left.length > 1 ? "them" : "it"}. Delete one set in the When tab if you don't want both.`;
  };
  let splitSaid = ""; // the note as drawn, so a rule deleted or brought back redraws it
  // The pack's grid fonts, less the one this recipe made (offered as its number style already).
  const packFonts = () => { const mine = ours()?.files || []; return fonts().map((f) => f.path).filter((p) => !mine.includes(p)); };
  const problems = () => {
    const look = lookRows();
    return recipe.problems(answers, { design: ed().design, before: ours(), look: look ? look.settings : [] });
  };

  /**
   * When the answers took away a counter or layer an earlier build had (the arena's timer needs no
   * counter; just the numbers need no box or title), Undo included, and the design has none by that id now, the
   * author's own rules and layers that still name it, said as one line; "" when none does. Worked
   * out from the design as it is, so it goes once the author mends the rule or Undo brings the part
   * back, and stays while a rule still names it.
   */
  function stillNamed() {
    if (!cur) return "";
    const d = ed().design;
    // What a build kept for Undo had and the build the design shows hasn't, by kind (a timer's
    // layer group and its counter may share an id), and the design has none by that id now.
    const missing = (k) => {
      const now = new Set(cur[k].map((x) => x.id));
      const ids = new Set((d[k] || []).map((x) => x.id));
      const theirs = handedIds(k);
      return [...new Set(builds.flatMap((b) => b[k].map((x) => x.id)))].filter((id) => !now.has(id) && !ids.has(id) && !theirs.has(id));
    };
    const counters = missing("counters"), elements = missing("elements");
    if (!counters.length && !elements.length) return "";
    const mine = ours();
    const hits = [];
    for (const [k, label] of [["rules", "Rule"], ["elements", "Layer"]]) {
      for (const x of d[k] || []) {
        if (mine?.[k].includes(x.id)) continue;
        const r = refsOf(x);
        const names = [...counters.filter((id) => r.counters.has(id)).map((id) => `counter ${id}`),
          ...elements.filter((id) => r.elements.has(id)).map((id) => `layer ${id}`)];
        if (names.length) hits.push(`${label} ${x.id} still names ${names.join(" and ")}`);
      }
    }
    return hits.length ? `${hits.slice(0, 3).join("; ")}${hits.length > 3 ? `, and ${hits.length - 3} more` : ""}: the answers no longer make ${hits.length === 1 ? "it" : "them"}.` : "";
  }

  // Builds made again in a row because the design or a file changed while one was being made.
  const MAX_TRIES = 5;
  /** Builds the parts for the answers and puts them in the design, in place of the last build's. */
  function rebuild(tries = 0) {
    const again = () => {
      if (tries < MAX_TRIES) return rebuild(tries + 1);
      fail("The recipe couldn't make that while the pack kept changing: change an answer to try again.");
    };
    const g = ++gen;
    busy = busy.then(async () => {
      // A recipe's answers that ask for nothing (recipe.none) build nothing in place of the last build.
      // Only with a build to take back (cur), and for a settings recipe a look to take its rows from.
      if (g !== gen || (Object.keys(problems()).length && !(cur && recipe.none?.(answers, ed().design, ours(), lookRows()?.settings ?? null)))) return;
      const before = ours();
      const owner = cur; // the build `before` comes from: the author's, if it was changed by hand
      const from = ed().snapshot();
      const asked = JSON.stringify(answers);
      started++;
      const made = await recipe.build(answers, ed().design, { before, fonts: Object.fromEntries(fonts().map((f) => [f.path, f])), paths: paths(), look: lookRows()?.settings ?? [] });
      if (g !== gen || !alive()) return;
      // The design changed while it was being made (an edit, Undo): make it again from the design now.
      if (ed().snapshot() !== from) { again(); return; }
      // A file the author put at one of its paths meanwhile is theirs: make it again around it.
      if (made.files.some((x) => { const bytes = fileBytes(x.path); return bytes && !anyBuild(x.path, bytes) && !sameBytes(bytes, x.data); })) { again(); return; }
      // Answers that made a build before make the same one: it is kept once.
      const p = builds.find((b) => sameBuild(b, made)) ?? made;
      if (p === made) builds.push(p);
      (p.answers ??= new Set()).add(asked);
      // The ids this build puts in the design are the recipe's again (the author deleted theirs). Not
      // a split's that Undo took back: Redo may bring it back as it was.
      for (const h of handed) if (!h.undone) for (const k of ["counters", "elements"]) for (const x of p[k]) h[k].delete(x.id);
      if (p.files.length) putFiles(p.files);
      // Its look rows go in with it, so the bindings find them at once: where no row has the key, or
      // in place of one another build made that is still as made (a name typed since, say).
      if (p.settings?.length) {
        const have = new Map((lookRows()?.settings ?? []).map((r) => [r?.key, r]));
        const made = (r) => builds.some((b) => (b.settings ?? []).some((x) => x.key === r.key && canon(x) === canon(r)));
        const add = p.settings.filter((r) => !have.has(r.key) || (canon(have.get(r.key)) !== canon(r) && made(have.get(r.key))));
        for (const r of add) droppedRows.delete(r.key);
        if (add.length) putSettings(add);
      }
      trying = false; // the change's save runs the design on the stage again
      // Where this run's undo step starts: the state before its first answer (one it joins), or now.
      const stepFrom = ed().lastMerge === undoKey && ed().past?.length ? ed().past.at(-1) : from;
      applying = true;
      try {
        ed().change((d) => {
          const next = applyRecipe(d, p, before);
          for (const k of Object.keys(d)) delete d[k];
          Object.assign(d, next);
        }, { merge: undoKey });
        // Answers taken back to nothing: the step's start as it was, runtime and all, and no empty step.
        if (isEmptyBuild(p) && sameButRuntime(ed().snapshot(), stepFrom) && ed().past?.at(-1) === stepFrom) ed().dropStep();
      } finally { applying = false; }
      // A build changed by hand is the author's now, its ids with it. The split's undo step starts at
      // the editor's last past state: `from`, or where the step it joined starts (a file edited by
      // hand changes no design, so the split can join the last answer's step).
      if (owner && before?.changed) {
        const e = ed();
        const pre = e.snapshot() !== from ? (e.past ?? []).at(-1) ?? from : from;
        handed.push({ pre, undone: false, counters: new Set(owner.counters.map((x) => x.id)), elements: new Set(owner.elements.map((x) => x.id)) });
      }
      remember(p); // also when the design held it already (no change)
      followSplits();
      syncFiles();
      syncSettings();
      const splitNow = before?.changed ? firstOf(owner) : null;
      const splitNowRules = splitNow && !owner.elements.length ? owner.rules.map((r) => r.id) : null;
      parts = p;
      behind = false;
      note = "";
      // The note on a part left to the author is new: draw the step again to show it.
      if (splitNow) { split = splitNow; splitRules = splitNowRules; render(); } else refresh();
    }).catch((e) => fail(`The recipe couldn't make that: ${e.message}`));
    return busy;
  }

  function set(key, value, { redraw = false } = {}) {
    const path = key.split(".");
    let o = answers;
    for (const k of path.slice(0, -1)) o = o[k];
    o[path.at(-1)] = value;
    note = "";
    if (redraw) render(); else refresh();
    rebuild();
  }

  // ---- drawing ----------------------------------------------------------------------------

  let msg = null;
  let nextBtn = null;
  /** An error that stays on the step until the next answer or build; a build that failed leaves the design behind. */
  function fail(text, failedBuild = true) {
    if (failedBuild) behind = true;
    note = text;
    say(text, true);
  }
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
    const problem = mine || (other ? `${steps().find((s) => s.id === other[0])?.title ?? "Another step"}: ${other[1]}` : "");
    // Leaving now keeps the last build that worked: the answers with a problem aren't in it.
    // The last build, or the last build changed by hand since (its parts or files, as they are then).
    const held = problem && cur && cur === parts && !isEmptyBuild(cur) && !recipe.none?.(answers, ed().design, ours(), lookRows()?.settings ?? null)
      ? (showsLastBuild() ? "last" : ours()?.changed ? "changed" : null) : null;
    const keptNote = held === "last" ? " Back to the editor now keeps the last build that worked, without these answers."
      : held === "changed" ? " Back to the editor now keeps the build as it is, your changes included, without these answers." : "";
    say(problem ? problem + keptNote : note || stillNamed(), !!(problem || note));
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

  // The recipe's sample in a lettering style, tinted with its colour as the client tints a grid font.
  const SAMPLE = recipe.sample;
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
    const styles = recipe.styles(packFonts());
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

  // A sound's row: what plays (none, a tone, a pack sound, a file of your own); `s.more`, if given, ends the row.
  function soundRow(s) {
    const v = answers.sounds[s.id];
    const kinds = [...(s.kinds ?? []), { id: "none", label: "None" }, { id: "tone", label: "A tone made here" },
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
      else fail("That sound couldn't be added: the assets column says why.", false);
    });
    const extra = s.extra?.(v) ?? (v.kind === "tone"
      ? el("span", { class: "c2-rinline" },
        select(`${s.label}: the tone`, Object.entries(TONES).map(([id, t]) => ({ id, label: t.label })), v.tone, (t) => set(`sounds.${s.id}.tone`, t)),
        el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Play",
          onclick: () => player(wavBytes(TONES[answers.sounds[s.id].tone].make())) }))
      : v.kind === "pack"
        ? select(`${s.label}: the sound`, sounds().map((p) => ({ id: p, label: p.replace(/^sounds\//, "") })), v.path, (p) => set(`sounds.${s.id}.path`, p))
        : null);
    const kindSel = select(s.label, kinds, v.kind, pick);
    return field(s.label, el("div", { class: "c2-rinline" }, kindSel, extra, file, s.more ?? null));
  }

  // The lettering styles as buttons, each showing the recipe's sample in it.
  function gallery(label) {
    const styles = recipe.styles(packFonts());
    return field(label, el("div", { class: "c2-rgallery", role: "group", "aria-label": label },
      ...styles.map((st) => el("button", {
        type: "button", class: "c2-rstyle", "aria-pressed": st.id === answers.style ? "true" : "false", title: st.label,
        onclick: () => set("style", st.id, { redraw: true }),
      }, sample(st), el("span", { textContent: st.label })))),
    styles.length > 6 ? null : "The pack's own grid fonts show here too.");
  }

  const placeRows = (thing, sizes, where = "8 units in from the edges") => [
    field("Starts at", el("div", { class: "c2-rgrid", role: "group", "aria-label": "Where it starts" },
      ...ANCHORS.map((a) => el("button", {
        type: "button", class: "btn btn-secondary btn-sm", "aria-label": ANCHOR_WORDS[a], title: ANCHOR_WORDS[a],
        "aria-pressed": a === answers.anchor ? "true" : "false", onclick: () => set("anchor", a, { redraw: true }),
      }, el("span", { class: "c2-rdot", "aria-hidden": "true" })))),
    `The ${ANCHOR_WORDS[answers.anchor]} of the screen, ${where}. Where a part of the client's own HUD or another panel is in the way, the client slides ${thing} to the nearest free place beside where it starts (or, in newer clients, the nearest free place anywhere); when it finds none, it stacks ${thing} in the ${ANCHOR_WORDS[stackCorner(answers.anchor)]} corner.`),
    field("Size", seg("Size", sizes, answers.size, (v) => set("size", v, { redraw: true })),
      "Players can make it up to four times bigger in the client's layout editor."),
  ];

  // Where a banner or a scoreboard starts: under the energy bar at the top centre.
  const underEnergy = () => (answers.anchor === "top"
    ? `just under the energy bar (${UNDER_ENERGY} units down), clear of the client's own HUD on most screens` : "8 units in from the edges");

  const check = (label, key, text) => el("label", { class: "c2-rinline" }, (() => {
    const c = el("input", { type: "checkbox", class: "c2-check", checked: !!answers[key], "aria-label": label });
    c.addEventListener("change", () => set(key, c.checked, { redraw: true }));
    return c;
  })(), el("span", { textContent: text }));

  // ---- the steps -------------------------------------------------------------------------------

  const TIMER_QUESTIONS = {
    count: () => {
      const counting = timerCounting(answers);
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
        answers.count === "arena" ? el("p", { class: "c2-note", textContent: "For a round's time in a game mode the zone runs, pick The game's clock: the arena's timer is the arena's own." }) : null,
        answers.count === "game" ? el("p", { class: "c2-note", textContent: "The client reads the clock from what the zone's game mode sends its game HUD, so the timer counts as the game mode's own HUD does. A client too old to read it shows -:--." }) : null,
      ];
    },
    moments: () => [
      momentRow("start", "Start"),
      momentRow("stop", "Stop"),
      momentRow("reset", "Reset"),
      el("p", { class: "c2-note", textContent: "Arena messages are the yellow lines; most classic game modes announce rounds in them. A key is one the client lets packs bind; players can rebind it." }),
    ],
    look: () => {
      const counting = timerCounting(answers);
      return [
        field("Shape", seg("Shape", TIMER_SHAPES, answers.shape, (v) => set("shape", v, { redraw: true })), TIMER_SHAPES.find((s) => s.id === answers.shape)?.help),
        answers.shape === "titled" ? field("Title", input({ value: answers.title, maxLength: 24, "aria-label": "Title" }, (v) => set("title", v))) : null,
        gallery("Number style"),
        field("Colours", el("div", { class: "c2-rinline" }, colour("Numbers", "color"), answers.shape === "plain" ? null : colour("Box", "back"))),
        counting ? field("Last seconds", el("div", { class: "c2-rinline" },
          check("Warn in the last seconds", "warn", "Turn"),
          answers.warn ? colour("for the last", "warnColor") : null,
          answers.warn ? input({ type: "number", class: "c2-in c2-num", min: 1, max: 60, value: answers.warnAt, inputMode: "numeric", "aria-label": "How many seconds" }, (v) => set("warnAt", Number(v))) : null,
          answers.warn ? el("span", { textContent: "seconds" }) : null)) : null,
      ];
    },
    place: () => placeRows("the box", TIMER_SIZES),
    sounds: () => {
      if (!timerCounting(answers)) return [el("p", { class: "c2-note", textContent: `${answers.count === "game" ? "The game's clock" : "The arena's timer"} starts and stops on its own, so this timer has no moments to play sounds at. Rules in the When tab can play sounds at other moments.` })];
      const roles = timerSoundRoles(answers);
      return TIMER_SOUNDS.filter((s) => roles.includes(s.id)).map(soundRow);
    },
    try: () => timerTry(),
  };

  const BANNER_QUESTIONS = {
    when: () => [
      field("First at a streak of", seg("First at a streak of", STREAK_TIERS.map((t) => ({ id: t, label: String(t) })), answers.from,
        (v) => set("from", v, { redraw: true })),
      `The first banner shows at your ${ordinal(answers.from)} kill without dying, and each kill after it shows one.`),
      field("When it ends", check("Show a banner when my streak ends", "ended", "Show one when I die after a streak like that")),
    ],
    words: () => {
      const tiers = bannerTiers(answers.from);
      return [
        ...tiers.map((t, i) => {
          const label = `Streak of ${t}${i === tiers.length - 1 ? " and up" : ""}`;
          return field(label, input({ value: answers.titles[t], maxLength: 24, "aria-label": label }, (v) => set(`titles.${t}`, v)));
        }),
        answers.ended ? field("When it ends", input({ value: answers.endedText, maxLength: 24, "aria-label": "When it ends" }, (v) => set("endedText", v))) : null,
        field("Count", check("Show the count under the title", "count", "Show the count under it, like 3 IN A ROW")),
      ];
    },
    look: () => [
      field("Shape", seg("Shape", BANNER_SHAPES, answers.shape, (v) => set("shape", v, { redraw: true })), BANNER_SHAPES.find((x) => x.id === answers.shape)?.help),
      gallery("Lettering"),
      field("Colours", el("div", { class: "c2-rinline" }, colour("Words", "color"), answers.shape === "ribbon" ? colour("Ribbon", "back") : null)),
      field("Stays", el("div", { class: "c2-rinline" },
        input({ type: "number", class: "c2-in c2-num", min: 1, max: 5, step: 0.5, value: answers.seconds, inputMode: "decimal", "aria-label": "Seconds it stays" }, (v) => set("seconds", Number(v))),
        el("span", { textContent: "seconds, then it fades" })), "A kill while it shows puts up the next title at once."),
    ],
    place: () => placeRows("the banner", BANNER_SIZES, underEnergy()),
    effects: () => [
      field("Burst at my ship", select("Burst at my ship", BANNER_BURSTS, answers.burst, (v) => set("burst", v))),
      ...BANNER_SOUNDS.filter((x) => bannerSoundRoles(answers).includes(x.id)).map(soundRow),
    ],
    try: () => bannerTry(),
  };
  // A team's row: its frequency, name and colour, and a button to take it off.
  function teamRow(t, i) {
    const label = `Team ${i + 1}`;
    const c = el("input", { type: "color", class: "c2-rcolour", value: t.color, "aria-label": `${label}: colour` });
    c.addEventListener("input", () => set(`teams.${i}.color`, c.value));
    return field(label, el("div", { class: "c2-rinline" },
      el("span", { class: "muted", textContent: "freq" }),
      input({ type: "number", class: "c2-in c2-num", min: 0, max: FREQ_MAX, value: t.freq, inputMode: "numeric", "aria-label": `${label}: frequency` },
        (v) => set(`teams.${i}.freq`, v === "" ? NaN : Number(v))),
      input({ value: t.name, maxLength: NAME_MAX, "aria-label": `${label}: name` }, (v) => set(`teams.${i}.name`, v)),
      el("label", { class: "c2-rinline" }, c, el("span", { textContent: "Colour" })),
      answers.teams.length > 1 ? el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Remove", "aria-label": `Remove ${label}`,
        onclick: () => setTeams(answers.teams.filter((_, j) => j !== i)) }) : null));
  }
  // Side by side fits two teams: with more or fewer, the board becomes a list.
  function setTeams(list) {
    if (list.length !== 2 && answers.layout === "versus") answers.layout = "list";
    set("teams", list, { redraw: true });
  }
  function addTeam() {
    const used = new Set(answers.teams.map((t) => Number(t.freq)));
    let freq = 0;
    while (used.has(freq)) freq++;
    const n = answers.teams.length;
    setTeams([...answers.teams, { freq, name: `TEAM ${n + 1}`, color: TEAM_COLORS[n % TEAM_COLORS.length] }]);
  }

  // The one colour of what isn't a team's: the numbers (unless each has its team's), the colon and
  // the timer. With none of them on the board there is nothing to colour.
  function sharedColour() {
    const colon = answers.layout === "versus" && answers.teams.length === 2;
    const parts = [!answers.teamNumbers && "Numbers", colon && "Colon", answers.timer && "Timer"].filter(Boolean);
    if (!parts.length) return null;
    const label = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1).toLowerCase()}`;
    return colour(label.replace(/, (\w)/g, (m, c) => `, ${c.toLowerCase()}`), "color");
  }

  const SCORE_QUESTIONS = {
    teams: () => [
      ...answers.teams.map(teamRow),
      answers.teams.length < MAX_TEAMS ? el("p", {}, el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Add a team", onclick: addTeam })) : null,
      el("p", { class: "c2-note", textContent: "In most arenas the teams are frequencies 0 and 1. Where the client's scoreboard shows no score for a team, its number stays empty." }),
    ],
    layout: () => [
      field("Layout", seg("Layout", SCORE_LAYOUTS, answers.layout, (v) => set("layout", v, { redraw: true })), SCORE_LAYOUTS.find((x) => x.id === answers.layout)?.help),
      field("Timer", check("Show the arena's timer", "timer", "Show the arena's timer under the scores"),
        answers.timer ? "In an arena with no timer its line stays empty." : null),
    ],
    look: () => [
      field("Shape", seg("Shape", SCORE_SHAPES, answers.shape, (v) => set("shape", v, { redraw: true })), SCORE_SHAPES.find((x) => x.id === answers.shape)?.help),
      gallery("Number style"),
      field("Colours", el("div", { class: "c2-rinline" },
        check("Numbers in each team's colour", "teamNumbers", "Numbers in each team's colour"),
        sharedColour(),
        answers.shape === "box" ? colour("Box", "back") : null), "The names are in each team's colour."),
    ],
    place: () => placeRows("the scoreboard", SCORE_SIZES, underEnergy()),
    goal: () => [
      field("Flash", check("Flash the board", "flash", "Flash the board")),
      field("Word", el("div", { class: "c2-rinline" },
        input({ value: answers.goalText, maxLength: NAME_MAX, placeholder: "none", "aria-label": "Word over the board" }, (v) => set("goalText", v)),
        colour("Word colour", "goalColor")), "Shown over the board for a moment; leave it empty for none."),
      ...SCORE_SOUNDS.map(soundRow),
      el("p", { class: "c2-note", textContent: "A goal rule can't tell which team scored, so a goal looks the same for every team." }),
    ],
    try: () => scoreTry(),
  };

  // The design holds the board's layer group (the build the design shows has one, by its id).
  const hasBoard = () => {
    const id = cur?.elements.find((e) => e.kind === "group")?.id;
    return !!id && (ed().design.elements || []).some((e) => e.id === id && e.kind === "group");
  };
  function scoreTry() {
    if (!canFire()) {
      return [el("p", { class: "c2-msg", textContent: "Turn on the live client to try it here: set the stage to Live client. The design is saved either way." })];
    }
    const rows = [];
    const act = (label, onclick, note) => rows.push(el("p", { class: "c2-rinline" },
      el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: label, onclick }), note ? el("span", { class: "muted", textContent: note }) : null));
    // The board as the design holds it: the build's parts in the forms the design has them now.
    const board = () => {
      const d = ed().design;
      const mineIds = (k) => new Set(cur?.[k].map((x) => x.id) ?? []);
      const els = mineIds("elements"), rls = mineIds("rules");
      return { elements: (d.elements || []).filter((e) => els.has(e.id)), counters: [],
        rules: (d.rules || []).filter((r) => rls.has(r.id)), files: [] };
    };
    const group = cur?.elements.find((e) => e.kind === "group")?.id;
    tryBoard = trying ? null : hasBoard();
    if (!trying) {
      const b = board();
      if (!tryBoard) {
        rows.push(el("p", { class: "c2-msg", textContent: `There's no board to run: its layer group${group ? ` ${group}` : ""} isn't in the design. Undo, or change an answer, brings it back.` }));
        return rows;
      }
      const shows = boardShows(b);
      const scores = SAMPLE_SCORES.slice(0, shows.freqs.length).join(", ");
      act("Show sample scores", () => {
        const d = ed().design;
        const now = board();
        const sample = sampleScoreParts(now, d);
        if (!sample) { render(); return; } // the group went meanwhile: say so
        trying = true;
        const shown = boardShows(now);
        // Each goal button names the team as the board does, else by its frequency.
        tryTeams = shown.freqs.map((freq, i) => ({ freq, name: shown.names[i] || `freq ${freq}` }));
        tryDesign(applyRecipe(d, sample, partIds(now)));
        render();
      }, shows.freqs.length
        ? `runs the board with scores of ${scores}${shows.timer ? " and a timer" : ""}, and a button for each team's goals`
        : "runs the board; it shows no team's score, so there are no goals to try");
      act("A goal", () => fire({ steps: [["goal", String(shows.freqs[0] ?? answers.teams[0]?.freq ?? 0)]], every: 0.25 }), "with the board as designed: its numbers stay empty here");
      return rows;
    }
    tryTeams.forEach(({ freq, name }, i) => act(`Goal for ${name}`, () => fire({ steps: [["arena", sampleGoalText(i)], ["goal", String(freq)]], every: 0.25 })));
    act("Show the board as designed", () => { untry(); render(); }, "the sample goes too when you leave this step");
    return rows;
  }

  const FEED_QUESTIONS = {
    kills: () => [
      field("It shows", seg("It shows", FEED_KILLS, answers.kills, (v) => set("kills", v, { redraw: true })),
        FEED_KILLS.find((k) => k.id === answers.kills)?.help),
    ],
    line: () => [
      field("Between the names", input({ value: answers.word, maxLength: FEED_WORD_MAX, "aria-label": "Between the names" }, (v) => set("word", v)),
        "A line reads like “Killer killed Victim”: each name in its team's colour, your words in the feed's colour, a space each side."),
      field("Bounty", check("Show the bounty", "bounty", "Show the killed player's bounty after their name, like Victim (120)")),
    ],
    look: () => [
      gallery("Lettering"),
      field("Colours", el("div", { class: "c2-rinline" }, colour("Words", "color"), colour("My team", "mine"), colour("Other teams", "enemy")),
        "A name on your own team (you included) takes My team; every other name takes Other teams."),
      field("Lines", el("div", { class: "c2-rinline" },
        input({ type: "number", class: "c2-in c2-num", min: 1, max: 6, step: 1, value: answers.lines, inputMode: "numeric", "aria-label": "Lines it keeps" },
          (v) => set("lines", Number(v))),
        el("span", { textContent: "lines at most" })), "A new line past them takes the oldest away."),
      field("Newest", seg("Newest", FEED_NEWEST, answers.newest, (v) => set("newest", v, { redraw: true })), FEED_NEWEST.find((n) => n.id === answers.newest)?.help),
      field("Each line stays", el("div", { class: "c2-rinline" },
        input({ type: "number", class: "c2-in c2-num", min: 0.5, max: 60, step: 0.5, value: answers.life, inputMode: "decimal", "aria-label": "Seconds each line stays" }, (v) => set("life", Number(v))),
        el("span", { textContent: "seconds, then fades over" }),
        input({ type: "number", class: "c2-in c2-num", min: 0, max: 2, step: 0.05, value: answers.fade, inputMode: "decimal", "aria-label": "Seconds it fades" }, (v) => set("fade", Number(v))),
        el("span", { textContent: "seconds" }))),
    ],
    place: () => placeRows("the feed", FEED_SIZES, answers.anchor === "top-right"
      ? `under the energy number and status lines and left of the timed effects (${-FEED_TOP_RIGHT[0]} units in, ${FEED_TOP_RIGHT[1]} down), clear of the client's own HUD on most screens`
      : "8 units in from the edges"),
    sound: () => FEED_SOUNDS.map(soundRow),
    try: () => feedTry(),
  };

  function feedTry() {
    if (!canFire()) {
      return [el("p", { class: "c2-msg", textContent: "Turn on the live client to try it here: set the stage to Live client. The design is saved either way." })];
    }
    const rows = [];
    const act = (label, steps, note, every = 0.6) => rows.push(el("p", { class: "c2-rinline" },
      el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: label, onclick: () => fire({ steps, every }) }),
      note ? el("span", { class: "muted", textContent: note }) : null));
    const all = answers.kills === "all";
    act("A kill in the arena", [["kill", ""]], all ? "two other pilots" : "not yours, so the feed leaves it out");
    act("I make a kill", [["kill.mine", ""]], "your name in My team's colour (empty offline), the victim's in Other teams'");
    act("I'm killed", [["death", ""]]);
    // Every kill comes while the first line is still shown (within 80% of a line's life, as a
    // chain's steps keep within its window), so the feed fills and the last pushes the oldest out.
    const n = clampLines(answers.lines) + 1;
    const every = Math.min(0.6, Math.floor(clampLife(answers.life) * 0.8 / (n - 1) * 1000) / 1000);
    act("Fill it", Array.from({ length: n }, (_, i) => [all ? ["kill", "kill.mine", "death"][i % 3] : ["kill.mine", "death"][i % 2], ""]),
      `${n} kills within one line's life: one more than it keeps, so the oldest goes`, every);
    rows.push(el("p", { class: "c2-note", textContent: "Offline, the stage's ship has no name, so your side of a line is empty here; in a zone it shows your name." }));
    return rows;
  }
  const clampLines = (v) => Math.min(6, Math.max(1, Math.floor(Number(v)) || 5));
  const clampLife = (v) => Math.min(60, Math.max(0.5, Number(v) || 4)); // as the build holds it

  // A moment's switch, and the setting it needs beside it (the streak, the message's text, the key).
  function eventMoment(m) {
    const on = answers.on[m.id] === true;
    const box = el("input", { type: "checkbox", class: "c2-check", checked: on, "aria-label": m.label });
    box.addEventListener("change", () => set(`on.${m.id}`, box.checked, { redraw: true }));
    const param = !on ? el("span")
      : m.param === "streak"
        ? el("span", { class: "c2-rinline" }, input({ type: "number", class: "c2-in c2-num", min: EVENT_STREAK.min, max: EVENT_STREAK.max, step: 1,
          value: answers.streak, inputMode: "numeric", "aria-label": "The streak" }, (v) => set("streak", Number(v))), el("span", { textContent: "kills in a row" }))
        : m.param === "text"
          ? input({ value: answers.text, maxLength: EVENT_TEXT_MAX, placeholder: "Round over", "aria-label": "The arena message contains" }, (v) => set("text", v))
          : m.param === "key"
            ? select("The key", KEYS.map((k) => ({ id: k, label: k })), answers.key, (k) => set("key", k))
            : el("span");
    return el("div", { class: "c2-rmoment" }, el("label", { class: "c2-rinline" }, box, el("span", { textContent: m.label })), param);
  }

  const EVENT_QUESTIONS = {
    moments: () => [
      field("Moments", el("div", { class: "c2-rmoments", role: "group", "aria-label": "Moments" }, ...EVENT_MOMENTS.map(eventMoment)),
        `Pick up to ${EVENT_MAX}. Each plays once when its moment comes. A streak's sound plays on the kill that reaches it; a kill that isn't mine, on every kill you don't make (your own death too); an arena message's, on each message that contains your text. The When tab's sound meter counts the design's other sounds too. The 8 starts a second are shared by every moment: in a busy arena, a frequent one like “a kill that isn't mine” can crowd out the others.`),
    ],
    sounds: () => [
      ...eventsOn(answers).map((m) => {
        const name = eventName(m, answers);
        // Its volume ends the row, once there's a sound to play.
        const volume = answers.sounds[m.id]?.kind === "none" ? null : el("span", { class: "c2-rinline" },
          el("span", { textContent: "at" }),
          input({ type: "number", class: "c2-in c2-num", min: EVENT_VOLUME.min, max: EVENT_VOLUME.max, step: 10, value: answers.volume[m.id],
            inputMode: "numeric", "aria-label": `${name}: volume` }, (v) => set(`volume.${m.id}`, Number(v))),
          el("span", { textContent: "%" }));
        return soundRow({ id: m.id, label: name, more: volume });
      }),
      el("p", { class: "c2-note", textContent: "Each plays through the player's own volume and mute, and the client's Packs volume; a player can mute the pack in the Packs menu. A sound that comes again while it's still playing starts over rather than playing twice, and no more than 8 start in a second." }),
    ],
    try: () => eventTry(),
  };

  function eventTry() {
    if (!canFire()) {
      return [el("p", { class: "c2-msg", textContent: "Turn on the live client to try it here: set the stage to Live client. The design is saved either way." })];
    }
    const rows = [];
    const act = (label, onclick, note) => rows.push(el("p", { class: "c2-rinline" },
      el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: label, onclick }), note ? el("span", { class: "muted", textContent: note }) : null));
    for (const m of eventsOn(answers)) {
      const name = eventName(m, answers);
      if (m.id === "key") { rows.push(el("p", { class: "c2-note", textContent: `${name}: click the stage, then press it.` })); continue; }
      if (m.id === "enter") { act(`${name}: restart the pack`, () => restart(), "the pack starts again in the arena"); continue; }
      let steps = trySteps(eventRule(m, answers));
      let note = null;
      // A streak counts from my last death: the stage's streak starts again first (the death's own
      // sound plays, if it has one), then as many kills as the streak (trySteps stops at 8).
      if (m.id === "streak") {
        const n = eventRule(m, answers).cond.streak_is;
        steps = [["death", ""], ...Array.from({ length: n }, () => ["kill.mine", ""])];
        note = `a death, then ${n} kills`;
      }
      act(name, () => fire({ steps, every: 0.25 }), note);
    }
    return rows;
  }

  // ---- ship aura ----
  // A still of the aura around a ship marker, as the game draws it: tinted, at its size and opacity,
  // under or over the ship. Painted again as the look's answers change.
  const AURA_VIEW = 176;
  const auraPictures = new Map();
  let auraCanvas = null;
  function paintAura() {
    const c = auraCanvas, g = c?.getContext?.("2d");
    if (!g || typeof g.createImageData !== "function") return;
    const shape = AURA_SHAPES.some((x) => x.id === answers.shape) ? answers.shape : "glow";
    if (!auraPictures.has(shape)) auraPictures.set(shape, auraPicture(shape));
    const pic = auraPictures.get(shape);
    const size = Math.min(AURA_SIZE.max, Math.max(AURA_SIZE.min, Number(answers.size) || 64));
    const alpha = Math.min(AURA_OPACITY.max, Math.max(AURA_OPACITY.min, Number(answers.opacity) || 70)) / 100;
    const hex = /^#[0-9a-f]{6}$/i.test(String(answers.color)) ? answers.color : "#ffffff";
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    // The picture, tinted (multiplied by the colour, as the game tints it), on a canvas of its own.
    const tinted = g.createImageData(pic.width, pic.height);
    for (let i = 0; i < pic.data.length; i += 4) tinted.data.set([rgb[0], rgb[1], rgb[2], pic.data[i + 3]], i);
    const off = el("canvas", { width: pic.width, height: pic.height });
    const og = off.getContext?.("2d");
    if (!og) return;
    og.putImageData(tinted, 0, 0);
    const mid = AURA_VIEW / 2;
    const ship = () => {
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
      g.fillStyle = "#c9d1d9";
      // A ship's size in the game, about 32 pixels: the preview is drawn at the game's scale.
      g.beginPath();
      g.moveTo(mid, mid - 15);
      g.lineTo(mid + 12, mid + 14);
      g.lineTo(mid, mid + 7);
      g.lineTo(mid - 12, mid + 14);
      g.closePath();
      g.fill();
    };
    const aura = () => {
      g.globalCompositeOperation = "lighter"; // the aura's additive blend
      g.globalAlpha = alpha;
      g.drawImage(off, mid - size / 2, mid - size / 2, size, size);
    };
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.fillStyle = "#070a0e";
    g.fillRect(0, 0, AURA_VIEW, AURA_VIEW);
    // Under the ship: the aura first, the ship over it. Over: the aura adds its light on the ship.
    if (answers.under !== false) { aura(); ship(); } else { ship(); aura(); }
  }
  const auraNumber = (label, key, r, unit) => el("span", { class: "c2-rinline" },
    input({ type: "number", class: "c2-in c2-num", min: r.min, max: r.max, step: 1, value: answers[key], inputMode: "numeric", "aria-label": label },
      (v) => { set(key, v === "" ? NaN : Number(v)); paintAura(); }),
    el("span", { textContent: unit }));

  const AURA_QUESTIONS = {
    look: () => {
      auraCanvas = el("canvas", { class: "c2-raura", width: AURA_VIEW, height: AURA_VIEW, role: "img",
        "aria-label": "How the aura looks around your ship" });
      const tint = el("input", { type: "color", class: "c2-rcolour", value: answers.color, "aria-label": "Colour" });
      tint.addEventListener("input", () => { set("color", tint.value); paintAura(); });
      const shape = AURA_SHAPES.find((x) => x.id === answers.shape);
      const rows = [
        field("Shape", seg("Shape", AURA_SHAPES, answers.shape, (v) => set("shape", v, { redraw: true })), shape?.help),
        field("Colour", el("label", { class: "c2-rinline" }, tint, el("span", { textContent: "Tinted in the game, so any colour works" }))),
        field("Size", auraNumber("Size", "size", AURA_SIZE, "pixels across"), `${AURA_SIZE.min} to ${AURA_SIZE.max}; a ship is about 32 pixels across.`),
        field("Opacity", auraNumber("Opacity", "opacity", AURA_OPACITY, "%")),
        field("Drawn", seg("Drawn", [{ id: "under", label: "Under my ship" }, { id: "over", label: "Over my ship" }], answers.under === false ? "over" : "under",
          (v) => set("under", v === "under", { redraw: true }))),
        field("Pulse", seg("Pulse", AURA_PULSES, answers.pulse, (v) => set("pulse", v, { redraw: true })), "Swings its size in and out; the game runs it, so it costs the pack nothing."),
        field("Spin", seg("Spin", AURA_SPINS, answers.spin, (v) => set("spin", v, { redraw: true })), answers.shape !== "sparks" && answers.spin !== "none" ? "A glow or a ring looks the same as it turns: spin shows on sparks." : null),
        field("Preview", auraCanvas, "A still at the game's size, on a dark map: the game adds the pulse and spin."),
      ];
      queueMicrotask(paintAura);
      return rows;
    },
    when: () => {
      const w = AURA_WHEN.find((x) => x.id === answers.when) ?? AURA_WHEN[0];
      return [
        field("Shows", seg("Shows", AURA_WHEN, w.id, (v) => set("when", v, { redraw: true })), w.help),
        w.id === "kill" ? field("Stays", el("span", { class: "c2-rinline" },
          input({ type: "number", class: "c2-in c2-num", min: AURA_SECONDS.min, max: AURA_SECONDS.max, step: 0.5, value: answers.seconds, inputMode: "decimal", "aria-label": "Seconds it stays" },
            (v) => set("seconds", v === "" ? NaN : Number(v))),
          el("span", { textContent: "seconds, then it fades" })), "Another kill while it shows starts its time again; when you die or change arenas it fades at once.") : null,
        w.id === "streak" ? field("From a streak of", el("span", { class: "c2-rinline" },
          input({ type: "number", class: "c2-in c2-num", min: AURA_STREAK.min, max: AURA_STREAK.max, step: 1, value: answers.streak, inputMode: "numeric", "aria-label": "The streak" },
            (v) => set("streak", v === "" ? NaN : Number(v))),
          el("span", { textContent: "kills in a row" })), "It shows on the kill that reaches it and stays until you die or change arenas, which starts your streak again.") : null,
      ];
    },
    try: () => auraTry(),
  };
  function auraTry() {
    if (!canFire()) {
      return [el("p", { class: "c2-msg", textContent: "Turn on the live client to try it here: set the stage to Live client. The design is saved either way." })];
    }
    const rows = [];
    const act = (label, onclick, note) => rows.push(el("p", { class: "c2-rinline" },
      el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: label, onclick }), note ? el("span", { class: "muted", textContent: note }) : null));
    const when = AURA_WHEN.some((x) => x.id === answers.when) ? answers.when : "always";
    if (when === "always") {
      rows.push(el("p", { class: "c2-note", textContent: "It's on your ship on the stage now. Restart the pack to see it come in with you." }));
      act("Restart the pack", () => restart(), "the pack starts again in the arena");
      return rows;
    }
    if (when === "kill") act("I make a kill", () => fire({ steps: [["kill.mine", ""]], every: 0.25 }), `it shows for ${Number(answers.seconds)} s`);
    else {
      const n = Math.min(AURA_STREAK.max, Math.max(AURA_STREAK.min, Math.round(Number(answers.streak)) || 5));
      act(`My streak reaches ${n}`, () => fire({ steps: [["death", ""], ...Array.from({ length: n }, () => ["kill.mine", ""])], every: 0.25 }), `a death, then ${n} kills`);
    }
    act("I die", () => fire({ steps: [["death", ""]], every: 0.25 }), "it goes");
    // The stage can't change arenas; a restart enters the arena again, which hides it too.
    act("I enter an arena: restart the pack", () => restart(), "it goes, and your streak starts again");
    return rows;
  }

  // ---- Multi Kill --------------------------------------------------------------------------------

  const MULTI_QUESTIONS = {
    when: () => {
      const tiers = multiTiers(answers);
      const top = tiers.at(-1);
      return [
        field("Each within", el("div", { class: "c2-rinline" },
          input({ type: "number", class: "c2-in c2-num", min: MULTI_WITHIN.min, max: MULTI_WITHIN.max, step: 0.5, value: answers.within, inputMode: "decimal",
            "aria-label": "Seconds between kills" }, (v) => set("within", v === "" ? NaN : Number(v))),
          el("span", { textContent: "seconds of the last kill" })),
        "Only your own kills count. A longer gap, or your death, starts the count again."),
        field("Tops out at", seg("Tops out at", MULTI_TIERS.filter((t) => t >= MULTI_TOP.min).map((t) => ({ id: t, label: String(t) })), answers.top,
          (v) => {
            // The burst's start comes down with the top, so raising the top again doesn't bring back a start you no longer see.
            if (Number(answers.burstFrom) > v) answers.burstFrom = v;
            set("top", v, { redraw: true });
          }),
        `${String(answers.titles[top] ?? "").trim() || `${top} in a row`} also shows for every count above ${top}.`),
        el("p", { class: "c2-note", textContent: "Entering another arena hides the banner and starts the count again." }),
      ];
    },
    words: () => {
      const tiers = multiTiers(answers);
      return [
        ...tiers.map((t, i) => {
          const label = `${t} in a row${i === tiers.length - 1 ? " and up" : ""}`;
          return field(label, input({ value: answers.titles[t], maxLength: 24, "aria-label": label }, (v) => set(`titles.${t}`, v)));
        }),
        field("Count", check("Show the count under the title", "count", "Show the count under it, like 3 IN A ROW")),
      ];
    },
    // The streak banner's: the same banner, looked and placed the same way.
    look: () => BANNER_QUESTIONS.look(),
    place: () => BANNER_QUESTIONS.place(),
    effects: () => {
      const tiers = multiTiers(answers);
      const from = Math.min(tiers.at(-1), Math.max(2, Number(answers.burstFrom) || 4));
      return [
        field("Burst at my ship", el("div", { class: "c2-rinline" },
          select("Burst at my ship", BANNER_BURSTS, answers.burst, (v) => set("burst", v, { redraw: true })),
          answers.burst === "none" ? null : el("span", { textContent: "from" }),
          answers.burst === "none" ? null : select("The burst starts at", tiers.map((t) => ({ id: String(t), label: `${t} in a row` })), String(from),
            (v) => set("burstFrom", Number(v), { redraw: true }))),
        answers.burst === "none" ? null : multiBurstWords(from, tiers.at(-1))),
        ...MULTI_SOUNDS.map((x) => soundRow({
          ...x,
          kinds: [{ id: "rising", label: "A note that rises with the count" }],
          extra: (v) => (v.kind === "rising" ? el("span", { class: "c2-rinline" },
            el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Play the first",
              onclick: () => player(wavBytes(risingNote(0))) }),
            el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Play the top",
              onclick: () => player(wavBytes(risingNote(tiers.length - 1))) })) : null),
        })),
      ];
    },
    try: () => multiTry(),
  };

  function multiTry() {
    if (!canFire()) {
      return [el("p", { class: "c2-msg", textContent: "Turn on the live client to try it here: set the stage to Live client. The design is saved either way." })];
    }
    const rows = [];
    const within = Math.min(MULTI_WITHIN.max, Math.max(MULTI_WITHIN.min, Number(answers.within) || 3));
    const kills = (n) => Array.from({ length: n }, () => ["kill.mine", ""]);
    // Each starts from no count: I die first, which ends my kills in a row.
    for (const t of multiTiers(answers)) {
      rows.push(el("p", { class: "c2-rinline" }, el("button", {
        type: "button", class: "btn btn-secondary btn-sm", textContent: `${t} in a row`,
        onclick: () => fire({ steps: [["death", ""], ...kills(t)], every: 0.5 }),
      }), el("span", { class: "muted", textContent: answers.titles[t] })));
    }
    rows.push(el("p", { class: "c2-rinline" }, el("button", {
      type: "button", class: "btn btn-secondary btn-sm", textContent: "Kills too far apart",
      onclick: () => fire({ steps: [["death", ""], ...kills(3)], every: within + 0.5 }),
    }), el("span", { class: "muted", textContent: `3 kills ${within + 0.5} s apart: no banner` })));
    rows.push(el("p", { class: "c2-rinline" }, el("button", {
      type: "button", class: "btn btn-secondary btn-sm", textContent: "I enter an arena: restart the pack", onclick: () => restart(),
    }), el("span", { class: "muted", textContent: "the banner goes" })));
    rows.push(el("p", { class: "c2-note", textContent: "Each kill button starts with my death, so the count starts from nothing; then the kills come half a second apart (but for Kills too far apart)." }));
    return rows;
  }

  // ---- Player settings ---------------------------------------------------------------------------

  const SETTINGS_QUESTIONS = {
    parts: () => {
      const list = settingParts(ed().design, ours());
      // Who sets these look keys: "players" when each player sets every one (`player = true`), "zone"
      // when the zone sets every one for everyone, else null (mixed, no such row, or the look unread).
      const setBy = (keys) => {
        const rows = keys.map((k) => (lookRows()?.settings ?? []).find((r) => r?.key === k));
        if (rows.every((r) => r?.player === true)) return "players";
        if (rows.every((r) => r && r.player !== true)) return "zone";
        return null;
      };
      const lead = (keys) => (setBy(keys) === "players" ? "they can already: " : "");
      const tail = (keys) => (setBy(keys) === "zone" ? ", which the zone sets for everyone" : "");
      if (!list.length) return [];
      const pick = (p, k, text, why) => {
        const c = el("input", { type: "checkbox", class: "c2-check", checked: !why && !!answers.picks[p.id]?.[k], disabled: !!why, "aria-label": `${p.id}: ${text}` });
        c.addEventListener("change", () => set("picks", { ...answers.picks, [p.id]: { ...answers.picks[p.id], [k]: c.checked } }, { redraw: true }));
        return el("label", { class: "c2-rinline" }, c, el("span", { textContent: text }), why ? el("span", { class: "muted", textContent: why }) : null);
      };
      return list.map((p) => field(p.id, el("div", {},
        pick(p, "hide", "Players can hide it", p.canHide ? null
          : p.shownBy ? `${lead([p.shownBy])}it's shown ${p.shownOn ? "while" : "by"} the setting ${p.shownBy}${p.shownOn ? " is on" : ""}${tail([p.shownBy])}`
          : "it has a Shown while of yours"),
        pick(p, "colour", p.colours.length > 1 ? `They can change the colours of its words (${p.colours.length} colours, a setting each)` : "They can change the colour of its words",
          p.colours.length ? null
            : p.colourKeys.length ? `${lead(p.colourKeys)}its words' colours are the ${p.colourKeys.length === 1 ? "setting" : "settings"} ${p.colourKeys.join(", ")}${tail(p.colourKeys)}`
            : "none of its words has a hex colour of its own"))));
    },
    names: () => {
      const look = lookRows();
      const { keys } = settingKeys(ed().design, answers, ours(), look?.settings ?? []);
      return settingWants(ed().design, answers, ours()).map((w) => {
        const k = keys.get(w.id);
        const what = w.type === "bool" ? `Shows or hides ${w.part}` : `Colour of ${w.part}'s words (${w.colour})`;
        if (k.reused) return field(what, el("span", { textContent: `“${k.name}”` }), `Your setting ${k.key}, used as it is: rename it on the Look tab.`);
        return field(what, input({ type: "text", maxLength: SETTING_NAME.max, value: settingName(answers, w), "aria-label": `Name of the setting: ${what}` },
          (v) => set("names", { ...answers.names, [w.id]: v })), `Its key is ${k.key}. ${SETTING_NAME.min} to ${SETTING_NAME.max} characters.`);
      });
    },
    who: () => [
      field("Who", seg("Who changes them", [
        { id: "player", label: "Each player, for themselves" },
        { id: "everyone", label: "The zone, for everyone" },
      ], answers.who === "everyone" ? "everyone" : "player", (v) => set("who", v, { redraw: true })),
      answers.who === "everyone"
        ? "The zone sets them for every arena, and an arena's owner for theirs when the zone lets them. Players see them as set."
        : "Each player sets them for themselves in the client, which suits what these do: a part hidden, words in a colour they read better. The zone and an arena's owner set the starting value."),
    ],
    try: () => [
      el("p", { class: "c2-note", textContent: "The settings are on the Look tab now, like any you add there, and go into manifest.toml when you download." }),
      canFire()
        ? el("p", { class: "c2-note", textContent: "Flip them in the Try strip under the stage: it plays the look with the values you pick there." })
        : el("p", { class: "c2-msg", textContent: "Turn on the live client to try them here: set the stage to Live client. The design is saved either way." }),
    ],
  };

  const QUESTIONS = { "hud-timer": TIMER_QUESTIONS, "streak-banner": BANNER_QUESTIONS, "team-scoreboard": SCORE_QUESTIONS, "kill-feed": FEED_QUESTIONS,
    "event-sounds": EVENT_QUESTIONS, "ship-aura": AURA_QUESTIONS, "multi-kill": MULTI_QUESTIONS, "player-settings": SETTINGS_QUESTIONS }[recipe.id] ?? {};

  function bannerTry() {
    if (!canFire()) {
      return [el("p", { class: "c2-msg", textContent: "Turn on the live client to try it here: set the stage to Live client. The design is saved either way." })];
    }
    const rows = [];
    const kills = (n) => Array.from({ length: n }, () => ["kill.mine", ""]);
    // Each starts from no streak: I die first (which shows the end banner after a streak long enough).
    for (const t of bannerTiers(answers.from)) {
      rows.push(el("p", { class: "c2-rinline" }, el("button", {
        type: "button", class: "btn btn-secondary btn-sm", textContent: `Streak of ${t}`,
        onclick: () => fire({ steps: [["death", ""], ...kills(t)], every: 0.6 }),
      }), el("span", { class: "muted", textContent: answers.titles[t] })));
    }
    if (answers.ended) {
      rows.push(el("p", { class: "c2-rinline" }, el("button", {
        type: "button", class: "btn btn-secondary btn-sm", textContent: "End my streak",
        onclick: () => fire({ steps: [["death", ""], ...kills(answers.from), ["death", ""]], every: 0.6 }),
      }), el("span", { class: "muted", textContent: answers.endedText })));
    }
    rows.push(el("p", { class: "c2-note", textContent: "Each button starts with my death, so the streak counts from nothing; then the kills come a little apart." }));
    return rows;
  }

  function timerTry() {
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
    if (answers.count === "game") {
      rows.push(el("p", { class: "c2-note", textContent: "The stage runs no game mode, so the timer shows -:-- here. In a zone whose game mode runs a clock, it counts with it." }));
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
    tryBoard = null; // the scoreboard's Try step sets it again
    if (finished) return keepFocus(renderMade);
    keepFocus(renderSteps);
  }

  // Back to the editor from any step: what the answers have made so far stays (none, if nothing's picked).
  function closeBtn() {
    return el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Back to the editor", onclick: async () => {
      await idle();
      if (!alive()) return;
      const shown = kept ?? parts;
      untry(); // the design as it is goes back on the stage, as leaving the Try step does
      stopSync();
      keepRows();
      onDone(madeNow(shown), shown);
    } });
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
          await idle();
          // A part changed by hand stays as the author left it: Finish makes no second one beside
          // it. Parts undone or deleted since the last build are made again from the answers, so
          // the Made list is true.
          kept = parts && ours()?.changed ? cur : null;
          // A file the kept part names that was deleted in Assets comes back, as in the steps.
          if (kept) syncFiles();
          if (!kept && (behind || (parts && !showsLastBuild()))) {
            await rebuild();
            await idle();
            // It couldn't be made (the pack kept changing, or a step has a problem): the step says why.
            if (behind || !showsLastBuild()) return;
          }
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
      el("p", { class: "c2-rnav" }, back, nextBtn, closeBtn()),
      ...((splitShown = splitOn()) ? [el("p", { class: "c2-note", textContent: splitRules
        ? (splitSaid = splitNote())
        : `${split} was changed by hand, so it's yours now: these answers make a new ${recipe.noun} beside it. Delete one in the Design tab if you don't want both.` })] : []),
      el("p", { class: "c2-note", textContent: recipe.rebuilt ?? `The ${recipe.noun}'s parts are rebuilt from these answers, so finish here before changing them by hand. A part of it you delete comes back with the next answer.` }),
    );
    refresh();
  }

  /**
   * The Made list of `b` as the design is now: an entry whose parts are all gone goes, one with
   * some gone says which, and a file no longer as the recipe made it (deleted, or the author's own
   * put in its place) goes.
   */
  function madeNow(b) {
    const d = ed().design;
    const has = Object.fromEntries(KINDS.map((k) => [k, new Set((d[k] || []).map((x) => x.id))]));
    const out = [];
    const rowKeys = new Set((lookRows()?.settings ?? []).map((r) => r?.key));
    for (const m of b?.made ?? []) {
      if (m.key && !rowKeys.has(m.key)) continue;
      if (m.bound && !m.bound.some((p) => patchHolds(d, p))) continue;
      const changed = m.bound && !m.key ? [...new Set(m.bound.filter((p) => !patchHolds(d, p) && has.elements.has(p.id)).map((p) => p.id))] : [];
      if (m.file) {
        const bytes = fileBytes(m.file);
        if (!bytes || !anyBuild(m.file, bytes)) continue;
      }
      const lost = m.ids ? m.ids.filter(([k, id]) => !has[k].has(id)).map(([, id]) => id) : [];
      if (m.ids && lost.length === m.ids.length) continue;
      // Both notes where both apply: texts set back by hand, and parts deleted since.
      const notes = [changed.length ? `since changed by hand: ${changed.join(", ")}` : null, lost.length ? `since deleted: ${lost.join(", ")}` : null].filter(Boolean);
      out.push(notes.length ? { ...m, what: `${m.what} (${notes.join("; ")})` } : m);
    }
    return out;
  }

  function renderMade() {
    const shown = kept ?? parts;
    const list = madeNow(shown);
    madeWarn = el("p", { class: "c2-msg", role: "status", textContent: stillNamed() });
    madeWarn.hidden = !madeWarn.textContent;
    host.replaceChildren(
      el("p", { class: "c2-rkicker muted", textContent: `Recipe: ${recipe.title}` }),
      el("h2", { class: "c2-sub c2-first", tabindex: "-1", textContent: "Made" }),
      ...(kept ? [el("p", { class: "c2-note", textContent: `${kept.elements[0]?.id ?? `The ${recipe.noun}`} was changed by hand, so it's kept as you left it, and no second ${recipe.noun} was made: answers given after the change aren't in it. To have them, change the answers: the next answer makes a new ${recipe.noun} beside it.` })] : []),
      madeWarn,
      el("p", { class: "c2-note", textContent: "Everything the recipe made is a normal part of the design now: change any of it in the editor." }),
      el("ul", { class: "c2-rmade" }, ...list.map((m) => el("li", {}, el("strong", { textContent: m.what }), el("span", { class: "muted", textContent: m.where })))),
      el("p", { class: "c2-rnav" },
        el("button", { type: "button", class: "btn btn-secondary btn-sm", textContent: "Change the answers", onclick: () => { finished = false; kept = null; render(); } }),
        el("button", { type: "button", class: "btn btn-primary btn-sm", textContent: "Back to the editor", onclick: () => { stopSync(); keepRows(); onDone(list, shown); } })),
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
    /** How many builds have been started (for tests). */
    get buildsStarted() { return started; },
    /** How many design states the panel keeps (for tests); builds kept is buildsKept. */
    get statesKept() { return seen.size; },
    settled: idle,
  };
}

/**
 * The counters and layers a rule or layer names, by the fields that name them: a counter by
 * `counter`, a `counter.<id>.end` moment or a {counter.<id>} token; a layer by `target`,
 * `parent` or an "element:<id>" place. Other text that only looks like an id names nothing.
 */
export function refsOf(x) {
  const out = { counters: new Set(), elements: new Set() };
  const walk = (v, key) => {
    if (typeof v === "string") {
      if (key === "counter") out.counters.add(v);
      if (key === "target" || key === "parent") out.elements.add(v);
      const at = /^element:(.+)$/.exec(v);
      if (at) out.elements.add(at[1]);
      const end = key === "when" && /^counter\.(.+)\.end$/.exec(v);
      if (end) out.counters.add(end[1]);
      for (const m of v.matchAll(/\{counter\.([^}:]+)/g)) out.counters.add(m[1]);
    } else if (Array.isArray(v)) v.forEach((y) => walk(y, key));
    else if (v && typeof v === "object") for (const [k, y] of Object.entries(v)) if (k !== "id") walk(y, k);
  };
  walk(x, null);
  return out;
}

const ordinal = (n) => ({ 2: "second", 3: "third", 4: "fourth", 5: "fifth", 6: "sixth" })[n] ?? `${n}th`;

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
