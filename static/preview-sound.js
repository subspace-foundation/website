/* Sound keys on previews (website#229). Every preview that can make sound carries its own key
   (button.pv-sound, built into its stage by build.py), and a key controls only its own preview:
   - every preview starts muted, and sound starts only from a click;
   - turning one preview's sound on turns off any other that is on, so two never talk over each other;
   - a key next to a video mutes and unmutes that video (and plays it if it was paused); one next to a
     drawn demo is read by site.js each time the demo would play a sound;
   - a key marked data-motion belongs to a preview that plays only with motion, so it is hidden when
     the reader asks for reduced motion;
   - a click that plays a sound itself (a Chimes tone) sends "preview-sound-solo" with its stage, and
     every other preview's sound goes off. */

const pressed = (k) => k.getAttribute("aria-pressed") === "true";

/** The video a key controls: the one in the key's own stage, if any. */
export const videoOf = (k) => k.parentElement?.querySelector?.("video") || null;

/** Wires every key in `doc`. Returns { keys, set, solo } for tests. */
export function mountSoundKeys(doc = document, { reduce = false } = {}) {
  const keys = [...doc.querySelectorAll("button.pv-sound")];
  const set = (k, on) => {
    k.setAttribute("aria-pressed", String(on));
    const v = videoOf(k);
    if (!v) return;
    v.muted = !on;
    if (on && v.paused) v.play?.()?.catch?.(() => {});
  };
  // every key but `keep` (and any key inside `within`) goes off
  const solo = (keep, within = null) => keys.forEach((o) => {
    if (o !== keep && !(within && within.contains?.(o)) && pressed(o)) set(o, false);
  });
  for (const k of keys) {
    if (reduce && k.hasAttribute("data-motion")) { k.hidden = true; continue; }
    k.setAttribute("aria-pressed", "false");
    const v = videoOf(k);
    if (v) {
      v.muted = true;
      // the browser's own controls can unmute it too: the key follows, and others go quiet
      v.addEventListener("volumechange", () => {
        const on = !v.muted && v.volume > 0;
        if (on === pressed(k)) return;
        if (on) solo(k);
        k.setAttribute("aria-pressed", String(on));
      });
    }
    k.addEventListener("click", () => {
      const on = !pressed(k);
      if (on) solo(k);
      set(k, on);
    });
  }
  doc.addEventListener?.("preview-sound-solo", (e) => solo(null, e.detail || null));
  return { keys, set, solo };
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  mountSoundKeys(document, { reduce });
}
