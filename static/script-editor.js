/* The Scripts tab of an arena's page on My arenas (zone-link 0.27.0, "Owner scripts"); script.js
   holds its checks and wording. An arena keeps up to 8 Lua scripts that the zone runs in it, `game`
   first. The tab lists them (state, size, an on/off switch each, Open and Remove), edits one at a
   time (Save asks the zone to compile and keep it, and says the compile error when there is one),
   shows the zone's script log, and wipes the scripts' saved data after the arena's name is typed.
   Who may: the arena's owner and the zone's staff change scripts; a co-mod reads them, their source
   and the log, and changes nothing. While the zone's operator has owner scripts off, nothing may be
   saved or switched on, but a script may still be switched off or removed and the data wiped.
   The switch only switches (set_arena_script_enabled): it never sends the editor's text, so unsaved
   edits stay unsaved, and a wipe leaves the editor alone. Text from a zone (sources, log lines,
   compile messages) is only ever set as textContent. */

import {
  ownerScripts, SCRIPTS_OFF_NOTE, SCRIPTS_MAX, scriptProblem, nameProblem, scriptRefusal, scriptLogWords,
  stateWords, sizeWords, sourceBytes,
} from "./script.js";

/** Fills `sec` with the Scripts part for arena `name`. ctx: { el, id, button, status, say, ask(op,
    args) → the site's answer, or null once the page has moved on, policy (zone_info's `arenas`),
    refused(r) → words, comod (a co-mod: read only), onChanged(), register(handle) (called at once,
    before any await) }. Returns that handle, { dirty(), what }: dirty() is whether the editor holds
    text that isn't saved. */
export async function showScripts(sec, name, ctx) {
  const { el, id, button, status, say, ask, policy, refused } = ctx;
  const on = ownerScripts(policy);
  const write = !ctx.comod;
  const handle = { dirty: () => false, what: "A script" };
  if (ctx.register) ctx.register(handle); // before any await: a draft started while the tab loads counts
  const changed = () => { if (ctx.onChanged) ctx.onChanged(); };
  const words = (r) => scriptRefusal(r, refused);

  const loading = el("p", "hint", "Reading the arena's scripts…");
  sec.append(loading);
  const read = await ask("list_arena_scripts", { name });
  if (!read) return handle;
  if (!read.ok) { loading.textContent = scriptRefusal(read, refused, { read: true }); loading.className = "formmsg"; return handle; }
  loading.remove();
  const got = read.data && read.data.ok ? read.data.ok : {};
  let scripts = Array.isArray(got.scripts) ? got.scripts.filter((s) => s && typeof s.script === "string") : [];
  let storeBytes = Number.isFinite(got.store_bytes) ? got.store_bytes : 0;
  const storeMax = Number.isFinite(got.store_max) ? got.store_max : null;

  const box = el("div", "sc-part");
  sec.append(box);
  box.append(el("p", "hint", "Lua scripts the zone runs in this arena for the players in it: a greeting, a custom round, a scoreboard message. The zone checks each one when it is saved."));
  if (!on) box.append(el("p", "hint ow-off sc-off", `${SCRIPTS_OFF_NOTE}${write && scripts.length ? " The arena's scripts are kept and none of them runs; you can still switch them off, remove them and wipe their data." : ""}`));
  if (!write) box.append(el("p", "hint sc-ro", "Only the arena's owner can change its scripts. You can read them and their log."));
  const msg = status();
  box.append(msg);

  /* ---------------------------------------------------------- the list */
  const listBox = el("div", "sc-list");
  box.append(listBox);
  let confirmRemove = null; // the script whose Remove is being confirmed

  /** Focuses the control of class `sel` in the row of `script` (the list is drawn anew after a change). */
  const focusIn = (sel, script) => { for (const e of listBox.querySelectorAll(sel)) if (e.dataset.script === script) { e.focus?.(); return; } };
  const order = (list) => [...list].sort((a, b) => (a.script === "game" ? -1 : b.script === "game" ? 1 : a.script < b.script ? -1 : a.script > b.script ? 1 : 0));
  const put = (entry) => { scripts = order([...scripts.filter((s) => s.script !== entry.script), entry]); };

  function drawList() {
    listBox.replaceChildren(el("h4", "sc-sub", `Scripts (${scripts.length} of ${SCRIPTS_MAX})`));
    if (!scripts.length) { listBox.append(el("p", "hint", write && on ? "This arena has no scripts yet. Start one below." : "This arena has no scripts.")); return; }
    const ul = el("ul", "sc-rows");
    for (const s of scripts) {
      const li = el("li", "sc-row");
      li.dataset.script = s.script;
      if (current && current.name === s.script) li.dataset.open = "1";
      const title = el("span", "sc-name", s.script);
      const state = el("span", "sc-state", stateWords(s.state));
      state.dataset.state = String(s.state || "");
      li.append(title, state, el("span", "sc-size hint", sizeWords(s.size)));
      if (write) {
        // the switch: set_arena_script_enabled only; switching on waits for the zone's scripts to be on
        const sw = el("input", "sc-enabled");
        sw.type = "checkbox";
        sw.id = id("sc-on");
        sw.checked = s.enabled === true;
        sw.disabled = !on && s.enabled !== true;
        sw.dataset.script = s.script;
        sw.setAttribute("aria-label", `Run ${s.script}`);
        const swL = el("label", "switch sc-switch");
        swL.setAttribute("for", sw.id);
        swL.append(sw, el("span", "track"), el("span", "", s.enabled === true ? "On" : "Off"));
        if (sw.disabled) swL.title = "Owner scripts are off for this zone, so no script can be switched on.";
        sw.addEventListener("change", () => enable(s.script, sw.checked, sw));
        li.append(swL);
      }
      const openB = button("Open", "btn btn-secondary btn-sm sc-open");
      openB.setAttribute("aria-label", `Open ${s.script}`);
      openB.addEventListener("click", () => openScript(s.script));
      li.append(openB);
      if (write) {
        const rm = button("Remove", "btn btn-text btn-sm sc-remove");
        rm.setAttribute("aria-label", `Remove ${s.script}`);
        rm.dataset.script = s.script;
        rm.addEventListener("click", () => { confirmRemove = s.script; drawList(); focusIn(".sc-remove-yes", s.script); });
        li.append(rm);
      }
      ul.append(li);
      if (confirmRemove === s.script) {
        const c = el("li", "sc-confirm");
        const yes = button(`Remove ${s.script}`, "btn btn-primary btn-sm sc-remove-yes");
        yes.dataset.script = s.script;
        const no = button("Cancel", "btn btn-text btn-sm");
        c.append(el("p", "", `Remove the script ${s.script}? It stops and its source is gone; the arena's saved data stays.`), yes, no);
        no.addEventListener("click", () => { confirmRemove = null; drawList(); focusIn(".sc-remove", s.script); });
        yes.addEventListener("click", () => remove(s.script, yes));
        ul.append(c);
      }
    }
    listBox.append(ul);
  }

  async function enable(script, enabled, sw) {
    sw.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask("set_arena_script_enabled", { name, script, enabled });
    if (!r) return;
    if (!r.ok) { say(msg, words(r)); drawList(); msg.focus?.(); return; }
    const entry = r.data && r.data.ok && r.data.ok.script;
    if (entry && typeof entry.script === "string") put(entry);
    drawList();
    focusIn(".sc-enabled", script);
    say(msg, enabled ? `${script} is on.` : `${script} is off.`, "ok");
    changed();
  }

  async function remove(script, yes) {
    yes.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask("remove_arena_script", { name, script });
    if (!r) return;
    confirmRemove = null;
    if (!r.ok) {
      say(msg, words(r));
      const code = r.data && r.data.error && r.data.error.zone_code;
      if (code === "no_such_script") scripts = scripts.filter((s) => s.script !== script);
      drawList(); msg.focus?.(); return;
    }
    const after = r.data && r.data.ok && Array.isArray(r.data.ok.scripts) ? r.data.ok.scripts : scripts.filter((s) => s.script !== script);
    scripts = order(after.filter((s) => s && typeof s.script === "string"));
    if (current && current.name === script) closeEditor();
    drawList();
    drawNew();
    say(msg, `${script} is removed.`, "ok");
    msg.focus?.();
    changed();
  }

  /* ---------------------------------------------------------- a new script */
  const newBox = el("div", "sc-new");
  box.append(newBox);
  function drawNew() {
    newBox.replaceChildren();
    if (!write || !on) return;
    if (scripts.length >= SCRIPTS_MAX) { newBox.append(el("p", "hint", `The arena has ${SCRIPTS_MAX} scripts, the most it keeps. Remove one to start another.`)); return; }
    const nameIn = el("input", "input sc-new-name");
    nameIn.type = "text";
    nameIn.id = id("sc-new");
    nameIn.setAttribute("placeholder", scripts.some((s) => s.script === "game") ? "greeting" : "game");
    nameIn.setAttribute("autocomplete", "off");
    nameIn.setAttribute("spellcheck", "false");
    const l = el("label", "", "New script's name");
    l.setAttribute("for", nameIn.id);
    const go = button("Start a script", "btn btn-secondary btn-sm sc-new-go");
    const nmsg = status();
    const f = el("form", "sc-new-form");
    f.setAttribute("novalidate", "");
    f.append(l, nameIn, go);
    f.addEventListener("submit", (e) => { e.preventDefault(); go.click(); }); // Enter in the name
    newBox.append(f, nmsg, el("p", "hint", "game runs first; the others run after it in the order of their names."));
    go.addEventListener("click", () => {
      const n = String(nameIn.value).trim().toLowerCase();
      const p = nameProblem(n, scripts.map((s) => s.script));
      if (p) { say(nmsg, p); return; }
      if (handle.dirty()) { say(nmsg, `${current.name} has changes you haven't saved. Save them, or Discard them, first.`); return; }
      say(nmsg, "");
      nameIn.value = "";
      showEditor({ name: n, saved: null }, "");
    });
  }

  /* ---------------------------------------------------------- the editor */
  const edBox = el("div", "sc-editor");
  edBox.hidden = true;
  box.append(edBox);
  let current = null; // { name, saved: the source the zone has, or null for a script not saved yet }
  const code = el("textarea", "input sc-code");
  code.id = id("sc-code");
  code.setAttribute("rows", "16");
  code.setAttribute("spellcheck", "false");
  code.setAttribute("autocomplete", "off");
  if (!write || !on) code.setAttribute("readonly", "");
  code.readOnly = !write || !on;
  const codeL = el("label", "sc-code-label", "");
  codeL.setAttribute("for", code.id);
  const count = el("p", "hint sc-bytes");
  count.id = id("sc-bytes");
  code.setAttribute("aria-describedby", count.id);
  const edMsg = status();
  const save = button("Save and check", "btn btn-primary btn-sm sc-save");
  const discard = button("Discard changes", "btn btn-text btn-sm sc-discard");
  const showCount = () => {
    const n = sourceBytes(code.value);
    count.textContent = `${sizeWords(n)} of 64 KiB${handle.dirty() ? " · not saved" : ""}`;
    discard.hidden = !handle.dirty();
  };
  code.addEventListener("input", showCount);
  handle.dirty = () => !!current && write && on && code.value !== (current.saved ?? "");
  const edActs = el("div", "acts");
  if (write && on) edActs.append(save, discard);
  edBox.append(codeL, code, count, edActs, edMsg);

  function showEditor(cur, text) {
    current = cur;
    code.value = text;
    codeL.textContent = cur.saved === null ? `New script: ${cur.name} (not saved yet)` : write && on ? `Script: ${cur.name}` : `Script: ${cur.name} (read only)`;
    edBox.hidden = false;
    say(edMsg, "");
    showCount();
    drawList();
    code.focus?.();
  }
  function closeEditor() { current = null; code.value = ""; edBox.hidden = true; }

  let opening = 0; // the latest Open: an older one's answer is dropped
  async function openScript(script) {
    if (current && current.name === script && current.saved !== null) { code.focus?.(); return; }
    if (handle.dirty()) { say(msg, `${current.name} has changes you haven't saved. Save them, or Discard them, first.`); msg.focus?.(); return; }
    say(msg, "Reading the script…", "info");
    const n = ++opening, before = current, text = code.value;
    const r = await ask("get_arena_script", { name, script });
    if (!r || n !== opening) return;
    // something changed while it loaded (a new script started, text typed, another opened): keep that
    if (current !== before || code.value !== text) { say(msg, ""); return; }
    if (!r.ok) {
      say(msg, words(r));
      if (r.data && r.data.error && r.data.error.zone_code === "no_such_script") { scripts = scripts.filter((s) => s.script !== script); drawList(); }
      return;
    }
    const a = r.data && r.data.ok ? r.data.ok : {};
    if (a.script && typeof a.script.script === "string") put(a.script);
    say(msg, "");
    showEditor({ name: script, saved: typeof a.source === "string" ? a.source : "" }, typeof a.source === "string" ? a.source : "");
  }

  save.addEventListener("click", async () => {
    if (!current) return;
    const p = scriptProblem(code.value);
    if (p) { say(edMsg, p); edMsg.focus?.(); return; }
    const sending = code.value;
    const target = current;
    save.disabled = true;
    say(edMsg, "Asking the zone to check and keep it…", "info");
    const r = await ask("set_arena_script", { name, script: target.name, source: sending });
    save.disabled = false;
    if (!r) return;
    const still = current === target; // the editor may hold another script by now
    if (!r.ok) { if (still) { say(edMsg, words(r)); edMsg.focus?.(); } else say(msg, `${target.name}: ${words(r)}`); return; }
    const entry = r.data && r.data.ok && r.data.ok.script;
    if (entry && typeof entry.script === "string") put(entry);
    if (!still) { drawList(); drawNew(); say(msg, `${target.name} compiled, and the zone keeps it.`, "ok"); changed(); return; }
    current = { name: target.name, saved: sending };
    codeL.textContent = `Script: ${current.name}`;
    showCount();
    drawList();
    drawNew();
    say(edMsg, "It compiled, and the zone keeps it.", "ok");
    changed();
  });
  discard.addEventListener("click", () => {
    if (!current) return;
    if (current.saved === null) { closeEditor(); drawList(); say(msg, "The new script is discarded.", "info"); return; }
    code.value = current.saved;
    showCount();
    say(edMsg, "");
  });

  /* ---------------------------------------------------------- the log */
  const logBox = el("div", "sc-log");
  box.append(logBox);
  const logList = el("div", "sc-log-lines");
  const refresh = button("Read the log again", "btn btn-text btn-sm sc-log-again");
  logBox.append(el("h4", "sc-sub", "Script log"), el("p", "hint", "The last lines the scripts printed, and what the zone said about them: a script that didn't load, an error, one it stopped."), logList, refresh);
  async function readLog() {
    refresh.disabled = true;
    const r = await ask("arena_script_log", { name });
    refresh.disabled = false;
    if (!r) return;
    logList.replaceChildren();
    if (!r.ok) { logList.append(el("p", "formmsg", words(r))); return; }
    const lines = r.data && r.data.ok && Array.isArray(r.data.ok.lines) ? r.data.ok.lines : [];
    const shown = lines.map(scriptLogWords).filter(Boolean);
    if (!shown.length) { logList.append(el("p", "hint", "Nothing yet.")); return; }
    const ol = el("ol", "sc-events");
    for (const w of shown.reverse()) ol.append(el("li", "sc-event", w)); // newest first
    logList.append(ol);
  }
  refresh.addEventListener("click", readLog);

  /* ---------------------------------------------------------- saved data */
  const dataBox = el("div", "sc-data");
  box.append(dataBox);
  const dataMsg = status();
  function drawData() {
    dataBox.replaceChildren(el("h4", "sc-sub", "Saved data"));
    const of = storeMax !== null ? ` of ${sizeWords(storeMax)}` : "";
    dataBox.append(el("p", "hint sc-store", `The scripts keep ${sizeWords(storeBytes)}${of} of saved data together: players' progress and anything else they store. It stays when a script is changed or removed.`));
    if (write) {
      const wipe = button("Wipe the saved data", "btn btn-text btn-sm sc-wipe");
      dataBox.append(wipe);
      wipe.addEventListener("click", () => confirmWipe(wipe));
    }
    dataBox.append(dataMsg);
  }
  function confirmWipe(wipe) {
    wipe.hidden = true;
    const c = el("div", "sc-confirm sc-wipe-confirm");
    const typed = el("input", "input sc-wipe-name");
    typed.type = "text";
    typed.id = id("sc-wipe");
    typed.setAttribute("autocomplete", "off");
    typed.setAttribute("spellcheck", "false");
    const l = el("label", "", `Type ${name} to wipe its scripts' saved data. It can't be brought back.`);
    l.setAttribute("for", typed.id);
    const yes = button("Wipe it", "btn btn-primary btn-sm sc-wipe-yes");
    const no = button("Cancel", "btn btn-text btn-sm");
    const f = el("form", "sc-wipe-form");
    f.setAttribute("novalidate", "");
    f.append(typed, yes, no);
    f.addEventListener("submit", (e) => { e.preventDefault(); yes.click(); }); // Enter in the name
    c.append(l, f);
    dataBox.append(c);
    typed.focus?.();
    no.addEventListener("click", () => { c.remove(); wipe.hidden = false; wipe.focus?.(); });
    yes.addEventListener("click", async () => {
      if (String(typed.value).trim().toLowerCase() !== name.toLowerCase()) { say(dataMsg, `Type the arena's name, ${name}, to wipe.`); return; }
      yes.disabled = true;
      say(dataMsg, "Asking the zone…", "info");
      const r = await ask("wipe_arena_script_data", { name, confirm: name });
      if (!r) return;
      if (!r.ok) {
        yes.disabled = false;
        const bad = r.data && r.data.error && r.data.error.zone_code === "bad_request";
        say(dataMsg, bad ? "The zone didn't take the arena's name as the confirmation. Try again." : words(r));
        return;
      }
      storeBytes = 0;
      drawData(); // the editor and its unsaved text are left as they are
      say(dataMsg, "The saved data is wiped.", "ok");
      dataMsg.focus?.();
      changed();
    });
  }

  drawList();
  drawNew();
  drawData();
  await readLog();
  if (scripts.length && !current) await openScript(scripts[0].script);
  return handle;
}
