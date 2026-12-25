// Unit tests for the HUD layout picker's pure parts (static/layout-picker.js, website#164).
// Its box in the Features part is tested in owner-features.test.mjs. Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { isLayoutField, catalogueLayouts, layoutOptions, layoutNow, layoutArgs, layoutName, layoutCards } from "../../static/layout-picker.js";

const LAYOUTS = [
  { id: "classic", name: "Classic", description: "A panel at the top." },
  { id: "minimal", name: "Minimal", description: "One small line.", preview: "/s/m.jpg", thumb: "/s/m-thumb.jpg" },
  { id: "big-score", name: "", description: "The score large." },
];
const ENTRY = { id: "foundation.ctf", version: "0.2.0", pack_settings: { layout: { type: "choice", from: "layouts", choices: LAYOUTS } },
  versions: { "0.1.0": { pack_settings: {} } } };
const field = (choices) => ({ key: "layout", type: "choice", pack_choice: true, choices });

test("the layout field is the pack choice `layout`", () => {
  assert.equal(isLayoutField(field(["classic"])), true);
  assert.equal(isLayoutField({ key: "Layout", type: "choice", pack_choice: true }), true);
  assert.equal(isLayoutField({ key: "layout", type: "choice" }), false, "a module's own setting called layout");
  assert.equal(isLayoutField({ key: "gates", type: "path", pack_choice: true }), false);
  assert.equal(isLayoutField(undefined), false);
});

test("the catalogue's layouts, a name for each, for the version installed", () => {
  const l = catalogueLayouts(ENTRY, "0.2.0");
  assert.deepEqual(l.map((x) => x.id), ["classic", "minimal", "big-score"]);
  assert.equal(l[2].name, "big-score", "no name: the id");
  assert.equal(l[1].preview, "/s/m.jpg");
  assert.equal(l[0].preview, "");
  assert.deepEqual(catalogueLayouts(ENTRY, "0.1.0"), []);
  assert.deepEqual(catalogueLayouts(ENTRY, "9.9.9"), []);
  assert.deepEqual(catalogueLayouts(null, "0.2.0"), []);
});

test("the picker offers the layouts [owner] allows, two at least, with the pack's default", () => {
  const all = layoutOptions(ENTRY, "0.2.0", field(["classic", "minimal", "big-score"]));
  assert.deepEqual(all.layouts.map((x) => x.id), ["classic", "minimal", "big-score"]);
  assert.equal(all.defaultId, "classic");
  const some = layoutOptions(ENTRY, "0.2.0", field(["big-score", "minimal"]));
  assert.deepEqual(some.layouts.map((x) => x.id), ["minimal", "big-score"], "in the pack's order");
  assert.equal(some.defaultId, "classic", "the pack's default even when the owner may not pick it");
  assert.equal(layoutOptions(ENTRY, "0.2.0", field(["minimal"])), null, "one: nothing to choose");
  assert.equal(layoutOptions(ENTRY, "0.2.0", { key: "x", type: "int" }), null);
  assert.equal(layoutOptions(ENTRY, "0.1.0", field(["classic", "minimal"])), null);
});

test("the layout in use, the args a pick sends, and its name", () => {
  const o = layoutOptions(ENTRY, "0.2.0", field(["classic", "minimal", "big-score"]));
  assert.deepEqual(layoutNow({}, o), { id: "classic", set: false });
  assert.deepEqual(layoutNow({ LAYOUT: "minimal" }, o), { id: "minimal", set: true });
  assert.deepEqual(layoutNow({ layout: "gone" }, o), { id: "classic", set: false }, "not a layout of the pack: the default");
  assert.deepEqual(layoutNow({ layout: null }, o), { id: "classic", set: false });
  assert.deepEqual(layoutArgs(o, "minimal"), { layout: "minimal" });
  assert.deepEqual(layoutArgs(o, "classic"), { layout: null });
  assert.equal(layoutName(o, "minimal"), "Minimal");
  assert.equal(layoutName(o, "nope"), "nope");
});

test("the cards' rules live in layout-picker.css, which the owner page's sheet imports", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../../static/${f}`, import.meta.url), "utf8");
  const own = read("owner-settings.css");
  const cards = read("layout-picker.css");
  assert.match(own, /^@import url\("\/static\/layout-picker\.css"\);$/m);
  for (const c of ["hl-grid", "hl-card", "hl-pic", "hl-body", "hl-name", "hl-dot", "hl-desc", "hl-tags", "hl-tag", "hl-nopic"]) {
    assert.match(cards, new RegExp(`\\.${c}(?![\\w-])`), c);
    assert.doesNotMatch(own, new RegExp(`^\\s*\\.${c}(?![\\w-])`, "m"), `${c} only once`);
  }
  assert.match(cards, /\.hl-pic canvas \{/, "a drawn picture fills its box too");
});

// A small stand-in for the page's el(tag, class, text).
function fakeEl(tag, cls = "", text) {
  const node = { tagName: tag.toUpperCase(), className: cls, textContent: text ?? "", children: [], attrs: {},
    append(...kids) { this.children.push(...kids); }, setAttribute(k, v) { this.attrs[k] = v; },
    classList: { add(c) { node.className = `${node.className} ${c}`.trim(); } } };
  return node;
}
const walk = (n) => [n, ...(n.children || []).flatMap(walk)];

test("each card shows its picture as an image of the site, or as the page draws it", () => {
  const plain = layoutCards(fakeEl, { layouts: LAYOUTS }, "classic", "lab");
  const imgs = walk(plain.group).filter((n) => n.tagName === "IMG");
  assert.deepEqual(imgs.map((i) => i.src), ["/s/m.jpg"], "the owner page: its catalogue's pictures");
  assert.match(plain.group.children[0].className, /hl-nopic/);
  const drawn = [];
  const picture = (l) => { drawn.push(l.id); return l.id === "classic" ? fakeEl("canvas") : null; };
  const drawnCards = layoutCards(fakeEl, { layouts: LAYOUTS, picture }, "classic", "lab");
  assert.deepEqual(drawn, ["classic", "minimal", "big-score"]);
  const nodes = walk(drawnCards.group);
  assert.equal(nodes.filter((n) => n.tagName === "IMG").length, 0, "no image URL when the page draws them");
  assert.equal(nodes.filter((n) => n.tagName === "CANVAS").length, 1);
  assert.doesNotMatch(drawnCards.group.children[0].className, /hl-nopic/);
  assert.match(drawnCards.group.children[1].className, /hl-nopic/, "nothing drawn: no picture, though it has a preview URL");
});
