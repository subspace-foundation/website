/* Home's pack showcase (website#163): the examples one at a time, in the order the page lists them,
   moving on by itself every few seconds. Back, next, a dot per example and Pause let a visitor take
   over; pointing at it or moving focus into it holds it where it is. With reduced motion it never
   moves on by itself, and there is nothing to pause, so that key is left out.

   Without this script the page shows every example in a list and the controls stay hidden. The
   cycle itself (Cycle) has no DOM in it, so it can be tested on its own; mountCycle wires it to
   the page. */

/** How long each example is shown before the next, in ms. */
export const INTERVAL = 9000;

/** What the showcase does with and without reduced motion. */
export function plan(reduced) {
  return { auto: !reduced, pauseKey: !reduced };
}

/** The index after `i` going `by` steps, round the `n` examples. */
export function step(i, by, n) {
  return ((i + by) % n + n) % n;
}

export class Cycle {
  /**
   * @param {number} count how many examples
   * @param {object} o reduced: prefers-reduced-motion; interval: ms per example; onShow(i): draw
   *   example i; timers: { setTimeout, clearTimeout } (the window's by default)
   */
  constructor(count, o = {}) {
    this.count = count;
    this.index = 0;
    this.plan = plan(!!o.reduced);
    this.interval = o.interval || INTERVAL;
    this.onShow = o.onShow || (() => {});
    this.timers = o.timers || globalThis;
    this.paused = false; // by the visitor, with Pause
    this.held = false; // pointer or focus on it
    this.onScreen = true; // the section is in view and the page is showing
    this.timer = null;
  }

  /** Whether it moves on by itself right now. */
  get running() {
    return this.plan.auto && this.count > 1 && !this.paused && !this.held && this.onScreen;
  }

  start() {
    this.onShow(this.index);
    this.schedule();
  }

  show(i) {
    this.index = step(i, 0, this.count);
    this.onShow(this.index);
    this.schedule();
  }

  next() { this.show(this.index + 1); }
  prev() { this.show(this.index - 1); }

  setPaused(on) { this.paused = !!on; this.schedule(); }
  hold(on) { this.held = !!on; this.schedule(); }
  setOnScreen(on) { this.onScreen = !!on; this.schedule(); }

  /** Starts the wait for the next example afresh, or stops it when not running. */
  schedule() {
    if (this.timer !== null) {
      this.timers.clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.running) this.timer = this.timers.setTimeout(() => { this.timer = null; this.next(); }, this.interval);
  }
}

/** Wires the cycle to a `[data-cycle]` section: its `.hs` cards and its `.hs-controls`. */
export function mountCycle(root, win = window) {
  const doc = root.ownerDocument;
  const cards = Array.from(root.querySelectorAll(".hs"));
  const controls = root.querySelector(".hs-controls");
  if (cards.length < 2 || !controls) return null;
  const reduced = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dots = Array.from(controls.querySelectorAll(".hs-dot"));
  const pause = controls.querySelector(".hs-pause");
  const status = controls.querySelector("[data-cycle-status]");
  let announce = false; // say the new example only when the visitor moved it

  const cycle = new Cycle(cards.length, {
    reduced,
    timers: win,
    onShow(i) {
      cards.forEach((c, k) => {
        const on = k === i;
        c.classList.toggle("hs-off", !on);
        c.inert = !on;
        c.setAttribute("aria-hidden", String(!on));
        c.dispatchEvent(new win.CustomEvent("hs-change", { detail: { on } }));
      });
      dots.forEach((d, k) => d.setAttribute("aria-current", String(k === i)));
      if (status && announce) status.textContent = `Example ${i + 1} of ${cards.length}: ${cards[i].dataset.name || ""}`;
      announce = false;
      videos();
    },
  });
  // Recordings play only on the card shown, while the section is in view, and never under reduced
  // motion (their poster stays, with the browser's own controls to play one).
  function videos() {
    cards.forEach((c, k) => c.querySelectorAll("video.hs-clip").forEach((v) => {
      if (reduced) { v.controls = true; return; }
      if (k === cycle.index && cycle.onScreen) {
        v.preload = "auto";
        const p = v.play();
        if (p) p.catch(() => {});
      } else v.pause();
    }));
  }

  root.classList.add("cycling");
  controls.hidden = false;
  if (pause && !cycle.plan.pauseKey) pause.hidden = true;
  const visitor = (f) => () => { announce = true; f(); };
  controls.querySelector(".hs-prev").addEventListener("click", visitor(() => cycle.prev()));
  controls.querySelector(".hs-next").addEventListener("click", visitor(() => cycle.next()));
  dots.forEach((d, k) => d.addEventListener("click", visitor(() => cycle.show(k))));
  if (pause) pause.addEventListener("click", () => {
    cycle.setPaused(!cycle.paused);
    pause.setAttribute("aria-pressed", String(cycle.paused));
    pause.textContent = cycle.paused ? "Play" : "Pause";
  });
  root.addEventListener("pointerenter", () => cycle.hold(true));
  root.addEventListener("pointerleave", () => cycle.hold(root.contains(doc.activeElement)));
  root.addEventListener("focusin", () => cycle.hold(true));
  root.addEventListener("focusout", (e) => { if (!root.contains(e.relatedTarget)) cycle.hold(root.matches(":hover")); });

  let inView = true;
  const seen = () => { cycle.setOnScreen(inView && !doc.hidden); videos(); };
  if ("IntersectionObserver" in win) {
    new win.IntersectionObserver((es) => { inView = es[es.length - 1].isIntersecting; seen(); }, { threshold: 0.25 }).observe(root);
  }
  doc.addEventListener("visibilitychange", seen);
  cycle.start();
  return cycle;
}

if (typeof document !== "undefined") {
  document.querySelectorAll("[data-cycle]").forEach((el) => mountCycle(el));
}
