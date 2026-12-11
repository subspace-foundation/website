/* An arena's look: its level files (.lvz) and its one looks-only pack of art and sounds.
   zone-owner.js (Change on My zones) and the arena page (my-arenas.js, Look) show them, with the
   same kit. Text from a zone (file and pack names) is only ever set as textContent. */

import { SITE_MAX } from "./uploads.js";
import { bytesWords, zoneFileName, PACK_MAX } from "./zone-owner.js";

/** Appends the Level files part for arena `kit.name` to `box`. `kit`: { el, say, name, st, limits, part, picker, button, status, sendFile, askZone, fileArgs,
    fetchImpl, left }, as showOwnerEditors makes it; `st.content` is the arena's arena_content, which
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
      });
      li.append(rm);
      ul.append(li);
    }
  };
  showFiles();
  const pick = picker("Add a level file (.lvz)", ".lvz", `Up to ${bytesWords(max)}. A file of the same name as one of yours replaces it.`);
  const add = button("Add this file", "btn btn-primary btn-sm");
  const acts = el("div", "acts");
  acts.append(add);
  add.addEventListener("click", async () => {
    const f = pick.input.files && pick.input.files[0];
    const file = f ? zoneFileName(f.name, ".lvz") : "";
    const have = Array.isArray(st.content.files) ? st.content.files : [];
    if (f && have.length >= limits.filesMax && !have.some((x) => x.name === file)) {
      say(msg, "The arena has as many level files as the zone allows. Remove one first.");
      return;
    }
    add.disabled = true;
    const done = await sendFile(f, "file", max, "add_arena_file", fileArgs(file), msg);
    add.disabled = false;
    if (!done) return;
    st.content = { ...st.content, files: Array.isArray(done.files) ? done.files : [] };
    showFiles();
    say(msg, `Added ${file}.`, "ok");
  });
  sec.append(count, ul, pick.wrap, acts, msg);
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
