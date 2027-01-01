// The friends page (templates/account/friends.html) as a small stand-in DOM for static/friends.js
// under node: the template's own elements, ids, classes and hidden flags, so the tests follow the
// page.
import { readFileSync } from "node:fs";
import { El, tick } from "../zones/dom.mjs";

const TEMPLATE = new URL("../../templates/account/friends.html", import.meta.url);
const VOID = new Set(["input", "link", "br", "img", "meta"]);

/** The template's elements as El nodes under a body; text between tags kept as text. */
export function friendsPage() {
  const html = readFileSync(TEMPLATE, "utf8").replace("$nojs", "");
  const doc = { createElement: (t) => new El(t, doc), title: "", hidden: false };
  const body = new El("body", doc);
  doc.body = body;
  const stack = [body];
  const re = /<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    const [, close, tag, attrs, text] = m;
    const top = stack.at(-1);
    if (text !== undefined) { if (text.trim()) top.append(text.trim()); continue; }
    if (close) { stack.pop(); continue; }
    const e = new El(tag, doc);
    for (const a of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
      const [, k, v = ""] = a;
      if (k === "class") e.className = v;
      else if (k === "hidden") e.hidden = true;
      else if (k === "type") { e.type = v; e.attrs.type = v; }
      else if (k.startsWith("data-")) e.dataset[k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v;
      else e.setAttribute(k, v);
    }
    top.append(e);
    if (!VOID.has(tag)) stack.push(e);
  }
  doc.querySelector = (s) => body.querySelector(s);
  const root = body.querySelector("[data-friends]");
  return { doc, root, $: (s) => root.querySelector(s) };
}

/** A fetch answering "METHOD path" from `routes`: [status, body] or a function of the body. Every
    call is kept. */
export function routes(table) {
  const calls = [];
  const f = async (path, init = {}) => {
    const key = `${init.method || "GET"} ${path}`;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key, body });
    let [status, out] = table[key] || [404, { error: { code: "not_found", message: "" } }];
    if (typeof out === "function") out = out(body);
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => out };
  };
  f.calls = calls;
  return f;
}

export const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };

/** Mounts the page against `fetch`; resolves once it has loaded. `confirm` answers the remove
    question; the refresh timer is kept in `timers` instead of running. */
export async function openFriends(mount, fetch, { confirm = () => true } = {}) {
  const p = friendsPage();
  const loc = { search: "", hash: "", pathname: "/friends/", href: "https://subspacefoundation.com/friends/" };
  const timers = [];
  const asked = [];
  await mount(p.doc, {
    fetch, location: loc, window: {},
    confirm: (q) => { asked.push(q); return confirm(q); },
    setInterval: (fn, ms) => timers.push({ fn, ms }),
  });
  await settle();
  return { ...p, loc, timers, asked };
}
