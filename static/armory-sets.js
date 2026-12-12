/* My Armory's wearing, sets and Watch it fly (website#296): the browser half of armory-wear.js.
   armory.js mounts it and hands it to armory-files.js as `ctx.wear`, which asks it for each card's
   badges, credit and set lines and buttons, each sheet's stock card, and the item icons you wear.

   - Wear and Take off write the account's slots (PUT /api/me/armory/slots); a ship flies as one of
     the eight; a shot's sheet goes on every ship or one; single icons go over the icons sheet.
   - Sets: a section of their own, and a Set picker on each card. Wear set asks first: the service
     says what it would do (apply with `preview`), and the window shows what it replaces.
   - Watch it fly plays a ship or shot sheet at the game's own size and speed (create/lab/fly.js).

   Stock pictures are the Foundation's base set (static/create/lab/base/). Text from the service is
   only ever set as textContent. Rewritten from the maintainer's Dare zone Armory. */

import { previewBox } from "./armory-files.js";
import { readImage } from "./sheet-preview.js";
import { startFly, shots, FLIES, FLY_KEYS } from "./create/lab/fly.js";
import { cellsOf, wearsOver, wornPatches, compose } from "./armory-icons.js";
import {
  SHIPS, KINDS, lower, slotOf, perShip, wornOn, shipsWearing, badge, defaultBadge, stockClears, stillWorn, flyAsChoices, wearOnChoices,
  creditWords, setOf, partOf, members, defaultShips, shipClash, planRows, replacedWords, wearMessage,
} from "./armory-wear.js";

export const BASE = "/static/create/lab/base/";

/** Whether Watch it fly shows this item: a ship sheet, or a sheet that flies. */
export const fliesItem = (item) => slotOf(item) === "ship" || FLIES.includes(slotOf(item));

export function mountWear(ctx) {
  const { doc, el, button, say, out, client } = ctx;
  let wearing = { slots: [], patches: [], cells: {}, rules: {} };
  let sets = [];
  let setLimits = { sets: 50, name_chars: 40 };
  let base = null; // the base set's index.json
  const files = () => ctx.files();
  const nameOf = (id) => (files().find((f) => f.id === id) || {}).name || "";

  async function load() {
    const [w, s, b] = await Promise.all([
      client.wearing(), client.sets(),
      ctx.fetchImpl(`${BASE}index.json`, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (w.ok && w.data) wearing = w.data;
    if (s.ok && s.data && Array.isArray(s.data.sets)) { sets = s.data.sets; if (s.data.limits) setLimits = { ...setLimits, ...s.data.limits }; }
    base = b;
    drawSets();
  }

  /** Runs a write; on success takes its answer as what is worn now and draws the page again. */
  async function act(b, note, call, done) {
    if (b) b.disabled = true;
    const r = await call();
    if (b) b.disabled = false;
    if (out(r)) return false;
    if (!r.ok) { say(note, wearMessage(r)); return false; }
    if (r.data && Array.isArray(r.data.slots)) wearing = r.data;
    ctx.render();
    const words = typeof done === "function" ? done() : done;
    if (words) say(ctx.msg, words, "ok");
    return true;
  }

  // ---- cards
  function badgeEl(text, on = true) {
    const p = el("p", "am-badges");
    p.append(el("span", `am-badge${on ? " am-on" : ""}`, text));
    return p;
  }

  function picker(label, choices, onPick) {
    const s = el("select", "select select-sm am-pick");
    s.setAttribute("aria-label", label);
    const first = el("option", "", label);
    first.value = "";
    s.append(first, ...choices.map((c) => { const o = el("option", "", c.label); o.value = String(c.value); return o; }));
    s.addEventListener("change", () => { const v = s.value; s.value = ""; if (v !== "") onPick(v); });
    const w = el("span", "select-wrap am-pickwrap");
    w.append(s);
    return w;
  }

  /** Takes `item` off every slot it is on. */
  const takeOffAll = (item, b, note) => act(b, note, async () => {
    const slot = slotOf(item);
    const on = [...(wornOn(wearing, slot) === item.id ? [0] : []), ...shipsWearing(wearing, slot, item.id)];
    let r = { ok: true, data: wearing };
    for (const ship of on) { r = await client.wear(slot, ship, null); if (!r.ok) break; }
    return r;
  }, () => `Took ${item.name} off.${perShip(wearing).includes(slotOf(item)) ? ` ${stillWorn(wearing, slotOf(item), nameOf)}`.trimEnd() : ""}`);

  function wearButtons(item, note) {
    const slot = slotOf(item);
    if (!slot) return [];
    const out = [];
    if (cellsOf(wearing, item).length) {
      const on = wearsOver(wearing, item.id);
      const b = button(on ? "Take off" : "Wear over the icons");
      b.addEventListener("click", () => act(b, note, () => (on ? client.takeOff(item.id) : client.wearOver(item.id)),
        on ? `Took ${item.name} off.` : `${item.name} is over your item icons now.`));
      return [b];
    }
    const worn = badge(wearing, item) !== "";
    if (slot === "ship") {
      out.push(picker(`Fly ${item.name} as…`, flyAsChoices(wearing, item.id).map((c) => ({ value: c.ship, label: c.label })), (v) =>
        act(null, note, () => client.wear("ship", Number(v), item.id), `${item.name} flies as the ${SHIPS[Number(v) - 1]} now.`)));
    } else if (wornOn(wearing, slot) !== item.id) {
      const b = button("Wear");
      b.addEventListener("click", () => act(b, note, () => client.wear(slot, 0, item.id),
        slot === "banner" ? `${item.name} is your banner now.` : `You wear ${item.name} now${perShip(wearing).includes(slot) ? " on every ship" : ""}.`));
      out.push(b);
    }
    if (perShip(wearing).includes(slot)) {
      out.push(picker("Wear on one ship…", wearOnChoices(wearing, slot, item.id).filter((c) => c.ship).map((c) => ({ value: c.ship, label: c.label })), (v) =>
        act(null, note, () => client.wear(slot, Number(v), item.id), `${item.name} is on the ${SHIPS[Number(v) - 1]} now.`)));
    }
    if (worn) {
      const b = button("Take off");
      b.addEventListener("click", () => takeOffAll(item, b, note));
      out.push(b);
    }
    return out;
  }

  function setPicker(item, note) {
    const now = setOf(sets, item.id);
    const choices = [
      ...sets.filter((s) => s !== now).map((s) => ({ value: `in:${s.id}`, label: `Put in ${s.name}` })),
      ...(now ? [{ value: `out:${now.id}`, label: `Take out of ${now.name}` }] : []),
      ...(sets.length < setLimits.sets ? [{ value: "new", label: "New set…" }] : []),
    ];
    return picker("Set…", choices, async (v) => {
      if (v === "new") {
        const name = await askName("New set", "", "Make set");
        if (!name) return;
        const r = await client.newSet(name);
        if (out(r)) return;
        if (!r.ok) { say(note, wearMessage(r)); return; }
        sets.push(r.data);
        await putInSet(r.data.id, item, true, note);
        return;
      }
      const [how, id] = v.split(":");
      await putInSet(id, item, how === "in", note);
    });
  }

  async function putInSet(id, item, inSet, note) {
    const r = await client.setItem(id, item.id, inSet);
    if (out(r)) return;
    if (!r.ok) { say(note, wearMessage(r)); return; }
    // an item is in one set at most: putting it in one takes it out of the others
    sets = sets.map((s) => (s.id === r.data.id ? r.data : inSet ? { ...s, items: (s.items || []).filter((x) => x !== item.id) } : s));
    ctx.render();
    say(ctx.msg, inSet ? `${item.name} is in ${r.data.name} now.` : `Took ${item.name} out of ${r.data.name}.`, "ok");
  }

  function flyButton(item) {
    const b = button("Watch it fly");
    b.addEventListener("click", async () => {
      b.disabled = true;
      const r = await client.fileBytes(item.id);
      b.disabled = false;
      if (out(r)) return;
      if (!r.ok) return;
      watch(item.name, slotOf(item), r.bytes);
    });
    return b;
  }

  /** A card's wear parts: { badges, lines, buttons }. */
  function cardBits(item, note) {
    const slot = slotOf(item);
    const b = slot ? badge(wearing, item) : "";
    const lines = [];
    const credit = creditWords(item.credit);
    if (credit) lines.push(el("p", "am-meta am-credit", credit));
    const part = partOf(sets, item.id);
    if (part) lines.push(el("p", "am-meta am-set", part));
    const buttons = [...wearButtons(item, note)];
    if (fliesItem(item)) buttons.push(flyButton(item));
    buttons.push(setPicker(item, note));
    return { badges: b ? [badgeEl(b, !/^\d+ icons?$/.test(b))] : [], lines, buttons };
  }

  /** The stock sheet's card: the base set's picture, worn when nothing of yours is. */
  function defaultCard(slot) {
    const li = el("li", "am-card am-filecard am-default");
    const note = el("p", "formmsg am-note");
    note.setAttribute("role", "status");
    const file = base && base.sheets && base.sheets[slot] ? base.sheets[slot].file : "";
    const item = { id: `stock-${slot}`, kind: "graphic", sheet: slot, name: `The stock ${lower(KINDS[slot].label)}` };
    let pv;
    if (file) {
      pv = previewBox(doc, item, async () => {
        try {
          const r = await ctx.fetchImpl(`${BASE}${file}`, { credentials: "same-origin" });
          return r.ok ? { ok: true, bytes: new Uint8Array(await r.arrayBuffer()) } : { ok: false };
        } catch { return { ok: false }; }
      }, { decodePng: ctx.decodePng });
    } else {
      pv = el("div", `am-pv am-pv-graphic`);
      pv.append(el("p", "pv-none", "The game's own"));
    }
    const words = el("div", "am-fwords");
    const b = defaultBadge(wearing, slot);
    words.append(el("h3", "am-name", "Stock"), ...(b ? [badgeEl(b)] : []),
      el("p", "am-meta", file ? "The Foundation's base set" : "Comes with the game"));
    const top = el("div", "am-ftop");
    top.append(pv, words);
    const acts = el("div", "acts am-acts");
    if (b !== "Wearing") {
      // every ship back on the stock sheet: the one for every ship and each ship's own
      const clears = stockClears(wearing, slot);
      const w = button(clears.some((n) => n > 0) ? "Wear on every ship" : "Wear");
      w.addEventListener("click", () => act(w, note, async () => {
        let r = { ok: true, data: wearing };
        for (const ship of clears) { r = await client.wear(slot, ship, null); if (!r.ok) break; }
        return r;
      }, `You wear the stock ${lower(KINDS[slot].label)}${clears.some((n) => n > 0) ? " on every ship" : ""} now.`));
      acts.append(w);
    }
    li.append(top, acts, note);
    return li;
  }

  /** Above the item icons' cards: the sheet you see, your worn icons laid over the worn sheet. */
  function groupExtras(slot, mine) {
    if (slot !== "icons") return [];
    const patches = wornPatches(wearing, mine);
    const sheetId = wornOn(wearing, "icons");
    if (!patches.length) return [];
    const box = el("div", "am-composed");
    const cap = el("p", "hint", `The item icons you see: ${sheetId ? nameOf(sheetId) || "your sheet" : "the game's own"}, with ${patches.length === 1 ? "1 set of single icons" : `${patches.length} sets of single icons`} over it, the later on top.`);
    const c = el("canvas", "am-composed-pic");
    c.setAttribute("role", "img");
    c.setAttribute("aria-label", "The item icons you wear");
    box.append(cap, c);
    (async () => {
      const read = async (id) => { const r = await client.fileBytes(id); return r.ok ? readImage(r.bytes, ctx.decodePng) : null; };
      const sheet = sheetId ? await read(sheetId).catch(() => null) : null;
      const layers = [];
      for (const p of patches) { const image = await read(p.item).catch(() => null); if (image) layers.push({ image, cells: p.cells }); }
      const img = compose(sheet, layers);
      c.width = img.width; c.height = img.height;
      const g = c.getContext && c.getContext("2d");
      if (g && globalThis.ImageData) g.putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0);
    })().catch(() => {});
    return [box];
  }

  // ---- sets
  const setsSec = el("section", "set-sec am-sets");
  setsSec.dataset.sec = "sets";
  const setsH = el("h2", "h2", "Sets");
  setsH.id = "am-sets-h";
  setsSec.setAttribute("aria-labelledby", setsH.id);
  const setsHead = el("div", "sec-head");
  const setsN = el("span", "aside num");
  setsHead.append(setsH, setsN);
  const setsHint = el("p", "hint", "Your own files linked under a name (\"Money\": coins as bullets, bags as bombs). Wear set puts them all on at once, after showing what it replaces. Put a file in a set with its Set picker.");
  const newSet = button("New set");
  newSet.className = "btn btn-primary btn-sm";
  const setsMsg = el("p", "formmsg");
  setsMsg.setAttribute("role", "status");
  const setsList = el("div", "am-setlist");
  setsSec.append(setsHead, setsHint, newSet, setsMsg, setsList);
  newSet.addEventListener("click", async () => {
    const name = await askName("New set", "", "Make set");
    if (!name) return;
    const r = await client.newSet(name);
    if (out(r)) return;
    if (!r.ok) { say(setsMsg, wearMessage(r)); return; }
    sets.push(r.data);
    ctx.render();
    say(setsMsg, `Made ${r.data.name}. Put files in it with their Set picker.`, "ok");
  });

  function drawSets() {
    setsN.textContent = sets.length ? String(sets.length) : "";
    newSet.disabled = sets.length >= setLimits.sets;
    if (!sets.length) { setsList.replaceChildren(el("p", "hint", "No sets yet.")); return; }
    setsList.replaceChildren(...sets.map(setCard));
  }

  function setCard(set) {
    const box = el("section", "am-card am-set");
    box.dataset.set = set.id;
    const list = members(set, files());
    const note = el("p", "formmsg am-note");
    note.setAttribute("role", "status");
    const h = el("h3", "am-name", set.name);
    const n = el("p", "am-meta", list.length === 1 ? "1 file" : `${list.length} files`);
    const ul = el("ul", "am-members");
    for (const it of list) {
      const li = el("li", "am-member");
      const what = slotOf(it) === "ship" ? "Ship" : KINDS[it.sheet] ? KINDS[it.sheet].label : it.kind === "banner" ? "Banner" : it.kind;
      li.append(el("span", "am-mname", it.name), el("span", "am-badge", what));
      const outB = button("Take out");
      outB.className = "btn btn-secondary btn-sm";
      outB.setAttribute("aria-label", `Take ${it.name} out of ${set.name}`);
      outB.addEventListener("click", () => putInSet(set.id, it, false, note));
      li.append(outB);
      ul.append(li);
    }
    const acts = el("div", "acts am-acts");
    const wear = button("Wear set");
    wear.className = "btn btn-primary btn-sm";
    wear.disabled = !list.length;
    wear.addEventListener("click", () => wearSet(set, list, note));
    const rn = button("Rename");
    rn.addEventListener("click", async () => {
      const name = await askName(`Rename ${set.name}`, set.name, "Save name");
      if (!name || name === set.name) return;
      const r = await client.renameSet(set.id, name);
      if (out(r)) return;
      if (!r.ok) { say(note, wearMessage(r)); return; }
      sets = sets.map((s) => (s.id === set.id ? r.data : s));
      ctx.render();
      say(setsMsg, `Renamed to ${r.data.name}.`, "ok");
    });
    const del = button("Delete set");
    const extra = el("div", "am-extra");
    del.addEventListener("click", () => {
      const sure = el("div", "am-sure");
      sure.append(el("p", "", `Delete the set ${set.name}? Its files stay in your Armory, in no set.`));
      const yes = el("button", "btn btn-secondary btn-sm am-danger", "Delete it");
      yes.type = "button";
      const no = button("Keep it");
      no.addEventListener("click", () => extra.replaceChildren());
      yes.addEventListener("click", async () => {
        yes.disabled = true;
        const r = await client.removeSet(set.id);
        yes.disabled = false;
        if (out(r)) return;
        if (!r.ok && r.error.code !== "no_such_set") { say(note, wearMessage(r)); return; }
        sets = sets.filter((s) => s.id !== set.id);
        ctx.render();
        say(setsMsg, `Deleted the set ${set.name}.`, "ok");
      });
      const row = el("div", "acts");
      row.append(yes, no);
      sure.append(row);
      extra.replaceChildren(sure);
    });
    acts.append(wear, rn, del);
    box.append(h, n, list.length ? ul : el("p", "hint", "Nothing in it yet."), acts, extra, note);
    return box;
  }

  /** Wear set: pick ships, see what it replaces, then confirm. */
  async function wearSet(set, list, note) {
    const ships = defaultShips(list);
    const shipItems = list.filter((it) => slotOf(it) === "ship");
    const dlg = el("dialog", "am-dialog am-setdlg");
    const title = el("h2", "h2", `Wear set: ${set.name}`);
    title.id = `am-setdlg-${set.id}`;
    dlg.setAttribute("aria-labelledby", title.id);
    const body = el("div", "am-planbox");
    const ok = el("button", "btn btn-primary", "Wear set");
    ok.type = "button";
    ok.disabled = true;
    const cancel = button("Cancel");
    dlg.append(title);
    if (shipItems.length) {
      const rows = el("div", "am-setships");
      rows.append(el("p", "hint", "A ship goes on one ship. Which ship should each one be?"));
      for (const it of shipItems) {
        const lab = el("label", "am-setship");
        const s = el("select", "select select-sm");
        s.setAttribute("aria-label", `Ship for ${it.name}`);
        const none = el("option", "", "Leave it out");
        none.value = "0";
        s.append(none, ...SHIPS.map((n, i) => { const o = el("option", "", n); o.value = String(i + 1); return o; }));
        s.value = String(ships[it.id] || 0);
        s.addEventListener("change", () => { ships[it.id] = Number(s.value); draw(); });
        const w = el("span", "select-wrap");
        w.append(s);
        lab.append(el("span", "", it.name), w);
        rows.append(lab);
      }
      dlg.append(rows);
    }
    const foot = el("div", "acts am-dlgfoot");
    foot.append(cancel, ok);
    dlg.append(body, foot);
    let ask = 0;
    async function draw() {
      const mine = ++ask;
      ok.disabled = true;
      const clash = shipClash(ships, list);
      if (clash) { body.replaceChildren(el("p", "formmsg err", clash)); return; }
      body.replaceChildren(el("p", "hint", "Working out what it changes…"));
      const r = await client.applySet(set.id, { ships, preview: true });
      if (mine !== ask) return;
      if (out(r)) { close(); return; }
      if (!r.ok) { body.replaceChildren(el("p", "formmsg err", wearMessage(r))); return; }
      const plan = planRows(r.data, nameOf);
      const kids = [];
      const warn = replacedWords(plan.replaced);
      if (warn) kids.push(el("p", "am-warn", warn));
      const ul = el("ul", "am-plan");
      for (const row of plan.rows) {
        const li = el("li", row.skipped ? "skipped" : row.replaces ? "replaces" : row.same ? "same" : "");
        if (row.skipped) li.append(el("span", "", `${row.name}: left out${row.why ? ` (${row.why})` : ""}`));
        else {
          li.append(el("b", "", row.where), el("span", "", ` ${row.name}`));
          if (row.replaces) li.append(el("em", "", ` replaces ${row.replaces}`));
          else if (row.same) li.append(el("i", "", " already on"));
        }
        ul.append(li);
      }
      kids.push(ul);
      if (!plan.ok) kids.push(el("p", "hint", "Nothing to change: everything in the set is already on."));
      body.replaceChildren(...kids);
      ok.disabled = !plan.ok;
    }
    const close = () => { if (dlg.close) dlg.close(); dlg.remove(); };
    cancel.addEventListener("click", close);
    ok.addEventListener("click", async () => {
      ok.disabled = true;
      const r = await client.applySet(set.id, { ships });
      if (out(r)) { close(); return; }
      if (!r.ok) { body.replaceChildren(el("p", "formmsg err", wearMessage(r))); ok.disabled = false; return; }
      close();
      const w = await client.wearing();
      if (w.ok && w.data) wearing = w.data;
      ctx.render();
      say(ctx.msg, `You wear ${set.name} now.`, "ok");
    });
    showDialog(dlg);
    await draw();
    return dlg;
  }

  /** Asks for a name in a small window: resolves to the trimmed name, or null. */
  function askName(heading, value = "", okWords = "Save") {
    return new Promise((resolve) => {
      const dlg = el("dialog", "am-dialog am-namedlg");
      const h = el("h2", "h2", heading);
      h.id = "am-namedlg-h";
      dlg.setAttribute("aria-labelledby", h.id);
      const form = el("form", "acct-form");
      form.setAttribute("novalidate", "");
      const lab = el("label", "", "Name");
      lab.setAttribute("for", "am-namedlg-name");
      const input = el("input", "input");
      input.id = "am-namedlg-name";
      input.value = value;
      input.setAttribute("maxlength", String(setLimits.name_chars));
      input.setAttribute("autocomplete", "off");
      input.setAttribute("placeholder", "e.g. Money");
      const msg = el("p", "formmsg");
      const ok = el("button", "btn btn-primary", okWords);
      ok.type = "button";
      const cancel = button("Cancel");
      const foot = el("div", "acts am-dlgfoot");
      foot.append(cancel, ok);
      form.append(lab, input, msg, foot);
      dlg.append(h, form);
      let answer = null;
      const done = () => { if (dlg.close) dlg.close(); dlg.remove(); resolve(answer); };
      const submit = () => {
        const v = String(input.value || "").trim();
        if (!v) { say(msg, "A set needs a name."); return; }
        if ([...v].length > setLimits.name_chars) { say(msg, `At most ${setLimits.name_chars} characters.`); return; }
        answer = v;
        done();
      };
      form.addEventListener("submit", (e) => { e.preventDefault(); submit(); });
      ok.addEventListener("click", submit);
      cancel.addEventListener("click", done);
      dlg.addEventListener("cancel", done);
      showDialog(dlg);
      if (input.focus) input.focus();
    });
  }

  function showDialog(dlg) {
    doc.body.append(dlg);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  }

  // ---- Watch it fly
  let booms = null;
  async function boomsOf() {
    if (booms) return booms;
    booms = {};
    await Promise.all(["explode0", "explode2", "empburst", "exhaust"].map(async (k) => {
      const f = base && base.sheets && base.sheets[k] ? base.sheets[k].file : "";
      if (!f) return;
      try {
        const r = await ctx.fetchImpl(`${BASE}${f}`, { credentials: "same-origin" });
        if (r.ok) booms[k] = canvasOf(await readImage(new Uint8Array(await r.arrayBuffer()), ctx.decodePng));
      } catch { /* a burst that can't be read isn't drawn */ }
    }));
    return booms;
  }
  function canvasOf(img) {
    const c = doc.createElement("canvas");
    c.width = img.width; c.height = img.height;
    c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0);
    return c;
  }

  async function watch(name, slot, bytes) {
    const kind = slot === "ship" ? "ship" : slot;
    let img;
    try { img = await readImage(bytes, ctx.decodePng); } catch { return; }
    const dlg = el("dialog", "am-dialog am-flydlg");
    const h = el("h2", "h2", `Watch it fly: ${name}`);
    h.id = "am-flydlg-h";
    dlg.setAttribute("aria-labelledby", h.id);
    const canvas = el("canvas", "am-fly");
    canvas.setAttribute("tabindex", "0");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", kind === "ship" ? `${name} flying: steer with the arrow keys or WASD` : `${name} in flight`);
    const list = shots(kind);
    const pick = el("div", "am-shots");
    const hint = el("p", "hint", kind === "ship" ? "Click the stage, then steer with the arrow keys or WASD." : "At the game's own size and speed.");
    const close = button("Close");
    const foot = el("div", "acts am-dlgfoot");
    foot.append(close);
    dlg.append(h, canvas, pick, hint, foot);
    showDialog(dlg);
    const sheet = canvasOf(img);
    let fly = null, shot = 0;
    const start = async () => {
      if (fly) fly.stop();
      pick.replaceChildren(...(list.length > 1 ? list.map((x, i) => {
        const b = button(x.label);
        b.setAttribute("aria-pressed", String(i === shot));
        b.addEventListener("click", () => { shot = i; start(); });
        return b;
      }) : []));
      fly = startFly(canvas, { kind, sheet, booms: await boomsOf(), shot, zoom: kind === "ship" ? 1 : 2 });
    };
    canvas.addEventListener("keydown", (e) => { const k = FLY_KEYS[e.key.toLowerCase()]; if (k && fly && fly.key) { fly.key(k, true); e.preventDefault(); } });
    canvas.addEventListener("keyup", (e) => { const k = FLY_KEYS[e.key.toLowerCase()]; if (k && fly && fly.key) fly.key(k, false); });
    canvas.addEventListener("click", () => canvas.focus());
    const end = () => { if (fly) fly.stop(); fly = null; if (dlg.open) dlg.close(); dlg.remove(); };
    close.addEventListener("click", end);
    dlg.addEventListener("close", end);
    await start();
  }

  return {
    load, cardBits, defaultCard, groupExtras, setsSection: setsSec, drawSets,
    state: () => ({ wearing, sets }), watch, askName,
  };
}
