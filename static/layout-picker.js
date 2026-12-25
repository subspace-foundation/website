/* The HUD layout picker (website#164, docs/design/hud-layout-picker.md): a game mode's ready-made
   HUD layouts as cards, for an arena's owner or co-moderator to pick one in My zones → Owned arenas
   → Change an arena → Features.

   The layouts are the mode's own pack's (spec pack-format, "Layouts"), offered through the bundle's
   pack choice `layout` (feature-bundle, "Pack choices") and named in its `[owner]`, perhaps limited
   to some `choices`. The catalogue (features.json `pack_settings.layout.choices`) gives each one's
   name and description, and since website#165 its still, `preview`. The pick is sent as
   set_arena_feature_settings `{layout}`, and `null` for the pack's default, so the arena follows
   the default if a later version changes it (zone-link, "Owner feature settings").

   zone-owner-features.js shows it under each installed feature that has layouts. The pure parts
   below have no DOM. Text from a zone or the catalogue is only ever set as textContent. */

const lower = (s) => String(s).toLowerCase();

/** Whether a field of ownerFields is the HUD layout: the pack choice `layout`. */
export const isLayoutField = (f) => Boolean(f) && f.pack_choice === true && f.type === "choice" && lower(f.key) === "layout";

/** The pack's layouts for one version of a catalogue entry, as the catalogue lists them: [{id,
    name, description, preview, thumb}], the pack's default first. [] when it has none. */
export function catalogueLayouts(entry, version) {
  if (!entry) return [];
  const own = entry.version === version;
  const v = own ? entry : entry.versions && typeof entry.versions === "object" ? entry.versions[version] : undefined;
  const ps = v && v.pack_settings && typeof v.pack_settings === "object" ? v.pack_settings : {};
  const key = Object.keys(ps).find((k) => lower(k) === "layout");
  const list = key && ps[key] && Array.isArray(ps[key].choices) ? ps[key].choices : [];
  return list.filter((c) => c && typeof c.id === "string" && c.id).map((c) => ({
    id: c.id,
    name: typeof c.name === "string" && c.name ? c.name : c.id,
    description: typeof c.description === "string" ? c.description : "",
    preview: typeof c.preview === "string" ? c.preview : "",
    thumb: typeof c.thumb === "string" ? c.thumb : "",
  }));
}

/** What the picker offers for a feature: { key, layouts, defaultId }. `field` is the layout field
    of ownerFields (its `choices` already the ones `[owner]` allows). `defaultId` is the pack's
    default, its first layout, whether or not the owner may pick it. Null when the owner may pick
    fewer than two: then there is nothing to choose. */
export function layoutOptions(entry, version, field) {
  if (!isLayoutField(field)) return null;
  const all = catalogueLayouts(entry, version);
  if (!all.length) return null;
  const allowed = new Set((Array.isArray(field.choices) ? field.choices : []).map(String));
  const layouts = all.filter((l) => allowed.has(l.id));
  if (layouts.length < 2) return null;
  return { key: field.key, layouts, defaultId: all[0].id };
}

/** The arena's layout: its own value when it is one of the pack's layouts, else the default.
    `set` says whether the arena has a value of its own. */
export function layoutNow(settings, opts) {
  const own = Object.entries(settings && typeof settings === "object" ? settings : {})
    .find(([k, v]) => lower(k) === lower(opts.key) && v !== null && v !== undefined);
  const ids = new Set([opts.defaultId, ...opts.layouts.map((l) => l.id)]);
  if (own && ids.has(String(own[1]))) return { id: String(own[1]), set: true };
  return { id: opts.defaultId, set: false };
}

/** The `settings` to send for picking `id`: null for the pack's default, so the arena follows it. */
export const layoutArgs = (opts, id) => ({ [opts.key]: id === opts.defaultId ? null : id });

/** A layout's name, from its id. */
export const layoutName = (opts, id) => (opts.layouts.find((l) => l.id === id) || {}).name || id;

/* ------------------------------------------------------------ the box */

let seq = 0;

/** The cards, a radio group of `opts.layouts` labelled by `labelId`, `checkedId` checked. Returns
    { group, cards: [{ l, r (the radio), tags (its tag box) }], picked() → the checked id }. */
export function layoutCards(el, opts, checkedId, labelId) {
  const n = ++seq;
  const group = el("div", "hl-grid");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-labelledby", labelId);
  const cards = opts.layouts.map((l) => {
    const r = el("input");
    r.type = "radio";
    r.name = `hl-${n}`;
    r.value = l.id;
    r.id = `hl-${n}-${l.id}`;
    r.checked = l.id === checkedId;
    const card = el("label", "hl-card");
    card.setAttribute("for", r.id);
    card.append(r);
    // `opts.picture(l)`, when given, draws the card's picture itself (a node, or null for none): a
    // page whose pictures aren't URLs of the site, such as a pack's own files, which the CSP's
    // img-src 'self' wouldn't load, draws them into a canvas.
    const art = opts.picture ? opts.picture(l) : null;
    if (art || (!opts.picture && (l.thumb || l.preview))) {
      const pic = el("span", "hl-pic");
      if (art) pic.append(art);
      else {
        const img = el("img");
        img.src = l.preview || l.thumb;
        img.alt = "";
        img.loading = "lazy";
        pic.append(img);
      }
      card.append(pic);
    } else {
      card.classList.add("hl-nopic");
    }
    const body = el("span", "hl-body");
    const name = el("span", "hl-name");
    name.append(el("span", "hl-dot"), el("span", "", l.name));
    const tags = el("span", "hl-tags");
    body.append(name);
    if (l.description) body.append(el("span", "hl-desc", l.description));
    body.append(tags);
    card.append(body);
    group.append(card);
    return { l, r, tags };
  });
  const picked = () => (cards.find((c) => c.r.checked) || {}).l?.id || checkedId;
  return { group, cards, picked };
}

/** The mode wizard's HUD step (website#166): the cards as one of the wizard's forms, `now` its
    starting texts. { form, read() → { typed: { layout: id }, bad: "" }, inputOf() → null }. A layout
    `now` names that the owner may not pick here starts at the default. */
export function layoutForm(el, opts, now, label) {
  const own = layoutNow(now, opts).id;
  const start = opts.layouts.some((l) => l.id === own) ? own : opts.defaultId;
  const form = el("div", "hl hl-step");
  const title = el("p", "hl-title", "HUD layout");
  title.id = `hl-w-${++seq}`;
  const { group, cards, picked } = layoutCards(el, opts, opts.layouts.some((l) => l.id === start) ? start : opts.layouts[0].id, title.id);
  for (const c of cards) if (c.l.id === opts.defaultId) c.tags.append(el("span", "hl-tag", "Default"));
  form.append(title, el("p", "hl-lead",
    `How ${label} looks on screen for players with the Foundation client. Each layout is made and checked by the mode's authors; you can change it later.`), group);
  return { form, read: () => ({ typed: { [opts.key]: picked() }, bad: "" }), inputOf: () => null };
}

/** Appends the HUD layout box for feature `f` to `into`. `ctx`: { el, button, say, opts (from
    layoutOptions), label (the feature's name), save(settings) → the op's answer, refused(r) →
    words, onSaved(feature) }. Returns the box. */
export function showLayoutPicker(into, f, ctx) {
  const { el, button, say, opts, label } = ctx;
  const n = ++seq;
  let now = layoutNow(f.settings, opts);
  const box = el("section", "hl");
  box.dataset.layoutsOf = f.id;
  const title = el("h6", "hl-title", "HUD layout");
  title.id = `hl-t-${n}`;
  box.setAttribute("aria-labelledby", title.id);
  box.append(title, el("p", "hl-lead",
    `How ${label} looks on screen for players with the Foundation client. Each layout is made and checked by the mode's authors.`));
  const { group, cards, picked } = layoutCards(el, opts, now.id, title.id);
  const foot = el("div", "hl-foot");
  const use = button("Use", "btn btn-primary btn-sm");
  const pending = el("span", "hl-pending");
  foot.append(use, pending);
  const msg = el("p", "formmsg");
  msg.setAttribute("role", "status");
  box.append(group, foot, msg, el("p", "hl-note",
    "Players in the arena see the change straight away, without leaving it. Players on a classic client get the game's arena messages instead."));

  function render() {
    for (const c of cards) {
      c.tags.replaceChildren();
      if (c.l.id === opts.defaultId) c.tags.append(el("span", "hl-tag", "Default"));
      if (c.l.id === now.id) c.tags.append(el("span", "hl-tag hl-now", "In use"));
    }
    const p = picked();
    foot.hidden = p === now.id;
    use.textContent = `Use ${layoutName(opts, p)}`;
    pending.textContent = p === now.id ? "" : `Not saved: players see ${layoutName(opts, now.id)} until you do.`;
  }
  for (const c of cards) c.r.addEventListener("change", () => { say(msg, ""); render(); });
  use.addEventListener("click", async () => {
    const id = picked();
    if (id === now.id) return;
    use.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ctx.save(layoutArgs(opts, id));
    use.disabled = false;
    if (!r) return;
    if (!r.ok) { say(msg, ctx.refused(r)); return; }
    const ok = r.data && r.data.ok ? r.data.ok : {};
    const feature = ok.feature && ok.feature.id === f.id ? ok.feature : { ...f, settings: { ...(f.settings || {}), ...layoutArgs(opts, id) } };
    now = layoutNow(feature.settings, opts);
    for (const c of cards) c.r.checked = c.l.id === now.id;
    render();
    say(msg, `${label} now uses the ${layoutName(opts, now.id)} layout.`, "ok");
    if (ctx.onSaved) ctx.onSaved(feature);
  });
  render();
  into.append(box);
  return box;
}
