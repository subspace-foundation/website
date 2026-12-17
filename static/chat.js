/* The live chat panel on Wormhole's page (website#342), ported from the Dare zone's home page chat
   (dare-zone site/chat.js): an arena's public chat as it happens and who is in it, for anyone.

   Read-only. It reads the zone's webstatus (oss-server, docs/webstatus.md): GET /arenas, /players and
   /chat, which the zone's own web server serves under /play/api/. The site relays those three, GET
   only, under the address in the panel's data-api (deploy/Caddyfile.snippet), so the page keeps the
   site's connect-src 'self' and the zone needs no CORS. Talking from the site needs a bridge from a
   site account to the zone's chat, which oss-server does not have yet: there is no talk box, and the
   panel says to play in the browser to talk.

   Everything from the zone (arena and player names, chat) is set as textContent. Like Dare's, the
   panel folds away with Hide, and on a wide screen its size is dragged from its edges and corners,
   remembered in this browser, and put back by a double-click on an edge. */

/** webstatus ships: 0 to 7, and 8 spectating. */
export const SHIPS = Object.freeze(["Warbird", "Javelin", "Spider", "Leviathan", "Terrier", "Weasel", "Lancaster", "Shark"]);
export const KEEP_LINES = 200;
export const POLL_MS = 2000;
export const ARENAS_MS = 30000;
export const SIZE_KEY = "foundation.chatSize";
export const FOLD_KEY = "foundation.chatFolded";
/** The smallest the panel is dragged to, and the gap it keeps from the window's edge (as Dare's). */
export const MIN_W = 420, MIN_H = 260, EDGE = 8;

/** GETs `path` from the relay at `base`: the JSON, or null when the zone or the site does not answer. */
export async function read(fetchImpl, base, path) {
  try {
    const r = await fetchImpl(`${base}${path}`, { credentials: "omit", cache: "no-store", headers: { Accept: "application/json" } });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

/** The arenas to choose from: public ("0") first, then the rest by name, each with its player count. */
export function arenaList(data) {
  const list = Array.isArray(data) ? data.filter((a) => a && typeof a.name === "string" && a.name) : [];
  const n = (a) => (Number.isInteger(a.players) && a.players > 0 ? a.players : 0);
  const pub = list.find((a) => a.name === "0");
  const rest = list.filter((a) => a.name !== "0").sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
  return [{ name: "0", label: "public", players: pub ? n(pub) : 0 }, ...rest.map((a) => ({ name: a.name, label: a.name, players: n(a) }))];
}

/** Players by team, as Dare's list shows them: spectators last. */
export function teams(players) {
  const by = new Map();
  for (const p of Array.isArray(players) ? players : []) {
    if (!p || typeof p.name !== "string" || !Number.isInteger(p.freq)) continue;
    const spec = p.ship === 8 || !(p.ship >= 0 && p.ship <= 7);
    const key = spec ? "spec" : p.freq;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push({ name: p.name, ship: spec ? "" : SHIPS[p.ship] });
  }
  const keys = [...by.keys()].sort((a, b) => (a === "spec") - (b === "spec") || a - b);
  return keys.map((k) => ({ title: k === "spec" ? "Spectating" : `Team ${k}`, players: by.get(k).sort((a, b) => a.name.localeCompare(b.name)) }));
}

/** Whether a zone's chat ids started again: its `next` is below the last id shown and nothing it
    sends reaches it, or, with no `next`, it sent lines and all of them are below it. A zone that
    always answers `next` below the ids it sends (id 1, next 0) is malformed, not restarted: its
    lines are already shown, and counting that every round would re-read it at network pace. */
export function restarted(after, next, ids) {
  if (!(after > 0)) return false;
  const reaches = ids.some((id) => id >= after);
  if (Number.isFinite(next)) return next < after && !reaches;
  return ids.length > 0 && Math.max(...ids) < after;
}

/** "14:05", the hour and minute a line was said, in the reader's own time. */
export function clock(ms) {
  const d = new Date(ms);
  return Number.isFinite(d.getTime()) ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "";
}

/** The line's time for <time datetime>, or "" for one a Date can't hold (a zone's 1e20 would throw). */
export function isoTime(ms) {
  const d = new Date(ms);
  return Number.isFinite(ms) && Number.isFinite(d.getTime()) ? d.toISOString() : "";
}

/** A dragged box kept to the smallest size and inside a `vw` by `vh` window (Dare's clampBox). */
export function clampBox(b, vw, vh) {
  const w = Math.min(Math.max(b.w, MIN_W), vw - 2 * EDGE), h = Math.min(Math.max(b.h, MIN_H), vh - 2 * EDGE);
  const x = Math.min(Math.max(b.x, EDGE), vw - EDGE - w), y = Math.min(Math.max(b.y, EDGE), vh - EDGE - h);
  return { x, y, w, h };
}

/** Mounts the panel in the page's [data-chat]. `env`: { fetch, window, every } (every(fn, ms) repeats
    fn; tests pass their own). Returns { poll, fillArenas, stop } for tests. */
export function mount(doc, env = {}) {
  const root = doc.querySelector("[data-chat]");
  if (!root) return null;
  const win = env.window || globalThis.window;
  const fetchImpl = env.fetch || ((...a) => win.fetch(...a));
  const every = env.every || ((fn, ms) => win.setInterval(fn, ms));
  const base = (root.dataset.api || "").replace(/\/+$/, "");
  const playUrl = root.dataset.play || "";
  const store = {
    get(k) { try { return win.localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { if (v == null) win.localStorage.removeItem(k); else win.localStorage.setItem(k, v); } catch { /* private mode */ } },
  };
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  // ---- the panel, as Dare's: a head with the arena and Hide, then players beside the lines
  const panel = el("div", "chat");
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "Live chat");
  const head = el("div", "chathead");
  const where = el("div", "chatwhere");
  const pickLabel = el("label", "chatpick", "Arena");
  const picker = el("select", "");
  picker.id = "chat-arena";
  pickLabel.setAttribute("for", picker.id);
  const opt0 = el("option", "", "public");
  opt0.value = "0";
  picker.append(opt0);
  pickLabel.append(picker);
  const count = el("span", "dim", "");
  where.append(pickLabel, count);
  const fold = el("button", "ghostbtn", "Hide");
  fold.type = "button";
  fold.setAttribute("aria-expanded", "true");
  fold.setAttribute("aria-controls", "chat-body");
  head.append(where, fold);
  const body = el("div", "chatbody");
  body.id = "chat-body";
  const side = el("section", "players");
  side.setAttribute("aria-label", "Players");
  const playersList = el("ul", "");
  side.append(el("h3", "", "Players"), playersList);
  const main = el("div", "chatmain");
  const lines = el("ol", "lines");
  lines.setAttribute("aria-live", "polite");
  const foot = el("p", "chatnote dim", "");
  main.append(lines, foot);
  body.append(side, main);
  panel.append(head, body);
  root.replaceChildren(panel);

  const readOnly = () => {
    foot.replaceChildren("Read-only here. To talk, ");
    if (playUrl) {
      const a = el("a", "link", "play in your browser");
      a.href = playUrl;
      foot.append(a, ".");
    } else foot.append("join the zone.");
  };
  readOnly();
  const trouble = () => { foot.replaceChildren("The zone's chat can't be read just now. It tries again by itself."); };

  // ---- polling: one call at a time, as Dare's (two in flight showed lines twice)
  let arena = "0", after = 0, folded = false, inflight = null, again = false;
  const reset = () => { arena = picker.value || "0"; after = 0; lines.replaceChildren(); };
  const addLine = (m) => {
    const li = el("li", `line k-${String(m.kind || "pub").toLowerCase()}`);
    const t = el("time", "", clock(m.at));
    const iso = isoTime(m.at);
    if (iso) t.setAttribute("datetime", iso);
    li.append(t);
    if (typeof m.name === "string" && m.name) li.append(el("b", "from", m.name));
    li.append(el("span", "text", typeof m.text === "string" ? m.text : ""));
    const atBottom = !(lines.scrollHeight - lines.scrollTop - lines.clientHeight >= 40);
    lines.append(li);
    while (lines.children.length > KEEP_LINES) lines.children[0].remove();
    if (atBottom) lines.scrollTop = lines.scrollHeight;
  };
  const showPlayers = (players) => {
    const n = Array.isArray(players) ? players.length : 0;
    count.textContent = n === 1 ? "· 1 here" : n ? `· ${n} here` : "· nobody here";
    const items = [];
    for (const t of teams(players)) {
      items.push(el("li", "freq", t.title));
      for (const p of t.players) {
        const li = el("li", "player");
        li.append(el("span", "pname", p.name));
        if (p.ship) li.append(el("span", "ship", p.ship));
        items.push(li);
      }
    }
    playersList.replaceChildren(...items);
  };
  async function pollOnce() {
    if (folded || (doc.hidden === true)) return;
    if (arena !== (picker.value || "0")) reset();
    const at = arena, q = encodeURIComponent(at);
    const [chat, players] = await Promise.all([read(fetchImpl, base, `/chat?arena=${q}&after=${after}`), read(fetchImpl, base, `/players?arena=${q}`)]);
    if (at !== arena) return;
    if (!chat || !Array.isArray(chat.lines)) { trouble(); return; }
    readOnly();
    // Ids only grow, so a line at or below the last one shown is one already shown: never twice.
    // A zone whose ids start again (its `next` goes back while nothing it sends reaches the last
    // shown, or, without one, every line it sends is below the last shown) has restarted, and what
    // it sends is new: read from its start again, and ask from 0 next time (what it held back,
    // being "after" the old last id, comes then).
    const ids = chat.lines.map((m) => (m && Number.isFinite(m.id) ? m.id : -Infinity));
    const restart = restarted(after, chat.next, ids);
    if (restart) { after = 0; again = true; }
    for (const m of chat.lines) {
      if (!m || !Number.isFinite(m.id) || m.id <= after) continue;
      addLine(m);
      after = m.id;
    }
    if (!restart && Number.isFinite(chat.next)) after = Math.max(after, chat.next);
    if (players) showPlayers(players);
  }
  function poll() {
    if (inflight) { again = true; return inflight; }
    inflight = (async () => {
      try { do { again = false; await pollOnce(); } while (again); } finally { inflight = null; }
    })();
    return inflight;
  }
  async function fillArenas() {
    const data = await read(fetchImpl, base, "/arenas");
    if (!data) return;
    const keep = picker.value || "0";
    const list = arenaList(data);
    if (!list.some((a) => a.name === keep)) list.push({ name: keep, label: keep === "0" ? "public" : keep, players: 0 });
    picker.replaceChildren(...list.map((a) => {
      const o = el("option", "", a.players ? `${a.label} · ${a.players}` : a.label);
      o.value = a.name;
      return o;
    }));
    picker.value = keep;
  }
  picker.addEventListener("change", () => { reset(); void poll(); });

  // ---- Hide: folds the panel to its head (remembered)
  const setFolded = (f) => {
    folded = f;
    panel.className = f ? "chat folded" : "chat";
    fold.textContent = f ? "Show" : "Hide";
    fold.setAttribute("aria-expanded", String(!f));
    store.set(FOLD_KEY, f ? "1" : null);
    if (!f) void poll();
  };
  fold.addEventListener("click", () => setFolded(!folded));

  // ---- resizing (wide screens): drag an edge or corner; the size is remembered
  const wide = () => !win.matchMedia || win.matchMedia("(min-width: 861px)").matches;
  const savedSize = () => {
    try { const b = JSON.parse(store.get(SIZE_KEY)); return b && Number.isFinite(b.w) && Number.isFinite(b.h) ? b : null; } catch { return null; }
  };
  const applySize = () => {
    const b = wide() ? savedSize() : null;
    if (!panel.style) return;
    if (b) {
      const box = clampBox({ x: EDGE, y: EDGE, w: b.w, h: b.h }, Math.max(win.innerWidth || 0, MIN_W + 2 * EDGE), Math.max(win.innerHeight || 0, MIN_H + 2 * EDGE));
      panel.style.width = `${Math.min(box.w, root.clientWidth || box.w)}px`;
      panel.style.height = `${box.h}px`;
    } else {
      panel.style.removeProperty("width");
      panel.style.removeProperty("height");
    }
  };
  // In the page's flow, the panel grows to the right and down: those edges and their corner move it.
  for (const dir of ["e", "s", "se"]) {
    const grip = el("div", `grip grip-${dir}`);
    grip.setAttribute("aria-hidden", "true");
    grip.title = "Drag to resize; double-click for the original size";
    grip.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !panel.getBoundingClientRect) return;
      event.preventDefault();
      if (grip.setPointerCapture) grip.setPointerCapture(event.pointerId);
      const r = panel.getBoundingClientRect(), px = event.clientX, py = event.clientY;
      panel.className = `${panel.className} resizing`;
      const move = (e) => {
        const w = dir.includes("e") ? r.width + (e.clientX - px) : r.width;
        const h = dir.includes("s") ? r.height + (e.clientY - py) : r.height;
        panel.style.width = `${Math.min(Math.max(w, MIN_W), root.clientWidth || w)}px`;
        panel.style.height = `${Math.max(h, MIN_H)}px`;
      };
      const end = () => {
        grip.removeEventListener("pointermove", move);
        panel.className = panel.className.replace(/\s*resizing/g, "");
        const q = panel.getBoundingClientRect();
        store.set(SIZE_KEY, JSON.stringify({ w: Math.round(q.width), h: Math.round(q.height) }));
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", end, { once: true });
      grip.addEventListener("pointercancel", end, { once: true });
    });
    grip.addEventListener("dblclick", () => { store.set(SIZE_KEY, null); applySize(); });
    panel.append(grip);
  }
  applySize();
  if (win.addEventListener) win.addEventListener("resize", applySize);

  if (store.get(FOLD_KEY) === "1") setFolded(true);
  void fillArenas().then(() => poll());
  const timers = [every(() => { void poll(); }, POLL_MS), every(() => { if (!folded) void fillArenas(); }, ARENAS_MS)];
  return { poll, fillArenas, stop: () => timers.forEach((t) => win.clearInterval && win.clearInterval(t)) };
}
