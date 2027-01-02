// Your friends (/friends/): friends, requests to answer, requests waiting for an answer, and
// asking someone new. Ported from the Dare zone's friends page, on the site service's
// /api/me/friends routes (site-service docs/api.md "Friends").
//
// A friendship joins one of the account's pilot names and one of theirs: every line says the
// other name and, when the account holds more than one, which of its names ("as"). Answering,
// removing and withdrawing send that line's own name, so the service never has to guess.
// Where a friend is flying is "offline or unknown" until linked zones share it; the page shows it
// as soon as the service sends it. Everything is set as text.

import { api, messageFor, signInHref } from "./account.js";
import { pilotHref } from "./mentions.js";

/** How often the list is read again while the page is in view (as Dare's page does). */
export const REFRESH_MS = 30000;

/** A friend's presence, in words: { label, kind, where, parts }. `parts` are [words, name?]
    pairs (the page sets each name in its own <bdi>); `where` is them joined. `online` is true,
    false, or null (not known: the zones don't share it yet). */
export function presenceWords(f) {
  if (f.online === true) {
    const zone = f.zone && typeof f.zone === "object" ? f.zone.name : f.zone;
    const parts = [f.arena ? ["in ", String(f.arena)] : ["in a private arena"]];
    if (zone) parts.push([" on ", String(zone)]);
    return { label: "Online", kind: "on", where: parts.map((p) => p.join("")).join(""), parts };
  }
  if (f.online === false) return { label: "Offline", kind: "off", where: "", parts: [] };
  return { label: "Offline or unknown", kind: "unknown", where: "", parts: [] };
}

/** The friends heading: "Friends", "Friends (3)", or "Friends (1 of 3 online)" once presence is known. */
export function headWords(friends) {
  if (!friends.length) return "Friends";
  if (!friends.some((f) => typeof f.online === "boolean")) return `Friends (${friends.length})`;
  const on = friends.filter((f) => f.online === true).length;
  return `Friends (${on} of ${friends.length} online)`;
}

export function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-friends]");
  if (!root) return null;
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  const loc = env.location || globalThis.location;
  const win = env.window || globalThis;
  const ask = env.confirm || ((q) => win.confirm(q));
  const call = (path, init) => api(path, init, fetchImpl);
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => { node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };

  let myNames = [];
  let namesKnown = false;
  let busy = false;
  let ticket = 0;
  // A read that came back while a change ran was dropped (the change may have made it old). If the
  // change then ends with no list of its own, the page reads again, so it never stays stale.
  let missed = false;
  const catchUp = (after = "") => {
    if (!missed) return undefined;
    missed = false;
    return load({ after });
  };

  const signedOut = () => {
    $("#fr-page").hidden = true;
    $("#fr-signin-link").href = signInHref(loc.href);
    $("#fr-signin").hidden = false;
    say($("#fr-state"), "");
  };

  const pilot = (name) => {
    const a = el("a", "fr-name");
    a.href = pilotHref(name);
    a.append(el("bdi", "", name));
    return a;
  };
  // Names and places pilots chose keep their own direction.
  const asNote = (f) => {
    if (myNames.length < 2) return null;
    const s = el("span", "fr-as", "as ");
    s.append(el("bdi", "", f.as));
    return s;
  };
  const whereNote = (p) => {
    if (!p.parts.length) return null;
    const s = el("span", "fr-dim");
    for (const [words, name] of p.parts) {
      s.append(words);
      if (name !== undefined) s.append(el("bdi", "", name));
    }
    return s;
  };
  const button = (text, cls, onClick) => {
    const b = el("button", `btn btn-sm ${cls}`, text);
    b.type = "button";
    b.disabled = busy;
    b.addEventListener("click", onClick);
    return b;
  };
  const line = (f, ...parts) => {
    const li = el("li", "fr-line");
    li.dataset.name = f.name;
    li.dataset.as = f.as;
    li.append(...parts.filter(Boolean));
    return li;
  };

  // What a line offers the keyboard: its pilot link, then its buttons. A target is "link" or the
  // button's words.
  const LISTS = ["#fr-incoming", "#fr-friends", "#fr-outgoing"];
  const targets = (li) => [li.querySelector(".fr-name"), ...Array.from(li.querySelectorAll("button"))].filter(Boolean);
  const kindOf = (t) => (t.tagName === "A" ? "link" : t.textContent);
  // Which line's link or button has keyboard focus: { list, name, as, kind, index }, or null.
  const focusedTarget = () => {
    for (const list of LISTS) {
      const lines = Array.from($(list).children);
      for (const [index, li] of lines.entries()) {
        const t = targets(li).find((x) => x === doc.activeElement);
        if (t) return { list, name: li.dataset.name, as: li.dataset.as, kind: kindOf(t), index };
      }
    }
    return null;
  };
  // Back to the same line's same link or button; if that line has left the list, the line now in
  // its place (or the last one); if the list is empty (and so hidden), the friends heading.
  // HTMLCollection and NodeList have no find: arrays are made first.
  const refocus = (at) => {
    if (!at) return;
    const lines = Array.from($(at.list).children);
    const same = lines.find((l) => l.dataset.name === at.name && l.dataset.as === at.as);
    const li = same || lines[Math.min(at.index, lines.length - 1)];
    if (li) {
      const ts = targets(li);
      (ts.find((t) => kindOf(t) === at.kind) || ts[0]).focus();
      return;
    }
    $("#fr-friends-h").focus();
  };

  // Every change answers with the whole list; show it, and the service's words. The same list
  // (a quiet 30 s refresh) draws nothing, so focus and place stay put.
  let shown = {};
  let drawn = "";
  const show = (data) => {
    shown = data;
    const key = JSON.stringify([data, myNames.length > 1]);
    if (key === drawn) return;
    drawn = key;
    const at = focusedTarget();
    const friends = Array.isArray(data.friends) ? data.friends : [];
    const incoming = Array.isArray(data.incoming) ? data.incoming : [];
    const outgoing = Array.isArray(data.outgoing) ? data.outgoing : [];
    $("#fr-incoming").replaceChildren(...incoming.map((f) => {
      const li = line(f, pilot(f.name), el("span", "fr-dim", "wants to be friends"), asNote(f), el("span", "fr-acts"));
      li.lastChild.append(
        button("Accept", "btn-primary", () => act("POST", f, `Accepting ${f.name}…`)),
        button("Decline", "btn-secondary", () => act("DELETE", f, `Turning down ${f.name}…`)));
      return li;
    }));
    $("#fr-incoming-sec").hidden = incoming.length === 0;

    $("#fr-friends-h").textContent = headWords(friends);
    $("#fr-friends").replaceChildren(...friends.map((f) => {
      const p = presenceWords(f);
      const badge = el("span", "fr-badge", p.label);
      badge.dataset.kind = p.kind;
      const li = line(f, badge, pilot(f.name), whereNote(p), asNote(f), el("span", "fr-acts"));
      li.lastChild.append(button("Remove", "btn-secondary", () => {
        if (ask(`Remove ${f.name} from your friends?`)) act("DELETE", f, `Removing ${f.name}…`);
      }));
      return li;
    }));
    $("#fr-none").hidden = friends.length > 0;
    $("#fr-presence").hidden = friends.length === 0 || friends.some((f) => typeof f.online === "boolean");

    $("#fr-outgoing").replaceChildren(...outgoing.map((f) => {
      const li = line(f, pilot(f.name), asNote(f), el("span", "fr-acts"));
      li.lastChild.append(button("Withdraw", "btn-secondary", () => act("DELETE", f, `Withdrawing your request to ${f.name}…`)));
      return li;
    }));
    $("#fr-outgoing-sec").hidden = outgoing.length === 0;

    const max = data.max || {};
    $("#fr-limits").textContent = max.friends && max.waiting
      ? `Up to ${max.friends} friends, and ${max.waiting} requests waiting for an answer, over all your names.`
      : "";
    refocus(at);
  };

  // After a change the lists are rebuilt: keyboard focus moves to the answer, not the page.
  const done = (text, kind) => {
    say($("#fr-msg"), text || "Done.", kind);
    $("#fr-msg").focus();
  };

  const setBusy = (on) => {
    busy = on;
    root.querySelectorAll("button").forEach((b) => { b.disabled = on; });
  };

  // Accept (POST) or decline, remove, withdraw (DELETE) one line, as its own name.
  async function act(method, f, doing) {
    if (busy) return;
    setBusy(true);
    say($("#fr-msg"), doing, "info");
    const r = method === "POST"
      ? await call("/api/me/friends", { method, body: { name: f.name, as: f.as } })
      : await call(`/api/me/friends/${encodeURIComponent(f.name)}?as=${encodeURIComponent(f.as)}`, { method });
    setBusy(false);
    if (r.status === 401) return signedOut();
    if (!r.ok) {
      done(messageFor(r));
      return load({ after: $("#fr-msg").textContent });
    }
    ticket += 1;
    done(r.data && r.data.message, "ok");
    if (r.data && r.data.list) { missed = false; show(r.data.list); }
    else await load({ after: $("#fr-msg").textContent });
  }

  $("#fr-add").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const name = $("#fr-name").value.trim();
    if (!name) {
      say($("#fr-msg"), "Type a pilot name first.");
      $("#fr-name").focus();
      return;
    }
    setBusy(true);
    say($("#fr-msg"), `Asking ${name}…`, "info");
    // Which name asks must be known first: no ask leaves the pick to the service.
    if (!namesKnown) {
      const me = await call("/api/me");
      if (me.status === 401) { setBusy(false); return signedOut(); }
      if (!takeNames(me)) {
        setBusy(false);
        say($("#fr-msg"), `Your pilot names could not be read, so nothing was sent. ${messageFor(me)}`);
        $("#fr-name").focus();
        return catchUp($("#fr-msg").textContent);
      }
      show(shown); // with two names the lines gain their "as" notes
    }
    if (myNames.length > 1 && !myNames.includes($("#fr-as").value)) {
      setBusy(false);
      say($("#fr-msg"), "Choose which of your names asks, then ask again.", "info");
      $("#fr-as").focus();
      return catchUp($("#fr-msg").textContent);
    }
    const body = { name };
    body.as = myNames.length > 1 ? $("#fr-as").value : myNames[0];
    const r = await call("/api/me/friends", { method: "POST", body });
    setBusy(false);
    if (r.status === 401) return signedOut();
    if (!r.ok) {
      say($("#fr-msg"), messageFor(r));
      $("#fr-name").focus();
      return catchUp($("#fr-msg").textContent);
    }
    ticket += 1;
    $("#fr-name").value = "";
    done(r.data && r.data.message, "ok");
    if (r.data && r.data.list) { missed = false; show(r.data.list); }
    else await load({ after: $("#fr-msg").textContent });
  });

  // The account's names for "As", from a read of /api/me. A failed read keeps the names it had
  // (asking must never fall back to whichever name the service would pick); true once known.
  // With two or more the picker starts on "Choose a name" and keeps the last one chosen; if the
  // chosen name leaves the account, the page says so rather than picking another.
  function takeNames(me, after = "") {
    const names = me.ok && me.data && Array.isArray(me.data.names)
      ? me.data.names.map((n) => (typeof n === "string" ? n : n && n.name)).filter(Boolean) : [];
    if (names.length && names.join("\n") !== myNames.join("\n")) {
      const was = $("#fr-as").value;
      myNames = names;
      const none = el("option", "", "Choose a name");
      none.value = "";
      $("#fr-as").replaceChildren(none, ...myNames.map((n) => { const o = el("option", "", n); o.value = n; return o; }));
      $("#fr-as").value = myNames.includes(was) ? was : "";
      if (was && !myNames.includes(was)) {
        const notice = myNames.length > 1
          ? `${was} is no longer one of your pilot names. Choose which name asks.`
          : `${was} is no longer one of your pilot names. Asks now come from ${myNames[0]}.`;
        const msg = $("#fr-msg");
        // After a change, its answer stays and the notice joins it (while that answer is still what
        // shows); otherwise the notice stands alone.
        if (after && msg.textContent === after) say(msg, `${msg.textContent} ${notice}`, msg.dataset.kind);
        else say(msg, notice, "info");
      }
    }
    if (names.length) namesKnown = true;
    $("#fr-as-wrap").hidden = myNames.length < 2;
    return namesKnown;
  }

  // The list, and the account's own names for "As". A read that a change's answer overtook is
  // dropped; one that lands while a change runs is too, and read again if that change shows no list.
  async function load({ after = "" } = {}) {
    const mine = ++ticket;
    missed = false;
    const [r, me] = await Promise.all([call("/api/me/friends"), call("/api/me")]);
    if (mine !== ticket) return;
    if (busy) { missed = true; return; }
    if (r.status === 401) return signedOut();
    if (!r.ok) {
      if ($("#fr-page").hidden) say($("#fr-state"), `Your friends could not be read. ${messageFor(r)}`);
      return;
    }
    takeNames(me, after);
    say($("#fr-state"), "");
    $("#fr-signin").hidden = true;
    $("#fr-page").hidden = false;
    show(r.data || {});
  }

  const every = env.setInterval || ((fn, ms) => win.setInterval(fn, ms));
  // Read again while the page is in view, including after a failed first read; not signed out.
  every(() => { if (!doc.hidden && !busy && $("#fr-signin").hidden) load().catch(() => {}); }, REFRESH_MS);
  return load().catch(() => say($("#fr-state"), "Your friends could not be read. Try again in a minute."));
}
