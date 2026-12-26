// A small DOM stand-in for My zones' modules under node, and a fetch that answers by route.
// Only what zones.js and zone-features.js use; text is kept as text, never parsed as markup.

export class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase(); this.doc = doc; this.children = []; this.attrs = {};
    this.dataset = {}; this.className = ""; this.hidden = false; this.disabled = false; this._text = "";
    this.listeners = {}; this.classList = { add: (c) => { this.className += ` ${c}`; } };
    this._value = ""; this.checked = false; this.type = ""; this.name = "";
  }
  // A select with options takes, as in a browser, only the value of one of them: any other reads
  // as "". One with none yet keeps what it is given (some pages set it before adding them).
  set value(v) {
    const s = String(v ?? "");
    const opts = this.tagName === "SELECT" ? this.all().filter((o) => o.tagName === "OPTION") : [];
    this._value = opts.length && !opts.some((o) => String(o.value) === s) ? "" : s;
    this._set = true;
  }
  // an option with no value of its own has its text as its value
  get value() { return this.tagName === "OPTION" && !this._set ? this.textContent : this._value; }
  set textContent(t) { this._text = String(t); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set id(v) { this.attrs.id = v; } get id() { return this.attrs.id; }
  set href(v) { this.attrs.href = v; } get href() { return this.attrs.href; }
  get lastChild() { return this.children.at(-1) || null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  // A string becomes a text node; a node that is already somewhere is taken out of there first.
  _adopt(c) {
    const e = typeof c === "string" ? Object.assign(new El("#text", this.doc), { _text: c }) : c;
    e._detach();
    e.parent = this;
    return e;
  }
  /** Takes the node out of its parent. As in a browser, focus on it or inside it drops to the
      page's body, even when the node is put straight back (a move): website#590. */
  _detach() {
    this._dropFocus();
    // in place: a caller may be holding the parent's children array
    const at = this.parent ? this.parent.children.indexOf(this) : -1;
    if (at >= 0) this.parent.children.splice(at, 1);
    this.parent = null;
  }
  _dropFocus() {
    for (let n = this.doc && this.doc.activeElement; n; n = n.parent) {
      if (n === this) { this.doc.activeElement = this.doc.body || null; break; }
    }
  }
  append(...cs) { for (const c of cs) { const e = this._adopt(c); this.children.push(e); } }
  insertBefore(node, ref) {
    const e = this._adopt(node);
    const at = ref ? this.children.indexOf(ref) : -1;
    if (at < 0) this.children.push(e); else this.children.splice(at, 0, e);
    return e;
  }
  replaceWith(...cs) {
    const parent = this.parent;
    if (!parent) return;
    const next = parent.children[parent.children.indexOf(this) + 1] || null;
    this._detach();
    for (const c of cs) parent.insertBefore(c, next);
  }
  focus() { this.doc.focused = this; this.doc.activeElement = this; }
  get ownerDocument() { return this.doc; }
  remove() { this._detach(); }
  // Focus inside a replaced child drops to the body; the old children keep their `parent`, as this
  // fake always has (some tests reach a host through a panel it replaced).
  replaceChildren(...cs) { for (const c of this.children) c._dropFocus(); this.children = []; this._text = ""; this.append(...cs); }
  addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); }
  async fire(ev, e = {}) { for (const f of this.listeners[ev] || []) await f({ preventDefault() {}, ...e }); }
  async click() { await this.fire("click"); }
  /** As the browser's: runs the listeners for the event's type. */
  dispatchEvent(e) { this.fire(e.type); return true; }
  /** Types `text` into an input: sets its value and fires input. */
  async type_(text) { this.value = text; await this.fire("input"); }
  all() { return [this, ...this.children.flatMap((c) => c.all())]; }
  matches(sel) {
    if (sel.startsWith("#")) return this.attrs.id === sel.slice(1);
    if (sel.startsWith(".")) return this.className.split(/\s+/).includes(sel.slice(1));
    const m = /^(\w+)?\[([\w-]+)(?:=(\w+))?\]$/.exec(sel);
    if (m) {
      const [, tag, attr, val] = m;
      if (tag && this.tagName !== tag.toUpperCase()) return false;
      const key = attr.startsWith("data-") ? attr.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase()) : attr;
      const v = attr.startsWith("data-") ? this.dataset[key] : this.attrs[attr];
      return v !== undefined && (val === undefined || v === val);
    }
    return this.tagName === sel.toUpperCase();
  }
  querySelector(sel) { return this.all().slice(1).find((e) => e.matches(sel)) || null; }
  querySelectorAll(sel) { return this.all().slice(1).filter((e) => e.matches(sel)); }
  /** The first descendant whose own text is `text` (a button, a label). */
  byText(text) { return this.all().find((e) => e._text === text) || null; }
  /** The button whose text is `text`. */
  button(text) { return this.all().find((e) => e.tagName === "BUTTON" && e._text === text) || null; }
  /** The link whose text is `text`. */
  link(text) { return this.all().find((e) => e.tagName === "A" && e._text === text) || null; }
}

/** The page's skeleton as templates/account/zones.html has it (the parts zones.js uses). */
export function page() {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, props = {}, kids = []) => {
    const e = new El(tag, doc);
    for (const [k, v] of Object.entries(props)) {
      if (k === "id") e.id = v; else if (k === "data") Object.assign(e.dataset, v); else e[k] = v;
    }
    e.append(...kids);
    return e;
  };
  const codebox = (kind) => mk("div", { id: `code-${kind}`, hidden: true }, [mk("span", { className: "mz-code" }), mk("button", { className: "copy" }), mk("ol", { className: "mz-steps" })]);
  const root = mk("div", { data: { zones: "" } }, [
    mk("p", { id: "zones-state" }),
    mk("div", { id: "zones-home", hidden: true }, [
      mk("p", { id: "zones-msg" }), mk("p", { id: "zones-empty", hidden: true }), mk("ul", { id: "zones-list" }),
      mk("button", { data: { code: "claim" }, disabled: true }), mk("p", { id: "code-claim-msg" }), codebox("claim"),
      mk("button", { data: { code: "bind" }, disabled: true }), mk("p", { id: "code-bind-msg" }), codebox("bind"),
    ]),
    mk("div", { id: "zone-view", hidden: true }, [
      mk("a", { id: "zone-back" }), mk("h2", { id: "zone-title" }), mk("p", { id: "zone-state" }), mk("div", { id: "zone-body" }),
    ]),
  ]);
  const top = mk("body", {}, [root]);
  doc.querySelector = (s) => top.querySelector(s);
  return { doc, root };
}

/** A fetch that answers by "METHOD path" from `routes` (a value or a function of the body). */
export function router(routes) {
  const calls = [];
  const f = async (path, init) => {
    const key = `${init.method} ${path}`;
    calls.push({ key, body: init.body ? JSON.parse(init.body) : undefined });
    let [status, body] = routes[key] || [404, { error: { code: "not_found", message: "" } }];
    if (typeof body === "function") body = body(init.body ? JSON.parse(init.body) : undefined);
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body };
  };
  f.calls = calls;
  return f;
}

export const tick = () => new Promise((r) => setTimeout(r, 0));

/** My arenas' skeleton, as templates/account/my-arenas.html has it (the parts my-arenas.js uses). */
export function arenaPageDom() {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, id, hidden = false) => { const e = new El(tag, doc); if (id) e.id = id; e.hidden = hidden; return e; };
  const root = mk("div");
  root.dataset.myArenas = "";
  root.append(mk("p", "ma-state"), mk("div", "ma-list"), mk("div", "ma-arena", true));
  const top = mk("body");
  top.append(root);
  doc.querySelector = (s) => top.querySelector(s);
  return { doc, root };
}

/** Mounts My arenas (`mount` from my-arenas.js) at `hash` against `fetch`, and waits for it to
    settle: { doc, root, loc, list, arena, go } (the list's and the arena page's boxes; `go(href)`
    follows a link on the page, as the browser's hashchange would). A history that keeps no
    entries is used unless `history` is given: replaceState sets the hash. */
export async function openArenaPage(mount, fetch, hash, { history, settle = 80 } = {}) {
  const { doc, root } = arenaPageDom();
  const loc = { hash, assign(u) { this.assigned = u; }, replace(u) { this.replaced = u; } };
  const hist = history || { replaceState: (_s, _t, h) => { loc.hash = h; } };
  const page = mount(doc, { fetch, location: loc, window: {}, history: hist });
  const wait = async (n) => { for (let i = 0; i < n; i++) await tick(); };
  await wait(settle);
  const go = async (href) => { loc.hash = String(href).slice(String(href).indexOf("#")); page.route(); await wait(settle); };
  return { doc, root, loc, go, list: root.querySelector("#ma-list"), arena: root.querySelector("#ma-arena") };
}
