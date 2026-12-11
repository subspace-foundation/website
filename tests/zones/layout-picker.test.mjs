// Unit tests for the HUD layout picker's pure parts (static/layout-picker.js, website#164).
// Its box in the Features part is tested in owner-features.test.mjs. Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { isLayoutField, catalogueLayouts, layoutOptions, layoutNow, layoutArgs, layoutName } from "../../static/layout-picker.js";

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
