// The inbox page (templates/account/inbox.html) as a small stand-in DOM for static/inbox.js under
// node: the template's own elements, ids, classes and hidden flags, so the tests follow the page.
// Also the site service's inbox routes as a small fake with the service's rules, for the page.
import { readFileSync } from "node:fs";
import { El, tick } from "../zones/dom.mjs";

const TEMPLATE = new URL("../../templates/account/inbox.html", import.meta.url);
const VOID = new Set(["input", "link", "br", "img", "meta"]);

/** The template's elements as El nodes under a body; text between tags kept as text. */
export function inboxPage() {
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
  const root = body.querySelector("[data-inbox]");
  return { doc, root, $: (s) => root.querySelector(s) };
}

/** A fetch answering "METHOD path" from `table`: [status, body] or a function of the body (and
    the path) giving one. Every call is kept. */
export function routes(table) {
  const calls = [];
  const f = async (path, init = {}) => {
    const key = `${init.method || "GET"} ${path}`;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key, body });
    let hit = table[key] || [404, { error: { code: "not_found", message: "" } }];
    if (typeof hit === "function") hit = hit(body, key);
    if (hit instanceof Promise) hit = await hit;
    const [status, out, headers = {}] = hit;
    return { ok: status >= 200 && status < 300, status, headers: { get: (n) => headers[n] ?? null }, json: async () => out };
  };
  f.calls = calls;
  return f;
}

export const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };

/** A window that keeps its listeners, so a test can send the header's "foundation:inbox". */
export function fakeWindow() {
  const listeners = {};
  return {
    listeners,
    checks: 0,
    foundationCheckInbox() { this.checks++; },
    addEventListener(type, f) { (listeners[type] ||= []).push(f); },
    async send(type, detail) { for (const f of listeners[type] || []) await f({ type, detail }); },
  };
}

/** Mounts the page against `fetch` at `search` and `hash`; resolves once it has loaded. */
export async function openInbox(mount, fetch, { search = "", hash = "", now = 1_800_000_600_000 } = {}) {
  const p = inboxPage();
  const loc = { search, hash, pathname: "/inbox/", href: `https://subspacefoundation.com/inbox/${search}${hash}` };
  const win = fakeWindow();
  const history = { replaceState: (_s, _t, url) => { loc.replaced = url; } };
  const page = mount(p.doc, { fetch, location: loc, window: win, history, now: () => now });
  await page.ready;
  await settle();
  return { ...p, loc, win, page };
}
