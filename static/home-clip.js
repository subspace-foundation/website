/* Home's recordings in the packs section (website#176): the Name Effects clip plays, muted, while it
   is on screen and the page is showing, and pauses otherwise. With reduced motion it never plays by
   itself: its poster stays, with the browser's own controls to play it on purpose. Without this
   script the poster stays too. */

/** Wires one `video.hs-clip`. Returns { sync } while it plays by itself, or null under reduced motion. */
export function mountClip(video, win = window) {
  if (win.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    video.controls = true;
    return null;
  }
  const doc = video.ownerDocument;
  let onScreen = !("IntersectionObserver" in win);
  const sync = () => {
    if (onScreen && !doc.hidden) {
      video.preload = "auto";
      const p = video.play();
      if (p) p.catch(() => {});
    } else video.pause();
  };
  if (!onScreen) {
    new win.IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; sync(); }, { threshold: 0.25 }).observe(video);
  }
  doc.addEventListener("visibilitychange", sync);
  sync();
  return { sync };
}

if (typeof document !== "undefined") {
  document.querySelectorAll("video.hs-clip").forEach((v) => mountClip(v));
}
