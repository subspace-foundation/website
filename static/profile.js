/* A pilot's public profile and wall (/pilot/?name=<name>), ported from the Dare zone's profile page
   (profile.html, profile.js): who the pilot is (avatar, name, since when, bio), what they shared to
   the Foundry, the arenas they own, and their wall: dated messages pilots leave, replies under them,
   and @mentions. Its owner edits it here; the site's staff clear a bio and hide or show it.
   site.js imports this module on the page that has [data-pilot].

   It reads the site service (site-service docs/api.md, "Pilot profiles"): GET /api/profiles/<name>,
   its /avatar and /wall, GET /api/foundry?made_by= and GET /api/arenas?owner=; it writes with
   POST /api/me/profile, POST and DELETE on the wall, and POST /api/admin/profiles/<name>.
   Everything pilots wrote is set as text, never as markup; bios, messages and names have their
   text direction isolated (dir="auto", <bdi>), so right-to-left text can't reorder what is around it.

   On someone else's page, signed in, the Message and Add friend buttons are Dare's: Message opens
   the inbox's new-message form with the name in (/inbox/?to=<name>); Add friend reads
   GET /api/me/friends and asks, or accepts, with POST /api/me/friends. Every ask says which of the
   viewer's names asks (`as`): with two or more, the viewer picks it, and the service never does.
   Dare's ratings and recent matches are left out (they are per zone). */

import { api, messageFor, signInHref } from "./account.js";
import { iconCanvas, iconFrom } from "./sprites.js";
import { mapPicture, readImage, standardTileset, hasCard, previewQueue } from "./sheet-preview.js";
import { modePicture } from "./mode-pictures.js";
import { mentionText, attachMentions, pilotHref } from "./mentions.js";
import { zoneWords } from "./arena-directory.js";

const ZONE_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A name kept apart from the text around it where no element can be (an option's label). */
const isolate = (s) => `\u2068${s}\u2069`;

export const BIO_MAX = 280;
export const WALL_MAX = 300;
const FOUNDRY_PAGE = "/foundry/";
/** The Foundry showing only what pilot `name` shared (its ?by=, website#641). */
export const foundryBy = (name) => `${FOUNDRY_PAGE}?by=${encodeURIComponent(name)}`;

/** The pilot name the address's query names (`?name=<name>`), or "": 1 to 64 characters on one
    line (the service says whether anyone holds it). */
export function nameFrom(search) {
  let p;
  try { p = new URLSearchParams(String(search || "").replace(/^\?/, "")); } catch { return ""; }
  const n = (p.get("name") || "").trim();
  return n && n.length <= 64 && !/[\u0000-\u001f\u007f]/.test(n) ? n : "";
}

/** "Pilot since May 2026", from Unix seconds, in UTC. */
export function sinceWords(unix) {
  if (!Number.isFinite(unix)) return "";
  const d = new Date(unix * 1000);
  const months = ["January", "February", "March", "April", "May", "June", "July", "August",
    "September", "October", "November", "December"];
  return `Pilot since ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A wall message's time, in the reader's own time zone, as Dare shows it. */
export function stampWords(unix) {
  const d = new Date(unix * 1000);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit" }).format(d);
}

/** The message `#post-<id>` in an address names, or 0. */
export function postOf(hash) {
  const m = /^#post-(\d{1,15})$/.exec(String(hash || ""));
  return m ? Number(m[1]) : 0;
}

/** What a Foundry item is, in a word. */
export function kindWords(item) {
  const k = item && item.kind;
  if (k === "mode") return "Game mode";
  if (k === "graphic") return item.sheet ? `Graphic · ${item.sheet}` : "Graphic";
  return { map: "Map", tileset: "Tileset", banner: "Banner" }[k] || "";
}

/** How a Foundry contribution's tile gets its picture (website#640): "sprite" (a graphic's first
    frame), "map", "tileset" or "banner" (drawn from the file as the Foundry's preview reads it),
    "mode" (the game mode's picture), or null (a kind with no picture: the tile keeps its name). */
export function drawerOf(item) {
  const k = item && item.kind;
  if (k === "graphic") return item.sheet ? "sprite" : null;
  if (k === "map" || k === "tileset" || k === "banner") return k;
  return k === "mode" ? "mode" : null;
}

/** The sentence for a failed read or write. */
export function failWords(r) {
  if (r && r.error && r.error.code === "no_such_pilot") return "No pilot by that name.";
  return messageFor(r);
}

/** Wires up the page in `doc`. `env` is for tests: { fetch, location, history, window }. */
export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-pilot]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const hist = env.history || globalThis.history;
  const win = env.window || globalThis;
  const call = (path, init) => api(path, init, fetchImpl);
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => { node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };
  const still = Boolean(win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const asked = nameFrom(loc.search);

  let profile = null;
  let myNames = []; // the signed-in viewer's pilot names, or [] signed out
  let canPost = false;
  let wallMax = WALL_MAX;
  let wallNext = 0;
  let wallShown = 0;
  let contribPage = 1;
  let contribTicket = 0; // the latest contributions read: an older answer is dropped
  let contribCards = 0; // how many listed so far are kinds the Foundry has a card for
  const tileset = standardTileset(fetchImpl); // for maps with no tileset of their own
  const queue = previewQueue(3); // tile files a few at a time, as the Foundry reads its previews
  let avatarWas = ""; // the avatar choice the edit form opened with
  let friendRel = null; // which of the viewer's names are friends with, asked or were asked by this pilot; null: not read
  let friendBusy = false;
  let friendTicket = 0; // the latest friends read: an older answer, or one an ask overtook, is dropped
  let inboxOk = false; // the site service answered for the viewer's inbox: Message leads somewhere
  let friendPicked = false; // the viewer chose the name in "As" themselves
  const profilePath = () => `/api/profiles/${encodeURIComponent(profile.name)}`;
  const isMe = (name) => myNames.some((n) => n.toLowerCase() === String(name).toLowerCase());

  // ---- who this is -------------------------------------------------------------------------------
  function drawInitial(canvas, name) {
    const g = canvas.getContext && canvas.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = "#46E0EE";
    g.font = `700 ${Math.round(canvas.width * 0.48)}px Archivo, system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText((name[0] || "?").toUpperCase(), canvas.width / 2, canvas.height / 2 + 2);
  }

  async function drawAvatar() {
    const old = $("#pp-avatar");
    const canvas = iconCanvas(doc, 96, profile.avatar ? `${isolate(profile.name)}'s ship` : "");
    canvas.id = "pp-avatar";
    canvas.className = "pp-avatar";
    if (!profile.avatar) canvas.setAttribute("aria-hidden", "true");
    old.replaceWith(canvas);
    if (!profile.avatar) { drawInitial(canvas, profile.name); return; }
    try {
      const r = await fetchImpl(`${profilePath()}/avatar`, { method: "GET", credentials: "same-origin", cache: "no-store" });
      if (!r.ok) throw new Error("no avatar");
      // a ship sheet: 10 by 4 frames, the first nose-up; it turns while the pointer is on it
      const drawn = await iconFrom(doc, canvas, new Uint8Array(await r.arrayBuffer()), "ship1", { target: canvas, still });
      if (!drawn) drawInitial(canvas, profile.name);
    } catch { drawInitial(canvas, profile.name); }
  }

  function renderHead() {
    const p = profile;
    doc.title = `${p.name} · Foundation`;
    $("#pp-name").textContent = p.name;
    $("#pp-since").textContent = sinceWords(p.since);
    $("#pp-bio").textContent = p.bio || "";
    $("#pp-bio").hidden = !p.bio;
    $("#pp-hidden").hidden = !p.hidden;
    $("#pp-edit-open").hidden = !p.mine || !$("#pp-edit").hidden;
    $("#pp-mod").hidden = !p.staff || p.mine;
    $("#pp-mod-hide").textContent = p.hidden ? "Show profile" : "Hide profile";
    renderButtons();
    void drawAvatar();
  }

  // ---- Message and Add friend: someone else's page, signed in, not hidden ------------------------
  const sameName = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const toOthers = () => myNames.length > 0 && !isMe(profile.name) && !profile.hidden;

  function renderButtons() {
    const b = $("#pp-message");
    // as the header's Inbox link: only once the service answers for the inbox, so it never leads
    // to an inbox that can't be read
    b.hidden = !toOthers() || !inboxOk;
    b.href = `/inbox/?to=${encodeURIComponent(profile.name)}`;
    renderFriend();
  }

  /** The viewer's names in each part of the friends list that joins them to this pilot. */
  function relOf(list) {
    const of = (k) => (list && Array.isArray(list[k]) ? list[k] : [])
      .filter((f) => f && typeof f.as === "string" && sameName(f.name, profile.name)).map((f) => f.as);
    return { friends: of("friends"), outgoing: of("outgoing"), incoming: of("incoming") };
  }

  /** The name the button stands for: the viewer's one name, or the one picked in "As" ("": none yet). */
  function friendAs() {
    return myNames.length === 1 ? myNames[0] : $("#pp-friend-as").value;
  }

  /** Where `as` stands with this pilot: "friends", "asked" (waiting for them), "accept" (they asked), or "add". */
  function friendState(as) {
    const has = (k) => as !== "" && friendRel[k].some((n) => sameName(n, as));
    return has("friends") ? "friends" : has("outgoing") ? "asked" : has("incoming") ? "accept" : "add";
  }

  function renderFriend() {
    const b = $("#pp-friend");
    const show = toOthers() && friendRel !== null;
    b.hidden = !show;
    $("#pp-friend-as-wrap").hidden = !show || myNames.length < 2;
    if (!show) return;
    const s = friendState(friendAs());
    b.textContent = { friends: "Friends \u2713", asked: "Asked", accept: "Accept friend", add: "Add friend" }[s];
    b.disabled = friendBusy || s === "friends" || s === "asked";
  }

  /** "As": "Choose a name" and the viewer's names. Until the viewer picks, it starts on the name
      this pilot asked (they are answered as it), else one already a friend, else one that asked
      them; with none of those, or two they asked, the viewer chooses. */
  function takeFriends(list) {
    friendRel = relOf(list);
    const sel = $("#pp-friend-as");
    if (myNames.length > 1 && !friendPicked) {
      const one = (xs) => (xs.length === 1 ? xs[0] : "");
      const start = friendRel.incoming.length ? one(friendRel.incoming) : friendRel.friends[0] || friendRel.outgoing[0] || "";
      sel.value = myNames.find((n) => sameName(n, start)) || "";
    }
    renderFriend();
  }

  function friendsSignedOut() {
    myNames = [];
    renderButtons();
    const note = $("#pp-friend-msg");
    const a = el("a", "link", "Sign in");
    a.href = signInHref(loc.href);
    note.replaceChildren("You are signed out. ", a, " to go on.");
    note.dataset.kind = "err";
  }

  /** Whether the viewer's inbox can be read (the header's own check): Message shows once it is. */
  async function loadInbox() {
    if (!toOthers() || inboxOk) return;
    const r = await call("/api/me/inbox/count");
    if (r.status === 401) return friendsSignedOut();
    inboxOk = r.ok && !!r.data;
    renderButtons();
  }

  async function loadFriends() {
    if (!toOthers()) return;
    const mine = ++friendTicket;
    const r = await call("/api/me/friends");
    // every ask ends by showing the list it answered with, or by reading it again
    if (mine !== friendTicket || friendBusy) return;
    if (r.status === 401) return friendsSignedOut();
    // a first read that fails leaves the button hidden; a later one keeps what was known
    if (!r.ok || !r.data) return;
    takeFriends(r.data);
  }

  async function friendClick() {
    if (friendBusy || friendRel === null) return;
    const msg = $("#pp-friend-msg");
    const as = friendAs();
    if (!as) {
      say(msg, "Choose which of your names asks, then ask again.", "info");
      $("#pp-friend-as").focus();
      return;
    }
    const accepting = friendState(as) === "accept";
    friendBusy = true;
    renderFriend();
    say(msg, accepting ? `Accepting ${isolate(profile.name)}\u2026` : `Asking ${isolate(profile.name)}\u2026`, "info");
    const r = await call("/api/me/friends", { method: "POST", body: { name: profile.name, as } });
    friendBusy = false;
    // the button may stay disabled (Asked, Friends): keyboard focus goes to the answer
    msg.focus();
    if (r.status === 401) return friendsSignedOut();
    if (!r.ok) {
      say(msg, messageFor(r));
      renderFriend();
      return loadFriends();
    }
    friendTicket += 1;
    say(msg, (r.data && r.data.message) || "Done.", "ok");
    if (r.data && r.data.list) takeFriends(r.data.list);
    else await loadFriends();
  }

  // ---- arenas and Foundry work: public either way; shown as the pilot chose (to its owner too) ----
  async function loadArenas() {
    const p = profile;
    const show = p.show.arenas || p.mine;
    $("#pp-arenas").hidden = !show;
    if (!show) return;
    $("#pp-arenas-h").textContent = p.show.arenas ? "Arenas" : "Arenas (hidden from others)";
    // read without the viewer's session: signed in, the directory adds the hidden and invite-only
    // arenas the viewer owns or helps with, and the profile lists public ones only, to everyone
    const publicFetch = (path, init) => fetchImpl(path, { ...init, credentials: "omit" });
    const r = await api(`/api/arenas?owner=${encodeURIComponent(p.name)}&limit=100`, {}, publicFetch);
    const list = $("#pp-arena-list");
    const failed = !r.ok || !r.data || !Array.isArray(r.data.arenas);
    $("#pp-arena-fail").hidden = !failed;
    if (failed) { list.replaceChildren(); $("#pp-arena-none").hidden = true; return; }
    const fit = (a) => a && typeof a.arena === "string" && a.zone && typeof a.zone.id === "string" && ZONE_ID.test(a.zone.id);
    list.replaceChildren(...r.data.arenas.filter(fit).map((a) => {
      const li = el("li", "pp-chip");
      // to the zone's arena page, which has the arena's pitch, players and Join
      const link = el("a", "pp-chip-link");
      link.href = `/arenas/?zone=${encodeURIComponent(a.zone.id)}`;
      const zone = el("bdi", "", zoneWords(a.zone));
      link.append(el("bdi", "", a.arena), el("span", "pp-chip-zone", " · "), zone);
      li.append(link);
      return li;
    }));
    $("#pp-arena-none").hidden = list.children.length > 0;
  }

  async function loadContribs(more) {
    const p = profile;
    if (!p.show.contribs && !p.mine) { $("#pp-contribs").hidden = true; return; }
    const mine = ++contribTicket;
    if (!more) { contribPage = 1; contribCards = 0; $("#pp-contrib-list").replaceChildren(); }
    const moreTiles = $("#pp-contrib-more");
    moreTiles.disabled = true;
    const r = await call(`/api/foundry?made_by=${encodeURIComponent(p.name)}&page=${contribPage}`);
    if (mine !== contribTicket) return;
    moreTiles.disabled = false;
    if (!r.ok || !r.data || !Array.isArray(r.data.items)) return;
    $("#pp-contribs").hidden = false;
    $("#pp-contribs-h").textContent = p.show.contribs ? "Foundry contributions" : "Foundry contributions (hidden from others)";
    const list = $("#pp-contrib-list");
    for (const it of r.data.items) {
      if (!it || typeof it.fid !== "string") continue;
      const li = el("li", "pp-tile");
      const a = el("a", "pp-tile-link");
      a.href = `${FOUNDRY_PAGE}#item=${encodeURIComponent(it.fid)}`;
      const how = drawerOf(it);
      const label = it.name || kindWords(it) || "Foundry item";
      let icon;
      if (how === "mode") {
        // a game mode's picture, as the Foundry's and the mode wizard's cards have it
        icon = el("img", "pp-tile-pic");
        icon.setAttribute("src", modePicture(it.feature && it.feature.id ? it.feature.id : ""));
        icon.setAttribute("alt", "");
        icon.setAttribute("width", "60");
        icon.setAttribute("height", "60");
      } else icon = iconCanvas(doc, 60, label);
      a.append(icon, el("bdi", "pp-tile-name", it.name || ""), el("span", "pp-tile-kind", kindWords(it)));
      li.append(a);
      list.append(li);
      if (hasCard(it)) contribCards++;
      if (how && how !== "mode") queue(() => drawFile(icon, a, it, how));
    }
    contribPage = r.data.next || 0;
    $("#pp-contrib-more").hidden = !contribPage;
    $("#pp-contrib-none").hidden = list.children.length > 0;
    // all of it on the Foundry, as Dare's profile has it (website#641); the listing gives no
    // count, so none is shown rather than one guessed from pages. Offered once something listed is
    // a kind the Foundry shows: map objects and level files alone would open an empty page.
    const all = $("#pp-contrib-all");
    all.href = foundryBy(p.name);
    all.hidden = contribCards === 0;
  }

  /** Draws a contribution's picture into its tile's `icon` from its file (website#640): a graphic's
      first frame (sprites.js), or a map, tileset or banner as the Foundry's preview reads them
      (sheet-preview.js), scaled to the tile. A file that can't be read leaves the tile as it is. */
  async function drawFile(icon, card, it, how) {
    try {
      const r = await fetchImpl(`/api/foundry/${encodeURIComponent(it.fid)}/file`, { method: "GET", credentials: "same-origin" });
      if (!r.ok) return;
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (how === "sprite") { await iconFrom(doc, icon, bytes, it.sheet, { target: card, still }); return; }
      const pic = how === "map" ? mapPicture(bytes, await tileset()) : await readImage(bytes, env.decodePng);
      if (pic) paint(icon, pic, how !== "banner");
    } catch { /* the card keeps its name */ }
  }

  /** Paints picture `pic` ({ width, height, rgba }) into `canvas`, whole and centred; `smooth` off
      keeps a small picture's pixels square as it grows (a 12×8 banner). */
  function paint(canvas, pic, smooth) {
    const g = canvas.getContext && canvas.getContext("2d");
    const src = doc.createElement("canvas");
    const sg = src.getContext && src.getContext("2d");
    if (!g || !sg || !sg.createImageData || !pic.width || !pic.height) return;
    src.width = pic.width;
    src.height = pic.height;
    const data = sg.createImageData(pic.width, pic.height);
    data.data.set(pic.rgba);
    sg.putImageData(data, 0, 0);
    const k = Math.min(canvas.width / pic.width, canvas.height / pic.height);
    const w = Math.max(1, Math.round(pic.width * k));
    const h = Math.max(1, Math.round(pic.height * k));
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.imageSmoothingEnabled = smooth;
    g.drawImage(src, 0, 0, pic.width, pic.height, Math.floor((canvas.width - w) / 2), Math.floor((canvas.height - h) / 2), w, h);
  }

  // ---- the owner's editing ---------------------------------------------------------------------------
  function countBio() { $("#pp-bio-count").textContent = `${$("#pp-bio-field").value.length} / ${profile.max?.bio || BIO_MAX}`; }

  function openEdit() {
    const p = profile;
    $("#pp-bio-field").value = p.bio || "";
    $("#pp-bio-field").maxLength = p.max?.bio || BIO_MAX;
    countBio();
    const sel = $("#pp-avatar-field");
    const none = el("option", "", "None");
    none.value = "";
    sel.replaceChildren(none, ...(p.choices || []).map((c) => {
      const o = el("option", "", `${isolate(c.name)} (${c.sheet})`);
      o.value = c.id;
      return o;
    }));
    sel.value = p.avatar_id || "";
    avatarWas = sel.value;
    $("#pp-show-contribs").checked = Boolean(p.show.contribs);
    $("#pp-show-arenas").checked = Boolean(p.show.arenas);
    say($("#pp-edit-msg"), "");
    $("#pp-edit").hidden = false;
    $("#pp-edit-open").hidden = true;
    $("#pp-bio-field").focus();
  }

  function closeEdit() { $("#pp-edit").hidden = true; $("#pp-edit-open").hidden = !profile.mine; }

  async function saveEdit(e) {
    e.preventDefault();
    const btn = $("#pp-edit-save");
    btn.disabled = true;
    const body = {
      name: profile.name,
      bio: $("#pp-bio-field").value,
      show_contribs: $("#pp-show-contribs").checked,
      show_arenas: $("#pp-show-arenas").checked,
    };
    // the avatar only when it was changed: one whose Armory item is gone isn't in the list
    const avatar = $("#pp-avatar-field").value;
    if (avatar !== avatarWas) body.avatar = avatar || null;
    const r = await call("/api/me/profile", { method: "POST", body });
    btn.disabled = false;
    if (!r.ok || !r.data) { say($("#pp-edit-msg"), failWords(r)); return; }
    const before = profile.show;
    profile = { ...r.data, show: r.data.show || before, mine: profile.mine, staff: profile.staff };
    closeEdit();
    renderHead();
    say($("#pp-state"), "Profile saved.", "ok");
    if (before.arenas !== profile.show.arenas) void loadArenas();
    if (before.contribs !== profile.show.contribs) void loadContribs(false);
  }

  async function moderate(change) {
    const r = await call(`/api/admin/profiles/${encodeURIComponent(profile.name)}`, { method: "POST", body: change });
    if (!r.ok || !r.data) { say($("#pp-mod-msg"), failWords(r)); return; }
    // the viewer is the same: keep what the page knows of them
    profile = { ...r.data, mine: profile.mine, staff: profile.staff };
    say($("#pp-mod-msg"), change.clear_bio ? "Bio cleared." : profile.hidden ? "Profile hidden." : "Profile shown.", "ok");
    renderHead();
    // shown again: its Add friend and Message are read now (they weren't while hidden)
    if (friendRel === null) void loadFriends();
    void loadInbox();
  }

  // ---- the wall ----------------------------------------------------------------------------------
  function authorNode(m) {
    const name = el("bdi", "", m.author);
    if (!m.author_linked) { const s = el("span", "pp-author"); s.append(name); return s; }
    const a = el("a", "pp-author");
    a.href = pilotHref(m.author);
    a.append(name);
    return a;
  }

  /** One message; `thread` is the message a reply is under (null: a message of its own). */
  function wallItem(m, thread = null) {
    const isReply = Boolean(thread);
    const li = el("li", isReply ? "pp-post pp-reply" : "pp-post");
    li.id = `post-${m.id}`;
    li.dataset.id = String(m.id);
    const head = el("div", "pp-post-head");
    const when = el("time", "pp-when", stampWords(m.created_at));
    const at = new Date(m.created_at * 1000);
    if (!Number.isNaN(at.getTime())) when.setAttribute("datetime", at.toISOString());
    head.append(authorNode(m), when);
    const tools = el("span", "pp-tools");
    if (canPost) {
      const b = el("button", "btn-text pp-reply-btn", "Reply");
      b.type = "button";
      b.setAttribute("aria-label", `Reply to ${isolate(m.author)}`);
      b.addEventListener("click", () => replyBox(thread || li, m));
      tools.append(b);
    }
    if (m.can_remove) {
      const x = el("button", "btn-text pp-remove-btn", "Remove");
      x.type = "button";
      x.setAttribute("aria-label", `Remove ${isolate(m.author)}'s message`);
      x.addEventListener("click", async () => {
        x.disabled = true;
        const r = await call(`${profilePath()}/wall/${m.id}`, { method: "DELETE" });
        if (r.ok) { li.remove(); if (!isReply) wallCount(-1); return; }
        x.disabled = false;
        say($("#pp-wall-msg"), failWords(r));
      });
      tools.append(x);
    }
    head.append(tools);
    const text = el("p", "pp-text");
    text.setAttribute("dir", "auto");
    mentionText(doc, text, m.text, m.mentions);
    li.append(head, text);
    if (!isReply) {
      const replies = el("ol", "pp-replies");
      for (const r of m.replies || []) replies.append(wallItem(r, li));
      li.append(replies);
    }
    return li;
  }

  /** The reply box under a thread, starting "@Author " unless the name is the viewer's or has changed hands. */
  function replyBox(thread, m) {
    for (const f of thread.children || []) if ((f.className || "").includes("pp-reply-form")) f.remove();
    const form = el("form", "pp-reply-form");
    const ta = el("textarea");
    ta.rows = 2;
    ta.maxLength = wallMax;
    ta.setAttribute("dir", "auto");
    ta.setAttribute("aria-label", `Reply to ${isolate(m.author)}`);
    // not one of the viewer's names, nor a name that has changed hands (it would mention its new holder)
    ta.value = isMe(m.author) || !m.author_linked ? "" : `@${m.author} `;
    const row = el("div", "pp-wall-row");
    const note = el("p", "formmsg");
    note.setAttribute("role", "status");
    const cancel = el("button", "btn btn-secondary btn-sm", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", () => form.remove());
    const send = el("button", "btn btn-primary btn-sm", "Reply");
    send.type = "submit";
    row.append(cancel, send);
    form.append(ta, row, note);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) return;
      send.disabled = true;
      const r = await call(`${profilePath()}/wall`, { method: "POST", body: { text, reply_to: m.id, ...asBody() } });
      send.disabled = false;
      if (!r.ok || !r.data || !r.data.post) { say(note, failWords(r)); return; }
      const list = thread.querySelector(".pp-replies");
      list.append(wallItem(r.data.post, thread));
      form.remove();
    });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !send.disabled) form.requestSubmit?.();
    });
    thread.append(form);
    attachMentions(doc, ta, { fetch: fetchImpl });
    ta.focus();
    ta.setSelectionRange?.(ta.value.length, ta.value.length);
  }

  /** Which of the viewer's names to write as: the one picked, when it holds several. */
  function asBody() {
    const v = myNames.length > 1 ? $("#pp-as").value : "";
    return v ? { as: v } : {};
  }

  function wallCount(delta) {
    wallShown += delta;
    $("#pp-wall-none").hidden = wallShown > 0;
  }

  function wallLeft() {
    const n = $("#pp-wall-text").value.length;
    $("#pp-wall-left").textContent = n ? `${n} / ${wallMax}` : "";
  }

  async function loadWall(more) {
    let path = `${profilePath()}/wall`;
    if (more && wallNext) path += `?before=${wallNext}`;
    const moreBtn = $("#pp-wall-more");
    moreBtn.disabled = true;
    const r = await call(path);
    moreBtn.disabled = false;
    if (!r.ok || !r.data || !Array.isArray(r.data.posts)) { say($("#pp-wall-msg"), failWords(r)); $("#pp-wall").hidden = false; return; }
    say($("#pp-wall-msg"), "");
    $("#pp-wall").hidden = false;
    canPost = Boolean(r.data.can_post);
    wallMax = r.data.max || WALL_MAX;
    const list = $("#pp-posts");
    if (!more) { list.replaceChildren(); wallShown = 0; }
    for (const m of r.data.posts) list.append(wallItem(m));
    wallCount(r.data.posts.length);
    wallNext = r.data.more && r.data.posts.length ? r.data.posts[r.data.posts.length - 1].id : 0;
    $("#pp-wall-more").hidden = !wallNext;
    // anyone signed in may write, on their own wall too
    $("#pp-wall-form").hidden = !canPost;
    const note = $("#pp-wall-note");
    note.hidden = canPost;
    if (!canPost) {
      const a = el("a", "link", "Sign in");
      a.href = signInHref(loc.href);
      note.replaceChildren(a, " to leave ", el("bdi", "", profile.name), " a message.");
    }
    $("#pp-wall-text").maxLength = wallMax;
    $("#pp-wall-text").setAttribute("placeholder", profile.mine
      ? "Write on your wall (type @ to mention a pilot)" : `Leave ${isolate(profile.name)} a message (type @ to mention a pilot)`);
    wallLeft();
    if (!more) showLinkedPost();
  }

  /** /pilot/?name=<name>#post-<id> (from a notification): that message, brought into view. */
  function showLinkedPost() {
    for (const old of root.querySelectorAll(".pp-linked")) old.className = old.className.replace(/\s*pp-linked/g, "");
    const id = postOf(loc.hash);
    const li = id && root.querySelector(`#post-${id}`);
    if (!li) return;
    li.classList.add("pp-linked");
    li.scrollIntoView?.({ block: "center" });
  }

  async function postWall(e) {
    e.preventDefault();
    const text = $("#pp-wall-text").value.trim();
    if (!text) return;
    const btn = $("#pp-wall-post");
    btn.disabled = true;
    const r = await call(`${profilePath()}/wall`, { method: "POST", body: { text, ...asBody() } });
    btn.disabled = false;
    if (!r.ok || !r.data || !r.data.post) { say($("#pp-wall-msg"), failWords(r)); return; }
    $("#pp-wall-text").value = "";
    say($("#pp-wall-msg"), "");
    const list = $("#pp-posts");
    list.insertBefore(wallItem(r.data.post), list.children[0] || null);
    wallCount(1);
    wallLeft();
  }

  function renderAs() {
    const none = el("option", "", "Choose a name");
    none.value = "";
    $("#pp-friend-as").replaceChildren(none, ...myNames.map((n) => { const o = el("option", "", n); o.value = n; return o; }));
    $("#pp-friend-as").value = "";
    const wrap = $("#pp-as-wrap");
    wrap.hidden = myNames.length < 2;
    if (wrap.hidden) return;
    $("#pp-as").replaceChildren(...myNames.map((n) => { const o = el("option", "", n); o.value = n; return o; }));
    if (profile.mine && isMe(profile.name)) $("#pp-as").value = myNames.find((n) => n.toLowerCase() === profile.name.toLowerCase());
  }

  // ---- load --------------------------------------------------------------------------------------
  async function load() {
    if (!asked) return missing("No pilot name in the address. Open a pilot's page from a link to it.");
    const [r, me] = await Promise.all([call(`/api/profiles/${encodeURIComponent(asked)}`), call("/api/me")]);
    if (!r.ok || !r.data) {
      if (r.error && r.error.code === "no_such_pilot") return missing("");
      // not an answer about the pilot: say the profile couldn't be read, and why
      return say($("#pp-state"), `The profile could not be read. ${messageFor(r)}`);
    }
    profile = r.data;
    myNames = me.ok && me.data && Array.isArray(me.data.names)
      ? me.data.names.map((n) => n && n.name).filter((n) => typeof n === "string" && n) : [];
    // the address keeps the name as it is held
    if (profile.name !== asked && hist && hist.replaceState) {
      hist.replaceState(null, "", `${loc.pathname}?name=${encodeURIComponent(profile.name)}${loc.hash || ""}`);
    }
    say($("#pp-state"), "");
    $("#pp-page").hidden = false;
    renderAs();
    renderHead();
    await Promise.all([loadWall(false), loadContribs(false), loadArenas(), loadFriends(), loadInbox()]);
  }

  function missing(why) {
    say($("#pp-state"), "");
    doc.title = "No pilot by that name · Foundation";
    if (why) $("#pp-missing-why").textContent = why;
    $("#pp-missing").hidden = false;
  }

  $("#pp-edit-open").addEventListener("click", openEdit);
  $("#pp-edit-cancel").addEventListener("click", closeEdit);
  $("#pp-edit").addEventListener("submit", saveEdit);
  $("#pp-bio-field").addEventListener("input", countBio);
  $("#pp-mod-clear").addEventListener("click", () => moderate({ clear_bio: true }));
  $("#pp-mod-hide").addEventListener("click", () => moderate({ hidden: !profile.hidden }));
  $("#pp-contrib-more").addEventListener("click", () => loadContribs(true));
  $("#pp-wall-form").addEventListener("submit", postWall);
  $("#pp-wall-text").addEventListener("input", wallLeft);
  $("#pp-wall-text").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !$("#pp-wall-post").disabled) $("#pp-wall-form").requestSubmit?.();
  });
  $("#pp-wall-more").addEventListener("click", () => loadWall(true));
  $("#pp-friend").addEventListener("click", friendClick);
  $("#pp-friend-as").addEventListener("change", () => { friendPicked = true; say($("#pp-friend-msg"), ""); renderFriend(); });
  attachMentions(doc, $("#pp-wall-text"), { fetch: fetchImpl });
  win.addEventListener?.("hashchange", showLinkedPost);
  // a fault drawing the page is said on it; what is already drawn stays
  return load().catch(() => say($("#pp-state"), "This page could not be shown. Try again in a minute."));
}
