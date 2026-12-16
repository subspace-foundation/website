// A small DOM stand-in for the pack creator's page modules under node: elements with ids,
// attributes, children, text and listeners, and the `$`/`el` helpers the page passes in.
// Text is kept as text, never parsed as markup.

export class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {};
    this.hidden = false; this.disabled = false; this.value = ""; this.className = ""; this._text = "";
  }
  set textContent(t) { this._text = String(t); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set id(v) { this.attrs.id = v; } get id() { return this.attrs.id; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  append(...cs) { for (const c of cs) this.children.push(typeof c === "string" ? Object.assign(new El("#text"), { _text: c }) : c); }
  replaceChildren(...cs) { this.children = []; this._text = ""; this.append(...cs); }
  addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); }
  async fire(ev) { for (const f of this.listeners[ev] || []) await f({ type: ev, target: this, preventDefault() {} }); }
  focus() { El.focused = this; }
  all() { return [this, ...this.children.flatMap((c) => c.all())]; }
  /** Types `text` into an input: sets its value and fires input. */
  async type(text) { this.value = text; await this.fire("input"); }
}

/** A page holding elements with the given ids, and `$`/`el` working on it as the page's do. */
export function page(ids) {
  const fixed = new Map(ids.map((id) => { const e = new El("div"); e.id = id; return [id, e]; }));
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
  return { $, el };
}

export const tick = () => new Promise((r) => setTimeout(r, 0));
