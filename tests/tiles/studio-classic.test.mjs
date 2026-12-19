// Tile Studio's Save (static/tiles/studio.js saveTileset): a tileset that carries a sheet of the
// Classic community tilesets can't be kept in the Armory (website#263), refused with one sentence
// said through textContent, as a map carrying one is (static/map/library.js saveMap).
//   node --test tests/tiles/
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { El, ROOT } from "../map/page-dom.mjs";
import { Dlg } from "../../static/map/dialogs.js";
import { CLASSIC } from "../../static/tiles/classic.js";
import { CLASSIC_UPLOAD_WORDS } from "../../static/uploads.js";
import { mount } from "../../static/tiles/studio.js";
import * as C from "../../tools/classic_tilesets.mjs";
import { writeFixture } from "./classic-fixture.mjs";

const LAYOUT_URL = "/static/tiles/tile-layout.json";

// the collection the build copies in: one fixture sheet, as tools/classic_tilesets.mjs makes it
const dir = mkdtempSync(join(tmpdir(), "studio-classic-"));
const { spec } = writeFixture(dir);
const { files } = C.buildCollection(dir, spec);
after(() => rmSync(dir, { recursive: true, force: true }));
const SHEET = files["fixture.bmp"];
const INDEX = files["index.json"];

/** The studio's own markup, parsed into the same El tree the page's other node tests use. */
function parseHtml(html) {
  const VOID = new Set(["input", "br", "hr", "img"]);
  const top = [];
  const stack = [];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
  const text = (s) => {
    if (!s) return;
    const parent = stack.length ? stack[stack.length - 1] : null;
    if (!parent) return;
    const t = new El("#text"); t._text = s; t.parentElement = parent; parent.children.push(t);
  };
  let m;
  while ((m = re.exec(html))) {
    if (m[5] !== undefined) { text(m[5]); continue; }
    const [, close, tag, attrStr, selfClose] = m;
    const name = tag.toLowerCase();
    if (close) { stack.pop(); continue; }
    const e = new El(name);
    for (const am of attrStr.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) {
      const [, k, v] = am;
      if (k === "class") e.className = v || "";
      else if (k === "id") { e.id = v || ""; e.attrs.id = v || ""; }
      else if (k === "hidden") e.hidden = true;
      else if (k === "disabled") e.disabled = true;
      else if (k === "checked") e.checked = true;
      else if (k === "value") e._value = v || "";
      else if (k === "title") e.title = v || "";
      else if (k === "type") e.type = v || "";
      else if (k === "href") e.href = v || "";
      else if (k.startsWith("data-")) e.dataset[k.slice(5)] = v || "";
      else e.attrs[k] = v || "";
    }
    const parent = stack.length ? stack[stack.length - 1] : null;
    if (parent) { e.parentElement = parent; parent.children.push(e); }
    else top.push(e);
    if (!selfClose && !VOID.has(name)) stack.push(e);
  }
  return top;
}

/** A fake browser for Tile Studio: its elements, a fetch that answers the site's own files, and the
    globals the studio touches on its way to a Save. */
function studioDom() {
  const posts = [];
  const fetch = async (url, init = {}) => {
    const u = String(url), method = (init.method || "GET").toUpperCase();
    if (u === LAYOUT_URL) return new Response(readFileSync(join(ROOT, "static/tiles/tile-layout.json")));
    if (u === CLASSIC.index) return new Response(INDEX, { headers: { "Content-Type": "application/json" } });
    if (u === "/create/tiles/classic/fixture.bmp") return new Response(SHEET);
    if (u === "/create/tiles/classic/fixture.json") return new Response(files["fixture.json"], { headers: { "Content-Type": "application/json" } });
    if (u === "/api/me/armory" && method === "GET") return new Response(JSON.stringify({ items: [] }), { headers: { "Content-Type": "application/json" } });
    if (u === "/api/me" && method === "GET") return new Response(JSON.stringify({ names: [{ name: "Nova" }] }), { headers: { "Content-Type": "application/json" } });
    if (u.startsWith("/api/me/armory/files") && method === "POST") { posts.push(u); return new Response(JSON.stringify({ id: "n1" }), { headers: { "Content-Type": "application/json" } }); }
    return new Response("", { status: 404 });
  };
  const doc = {
    body: new El("body"),
    activeElement: null,
    createElement: (t) => new El(t),
    createTextNode: (t) => { const e = new El("#text"); e._text = String(t); return e; },
    addEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    contains: () => true,
  };
  const win = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1, location: { assign() {}, replace() {} } };
  const globals = {
    document: doc, window: win, fetch, devicePixelRatio: 1,
    Option: function Option(text = "", value = text, _def = false, selected = false) { const o = new El("option"); o.textContent = text; o._value = String(value); o.selected = selected; return o; },
    requestAnimationFrame: () => 0,
    setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {},
    createImageBitmap: async () => null, URL: { createObjectURL: () => "blob:", revokeObjectURL() {} }, Blob: class {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: win.location,
  };
  for (const [k, v] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  const root = new El("div");
  Object.defineProperty(root, "innerHTML", { set(html) { root.replaceChildren(...parseHtml(html)); } });
  return { doc, win, root, fetch, posts: () => posts };
}

test("Save refuses a Classic community tileset in one sentence, and nothing is kept", async () => {
  const asked = [];
  Dlg.prompt = async () => { asked.push("prompt"); return "Fixture"; };
  Dlg.confirm = async () => { asked.push("confirm"); return true; };
  const { root, posts } = studioDom();
  const part = mount(root, { made: () => null, classic: true });
  await part.ready;
  await part.open("classic:fixture");
  const save = root.querySelector(".st-save");
  assert.ok(save, "the Save button is in the studio");
  await save.click();
  const msg = root.querySelector(".st-msg").textContent;
  assert.equal(msg, CLASSIC_UPLOAD_WORDS);
  assert.match(msg, /download only/);
  assert.deepEqual(asked, ["prompt", "confirm"], "the studio asks for a name, then confirms the sheet's credit, before refusing");
  assert.deepEqual(posts(), [], "the Armory was not asked to keep the tileset");
});
