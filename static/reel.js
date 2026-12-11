/* The reels on Beyond Continuum (/whats-new/, website#202).

   The Modern graphics reel plays a few pack clips the site already has, one after another, each
   from its start to its end second (the chapter buttons' data-start and data-end), then loops.
   A chapter button jumps to its clip and shows how far it has played. The game-mode strip plays
   each tile's short clip on a loop while the tile is on screen; a mode with no clip yet is a
   picture the build put there, so nothing here needs to know.

   Both stay still for prefers-reduced-motion (the poster shows, and a chapter button changes it),
   play only while on screen, and load nothing until then (preload="none"). */

/** The chapter after `i` of `n`, looping. */
export const nextChapter = (n, i) => (n ? (i + 1) % n : 0);

/** How far through a chapter `t` is, from 0 to 1. */
export function chapterProgress(t, start, end) {
  if (!(end > start)) return 0;
  return Math.min(1, Math.max(0, (t - start) / (end - start)));
}

/** A chapter button's clip: { src, start, end, poster }. */
export function chapterOf(btn) {
  const d = btn.dataset || {};
  const start = Number(d.start) || 0;
  const end = Number(d.end);
  return { src: d.src || "", start, end: end > start ? end : start + 5, poster: d.poster || "" };
}

/** Sets up the graphics reel in `root` ([data-reel]). `reduce` keeps it still; `watch(el, fn)` calls
    fn(true or false) as `el` comes on or goes off screen. Returns its controls, for tests. */
export function mountReel(root, { reduce = false, watch = () => {} } = {}) {
  const video = root.querySelector("video");
  const cap = root.querySelector(".reel-cap");
  const chaps = [...root.querySelectorAll("[data-src]")];
  if (!video || !chaps.length) return null;
  let at = 0, seen = false;

  const mark = () => chaps.forEach((b, k) => {
    if (k === at) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    b.style.setProperty("--p", k < at ? "1" : "0");
  });

  function show(i, { play = !reduce && seen } = {}) {
    at = i;
    const c = chapterOf(chaps[at]);
    video.poster = c.poster;
    if (cap) cap.textContent = chaps[at].textContent.trim();
    mark();
    if (reduce) return;
    if (video.getAttribute("src") !== c.src) { video.setAttribute("src", c.src); video.load?.(); }
    video.currentTime = c.start;
    if (play) video.play?.()?.catch?.(() => {});
  }

  video.addEventListener("timeupdate", () => {
    const c = chapterOf(chaps[at]);
    chaps[at].style.setProperty("--p", String(chapterProgress(video.currentTime, c.start, c.end)));
    if (video.currentTime >= c.end) show(nextChapter(chaps.length, at));
  });
  video.addEventListener("ended", () => show(nextChapter(chaps.length, at)));
  chaps.forEach((b, k) => b.addEventListener("click", () => show(k, { play: !reduce })));
  watch(root, (on) => {
    seen = on;
    if (reduce) return;
    if (on) { if (!video.getAttribute("src")) show(at, { play: true }); else video.play?.()?.catch?.(() => {}); }
    else video.pause?.();
  });
  show(0, { play: false });
  return { show, at: () => at, chaps };
}

/** Sets up the game-mode strip: each tile's video plays while it is on screen. */
export function mountStrip(root, { reduce = false, watch = () => {} } = {}) {
  const clips = [...root.querySelectorAll("video")];
  if (reduce) return clips;
  for (const v of clips) watch(v, (on) => { if (on) v.play?.()?.catch?.(() => {}); else v.pause?.(); });
  return clips;
}

function boot() {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const watch = (el, fn) => {
    if (!("IntersectionObserver" in window)) { fn(true); return; }
    new IntersectionObserver((es) => es.forEach((e) => fn(e.isIntersecting)), { threshold: 0.4 }).observe(el);
  };
  document.querySelectorAll("[data-reel]").forEach((r) => mountReel(r, { reduce, watch }));
  document.querySelectorAll("[data-strip]").forEach((s) => mountStrip(s, { reduce, watch }));
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
}
