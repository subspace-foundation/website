// A small DOM stand-in for the pack creator's page modules under node: elements with ids,
// attributes, children, text and listeners, and the `$`/`el` helpers the page passes in.
// Text is kept as text, never parsed as markup.

export class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {};
    this.hidden = false; this.disabled = false; this.value = ""; this.className = ""; this._text = "";
  }
  // A textarea's value keeps only LF line endings, as a browser's does.
  set value(v) { this._value = this.tagName === "TEXTAREA" && typeof v === "string" ? v.replace(/\r\n?/g, "\n") : v; }
  get value() { return this._value; }
  set textContent(t) { this._text = String(t); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set id(v) { this.attrs.id = v; } get id() { return this.attrs.id; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  append(...cs) {
    for (const c of cs) {
      const e = typeof c === "string" ? Object.assign(new El("#text"), { _text: c }) : c;
      e.remove?.();
      e.parent = this;
      this.children.push(e);
    }
  }
  replaceChildren(...cs) { for (const c of this.children) c.parent = null; this.children = []; this._text = ""; this.append(...cs); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  contains(e) { for (let x = e; x; x = x.parent) if (x === this) return true; return false; }
  get isConnected() { let x = this; while (x.parent) x = x.parent; return x === El.root; }
  click() { this.fire("click"); }
  addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); }
  async fire(ev) { for (const f of this.listeners[ev] || []) await f({ type: ev, target: this, preventDefault() {} }); }
  focus() { El.focused = this; }
  blur() { if (El.focused === this) El.focused = null; }
  matches(sel) { return sel === ":focus" && El.focused === this; }
  all() { return [this, ...this.children.flatMap((c) => c.all())]; }
  /** The descendant whose aria-label is `label`. */
  labelled(label) { return this.all().find((e) => e.getAttribute("aria-label") === label) ?? null; }
  /** Types `text` into an input: sets its value and fires input. */
  async type(text) { this.value = text; await this.fire("input"); }
}

/**
 * A page holding elements with the given ids, and `$`/`el` working on it as the page's do. The
 * elements sit in `body`, which also stands in as globalThis.document's body while `document` is
 * installed (see `installDocument`).
 */
export function page(ids, tags = {}) {
  const body = new El("body");
  El.root = body;
  // Each id is a div unless `tags` names its tag ({ "script-text": "textarea" }).
  const fixed = new Map(ids.map((id) => { const e = new El(tags[id] ?? "div"); e.id = id; body.append(e); return [id, e]; }));
  const $ = (id) => fixed.get(id) ?? [...fixed.values()].flatMap((e) => e.all()).find((e) => e.id === id) ?? null;
  const el = (tag, props = {}, ...kids) => {
    const e = new El(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") e.className = v;
      else if (k.includes("-")) e.setAttribute(k, v);
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e[k] = v;
    }
    for (const kid of kids) if (kid != null) e.append(kid);
    return e;
  };
  return { $, el, body };
}

/** Puts a `document` with `body` (from `page`) on globalThis for modules that use it; returns undo. */
export function installDocument(body) {
  const had = Object.getOwnPropertyDescriptor(globalThis, "document");
  globalThis.document = { body, activeElement: null, querySelectorAll: () => [] };
  return () => { if (had) Object.defineProperty(globalThis, "document", had); else delete globalThis.document; };
}

export const tick = () => new Promise((r) => setTimeout(r, 0));
