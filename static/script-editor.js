/* The Scripts part of an arena's editors on My arenas (spec zone-link, "Arena scripts"), for the
   arena's owner; script.js holds its checks and wording. It shows when the zone's operator has
   turned it on (zone_info's `arenas` lists "scripts" in `owner_writes` and `owner_scripts` is
   "on"), and otherwise a note that the zone doesn't let owners do this. Its controls: a switch to
   run the scripts, the script itself with a Save that shows the compile result, the zone's script
   log, and a Wipe that clears the scripts' saved data after a confirm. Changes are set_arena_scripts
   and wipe_arena_data, relayed by the site; arena_scripts reads what the arena has. Text from a
   zone (log lines) is only ever set as textContent. */

import { ownerScripts, SCRIPTS_OFF_NOTE, scriptProblem, scriptRefusal, scriptLogWords } from "./script.js";

/** Fills `sec` (the Scripts part) for arena `name`. ctx: { el, id, button, status, say, ask(op,
    args) → the site's answer or null if the page moved on, policy, refused(r), onChanged(scripts) }. */
export async function showScripts(sec, name, ctx) {
  const { el, id, button, status, say, ask, policy, refused, onChanged } = ctx;
  if (!ownerScripts(policy)) { sec.append(el("p", "hint ow-off", SCRIPTS_OFF_NOTE)); return; }
  const loading = el("p", "hint", "Reading the arena's scripts…");
  sec.append(loading);
  const read = await ask("arena_scripts", { name });
  if (!read) return;
  if (!read.ok) { loading.textContent = scriptRefusal(read, refused); loading.className = "formmsg"; return; }
  let s = read.data && read.data.ok ? read.data.ok : {};
  loading.remove();

  const box = el("div", "ac-part");
  box.append(el("p", "hint", "These scripts run in this arena for the players in it. Only you and the zone's staff can change them, and the zone checks each save."));
  const msg = status();

  // --- run the scripts (switch on and off)
  const run = el("input");
  run.type = "checkbox";
  run.id = id("sc-run");
  const runL = el("label", "");
  runL.setAttribute("for", run.id);
  runL.append(run, " Run the scripts");

  // --- the script
  const code = el("textarea", "input ac-text");
  code.id = id("sc-code");
  code.setAttribute("rows", "12");
  code.setAttribute("spellcheck", "false");
  const codeL = el("label", "", "Script");
  codeL.setAttribute("for", code.id);
  const count = el("p", "hint ac-chars");
  count.id = id("sc-hint");
  code.setAttribute("aria-describedby", count.id);
  const bytes = () => new TextEncoder().encode(code.value).length;
  const showCount = () => { count.textContent = `${bytes()} bytes`; };
  code.addEventListener("input", showCount);

  const save = button("Save the scripts", "btn btn-primary btn-sm");
  const wipe = button("Wipe the saved data", "btn btn-text btn-sm");
  const confirmBox = el("div", "ac-confirm");
  const wipeRow = el("div", "acts");
  const logBox = el("div", "sc-log");

  /** Draws the part from `s`, as the zone has it. */
  const draw = () => {
    run.checked = s.on === true;
    code.value = typeof s.script === "string" ? s.script : "";
    showCount();
    logBox.replaceChildren(el("h6", "ac-sub", "Script log"));
    const log = Array.isArray(s.log) ? s.log : [];
    if (!log.length) logBox.append(el("p", "hint", "Nothing has happened yet."));
    else {
      const ol = el("ol", "sc-events");
      for (const e of [...log].reverse()) {
        const words = scriptLogWords(e);
        if (words) ol.append(el("li", "sc-event", words));
      }
      logBox.append(ol);
    }
    wipeRow.replaceChildren();
    wipeRow.append(s.has_data === true ? wipe : el("p", "hint", "The scripts have no saved data."));
    confirmBox.replaceChildren();
  };

  const changed = (next) => {
    if (next && typeof next === "object") s = { ...s, ...next };
    if (onChanged) onChanged(next);
  };

  /** Saves `on` and `script`, and says the outcome; the zone compiles the script. */
  async function send(on, script, b, done) {
    b.disabled = true;
    say(msg, "Asking the zone…", "info");
    const r = await ask("set_arena_scripts", { name, on, script });
    b.disabled = false;
    if (!r) return false;
    if (!r.ok) { say(msg, scriptRefusal(r, refused)); msg.focus?.(); return false; }
    changed(r.data && r.data.ok);
    draw();
    say(msg, done, "ok");
    return true;
  }

  run.addEventListener("change", async () => {
    const was = s.on === true;
    if (run.checked && !code.value.trim()) { say(msg, "Write the script first, or leave the scripts off."); run.checked = was; return; }
    const p = scriptProblem(code.value);
    if (p) { say(msg, p); run.checked = was; return; }
    const ok = await send(run.checked, code.value, run, run.checked ? "The scripts are on." : "The scripts are off.");
    if (!ok) run.checked = was;
  });

  save.addEventListener("click", async () => {
    if (run.checked && !code.value.trim()) { say(msg, "Write the script, or turn the scripts off."); return; }
    const p = scriptProblem(code.value);
    if (p) { say(msg, p); return; }
    await send(run.checked, code.value, save, "Compiled and saved.");
  });

  wipe.addEventListener("click", () => {
    if (confirmBox.children.length) return;
    const yes = button(`Wipe ${name}'s data`, "btn btn-primary btn-sm");
    const no = button("Cancel", "btn btn-text btn-sm");
    const acts = el("div", "acts");
    acts.append(yes, no);
    confirmBox.replaceChildren(el("p", "", `Wipe the saved data of ${name}'s scripts? The players' progress and anything the scripts kept are gone, and can't be brought back.`), acts);
    yes.focus?.();
    no.addEventListener("click", () => { confirmBox.replaceChildren(); wipe.focus?.(); });
    yes.addEventListener("click", async () => {
      yes.disabled = true;
      say(msg, "Asking the zone…", "info");
      const r = await ask("wipe_arena_data", { name });
      if (!r) return;
      confirmBox.replaceChildren();
      if (!r.ok) { say(msg, scriptRefusal(r, refused)); msg.focus?.(); return; }
      changed(r.data && r.data.ok);
      draw();
      say(msg, "The saved data is wiped.", "ok");
    });
  });

  const field = el("div", "field");
  field.append(codeL, code, count);
  const acts = el("div", "acts");
  acts.append(save);
  box.append(runL, field, acts, msg, logBox, wipeRow, confirmBox);
  sec.append(box);
  draw();
}
