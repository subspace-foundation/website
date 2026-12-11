// The pack creator's live stage: the SubSpace Foundation Client's browser build, run offline on the
// pack being made (oss-client's preview export: start_preview, reload_pack, fire and the
// ossPreviewStats callback). The build puts the client at /create/client/ when it has it. Nothing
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
export const SCENES = [{ id: "solo", label: "Solo: the built-in map, your ship alone" }];

/**
 * The live client, loaded on first use from `base`. `host` is the element the game's canvas goes
 * in; `onStats` gets the parsed stats about once a second. load() resolves to the build's
 * build.json, or throws with a sentence to show.
 */
export function createLiveStage({ host, base = "/create/client/", onStats }) {
  let game = null;
  let info = null;
  let started = false;
  let loading = null;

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

  // The game appends its canvas to the page's body; it belongs on the stage.
  function adoptCanvas() {
    const take = () => {
      const c = [...document.body.children].find((x) => x instanceof HTMLCanvasElement && !x.dataset.c2);
      if (!c) return false;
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
    async run(bytes, scene = "solo") {
      await load();
      globalThis.ossPreviewStats = (json) => { try { onStats?.(JSON.parse(json)); } catch { /* a bad report is skipped */ } };
      if (!started) {
        started = true;
        adoptCanvas();
        game.start_preview(bytes, scene);
      } else {
        game.reload_pack(bytes);
      }
    },
    fire(kind, arg = "") {
      if (!started) throw new Error("The client isn't running yet.");
      game.fire(kind, arg);
    },
  };
}
