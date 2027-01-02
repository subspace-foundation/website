/* My zones → Owned arenas → Change an arena: the owner's editors for an arena of their own (spec
   zone-link 0.4.0, "Owner writes"). Its settings (only those the zone's operator lists), its map,
   its level files (LVZ) and a looks-only pack of art and sounds.

   zone-arenas.js opens it for an active arena the player owns. Every change is an op the site
   relays (site-service docs/api.md, "Owner writes"): arena_content reads what the arena has, and
   set_arena_settings, set_arena_map, add_arena_file, remove_arena_file and set_arena_pack change
   it. A file is first uploaded to the site (uploads.js), then the zone is asked to fetch it by its
   address and hash. The zone decides each one and checks each file again.
   A co-moderator (zone-link 0.10.0) gets the settings editor only: they upload nothing.
   Since zone-link 0.16.0 a Controls part sits beside the Settings (arena-controls.js): who may
   enter, a restart, and the arena's messages, for the owner and, all but who may enter, co-mods.
   Text from a zone (setting names and values, file names) is only ever set as textContent. */

import { upload, uploadWords } from "./uploads.js";
import { showMapPart } from "./arena-map.js";
import { showFilesPart, showPackPart } from "./arena-look.js";
import { showArmoryPart } from "./arena-armory.js";
import { showOwnerFeatures } from "./zone-owner-features.js";
import { settingsEditor } from "./owner-settings.js";
import { showControls, controlKinds, controlRefusal } from "./arena-controls.js";
import { rightKinds, rightControls } from "./zone-rights.js";
import { EDITOR_FEATURE } from "./gamemode-armory.js";

/* ------------------------------------------------------------ pure parts */

/** The zone's largest owner pack, in bytes (spec "set_arena_pack"). */
export const PACK_MAX = 4 * 1024 * 1024;
/** The zone link's own defaults for the owner policy, for a zone that sends none. */
const DEFAULTS = { map_max_bytes: 2097152, files_max: 10, file_max_bytes: 5242880 };
const KINDS = ["settings", "map", "files", "pack"];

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

// The settings helpers live with the Settings editor (owner-settings.js); kept here for imports.
export { typeWords, valueProblem, settingChanges } from "./owner-settings.js";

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
    policy, fetchImpl, zid, onChanged, comod, features, onControls }; with `comod`, those a
    co-moderator may use; with `features` (the zone has the owner feature ops), the Features part
    too. The Controls part says when the zone allows no controls (or is older than 0.16.0);
    `onControls(controls)` hears each change there. With `parts` (any of "settings", "controls",
    "map", "files", "pack", "features"), only those parts, as one tab of the arena page shows them;
    `head: false` leaves out the "Edit <arena>" heading. With `rights` (zone-rights.js arenaRights,
    website#501), the parts the player's rights in the arena allow, of those the operator allows:
    then `comod` only says how the Bundles part reads (no adding or removing). */
export async function showOwnerEditors(name, box, ctx) {
  const { el, say, ask, zoneMessage, left, policy, fetchImpl, zid } = ctx;
  const kinds = ctx.rights ? rightKinds(ownerKinds(policy), ctx.rights) : ctx.comod ? comodKinds(policy) : ownerKinds(policy);
  const limits = ownerLimits(policy);
  const refused = (r) => ownerRefusal(r, zoneMessage);
  const want = (k) => !Array.isArray(ctx.parts) || ctx.parts.includes(k);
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
  // `key`: the part's name in the page (data-part), when its title says it differently: the Bundles
  // part keeps the key "features", which links and openOwnerPart use.
  const part = (title, key = "") => {
    const s = el("div", "ow-part");
    s.dataset.part = key || String(title).toLowerCase();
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
  if (ctx.head !== false) {
    const head = el("h3", "h3", `Edit ${name}`);
    head.id = id("ow-head");
    head.setAttribute("tabindex", "-1");
    box.append(head);
  }
  const controls = rightControls(controlKinds(policy), ctx.rights || null);
  if (!kinds.size && !ctx.features && !(controls && controls.size)) {
    box.append(el("p", "hint ow-off", ctx.comod ? COMOD_OFF_NOTE : OFF_NOTE));
    return;
  }
  // The arena as the zone has it; a part that changes it brings `st.content` up to date. Only the
  // Controls part asked for: nothing to read.
  const st = { content: {} };
  if (["settings", "map", "files", "pack", "armory", "features"].some(want)) {
    const loading = el("p", "hint", "Reading the arena…");
    box.append(loading);
    const read = await ask(zid, "arena_content", { name });
    if (!read || left()) return;
    if (!read.ok) { loading.textContent = refused(read); loading.className = "formmsg"; return; }
    st.content = read.data && read.data.ok ? read.data.ok : {};
    loading.remove();
  }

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

  // --- settings (owner-settings.js: panels, the operator's words, a preview before Apply)
  if (kinds.has("settings") && want("settings")) {
    const sec = part("Settings");
    const list = Array.isArray(st.content.settings) ? st.content.settings.filter((s) => s && typeof s.section === "string" && typeof s.key === "string") : [];
    // OwnerSettings = all (zone-link 0.27.0): every setting that isn't locked, those the arena hasn't
    // got yet included, so the editor shows even for an arena with none.
    const all = Boolean(policy && policy.owner_settings_all === true);
    if (!list.length && !all) {
      sec.append(el("p", "hint", "The zone lists no settings that owners may change."));
    } else {
      settingsEditor(sec, list, {
        el, id, button, status, say, name, refused, op: "set_arena_settings", all,
        ask: async (op, args) => {
          const r = await ask(zid, op, args);
          return !r || left() ? null : r;
        },
        onSaved: () => { if (ctx.onChanged) ctx.onChanged(); },
        restart: Boolean(controls && controls.has("restart")), // offered after Apply
        restartRefused: (r) => controlRefusal(r, policy, refused),
        onRestarted: (c) => { if (ctx.onControls) ctx.onControls(c); },
      });
    }
    box.append(sec);
  }

  // --- controls (zone-link 0.16.0): beside the settings. A zone that allows none, or is older,
  // gets the part with a note saying so.
  if (want("controls")) {
    const sec = part("Controls");
    box.append(sec);
    await showControls(sec, name, {
      el, id, button, status, say, policy, comod: !!ctx.comod, rights: ctx.rights || null, refused, now: ctx.now,
      ask: async (op, args) => {
        const r = await ask(zid, op, args);
        return !r || left() ? null : r;
      },
      onChanged: (c) => { if (ctx.onControls) ctx.onControls(c); },
    });
    if (left()) return;
  }

  // The parts after the controls: each its own module, given the same kit.
  // a restart, offered after a level file changes when the zone lets this player restart the arena
  const restart = controls && controls.has("restart") ? async () => {
    const r = await ask(zid, "restart_arena", { name });
    if (!r || left()) return null;
    if (!r.ok) return { ok: false, words: controlRefusal(r, policy, refused) };
    if (ctx.onControls) ctx.onControls(r.data && r.data.ok);
    return { ok: true };
  } : null;
  // random: a random map for the arena's modes, drawn on the arena builder's map (My arenas' Map
  // and modes, website#477), where there is one
  const kit = { el, say, name, zid, st, limits, part, picker, button, status, sendFile, askZone, fileArgs, fetchImpl, left, restart, random: ctx.random || null };
  if (kinds.has("map") && want("map")) await showMapPart(box, kit);
  if (left()) return;
  if (kinds.has("files") && want("files")) showFilesPart(box, kit);
  if (kinds.has("pack") && want("pack")) showPackPart(box, kit);
  // this arena's armory: stock sheets replaced through a level file, so where level files are allowed
  if (kinds.has("files") && want("armory")) showArmoryPart(box, kit);

  // --- features (zone-link 0.5.0)
  if (ctx.features && want("features")) await showOwnerFeatures(name, box, st.content, { ...ctx, part, button, status });
}

/** After showOwnerEditors filled `box`: goes to the part an Edit link asked for ("&edit=features")
    and, with `add`, picks that feature in the Features part's Add, as if chosen by hand; with
    `mode` too, starts the game mode wizard from that mode in the account's Armory. Answers what
    to tell the person when it can't: "" when it could, or when nothing was asked. */
export function openOwnerPart(box, { edit = "", add = "", mode = "" } = {}) {
  if (!edit && !add) return "";
  const sec = box.querySelector("[data-part=features]");
  if (!sec) return "This zone doesn't let arena owners add bundles from the site.";
  const h = sec.querySelector("h4");
  if (h) { h.tabIndex = -1; h.focus?.(); }
  sec.scrollIntoView?.({ block: "start" });
  if (!add) return "";
  // A saved mode (an Armory link's "&mode="): the wizard reads it and fills its steps, and says
  // itself when the arena can't take it.
  const wizard = sec.querySelector(".of-add")?.wizard;
  if (mode && wizard) { wizard.fromArmory(mode); return ""; }
  // a game mode editor mode needs no bundle: the editor opens from the wizard (website#576)
  if (mode && add === EDITOR_FEATURE.id) return "Your game mode from the game mode editor can't be opened here now: this arena's Game mode tab doesn't offer the editor.";
  if (mode) return "Your saved mode can't be added here now: the zone may not list its bundle for owners, or the arena may have as many bundles as it allows.";
  const pick = sec.querySelector(".of-add")?.querySelector("select");
  const ok = pick && Array.from(pick.children).some((o) => o.value === add);
  if (!ok) return `${add} can't be added here now. It may be in the arena already, the zone may not list it for owners, or the arena may have as many bundles as it allows.`;
  pick.value = add;
  pick.dispatchEvent(new Event("change"));
  return "";
}
