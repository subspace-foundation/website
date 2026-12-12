/* The game mode wizard's Graphics step (mode-wizard.js): for a bundle with graphics slots
   (gamemode-graphics.js: Capture the flag's flag, Escort's beacon), the owner picks a picture for
   each slot: the stock one (or the game's own), one of their own from their Armory, or one shared
   in the Foundry. Only files that fit the slot are offered. The picks are kept with the mode when
   it is saved to the Armory (its `graphics` member); the arena doesn't use them yet.

   graphicsForm(el, button, { featureId, picks, label, sources }) → { form, read, inputOf, picks }:
   - sources.mine() → a promise of the account's Armory items (account.js answers), or of null
     without an account session; sources.foundry(kind, page) → a promise of a Foundry page.
   Text from the Armory or the Foundry is only ever set as textContent. */
import { slotsFor, fits, normalise, url, describe } from "./gamemode-graphics.js";

/** Which Armory and Foundry kind a slot's files are. */
const kindOf = (slot) => (slot.type === "object" ? "mapobject" : "graphic");
const TABS = [["stock", "Stock"], ["mine", "My Armory"], ["foundry", "The Foundry"]];

export function graphicsForm(el, button, { featureId, picks = {}, label = "", sources = {} }) {
  const slots = slotsFor(featureId);
  const now = normalise(picks, featureId);
  const form = el("div", "mg");
  form.append(el("p", "hint", `The pictures ${label || "the mode"} uses. They're kept with the mode when you save it to your Armory; the arena keeps the game's own for now.`));
  const mineCache = { p: null };
  const foundryCache = {};

  for (const slot of slots) {
    const card = el("section", "mg-slot");
    card.dataset.slot = slot.id;
    const title = el("h6", "mg-title", slot.label);
    title.id = `mg-${featureId.replace(/[^a-z0-9]+/gi, "-")}-${slot.id}`;
    card.setAttribute("aria-labelledby", title.id);
    const pv = el("div", "mg-pv");
    const what = el("p", "mg-what");
    const acts = el("div", "acts mg-acts");
    const panel = el("div", "mg-picker");
    panel.hidden = true;
    card.append(title, el("p", "hint", slot.hint), pv, what, acts, panel);
    form.append(card);

    const set = (p) => { now[slot.id] = p; draw(); };
    function draw() {
      const p = now[slot.id];
      const src = url(slot, p);
      if (src) {
        const img = el("img", "mg-img");
        img.setAttribute("src", src);
        img.setAttribute("alt", "");
        pv.replaceChildren(img);
      } else pv.replaceChildren(el("p", "pv-none", "The game's own"));
      what.textContent = describe(slot, p);
      what.hidden = !src; // the picture's box already says it's the game's own
      acts.replaceChildren();
      const change = button("Change…", "btn btn-secondary btn-sm");
      change.setAttribute("aria-expanded", panel.hidden ? "false" : "true");
      change.addEventListener("click", () => { panel.hidden = !panel.hidden; if (!panel.hidden) tab(p.from === "stock" ? "stock" : p.from); draw(); });
      acts.append(change);
      if (p.from !== "stock") {
        const back = button(slot.stock ? "Use the stock one" : "Use the game's own", "btn btn-text btn-sm");
        back.addEventListener("click", () => { panel.hidden = true; set({ from: "stock" }); });
        acts.append(back);
      }
    }

    /** The picker's tab `which`: its choices, each a button that picks it. */
    function tab(which) {
      const bar = el("div", "mg-tabs");
      bar.setAttribute("role", "group");
      bar.setAttribute("aria-label", `Where the ${slot.label.toLowerCase()} comes from`);
      for (const [id, name] of TABS) {
        const b = button(name, "btn btn-text btn-sm mg-tab");
        b.setAttribute("aria-pressed", id === which ? "true" : "false");
        b.addEventListener("click", () => tab(id));
        bar.append(b);
      }
      const list = el("div", "mg-list");
      panel.replaceChildren(bar, list);
      const choice = (text, p, sub = "") => {
        const b = button(text, "btn btn-secondary btn-sm mg-choice");
        if (sub) b.append(el("span", "mg-sub", sub));
        b.addEventListener("click", () => { panel.hidden = true; set(p); });
        return b;
      };
      if (which === "stock") {
        list.append(choice(slot.stock ? "The stock one" : "The game's own", { from: "stock" }));
        return;
      }
      if (which === "mine") {
        list.append(el("p", "hint", "Reading your Armory…"));
        mineCache.p ||= sources.mine ? sources.mine() : Promise.resolve(null);
        mineCache.p.then((r) => {
          list.replaceChildren();
          if (r === null) { list.append(el("p", "hint", "Sign in to pick from your Armory.")); return; }
          const items = r && r.ok && r.data && Array.isArray(r.data.items) ? r.data.items.filter((i) => fits(slot, i)) : null;
          if (!items) { mineCache.p = null; list.append(el("p", "hint", "Your Armory couldn't be read. Try again in a moment.")); return; }
          if (!items.length) { list.append(el("p", "hint", `Nothing in your Armory fits: ${slot.type === "object" ? "a map object" : `a graphic made for the ${slot.label.toLowerCase()} sheet`}.`)); return; }
          for (const i of items) list.append(choice(i.name, { from: "mine", id: i.id, name: i.name }));
        });
        return;
      }
      const kind = kindOf(slot);
      let shown = 0;
      const page = (n) => {
        foundryCache[`${kind}:${n}`] ||= sources.foundry ? sources.foundry(kind, n) : Promise.resolve(null);
        const wait = el("p", "hint", "Reading the Foundry…");
        list.append(wait);
        foundryCache[`${kind}:${n}`].then((r) => {
          wait.remove();
          const items = r && r.ok && r.data && Array.isArray(r.data.items) ? r.data.items : null;
          if (!items) { delete foundryCache[`${kind}:${n}`]; list.append(el("p", "hint", "The Foundry couldn't be read. Try again in a moment.")); return; }
          const fit = items.filter((i) => fits(slot, i));
          for (const i of fit) list.append(choice(i.name, { from: "foundry", id: i.fid, name: i.name }, i.made_by ? `by ${i.made_by}` : ""));
          shown += fit.length;
          if (r.data.next) {
            const more = button("More from the Foundry", "btn btn-text btn-sm");
            more.addEventListener("click", () => { more.remove(); page(r.data.next); });
            list.append(more);
          } else if (!shown) {
            list.append(el("p", "hint", `Nothing in the Foundry fits yet: ${slot.type === "object" ? "a map object" : `a graphic made for the ${slot.label.toLowerCase()} sheet`}.`));
          }
        });
      };
      page(1);
    }
    draw();
  }
  return { form, read: () => ({ typed: {}, bad: "" }), inputOf: () => null, picks: () => ({ ...now }) };
}
