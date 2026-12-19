// A fake browser for the map editor's page (static/map/page.js): its elements come from
// templates/map.html (tag, id and the attributes page.js reads), canvases draw nowhere, and fetch is
// the test's. Each openEditor() imports a fresh copy of page.js on a fresh document.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const ctxProxy = () => {
  const store = { putImageData(img) { store.getImageData = () => img; } };
  return new Proxy(store, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "measureText") return (s) => ({ width: String(s).length * 6 });
      if (k === "getImageData" || k === "createImageData") return (...a) => {
        const [w, h] = a.length >= 4 ? [a[2], a[3]] : a;
        return { width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w * h * 4)) };
      };
      return () => undefined;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
};

let registry = [];

export class El {
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase(); this.tag = tag.toLowerCase();
    this.children = []; this.parentElement = null; this.attrs = {}; this.listeners = {};
    this.style = {}; this.dataset = {}; this.hidden = false; this.disabled = false; this.checked = false;
    this.className = ""; this.title = ""; this.href = ""; this.id = ""; this._text = ""; this._value = undefined;
    this.width = 300; this.height = 150; this.clientWidth = 800; this.clientHeight = 600; this.open = false;
    const self = this;
    this.classList = {
      add: (...c) => { for (const x of c) if (!self.has(x)) self.className = `${self.className} ${x}`.trim(); },
      remove: (...c) => { self.className = self.className.split(/\s+/).filter((x) => !c.includes(x)).join(" "); },
      toggle: (c, on) => { const want = on === undefined ? !self.has(c) : !!on; if (want) self.classList.add(c); else self.classList.remove(c); return want; },
      contains: (c) => self.has(c),
    };
    registry.push(this);
  }
  get ownerDocument() { return globalThis.document; }
  has(c) { return this.className.split(/\s+/).includes(c); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this._text = String(v ?? ""); for (const c of this.children) c.parentElement = null; this.children = []; }
  get value() {
    if (this._value !== undefined) return this._value;
    if (this.tag === "select") { const os = this.all().filter((e) => e.tag === "option"); const o = os.find((e) => e.selected) || os[0]; return o ? o.value : ""; }
    return "";
  }
  set value(v) { this._value = String(v); }
  get options() { return this.all().filter((e) => e.tag === "option"); }
  append(...kids) {
    for (const k of kids) {
      if (k == null) continue;
      if (typeof k === "string") { const t = new El("#text"); t._text = k; t.parentElement = this; this.children.push(t); continue; }
      if (k.parentElement) k.remove();
      k.parentElement = this; this.children.push(k);
    }
  }
  appendChild(k) { this.append(k); return k; }
  prepend(...kids) { const old = this.children; this.children = []; this.append(...kids); this.children.push(...old); }
  replaceChildren(...kids) { for (const c of this.children) c.parentElement = null; this.children = []; this._text = ""; this.append(...kids); }
  remove() { if (this.parentElement) { this.parentElement.children = this.parentElement.children.filter((c) => c !== this); this.parentElement = null; } }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  hasAttribute(k) { return k in this.attrs; }
  addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); }
  removeEventListener(ev, f) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== f); }
  /** Runs the listeners for `ev`, all of them, and answers what they returned (promises included). */
  fire(type, props = {}) {
    const e = { type, target: this, currentTarget: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...props };
    const out = (this.listeners[type] || []).map((f) => f(e));
    if (this[`on${type}`]) out.push(this[`on${type}`](e));
    return Object.assign(Promise.all(out), { event: e });
  }
  dispatchEvent(e) { this.fire(e.type, e); return true; }
  click() { if (!this.disabled) return this.fire("click"); return Promise.resolve([]); }
  focus() { globalThis.document.activeElement = this; }
  blur() {}
  select() {}
  closest() { return this.parentElement || (this._parent ||= new El("div")); }
  getContext() { return (this._ctx ||= ctxProxy()); }
  getBoundingClientRect() { return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight }; }
  setPointerCapture() {}
  releasePointerCapture() {}
  showModal() { this.open = true; this.attrs.open = ""; }
  close() { this.open = false; delete this.attrs.open; this.fire("close"); }
  requestSubmit() { this.fire("submit"); }
  all() { return [this, ...this.children.flatMap((c) => c.all())]; }
  matches(sel) {
    const m = /^([a-z]*)(?:\[([a-z-]+)(?:="([^"]*)")?\])?(?:\.([\w-]+))?(?:#([\w-]+))?$/i.exec(sel.trim());
    if (!m) return false;
    const [, tag, attr, val, cls, id] = m;
    if (tag && this.tag !== tag.toLowerCase()) return false;
    if (cls && !this.has(cls)) return false;
    if (id && this.id !== id) return false;
    if (attr) {
      if (attr.startsWith("data-")) {
        const k = attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (!(k in this.dataset) || (val !== undefined && this.dataset[k] !== val)) return false;
      } else if (attr === "open") { if (!this.open) return false; }
      else if (!(attr in this.attrs) || (val !== undefined && this.attrs[attr] !== val)) return false;
    }
    return !!(tag || attr || cls || id);
  }
  querySelector(sel) { return this.all().slice(1).find((e) => e.matches(sel)) || null; }
  querySelectorAll(sel) { return this.all().slice(1).filter((e) => e.matches(sel)); }
}

/** The elements templates/map.html names by id, with the attributes the page reads. */
function templateElements() {
  const html = readFileSync(join(ROOT, "templates", "map.html"), "utf8");
  const els = new Map();
  for (const m of html.matchAll(/<([a-z0-9]+)\b([^>]*)\bid="([^"]+)"([^>]*)>/gi)) {
    const [, tag, a, id, b] = m, attrs = a + b;
    const e = new El(tag);
    e.id = id; e.attrs.id = id;
    for (const am of attrs.matchAll(/([a-z-]+)(?:="([^"]*)")?/gi)) {
      const [, k, v] = am;
      if (k === "hidden") e.hidden = true;
      else if (k === "disabled") e.disabled = true;
      else if (k === "checked") e.checked = true;
      else if (k === "value") e._value = v;
      else if (k === "class") e.className = v;
      else if (k === "title") e.title = v;
      else if (k === "href") e.href = v;
      else if (k.startsWith("data-")) e.dataset[k.slice(5)] = v ?? "";
      else e.attrs[k] = v ?? "";
    }
    new El("div").append(e); // a stand-in for the element it sits in (closest(), parentElement)
    els.set(id, e);
  }
  return els;
}

class Img { constructor() { this.complete = false; this.naturalWidth = 0; } set src(v) { this._src = v; } get src() { return this._src; } decode() { return new Promise(() => {}); } }
class ImgData {
  constructor(data, w, h) {
    if (h === undefined) { h = w; w = data; data = new Uint8ClampedArray(w * h * 4); }
    this.data = data; this.width = w; this.height = h;
  }
}

let run = 0;

/** Opens the editor at `search` (e.g. "?zone=z&arena=a") with `fetch`. Answers { doc, $, win, events,
    settle }; `settle()` lets the page's promises run. With `{ classic: true }` the page is the build
    that has the Classic community tilesets (data-classic="1" on the tileset picker). */
export async function openEditor(fetch, search = "", { classic = false } = {}) {
  registry = [];
  const els = templateElements();
  if (classic) els.get("tilesetpick").dataset.classic = "1";
  const body = new El("body");
  const doc = {
    body, activeElement: null,
    getElementById: (id) => els.get(id) || registry.find((e) => e.id === id) || null,
    createElement: (t) => new El(t),
    createTextNode: (t) => { const e = new El("#text"); e._text = String(t); return e; },
    querySelector: (s) => registry.find((e) => e.matches(s)) || null,
    querySelectorAll: (s) => registry.filter((e) => e.matches(s)),
    contains: () => true,
    addEventListener() {},
    dispatchEvent() { return true; },
  };
  const winListeners = {};
  const win = {
    fetch, devicePixelRatio: 1, innerWidth: 1280, innerHeight: 800,
    location: { search, origin: "https://site.test", pathname: "/create/map/", hash: "", href: `https://site.test/create/map/${search}` },
    history: { replaceState: (_s, _t, url) => { win.location.search = String(url).replace(/^[^?]*/, ""); } },
    addEventListener: (ev, f) => { (winListeners[ev] ||= []).push(f); },
    removeEventListener() {},
    dispatchEvent: () => true,
    fire: (type, props = {}) => {
      const e = { type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, returnValue: undefined, ...props };
      for (const f of winListeners[type] || []) f(e);
      return e;
    },
  };
  const store = new Map();
  const globals = {
    window: win, document: doc, location: win.location, fetch, devicePixelRatio: 1, innerWidth: 1280,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    requestAnimationFrame: (f) => setTimeout(f, 0), Image: Img, ImageData: ImgData,
    Option: function Option(text = "", value = text, _def = false, selected = false) { const o = new El("option"); o.textContent = text; o._value = String(value); o.selected = selected; return o; },
    HTMLInputElement: class {}, HTMLTextAreaElement: class {}, HTMLSelectElement: class {},
  };
  for (const [k, v] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  const settle = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 2)); };
  await import(`${pathToFileURL(join(ROOT, "static", "map", "page.js")).href}?run=${++run}`);
  return { doc, $: doc.getElementById, win, body, settle };
}
