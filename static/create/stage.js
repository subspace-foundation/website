// The pack creator's live stage: the SubSpace Foundation Client's browser build, run offline on the
// pack being made (oss-client's preview export: start_preview, reload_pack, fire and the
// ossPreviewStats callback; reload_pack_quiet, the stats' music and last_sound, set_look with
// its ossPreviewLook report, and try_skin with the "pair" scene, where the build has them). The build puts the client at /create/client/ when it has it. Nothing
// goes over the network but fetching the client itself. The meters and the support checks are
// plain functions, tested in node.

/** The client's caps, as its preview stats count them (lua-client-api: draw cost and motion). */
export const METERS = [
  { key: "draws", label: "Draw calls", cap: 1000, unit: "" },
  { key: "keyed", label: "Keyed", cap: 256, unit: "" },
  { key: "particles", label: "Particles", cap: 512, unit: "" },
  { key: "area", label: "Area", cap: 4, unit: "× screen", digits: 2 },
];
export const WARN_AT = 0.7;

/** One pack's meters: [{ key, label, text, level: "ok" | "warn" | "over" }]. */
export function meterRows(stat) {
  return METERS.map((m) => {
    const v = Number(stat?.[m.key] ?? 0);
    const share = v / m.cap;
    const level = share >= 0.9 ? "over" : share >= WARN_AT ? "warn" : "ok";
    const shown = m.digits ? v.toFixed(m.digits) : String(Math.round(v));
    const text = `${m.label} ${shown} / ${m.cap}${m.unit ? " " + m.unit : ""}`;
    return { key: m.key, label: m.label, text, level };
  });
}

// The client API's sound limits (lua-client-api: sound and music): at most 16 of a pack's sounds
// play at once, starting another stops the oldest; music changes at most twice a second.
export const SOUND_VOICES = 16;
export const MUSIC_PER_SECOND = 2;
/** Slack for the page's own timing of a stats window against the client's, in seconds. */
export const WINDOW_SLACK = 0.25;

/**
 * The most music starts and stops a pack within the limit can show in one stats report covering
 * `seconds`. The client caps them per second of its own clock, and a report covers at least a
 * second, so it can take in a whole second's changes and part of the seconds either side: up to
 * the cap for each second it touches. The page times reports by its own clock, so a little slack
 * keeps a report that ran slightly long on the client's side from reading as over.
 */
export function musicMax(seconds = 1) {
  const s = Number(seconds);
  const span = Number.isFinite(s) && s > 0 ? s : 1;
  return MUSIC_PER_SECOND * (Math.floor(span + WINDOW_SLACK) + 2);
}

/**
 * The sound meter, from one pack's stats: the sounds it started in the last second, and, from a
 * client that reports them, its music starts and stops and the last sound it played. `seconds`
 * is how long the report covers (about a second). { text, level } or null when the client doesn't
 * count sounds.
 *
 * `music` counts every start and stop the client carried out, `oss.music(nil)` with nothing
 * playing and a muted pack's stop included, so it is not a count of changes a player heard. The
 * client refuses changes past the cap, so a pack that calls oss.music more often shows only the
 * ones it kept; "over" is a count no capped client could report.
 */
export function soundRow(stat, seconds = 1) {
  if (stat?.sounds === undefined) return null;
  const n = Math.round(Number(stat.sounds) || 0);
  const parts = [`Sounds ${n} in the last second`];
  let level = n >= SOUND_VOICES ? "warn" : "ok";
  if (stat.music !== undefined) {
    const m = Math.round(Number(stat.music) || 0);
    parts.push(`music starts and stops ${m}`);
    if (m > musicMax(seconds)) level = "over";
  }
  if (typeof stat.last_sound === "string" && stat.last_sound) parts.push(`last ${stat.last_sound}`);
  return { key: "sounds", text: parts.join(", "), level };
}

/**
 * Overruns in the last minute, from the running totals the stats report once a second. The
 * sandbox disables a script on its third overrun within 60 seconds (lua-sandbox: overruns and
 * disabling), so the stage counts the same window.
 */
export class OverrunWindow {
  constructor(window = 60) { this.window = window; this.last = null; this.times = []; }
  /** Takes a running total at `now` seconds; returns how many fell in the last minute. */
  add(total, now) {
    const t = Number(total) || 0;
    if (this.last !== null && t > this.last) for (let i = this.last; i < t; i++) this.times.push(now);
    if (this.last === null || t < this.last) this.times = []; // a reload starts the count again
    this.last = t;
    this.times = this.times.filter((x) => now - x < this.window);
    return this.times.length;
  }
}

/** What the stage says about a pack's health: { level, text }, in plain words. */
export function healthText(stat, recentOverruns) {
  if (stat?.disabled)
    return { level: "over", text: `The client stopped this pack: ${stat.disabled}. Players would see it stop. Fix it and the next edit reloads it.` };
  if (recentOverruns >= 1)
    return { level: recentOverruns >= 2 ? "over" : "warn",
      text: `${recentOverruns} overrun${recentOverruns > 1 ? "s" : ""} in the last minute (a call that ran out of time or memory). ` +
        "A third within 60 seconds stops the pack for the player." };
  if (stat?.errors)
    return { level: "warn", text: `${stat.errors} script error${stat.errors > 1 ? "s" : ""} so far. Errors don't stop the pack, but what failed isn't drawn.` };
  return { level: "ok", text: "No script errors" };
}

// A module whose one function holds a try_table: it validates only where WebAssembly exception
// handling (exnref) is supported, which the client's Lua engine needs.
const EXNREF_PROBE = Uint8Array.of(
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x04, 0x01, 0x60, 0x00, 0x00,
  0x03, 0x02, 0x01, 0x00,
  0x0a, 0x08, 0x01, 0x06, 0x00, 0x1f, 0x40, 0x00, 0x0b, 0x0b,
);

/** What this browser has of what the client needs: { wasm, exceptions, gpu }. */
export function detect(g = globalThis) {
  const wasm = typeof g.WebAssembly === "object" && typeof g.WebAssembly.validate === "function";
  let exceptions = false;
  if (wasm) { try { exceptions = g.WebAssembly.validate(EXNREF_PROBE); } catch { exceptions = false; } }
  let gpu = !!g.navigator?.gpu;
  if (!gpu && g.document) {
    try { gpu = !!g.document.createElement("canvas").getContext("webgl2"); } catch { gpu = false; }
  }
  return { wasm, exceptions, gpu };
}

/** The sentence saying what's missing, or null when the client can run here. */
export function missingText({ wasm, exceptions, gpu }) {
  const lack = [];
  if (!wasm) lack.push("WebAssembly");
  else if (!exceptions) lack.push("WebAssembly exception handling, which the client's Lua engine uses");
  if (!gpu) lack.push("WebGPU or WebGL2, which the client draws with");
  if (!lack.length) return null;
  return `This browser has no ${lack.join(", and no ")}, so the stage shows its sketch. Current desktop Chrome, Edge and Firefox run the client.`;
}

/** The preview events the stage's keys send, as fire(kind, arg) takes them. */
export const EVENTS = [
  { id: "kill", label: "I kill", fire: [["kill.mine", ""]] },
  { id: "death", label: "I die", fire: [["death", ""]] },
  { id: "streak", label: "Streak 3", fire: [["kill.mine", ""], ["kill.mine", ""], ["kill.mine", ""]] },
  { id: "other", label: "Other kill", fire: [["kill", ""]] },
  { id: "flag", label: "Flag win", fire: [["flag_victory", "0 1000"]] },
  { id: "goal", label: "Goal", fire: [["goal", "0"]] },
];
// "pair" first, so the stage starts in it: a client without try_skin refuses it, and the page
// starts that one in "solo" instead (try-skin.js sceneFor).
export const SCENES = [
  { id: "pair", name: "Pair", label: "Pair: the built-in map, your ship and a second one parked near it" },
  { id: "solo", name: "Solo", label: "Solo: the built-in map, your ship alone" },
];
/** Where the Scene choice is kept in this browser. */
export const SCENE_KEY = "foundation-pack-creator:scene";

/**
 * The stage's Scene select. The client takes its scene once, as it starts (start_preview), so:
 * - before it starts, the choice is the scene it starts in;
 * - once it runs (`started(scene, canPair)`), a different choice is kept for the next start, and
 *   `note` says it applies after a reload of the page;
 * - a client without try_skin has no "pair" (it refuses it): the option goes, and the note says so.
 * The choice is kept in `storage` (this browser); one it doesn't hold is the first scene.
 */
export function createScenePicker({ select, note, el, storage = null }) {
  let running = null, canPair = true;
  let saved = null;
  try { saved = storage?.getItem(SCENE_KEY) ?? null; } catch { /* storage blocked: the default */ }
  select.replaceChildren(...SCENES.map((x) => el("option", { value: x.id, textContent: x.label })));
  let choice = SCENES.some((x) => x.id === saved) ? saved : SCENES[0].id;
  select.value = choice;
  const name = (id) => SCENES.find((x) => x.id === id)?.name ?? id;
  function say() {
    const lines = [];
    if (running && !canPair) lines.push("This build of the client has no Pair scene (it has no try_skin), so the stage runs Solo.");
    else if (running && choice !== running) lines.push(`The client runs ${name(running)}: ${name(choice)} starts when you reload the page.`);
    note.textContent = lines.join(" ");
  }
  select.addEventListener("change", () => {
    choice = select.value;
    try { storage?.setItem(SCENE_KEY, choice); } catch { /* kept for this visit only */ }
    say();
  });
  return {
    /** The scene chosen, for the client to start in. */
    chosen: () => choice,
    /** The client started in `scene`; `pair` says whether it has the "pair" scene. */
    started(scene, pair) {
      running = scene;
      canPair = pair;
      if (!pair) {
        for (const o of [...select.children]) if (o.value === "pair") o.remove();
        select.value = scene;
        select.disabled = true;
      }
      say();
    },
    get running() { return running; },
  };
}

/** The stage's timed kills: "I kill ×N, every T s". Seconds between kills for events fired one by one. */
export const TIMED = { n: { min: 2, max: 10, value: 3 }, every: { min: 0.2, max: 5, step: 0.1, value: 1 } };
export const GAP = 0.25;

/** N and T held to TIMED's ranges (N whole, T to a tenth of a second); anything else is its default. */
export function clampTimed({ n, every } = {}) {
  const num = (v, d) => (Number.isFinite(Number(v)) && v !== "" && v !== null ? Number(v) : d);
  const nn = Math.min(TIMED.n.max, Math.max(TIMED.n.min, Math.round(num(n, TIMED.n.value))));
  const tt = Math.min(TIMED.every.max, Math.max(TIMED.every.min, Math.round(num(every, TIMED.every.value) * 10) / 10));
  return { n: nn, every: tt };
}

/** The stage's "I kill ×N, every T s": { steps, every } for the stage's fire. */
export function timedKills(timed) {
  const { n, every } = clampTimed(timed);
  return { steps: Array.from({ length: n }, () => ["kill.mine", ""]), every };
}

/**
 * How "Try it on the stage" fires a rule's moment, given its steps (rules.js trySteps) and the
 * stage's timed-kill settings: { steps, every, timed } or null when the stage can't.
 * Both use the timed kills' N and T:
 * - A chain ("in a row, within S seconds"): its moment max(N, as many as the chain needs) times
 *   (after any kills a streak needs first). The runtime keeps a chain going only while each gap is
 *   at most S (designer/runtime.lua), so the gap is T, but never more than 80 % of S.
 * - A rule that tests a counter's value: the moment N times, T seconds apart, so the other rules
 *   that move the counter get it into range. With a chain too, as a chain.
 * - Anything else: one step after another, a quarter second apart.
 */
export function tryPlan(rule, steps, timed) {
  if (!steps) return null;
  const c = rule?.cond || {};
  const counted = !!c.counter && (c.above !== undefined || c.below !== undefined);
  const chain = rule?.within !== undefined;
  if (!counted && !(chain && steps.length > 1)) return { steps, every: GAP, timed: false };
  const { n, every } = clampTimed(timed);
  if (!chain) return { steps: Array.from({ length: n }, () => steps).flat(), every, timed: true };
  // The chain's moment is the last step; the steps before its run (a streak's kills) go first.
  const moment = steps.at(-1);
  let run = 0;
  while (run < steps.length && steps[steps.length - 1 - run][0] === moment[0] && steps[steps.length - 1 - run][1] === moment[1]) run++;
  const lead = steps.slice(0, steps.length - run);
  const cap = Math.max(0.001, Math.floor(Math.max(0, Number(rule.within) || 0) * 0.8 * 1000) / 1000);
  return { steps: [...lead, ...Array.from({ length: Math.max(n, run) }, () => moment)], every: Math.min(every, cap), timed: true };
}

/**
 * Runs plans: each step through `fireOne(kind, arg)` at its time. A new plan, or stop(), drops
 * what's left of the last one. `timers` is for tests.
 */
export function createPlanRunner(fireOne, timers = globalThis) {
  let pending = [];
  const stop = () => { for (const t of pending) timers.clearTimeout(t); pending = []; };
  return {
    stop,
    run(plan) {
      stop();
      const times = stepTimes(plan);
      pending = plan.steps.map(([kind, arg], i) => timers.setTimeout(() => fireOne(kind, arg), times[i]));
    },
    get pending() { return pending.length; },
  };
}

/** The line under the stage after an edit reloads the pack: how is run()'s answer, at the time. */
export function reloadedText(how, at) {
  return how === "quiet" ? `Reloaded at ${at}.`
    : `Reloaded at ${at}. This build of the client also says so in its chat for a few seconds.`;
}

const clockTime = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * What the editor page does to the stage's plans and its reload line (under the stage, not in the
 * game's chat, which at the top centre hides the HUD under it) when:
 * - a pack opens: a running plan stops, and the last pack's reload line goes;
 * - Back is pressed: a running plan stops;
 * - the stage changes mode: the line shows in Live only;
 * - an edit reloads the pack: the line says when, and how (run()'s answer).
 * `now` gives the time shown, for tests.
 */
export function createStageEvents({ runner, reloadLine, now = clockTime }) {
  return {
    opened() { runner.stop(); reloadLine.textContent = ""; },
    back() { runner.stop(); },
    mode(m) { reloadLine.hidden = m !== "live"; },
    reloaded(how) { reloadLine.textContent = reloadedText(how, now()); },
  };
}

/**
 * The timed kills' controls: `n` and `every` (number inputs) start at TIMED's defaults and ranges,
 * and are held to them once changed; `go` fires timedKills through `onGo`. Returns a function that
 * reads the settings, held to their ranges.
 */
export function wireTimed({ n, every, go }, onGo) {
  const read = () => clampTimed({ n: n.value, every: every.value });
  for (const [input, f] of [[n, TIMED.n], [every, TIMED.every]]) {
    Object.assign(input, { min: String(f.min), max: String(f.max), step: String(f.step ?? 1), value: String(f.value) });
    input.addEventListener("change", () => { const t = read(); n.value = String(t.n); every.value = String(t.every); });
  }
  go.addEventListener("click", () => onGo(timedKills(read())));
  return read;
}

/** When each step of a plan goes, in milliseconds from now. */
export function stepTimes({ steps, every = GAP }) {
  return steps.map((_, i) => Math.round(i * every * 1000));
}

/**
 * For taking the stage's frame while its tab is hidden: the function returned runs `take()` with
 * the stage's `host` shown over the page in a fresh `overlay()`, then puts the host back where it
 * was, also when `take` fails. A call while one runs shares it, since a second would take the host
 * from the first's overlay and put it back there, out of the page.
 */
export function stageShower(overlay) {
  let running = null;
  async function show(host, take) {
    const home = host.parentNode, next = host.nextSibling;
    const shot = overlay();
    shot.prepend(host);
    document.body.append(shot);
    try {
      return await take();
    } finally {
      home.insertBefore(host, next);
      shot.remove();
    }
  }
  return (host, take) => (running ??= show(host, take).finally(() => { running = null; }));
}

/**
 * The Look tab's "Use the stage": { png } from the live client when it runs this pack, or
 * { problem } saying what to do. `mode` is the stage's mode, `livePack` the pack id the client
 * runs and `packId` the open pack's.
 */
export async function stageFrame(live, { mode, livePack, packId }) {
  if (mode !== "live" || !live?.started) return { problem: "Turn on the live client first: in the Design tab, set the stage to Live client. Its frame is the preview." };
  if (livePack !== packId) return { problem: `The client is running ${livePack}, not this pack: reload the page to run this one.` };
  const png = await live.frame();
  return png ? { png } : { problem: "The client showed no frame to save yet (an all-black frame counts as none): try again while the stage shows the scene." };
}

/**
 * The live client, loaded on first use from `base`. `host` is the element the game's canvas goes
 * in; `onStats` gets the parsed stats about once a second, `onLook` the parsed report of the keys
 * each pack dropped from the look last tried (setLook). load() resolves to the build's
 * build.json, or throws with a sentence to show. `game`, for tests: the client's exports, already
 * loaded, with `info` as its build.json.
 */
export function createLiveStage({ host, base = "/create/client/", onStats, onLook, game: loaded = null, info: loadedInfo = null }) {
  let game = loaded;
  let info = loadedInfo;
  let started = false;
  let loading = loaded ? Promise.resolve(info) : null;

  async function load() {
    loading ??= (async () => {
      const r = await fetch(new URL("build.json", new URL(base, location.href)), { cache: "no-cache" });
      if (!r.ok) throw new Error("This copy of the site was built without the client, so the stage shows its sketch.");
      info = await r.json();
      const glue = await import(new URL("pkg/oss_client.js", new URL(base, location.href)).href);
      await glue.default({ module_or_path: new URL("pkg/oss_client_bg.wasm", new URL(base, location.href)) });
      game = glue;
      return info;
    })();
    try { return await loading; } catch (e) { loading = null; throw e; }
  }

  // The game appends its canvas to the page's body; it belongs on the stage. The game also focuses
  // it as it appends it, without preventScroll, which scrolls the page to the body's end: while
  // that focus is still on it, the page goes back to where it was when the client started (`at`,
  // [x, y]) before it's drawn again. A scroll of the author's own, with the focus elsewhere, stays.
  // This counts on the client focusing the canvas in the same run of script that appends it, before
  // any microtask (seen in its browser build), so the focus is still on it when take() runs.
  function adoptCanvas(at) {
    const take = () => {
      const c = [...document.body.children].find((x) => x instanceof HTMLCanvasElement && !x.dataset.c2);
      if (!c) return false;
      if (at && document.activeElement === c && (globalThis.scrollX !== at[0] || globalThis.scrollY !== at[1])) globalThis.scrollTo?.(at[0], at[1]);
      c.dataset.c2 = "client";
      c.classList.add("c2-client");
      c.tabIndex = 0;
      c.setAttribute("aria-label", "The SubSpace Foundation Client, running your pack");
      host.append(c);
      return true;
    };
    if (take()) return;
    const mo = new MutationObserver(() => { if (take()) mo.disconnect(); });
    mo.observe(document.body, { childList: true });
  }

  return {
    load,
    get info() { return info; },
    get started() { return started; },
    /**
     * Starts the client on the pack, or reloads it. Resolves to "started", "quiet" (a reload the
     * client keeps out of its chat) or "reloaded" (a client without quiet reloads, which says so in
     * its chat).
     */
    async run(bytes, scene = "solo") {
      await load();
      globalThis.ossPreviewStats = (json) => { try { onStats?.(JSON.parse(json)); } catch { /* a bad report is skipped */ } };
      globalThis.ossPreviewLook = (json) => { try { onLook?.(JSON.parse(json)); } catch { /* a bad report is skipped */ } };
      if (!started) {
        started = true;
        adoptCanvas([globalThis.scrollX ?? 0, globalThis.scrollY ?? 0]);
        game.start_preview(bytes, scene);
        return "started";
      }
      if (typeof game.reload_pack_quiet === "function") {
        game.reload_pack_quiet(bytes);
        return "quiet";
      }
      game.reload_pack(bytes);
      return "reloaded";
    },
    fire(kind, arg = "") {
      if (!started) throw new Error("The client isn't running yet.");
      game.fire(kind, arg);
    },
    /**
     * Tries look values on the running packs: `values` maps setting keys to text forms, and each
     * call replaces the last ({} is the defaults). "sent", "unsupported" for a build without
     * set_look, "refused" if it threw, or null while the client isn't running.
     */
    setLook(values) {
      if (!started) return null;
      if (typeof game.set_look !== "function") return "unsupported";
      try { game.set_look(JSON.stringify(values)); } catch { return "refused"; }
      return "sent";
    },
    /** Whether the loaded build has the preview export `name` (a function), such as "try_skin". */
    has(name) { return typeof game?.[name] === "function"; },
    /**
     * Tries skins from the pack on the stage's ships: `values` is { me, other }, each
     * { ship, sheet } (try-skin.js skinsToSend), and each call replaces the last ({} takes them
     * off). "sent", "unsupported" for a build without try_skin, "refused" if it threw, or null
     * while the client isn't running.
     */
    trySkin(values) {
      if (!started) return null;
      if (typeof game.try_skin !== "function") return "unsupported";
      try { game.try_skin(JSON.stringify(values)); } catch { return "refused"; }
      return "sent";
    },
    /**
     * The frame the client shows, as PNG bytes at its canvas's size, or null when it isn't running
     * or no drawn frame could be read. The client draws only when something changes, into a
     * WebGPU (or WebGL) canvas the browser clears once a frame is shown, so a frame reads only in
     * an animation frame before that: one it draws then, or the last it drew while its canvas was
     * hidden (the Look tab), which stays until the canvas is shown. So it is copied in each
     * animation frame, from the next, until a copy isn't all black (cleared), for `tries` frames.
     */
    async frame({ tries = 30 } = {}) {
      const c = started ? host.querySelector("canvas") : null;
      if (!c || !c.width || !c.height) return null;
      const out = document.createElement("canvas");
      const g = out.getContext("2d", { willReadFrequently: true });
      const nextFrame = (f) => new Promise((resolve, reject) => (globalThis.requestAnimationFrame ?? setTimeout)(() => {
        try { resolve(f()); } catch (e) { reject(e); }
      }));
      let drawn = false;
      for (let n = 0; n < tries && !drawn; n++) {
        drawn = await nextFrame(() => {
          out.width = c.width; // also clears the copy
          out.height = c.height;
          g.drawImage(c, 0, 0);
          const px = g.getImageData?.(0, 0, out.width, out.height).data;
          return !px || px.some((v, i) => i % 4 !== 3 && v !== 0);
        });
      }
      if (!drawn) return null;
      const blob = await new Promise((resolve) => out.toBlob(resolve, "image/png"));
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    },
  };
}
