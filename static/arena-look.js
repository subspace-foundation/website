/* An arena's look: its level files (.lvz) and its one looks-only pack of art and sounds.
   zone-owner.js (Change on My zones) and the arena page (my-arenas.js, Look) show them, with the
   same kit. Text from a zone (file and pack names) is only ever set as textContent.
   Level files: pick one or drop it on the part. Players get a new or removed level file when the
   arena restarts, so a zone that lets this player restart offers one (restartOffer, which the
   settings editor shares). */

import { SITE_MAX } from "./uploads.js";
import { bytesWords, zoneFileName, PACK_MAX } from "./zone-owner.js";

/** A "Restart arena now…" offer, hidden until `show()`: it asks first, as the Controls part does,
    since a restart sends everyone in the arena back in. `o`: { el, button, status, say, name,
    note, restart(): Promise<{ ok, words }> | null }. Returns { box, show() }. */
export function restartOffer(o) {
  const { el, button, status, say, name } = o;
  const box = el("div", "os-restart");
  box.hidden = true;
  const btn = button("Restart arena now…", "btn btn-secondary btn-sm");
  const msg = status();
  const confirm = el("div", "os-confirm");
  box.append(el("span", "hint", o.note), btn, confirm, msg);
  btn.addEventListener("click", () => {
    if (confirm.children.length) return;
    const yes = button(`Restart ${name}`, "btn btn-primary btn-sm");
    const no = button("Cancel", "btn btn-text btn-sm");
    const acts = el("div", "acts");
    acts.append(yes, no);
    confirm.replaceChildren(el("p", "", `Restart ${name} now? Everyone in it re-enters and the scores start over.`), acts);
    yes.focus?.();
    no.addEventListener("click", () => { confirm.replaceChildren(); btn.focus?.(); });
    yes.addEventListener("click", async () => {
      yes.disabled = true;
      say(msg, "Asking the zone to restart the arena…", "info");
      const r = await o.restart();
      confirm.replaceChildren();
      if (!r) return;
      if (!r.ok) { say(msg, r.words); msg.focus?.(); return; }
      say(msg, `${name} restarted. Players in it re-entered and the scores started over.`, "ok");
      btn.disabled = true;
    });
  });
  return { box, show() { box.hidden = false; btn.disabled = false; say(msg, "", "info"); } };
}

/** The first file in a drop (a DataTransfer's files), or null. */
const dropped = (e) => (e && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) || null;

/** Appends the Level files part for arena `kit.name` to `box`. `kit`: { el, say, name, st, limits, part, picker, button, status, sendFile, askZone, fileArgs,
    fetchImpl, left, restart }, as showOwnerEditors makes it (`restart`: a function that restarts the
    arena, given when the zone lets this player); `st.content` is the arena's arena_content, which
    a change here brings up to date. */
export function showFilesPart(box, kit) {
  const { el, say, name, st, limits, part, picker, button, status, sendFile, askZone, fileArgs } = kit;
  const sec = part("Level files");
  const max = Math.min(limits.file, SITE_MAX.file);
  const count = el("p", "hint");
  const ul = el("ul", "ow-list");
  const msg = status();
  const showFiles = () => {
    const files = Array.isArray(st.content.files) ? st.content.files : [];
    count.textContent = `${files.length} of the ${limits.filesMax} level files the zone allows, each up to ${bytesWords(max)}.`;
    ul.replaceChildren();
    if (!files.length) ul.append(el("li", "hint", "No level files of yours yet."));
    for (const f of files) {
      const li = el("li", "");
      li.append(el("span", "", `${f.name}, ${bytesWords(f.size)} `));
      const rm = button("Remove");
      rm.setAttribute("aria-label", `Remove ${f.name}`);
      rm.addEventListener("click", async () => {
        rm.disabled = true;
        const done = await askZone("remove_arena_file", { name, file: f.name }, msg);
        rm.disabled = false;
        if (!done) return;
        st.content = { ...st.content, files: Array.isArray(done.files) ? done.files : [] };
        showFiles();
        say(msg, `Removed ${f.name}.`, "ok");
        if (again) again.show();
      });
      li.append(rm);
      ul.append(li);
    }
    if (kit.onFilesChanged) kit.onFilesChanged(); // the armory part says whether armory.lvz is there
  };
  showFiles();
  const pick = picker("Add a level file (.lvz)", ".lvz", `Up to ${bytesWords(max)}. A file of the same name as one of yours replaces it. Or drop one on this part.`);
  const add = button("Add this file", "btn btn-primary btn-sm");
  const acts = el("div", "acts");
  acts.append(add);
  const again = kit.restart ? restartOffer({ el, button, status, say, name, note: "Players get level files when the arena restarts.", restart: kit.restart }) : null;
  let busy = false;
  /** Adds `f` (a File) as one of the arena's level files. */
  async function addFile(f) {
    if (busy) { say(msg, "Wait for the file being added first.", "info"); return; }
    if (f && !/\.lvz$/i.test(f.name)) { say(msg, `${f.name} isn't a level file: they end in .lvz.`); return; }
    const file = f ? zoneFileName(f.name, ".lvz") : "";
    const have = Array.isArray(st.content.files) ? st.content.files : [];
    if (f && have.length >= limits.filesMax && !have.some((x) => x.name === file)) {
      say(msg, "The arena has as many level files as the zone allows. Remove one first.");
      return;
    }
    busy = add.disabled = true;
    let done = null;
    try { done = await sendFile(f, "file", max, "add_arena_file", fileArgs(file), msg); }
    catch { say(msg, `${f.name} couldn't be read or sent. Try again.`); }
    finally { busy = add.disabled = false; }
    if (!done) return;
    st.content = { ...st.content, files: Array.isArray(done.files) ? done.files : [] };
    showFiles();
    say(msg, `Added ${file}.${again ? "" : " Players get it when the arena restarts."}`, "ok");
    if (again) again.show();
  }
  add.addEventListener("click", () => addFile(pick.input.files && pick.input.files[0]));
  // only a drag of files lights the part; moving onto a child of it isn't leaving
  const files = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files"));
  sec.addEventListener("dragover", (e) => { if (!files(e)) return; e.preventDefault(); sec.classList.add("os-over"); });
  sec.addEventListener("dragleave", (e) => { if (!(e.relatedTarget && sec.contains && sec.contains(e.relatedTarget))) sec.classList.remove("os-over"); });
  sec.addEventListener("drop", (e) => { e.preventDefault(); sec.classList.remove("os-over"); const f = dropped(e); if (f) addFile(f); });
  kit.showFiles = showFiles; // the armory part (arena-armory.js) adds and removes a level file too
  sec.append(count, ul, pick.wrap, acts, msg);
  if (again) sec.append(again.box);
  box.append(sec);
}

/** Appends the Graphics part (the arena's looks-only pack) for arena `kit.name` to `box`. `kit`: { el, say, name, st, limits, part, picker, button, status, sendFile, askZone, fileArgs,
    fetchImpl, left }, as showOwnerEditors makes it; `st.content` is the arena's arena_content, which
    a change here brings up to date. */
export function showPackPart(box, kit) {
  const { el, say, name, st, part, picker, button, status, sendFile, askZone } = kit;
  const sec = part("Graphics");
  sec.append(el("p", "hint", "One pack of art and sounds for your arena: ship looks, images and sounds, and no scripts. Players can turn it off."));
  const now = el("p", "ow-now");
  const msg = status();
  const rm = button("Remove the pack");
  const showPack = () => {
    const p = st.content.pack;
    now.textContent = p && p.id ? `Now: ${p.id} ${p.version}.` : "No pack of yours yet.";
    rm.hidden = !(p && p.id);
  };
  showPack();
  const max = Math.min(PACK_MAX, SITE_MAX.pack);
  const pick = picker("A pack (.zip)", ".zip", `Up to ${bytesWords(max)}. Its manifest says cosmetic = true. Make one in the pack creator.`);
  const go = button("Use this pack", "btn btn-primary btn-sm");
  const acts = el("div", "acts");
  acts.append(go, rm);
  go.addEventListener("click", async () => {
    const f = pick.input.files && pick.input.files[0];
    go.disabled = true;
    const done = await sendFile(f, "pack", max, "set_arena_pack", (u) => ({ url: u.url, sha256: u.sha256 }), msg);
    go.disabled = false;
    if (!done) return;
    st.content = { ...st.content, pack: done.pack || null };
    showPack();
    say(msg, done.pack ? `${name} now offers ${done.pack.id} ${done.pack.version}.` : "Done.", "ok");
  });
  rm.addEventListener("click", async () => {
    rm.disabled = true;
    const done = await askZone("set_arena_pack", { name, url: null }, msg);
    rm.disabled = false;
    if (!done) return;
    st.content = { ...st.content, pack: null };
    showPack();
    say(msg, "The pack is removed.", "ok");
  });
  sec.append(now, pick.wrap, acts, msg);
  box.append(sec);
}
