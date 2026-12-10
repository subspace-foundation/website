/* My zones → Owned arenas → Change an arena: the owner's editors for an arena of their own (spec
   zone-link 0.4.0, "Owner writes"). Its settings (only those the zone's operator lists), its map,
   its level files (LVZ) and a looks-only pack of art and sounds.

   zone-arenas.js opens it for an active arena the player owns. Every change is an op the site
   relays (site-service docs/api.md, "Owner writes"): arena_content reads what the arena has, and
   set_arena_settings, set_arena_map, add_arena_file, remove_arena_file and set_arena_pack change
   it. A file is first uploaded to the site (uploads.js), then the zone is asked to fetch it by its
   address and hash. The zone decides each one and checks each file again.
   A co-moderator (zone-link 0.10.0) gets the settings editor only: they upload nothing.
   Text from a zone (setting names and values, file names) is only ever set as textContent. */

import { upload, listUploads, uploadWords, SITE_MAX } from "./uploads.js";
import { showOwnerFeatures } from "./zone-owner-features.js";

/* ------------------------------------------------------------ pure parts */

/** The zone's largest owner pack, in bytes (spec "set_arena_pack"). */
export const PACK_MAX = 4 * 1024 * 1024;
/** The zone link's own defaults for the owner policy, for a zone that sends none. */
const DEFAULTS = { map_max_bytes: 2097152, files_max: 10, file_max_bytes: 5242880 };
const KINDS = ["settings", "map", "files", "pack"];
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** The kinds of owner write the zone allows (zone_info's `arenas.owner_writes`), as a Set. */
export function ownerKinds(policy) {
  const list = policy && Array.isArray(policy.owner_writes) ? policy.owner_writes : [];
  return new Set(list.filter((k) => KINDS.includes(k)));
}

/** The kinds of owner write a co-moderator may use (spec zone-link "Co-moderators"): of those the
    zone allows, only settings, since a co-moderator uploads nothing. */
export function comodKinds(policy) {
  return new Set([...ownerKinds(policy)].filter((k) => k === "settings"));
}

/** The note for a co-moderator whose zone allows no settings changes from the site. */
export const COMOD_OFF_NOTE = "This zone's operator has not turned on settings changes from the site, so this arena's settings are changed in the zone itself.";

/** The zone's owner limits, with the spec's defaults for any it left out. */
export function ownerLimits(policy) {
  const p = policy || {};
  const n = (v, d) => (Number.isInteger(v) && v >= 0 ? v : d);
  return {
    map: n(p.map_max_bytes, DEFAULTS.map_max_bytes),
    filesMax: n(p.files_max, DEFAULTS.files_max),
    file: n(p.file_max_bytes, DEFAULTS.file_max_bytes),
  };
}

/** A setting's type in words: "A whole number from 0 to 5000." */
export function typeWords(type) {
  if (type && type.type === "int") return `A whole number from ${type.min} to ${type.max}.`;
  if (type && type.type === "text") return `Text, up to ${type.max} characters.`;
  return "";
}

/** What is wrong with a value typed for a setting of `type`, or "" when the zone would take it.
    An empty box is fine: it takes the arena's own value away, so the default applies. */
export function valueProblem(type, raw) {
  const s = String(raw ?? "");
  if (s === "") return "";
  if (type && type.type === "int") {
    if (!/^-?(0|[1-9][0-9]*)$/.test(s) || s === "-0") return "Only a whole number, like 250 or -3: no spaces, + or leading zeros.";
    const v = Number(s);
    if (v < type.min || v > type.max) return `From ${type.min} to ${type.max}.`;
    return "";
  }
  if (type && type.type === "text") {
    if ([...s].length > type.max) return `At most ${type.max} characters; this is ${[...s].length}.`;
    if (CONTROL.test(s)) return "Use one line, with no special characters.";
    return "";
  }
  return "The zone did not say what this setting takes.";
}

/** The changes a settings form asks for: those whose box differs from what the arena has, each
    {section, key, value} with value null for an emptied box. */
export function settingChanges(settings, typed) {
  const out = [];
  for (const s of settings) {
    const id = `${s.section}:${s.key}`;
    if (!(id in typed)) continue;
    const now = s.value ?? "";
    const v = typed[id];
    if (v === now) continue;
    out.push({ section: s.section, key: s.key, value: v === "" ? null : v });
  }
  return out;
}

/** The name the zone will keep a file under (spec "Files"): the chosen file's name in lower case,
    with anything other than a-z, 0-9, _ and - made into -, cut to 32 characters, and `ext`. */
export function zoneFileName(raw, ext) {
  let base = String(raw ?? "").toLowerCase().replace(/\.[^.]*$/, "");
  base = base.replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
  return `${base || (ext === ".lvl" ? "map" : "file")}${ext}`;
}

/** "1.4 MB", "820 KB", "512 bytes". */
export function bytesWords(n) {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${n} byte${n === 1 ? "" : "s"}`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** The sentence for a refused owner write: each of the zone's refusals in plain words, the rest
    as `zoneMessage` says them. */
export function ownerRefusal(r, zoneMessage) {
  const err = r && r.data && r.data.error ? r.data.error : {};
  const zcode = r && r.error && r.error.code === "zone_error" ? err.zone_code : "";
  const d = err.detail || {};
  switch (zcode) {
    case "forbidden": return "The zone doesn't let you change this. Only the arena's owner can, and only what the zone's operator allows.";
    case "wrong_state": return "The arena is not open now, so it can't be changed. The list above shows its state.";
    case "limit_reached":
      if (d.limit === "per_minute") return "That is a lot of changes in a minute. Wait a moment and try again.";
      if (d.limit === "files") return "The arena has as many level files as the zone allows. Remove one first.";
      return "The zone has reached one of its limits for this.";
    case "too_large": return "That file is larger than the zone takes.";
    case "invalid_file": return "The zone checked the file and it is not a working one of its kind.";
    case "invalid_pack": {
      const m = d.check && typeof d.check.message === "string" ? ` It said: ${d.check.message}` : "";
      return `The zone checked the pack and it is not a working pack.${m}`;
    }
    case "has_scripts": return "Packs for your arena can't contain scripts: only art and sounds.";
    case "not_cosmetic": return "The pack has to say it only changes looks: cosmetic = true in its manifest.";
    case "pack_conflict": return "The zone already has a different pack with that name and version. Change the pack's id or version.";
    case "name_taken": return "The arena already has a level file of that name from its setup. Rename your file.";
    case "no_such_file": return "The arena has no such file. The list has been brought up to date.";
    case "bad_value": {
      const where = d.section && d.key ? ` for ${d.section}:${d.key}` : "";
      return `The zone did not take the value${where}. Check it against what it takes.`;
    }
    case "source_denied": return "The zone does not fetch files from this site. Its operator has to add it to the zone's sources.";
    case "fetch_failed": return "The zone could not fetch the file from the site. Try again in a moment.";
    case "hash_mismatch": return "The file the zone fetched was not the one uploaded. Upload it again.";
    case "bad_request": return "The zone did not accept that. Check the file name and values.";
    case "scope_denied": return "This zone does not take arena changes through the site.";
    case "not_found": return "The zone has no such arena.";
    default: return zoneMessage(r);
  }
}

/** The SHA-256 of `bytes` as lower-case hex, computed here in the browser. */
export async function sha256Hex(bytes) {
  const d = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Whether the site's answer to an upload names the very bytes sent: its sha256 and size must be
    those computed here. Otherwise the zone's hash check would only compare the site with itself. */
export const sameUpload = (u, sha256, size) =>
  !!u && typeof u.url === "string" && typeof u.sha256 === "string" && u.sha256.toLowerCase() === sha256 && u.size === size;

/** The note for an arena whose zone allows no owner writes. */
export const OFF_NOTE = "This zone's operator has not turned on changes from the site, so your arena's settings, map and files are changed in the zone itself.";

/* ------------------------------------------------------------ the editors */

/** Fills `box` with the editors for arena `name`. `ctx`: { el, say, ask, zoneMessage, left,
    policy, fetchImpl, zid, onChanged, comod, features }; with `comod`, those a co-moderator may
    use; with `features` (the zone has the owner feature ops), the Features part too. */
export async function showOwnerEditors(name, box, ctx) {
  const { el, say, ask, zoneMessage, left, policy, fetchImpl, zid } = ctx;
  const kinds = ctx.comod ? comodKinds(policy) : ownerKinds(policy);
  const limits = ownerLimits(policy);
  const refused = (r) => ownerRefusal(r, zoneMessage);
  let uid = 0;
  const id = (p) => `${p}-${++uid}`;
  const status = () => {
    const p = el("p", "formmsg");
    p.setAttribute("role", "status");
    p.setAttribute("tabindex", "-1");
    return p;
  };
  const button = (words, cls = "btn btn-secondary btn-sm") => {
    const b = el("button", cls, words);
    b.type = "button";
    return b;
  };
  const part = (title) => {
    const s = el("div", "ow-part");
    s.dataset.part = String(title).toLowerCase();
    const h = el("h4", "h3", title);
    h.id = id("ow-h");
    s.setAttribute("role", "group");
    s.setAttribute("aria-labelledby", h.id);
    s.append(h);
    return s;
  };
  const picker = (label, accept, hintText) => {
    const wrap = el("div", "field");
    const i = el("input", "input");
    i.type = "file";
    i.setAttribute("accept", accept);
    i.id = id("ow-f");
    const l = el("label", "", label);
    l.setAttribute("for", i.id);
    const hint = el("p", "hint", hintText);
    hint.id = id("ow-hint");
    i.setAttribute("aria-describedby", hint.id);
    wrap.append(l, i, hint);
    return { wrap, input: i };
  };

  box.replaceChildren();
  const head = el("h3", "h3", `Edit ${name}`);
  head.id = id("ow-head");
  head.setAttribute("tabindex", "-1");
  box.append(head);
  if (!kinds.size && !ctx.features) {
    box.append(el("p", "hint ow-off", ctx.comod ? COMOD_OFF_NOTE : OFF_NOTE));
    return;
  }
  const loading = el("p", "hint", "Reading the arena…");
  box.append(loading);
  const read = await ask(zid, "arena_content", { name });
  if (!read || left()) return;
  if (!read.ok) { loading.textContent = refused(read); loading.className = "formmsg"; return; }
  let content = read.data && read.data.ok ? read.data.ok : {};
  loading.remove();

  /** Uploads `file` (of `kind`, at most `max` bytes) and asks the zone with `op`; null when it
      stopped, with the reason said in `msg`. */
  async function sendFile(file, kind, max, op, args, msg) {
    if (!file) { say(msg, "Choose a file first."); return null; }
    if (file.size > max) { say(msg, `That file is ${bytesWords(file.size)}; the most this takes is ${bytesWords(max)}.`); return null; }
    if (file.size === 0) { say(msg, "That file is empty."); return null; }
    say(msg, "Uploading…", "info");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha256 = await sha256Hex(bytes);
    const up = await upload(fetchImpl, kind, bytes);
    if (left()) return null;
    if (!up.ok) { say(msg, uploadWords(up)); return null; }
    // The zone is given the hash and size of the bytes sent from here, never the site's own word.
    if (!sameUpload(up.data, sha256, bytes.length)) {
      say(msg, "The site kept a different file from the one sent, so the zone was not asked. Try again.");
      return null;
    }
    return askZone(op, { name, ...args({ url: up.data.url, sha256, size: bytes.length }) }, msg);
  }

  async function askZone(op, args, msg) {
    say(msg, "Asking the zone… It fetches and checks the file, which can take a little while.", "info");
    const r = await ask(zid, op, args);
    if (!r || left()) return null;
    if (!r.ok) { say(msg, refused(r)); msg.focus?.(); return null; }
    if (ctx.onChanged) ctx.onChanged();
    return r.data && r.data.ok ? r.data.ok : {};
  }

  /** The args naming an upload: `u` is {url, sha256, size}, the hash and size computed here (or,
      for a map published earlier, the site's listing, below). */
  const fileArgs = (file) => (u) => ({ file, url: u.url, sha256: u.sha256, size: u.size });

  // --- settings
  if (kinds.has("settings")) {
    const sec = part("Settings");
    const list = Array.isArray(content.settings) ? content.settings.filter((s) => s && typeof s.section === "string" && typeof s.key === "string") : [];
    if (!list.length) {
      sec.append(el("p", "hint", "The zone lists no settings that owners may change."));
    } else {
      sec.append(el("p", "hint", "Leave a box empty to use the arena's default."));
      const form = el("form", "ow-settings");
      form.setAttribute("novalidate", "");
      const boxes = [];
      for (const s of list) {
        const wrap = el("div", "field");
        const i = el("input", "input");
        i.type = "text";
        i.setAttribute("autocomplete", "off");
        i.id = id("ow-s");
        i.value = s.value ?? "";
        // No maxlength: it counts UTF-16 units, while the zone (and valueProblem) count characters.
        const l = el("label", "", `${s.section}:${s.key}`);
        l.setAttribute("for", i.id);
        const hint = el("p", "hint", typeWords(s.type));
        hint.id = id("ow-hint");
        i.setAttribute("aria-describedby", hint.id);
        const check = () => {
          const p = valueProblem(s.type, i.value);
          hint.textContent = p || typeWords(s.type);
          hint.dataset.kind = p ? "err" : "";
          i.setAttribute("aria-invalid", p ? "true" : "false");
          return p;
        };
        i.addEventListener("input", check);
        wrap.append(l, i, hint);
        form.append(wrap);
        boxes.push({ s, i, check });
      }
      const save = button("Save settings", "btn btn-primary");
      save.type = "submit";
      const msg = status();
      const acts = el("div", "acts");
      acts.append(save);
      form.append(acts, msg);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const bad = boxes.find((b) => b.check());
        if (bad) { say(msg, `${bad.s.section}:${bad.s.key}: ${valueProblem(bad.s.type, bad.i.value)}`); return; }
        const typed = Object.fromEntries(boxes.map((b) => [`${b.s.section}:${b.s.key}`, b.i.value]));
        const changes = settingChanges(list, typed);
        if (!changes.length) { say(msg, "Nothing has changed.", "info"); return; }
        save.disabled = true;
        const done = await askZone("set_arena_settings", { name, changes }, msg);
        save.disabled = false;
        if (!done) return;
        for (const c of changes) {
          const s = list.find((x) => x.section === c.section && x.key === c.key);
          if (s) s.value = c.value;
        }
        say(msg, changes.length === 1 ? "Saved 1 setting." : `Saved ${changes.length} settings.`, "ok");
      });
      sec.append(form);
    }
    box.append(sec);
  }

  // --- map
  if (kinds.has("map")) {
    const sec = part("Map");
    const now = el("p", "ow-now");
    const showMap = () => {
      const m = content.map, p = content.pending_map;
      now.replaceChildren(m && m.name ? `Now: ${m.name}, ${bytesWords(m.size)}.` : "The arena uses its setup's map.");
      if (p && p.name) now.append(el("span", "ow-pending", ` ${p.name} is pending until the arena is empty: players in it keep the map they have.`));
    };
    showMap();
    const max = Math.min(limits.map, SITE_MAX.map);
    const pick = picker("A map file (.lvl)", ".lvl", `Up to ${bytesWords(max)}. Make one in the map editor, and Publish to my arena puts it in the list below.`);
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
      content = { ...content, map: done.pending ? content.map : done.map, pending_map: done.pending ? done.map : null };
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
    sec.append(now, pick.wrap, acts, msg, published);
    box.append(sec);
    // Maps published from the map editor: uploaded already, waiting to be put in an arena.
    const ups = await listUploads(fetchImpl);
    if (left()) return;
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

  // --- level files
  if (kinds.has("files")) {
    const sec = part("Level files");
    const max = Math.min(limits.file, SITE_MAX.file);
    const count = el("p", "hint");
    const ul = el("ul", "ow-list");
    const msg = status();
    const showFiles = () => {
      const files = Array.isArray(content.files) ? content.files : [];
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
          content = { ...content, files: Array.isArray(done.files) ? done.files : [] };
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
      const have = Array.isArray(content.files) ? content.files : [];
      if (f && have.length >= limits.filesMax && !have.some((x) => x.name === file)) {
        say(msg, "The arena has as many level files as the zone allows. Remove one first.");
        return;
      }
      add.disabled = true;
      const done = await sendFile(f, "file", max, "add_arena_file", fileArgs(file), msg);
      add.disabled = false;
      if (!done) return;
      content = { ...content, files: Array.isArray(done.files) ? done.files : [] };
      showFiles();
      say(msg, `Added ${file}.`, "ok");
    });
    sec.append(count, ul, pick.wrap, acts, msg);
    box.append(sec);
  }

  // --- graphics pack
  if (kinds.has("pack")) {
    const sec = part("Graphics");
    sec.append(el("p", "hint", "One pack of art and sounds for your arena: ship looks, images and sounds, and no scripts. Players can turn it off."));
    const now = el("p", "ow-now");
    const msg = status();
    const rm = button("Remove the pack");
    const showPack = () => {
      const p = content.pack;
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
      content = { ...content, pack: done.pack || null };
      showPack();
      say(msg, done.pack ? `${name} now offers ${done.pack.id} ${done.pack.version}.` : "Done.", "ok");
    });
    rm.addEventListener("click", async () => {
      rm.disabled = true;
      const done = await askZone("set_arena_pack", { name, url: null }, msg);
      rm.disabled = false;
      if (!done) return;
      content = { ...content, pack: null };
      showPack();
      say(msg, "The pack is removed.", "ok");
    });
    sec.append(now, pick.wrap, acts, msg);
    box.append(sec);
  }

  // --- features (zone-link 0.5.0)
  if (ctx.features) await showOwnerFeatures(name, box, content, { ...ctx, part, button, status });
}

/** After showOwnerEditors filled `box`: goes to the part an Edit link asked for ("&edit=features")
    and, with `add`, picks that feature in the Features part's Add, as if chosen by hand. Answers what
    to tell the person when it can't: "" when it could, or when nothing was asked. */
export function openOwnerPart(box, { edit = "", add = "" } = {}) {
  if (!edit && !add) return "";
  const sec = box.querySelector("[data-part=features]");
  if (!sec) return "This zone doesn't let arena owners add features from the site.";
  const h = sec.querySelector("h4");
  if (h) { h.tabIndex = -1; h.focus?.(); }
  sec.scrollIntoView?.({ block: "start" });
  if (!add) return "";
  const pick = sec.querySelector(".of-add")?.querySelector("select");
  const ok = pick && Array.from(pick.children).some((o) => o.value === add);
  if (!ok) return `${add} can't be added here now. It may be in the arena already, the zone may not list it for owners, or the arena may have as many features as it allows.`;
  pick.value = add;
  pick.dispatchEvent(new Event("change"));
  return "";
}

function whenShort(unix) {
  if (!Number.isFinite(unix)) return "earlier";
  const d = new Date(unix * 1000);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
}
