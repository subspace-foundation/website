/* An arena's Map part: what map it uses, a map file to put in, a map from the account's Armory
   (From your maps, website#325), and the maps published from the map editor. zone-owner.js (Change
   on My zones) and the arena page (my-arenas.js, Map and spawns) show it, with the same kit. Text
   from a zone or the Armory (file and map names) is only ever set as textContent.

   A site that takes no uploads (GET /api/me/uploads answers 404 not_found) says so where the file
   picker would be, before a file is picked; Armory maps still go in, by the address the site
   already serves them from. */

import { armory } from "./armory-api.js";
import { listUploads, takesUploads, SITE_MAX } from "./uploads.js";
import { bytesWords, zoneFileName } from "./zone-owner.js";
import { editorHref } from "./map/library.js";

/** What the Map part says where the file picker would be, on a site that takes no uploads. */
export const NO_UPLOADS = "This site isn't taking map files yet. Make or open the map in the map editor, use its Download, and ask the zone's operator to put it on the arena.";

/** The map editor's address for an Armory map (as My Armory's Open in the map editor). */
export const armoryEditorHref = (id) => `/create/map/?${new URLSearchParams({ armory: id })}`;

/** The account's Armory maps that a zone can fetch: each has its address, hash and size. `null`
    when the Armory could not be read. */
export async function armoryMaps(fetchImpl) {
  const r = await armory(fetchImpl).listAll();
  if (!r.ok) return null;
  const items = r.data && Array.isArray(r.data.items) ? r.data.items : [];
  return items.filter((i) => i && i.kind === "map" && typeof i.id === "string" && typeof i.name === "string"
    && typeof i.url === "string" && typeof i.sha256 === "string" && Number.isFinite(i.size));
}

/** Appends the Map part for arena `kit.name` to `box`. `kit`: { el, say, name, zid, st, limits, part, picker, button, status, sendFile, askZone, fileArgs,
    fetchImpl, left }, as showOwnerEditors makes it; `st.content` is the arena's arena_content, which
    a change here brings up to date. */
export async function showMapPart(box, kit) {
  const { el, say, name, zid, st, limits, part, picker, button, status, sendFile, askZone, fileArgs, fetchImpl, left, random } = kit;
  const sec = part("Map");
  const now = el("p", "ow-now");
  const showMap = () => {
    const m = st.content.map, p = st.content.pending_map;
    now.replaceChildren(m && m.name ? `Now: ${m.name}, ${bytesWords(m.size)}.` : "The arena uses its setup's map.");
    if (p && p.name) now.append(el("span", "ow-pending", ` ${p.name} is pending until the arena is empty: players in it keep the map they have.`));
  };
  showMap();
  const max = Math.min(limits.map, SITE_MAX.map);
  // The map editor, opened on this arena's map: Put on sends the changed map back here (website#324).
  const rmsg = status(); // what Random map did
  const edit = el("p", "ow-edit");
  const link = el("a", "link", `Edit ${name}'s map in the map editor`);
  link.href = editorHref(zid, name);
  edit.append(link);
  // Random map (website#477): a new map made for the arena's game modes, with their spots placed,
  // drawn on the builder's map as a draft. Only where there is a builder to draw it on.
  if (typeof random === "function") {
    const make = button("Random map for its modes", "btn btn-secondary btn-sm");
    make.setAttribute("aria-label", `Random map for ${name}'s game modes`);
    make.addEventListener("click", async () => {
      make.disabled = true;
      say(rmsg, "Making a map for the arena's game modes…", "info");
      let words = "";
      try { words = await random(); } catch (err) {
        words = `No map was made: ${err && err.message ? err.message : "something went wrong making it"}. Try again.`;
      } finally { make.disabled = false; }
      if (left()) return;
      say(rmsg, words || "", "info");
    });
    edit.append(" ", make);
  }
  // The file picker, or the note that the site takes no files: put in once the site has said which.
  const fileBox = el("div", "ow-file");
  const fromArmory = el("div", "ow-armory");
  const pick = picker("A map file (.lvl)", ".lvl", `Up to ${bytesWords(max)}. Or open the map editor above, which puts a map on ${name} itself.`);
  const go = button("Use this map", "btn btn-primary btn-sm");
  const msg = status();
  const acts = el("div", "acts");
  acts.append(go);
  const published = el("div", "ow-published");
  const mapDone = (done) => {
    if (!done) return;
    if (!done.map || typeof done.map.name !== "string") {
      say(msg, "The zone took the map but did not say which. Reopen Change to see the arena as it is.", "info");
      return;
    }
    st.content = { ...st.content, map: done.pending ? st.content.map : done.map, pending_map: done.pending ? done.map : null };
    showMap();
    say(msg, done.pending
      ? `${done.map.name} is pending until the arena is empty, then it goes in.`
      : `${name} now uses ${done.map.name}.`, "ok");
  };
  go.addEventListener("click", async () => {
    const f = pick.input.files && pick.input.files[0];
    go.disabled = true;
    const file = f ? zoneFileName(f.name, ".lvl") : "";
    mapDone(await sendFile(f, "map", max, "set_arena_map", fileArgs(file), msg));
    go.disabled = false;
  });
  sec.append(now, ...(zid ? [edit, rmsg] : []), fileBox, msg, fromArmory, published);
  box.append(sec);
  const [ups, mine] = await Promise.all([listUploads(fetchImpl), armoryMaps(fetchImpl)]);
  if (left()) return;
  if (takesUploads(ups)) fileBox.append(pick.wrap, acts);
  else fileBox.append(el("p", "hint ow-noupload", NO_UPLOADS));
  showArmory(fromArmory, mine, { ...kit, msg, mapDone });
  // Maps published from the map editor: uploaded already, waiting to be put in an arena.
  const maps = ups.ok && ups.data && Array.isArray(ups.data.uploads) ? ups.data.uploads.filter((u) => u && u.kind === "map") : [];
  if (maps.length) {
    published.append(el("p", "hint", "Maps you published from the map editor:"));
    const ul = el("ul", "ow-list");
    for (const u of maps.slice(0, 5)) {
      const li = el("li", "");
      const when = whenShort(u.created_at);
      li.append(el("span", "", `Published ${when}, ${bytesWords(u.size)} `));
      const use = button("Use it");
      use.setAttribute("aria-label", `Use the map published ${when}`);
      use.addEventListener("click", async () => {
        if (u.size > limits.map) { say(msg, `That map is ${bytesWords(u.size)}; the zone takes maps up to ${bytesWords(limits.map)}.`); return; }
        use.disabled = true;
        // Published from the map editor earlier: its bytes are no longer here to hash, so the
        // site's listed sha256 and size are used. The zone still checks what it fetches against
        // them, and checks the map itself.
        mapDone(await askZone("set_arena_map", { name, ...fileArgs("map.lvl")(u) }, msg));
        use.disabled = false;
      });
      li.append(use);
      ul.append(li);
    }
    published.append(ul);
  }
}

/** From your maps: a dropdown of the account's Armory maps, Use this map (set_arena_map with the
    item's url, sha256 and size, as Use it does for a published map) and the chosen map in the map
    editor. The map the arena uses now is marked, by its hash, as the Dare zone's Applied was. */
function showArmory(box, maps, { el, say, name, st, limits, button, askZone, fileArgs, msg, mapDone }) {
  if (maps === null) { box.append(el("p", "hint", "Your Armory maps could not be read. Reload the page to try again.")); return; }
  if (!maps.length) { box.append(el("p", "hint", "Maps you keep in your Armory show here, to put on the arena in one go.")); return; }
  const field = el("div", "field");
  const label = el("label", "", "From your maps");
  const select = el("select", "select");
  select.id = `ow-armory-${zoneFileName(name, "")}`;
  label.setAttribute("for", select.id);
  const wrap = el("span", "select-wrap");
  wrap.append(select);
  field.append(label, wrap);
  const inUse = (m) => !!(st.content.map && typeof st.content.map.sha256 === "string" && st.content.map.sha256.toLowerCase() === m.sha256.toLowerCase());
  const fill = () => {
    const chosen = select.value;
    select.replaceChildren(...maps.map((m) => {
      const o = el("option", "", `${m.name}, ${bytesWords(m.size)}${inUse(m) ? " (in use)" : ""}`);
      o.value = m.id;
      return o;
    }));
    select.value = maps.some((m) => m.id === chosen) ? chosen : maps[0].id;
  };
  fill();
  const use = button("Use this map");
  use.setAttribute("aria-label", "Use the map chosen from your maps");
  const open = el("a", "link", "Open it in the map editor");
  const chosen = () => maps.find((m) => m.id === select.value) || maps[0];
  const sync = () => { open.href = armoryEditorHref(chosen().id); };
  sync();
  select.addEventListener("change", sync);
  use.addEventListener("click", async () => {
    const m = chosen();
    if (m.size > limits.map) { say(msg, `${m.name} is ${bytesWords(m.size)}; the zone takes maps up to ${bytesWords(limits.map)}.`); return; }
    use.disabled = true;
    // Kept in the Armory, served from the site's file host: the zone fetches it by that address
    // and checks it against the listed hash and size.
    mapDone(await askZone("set_arena_map", { name, ...fileArgs(zoneFileName(m.name, ".lvl"))(m) }, msg));
    fill();
    use.disabled = false;
  });
  const acts = el("div", "acts");
  acts.append(use, open);
  box.append(field, acts);
}

function whenShort(unix) {
  if (!Number.isFinite(unix)) return "earlier";
  const d = new Date(unix * 1000);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
}

