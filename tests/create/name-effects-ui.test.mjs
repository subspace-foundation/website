// The Name effects tab's wiring on the small DOM stand-in (dom.mjs), with the design editor: adding
// and removing effects (in the editor's undo), the budget refusing a change past 24 particles, the
// effect's fields and the zone's settings. Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { page, installDocument } from "./dom.mjs";
import { createNameEffectsView, STARTS, DOT_PATH, GLOW_PATH } from "../../static/create/name-effects-page.js";
import { Editor } from "../../static/create/editor.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

let undo = () => {};
after(() => undo());

function setup({ design = { ...structuredClone(BLANK_DESIGN), name_effects: [] }, files = [] } = {}) {
  const { $, el, body } = page(["n-view"]);
  undo = installDocument(body);
  const ed = new Editor(structuredClone(design));
  const session = { packId: "myzone.fx", version: "0.3.0", files, report: { manifest: {} } };
  const view = createNameEffectsView({ host: $("n-view"), el, ed: () => ed, session: () => session });
  ed.onChange(() => view.render());
  view.open();
  return { $, body, ed, view };
}
const setValue = async (input, v) => { input.value = String(v); await input.fire("change"); };
const effect = (over = {}) => ({ id: 1, name: "Embers", access: "free", ...structuredClone(STARTS.embers), ...over });

test("adding an effect is one undo step, and the zone's settings follow the list", async () => {
  const { $, ed } = setup();
  assert.match($("n-none").textContent, /No name effects yet/);
  assert.equal($("n-config"), null, "no settings for no effects");
  $("n-add").click();
  assert.equal(ed.design.name_effects.length, 1);
  assert.equal(ed.design.name_effects[0].name, "Embers");
  assert.equal(ed.design.runtime, "1.11.0", "the design moves to the runtime that draws them");
  assert.match($("n-row-1").textContent, /Embers.*id 1 · 8 particles/);
  assert.match($("n-count").textContent, /^8 of 24 particles alive on a name/);
  assert.match($("n-config").value, /\[NameEffects\]\nPack = myzone\.fx\nEffect1 = Embers\nFree = 1\n/);
  assert.match($("n-config").value, /Optional = myzone\.fx 0\.3\.0/);
  ed.undo();
  assert.deepEqual(ed.design.name_effects, []);
  assert.ok($("n-none"));
});

test("a change past 24 live particles is refused, and says why; one within is taken", async () => {
  const { $, ed } = setup({ design: { ...structuredClone(BLANK_DESIGN), name_effects: [effect()] } });
  await setValue($("n-em-0-rate"), 30);
  assert.equal(ed.design.name_effects[0].emitters[0].rate, 8, "30 a second for a second is 30 alive");
  assert.match($("n-msg").textContent, /Not changed: that would keep 30 particles alive on a name, and the game draws at most 24/);
  assert.equal($("n-em-0-rate").value, "8", "the field shows what the design has");
  await setValue($("n-em-0-rate"), 16);
  assert.equal(ed.design.name_effects[0].emitters[0].rate, 16);
  assert.equal($("n-msg").textContent, "", "the note goes with the next change taken");
  await setValue($("n-em-0-life-1"), 2);
  assert.deepEqual(ed.design.name_effects[0].emitters[0].life, [0.6, 1], "16 a second for 2 seconds is 32");
  assert.match($("n-msg").textContent, /32 particles/);
  await setValue($("n-em-0-life-1"), 1.5);
  assert.deepEqual(ed.design.name_effects[0].emitters[0].life, [0.6, 1.5], "24 is within it");
  $("n-em-add").click();
  assert.equal(ed.design.name_effects[0].emitters.length, 1, "another 8 would pass 24");
  assert.match($("n-msg").textContent, /32 particles/);
});

test("an effect past the budget by hand shows it, and may be lowered", async () => {
  const over = effect({ emitters: [{ ...structuredClone(STARTS.embers.emitters[0]), rate: 40 }] });
  const { $, ed } = setup({ design: { ...structuredClone(BLANK_DESIGN), name_effects: [over] } });
  assert.match($("n-particles-msg").textContent, /40 particles alive on a name; the game draws at most 24/);
  assert.match($("n-count").className, /c2-over/);
  assert.match($("n-row-1").textContent, /Needs a fix/);
  await setValue($("n-em-0-rate"), 30);
  assert.equal(ed.design.name_effects[0].emitters[0].rate, 30, "lower, if still past it");
  await setValue($("n-em-0-rate"), 20);
  assert.equal(ed.design.name_effects[0].emitters[0].rate, 20);
  assert.equal($("n-particles-msg"), null);
});

test("who may wear it: earned shows the grant line, a squad its own settings block", async () => {
  const { $, ed } = setup({ design: { ...structuredClone(BLANK_DESIGN), name_effects: [effect(), effect({ id: 4, name: "Frost" })] } });
  $("n-access").value = "earned";
  await $("n-access").fire("change");
  assert.equal(ed.design.name_effects[0].access, "earned");
  assert.equal($("n-grants").textContent, "?grant name-effect <player>:1");
  assert.doesNotMatch($("n-config").value, /Free = 1/);
  $("n-row-4").click();
  $("n-access").value = "squad";
  await $("n-access").fire("change");
  assert.match($("n-squad-msg").textContent, /Name the squad/);
  await $("n-squad").type("Vanguard");
  assert.match($("n-config").value, /\[NameEffectSquads\]\nVanguard = 4\n/);
  $("n-access").value = "staff";
  await $("n-access").fire("change");
  assert.equal(ed.design.name_effects[1].squad, undefined, "a squad goes with squad access");
  assert.match($("n-config").value, /Staff = 4/);
  await $("n-name").type("12");
  assert.match($("n-name-msg").textContent, /isn't a number or "off"/);
});

test("an effect's id: a free one is taken and stays selected; another's is refused", async () => {
  const { $, ed, view } = setup({ design: { ...structuredClone(BLANK_DESIGN), name_effects: [effect(), effect({ id: 4, name: "Frost" })] } });
  await setValue($("n-id"), 4);
  assert.deepEqual(ed.design.name_effects.map((x) => x.id), [1, 4]);
  assert.match($("n-msg").textContent, /no other effect has/);
  await setValue($("n-id"), 9);
  assert.deepEqual(ed.design.name_effects.map((x) => x.id), [9, 4]);
  assert.equal(view.selected(), 9);
  assert.equal($("n-id").value, "9");
  await setValue($("n-id"), 300);
  assert.deepEqual(ed.design.name_effects.map((x) => x.id), [9, 4]);
});

test("the glow turns off and on, particles are added up to four and removed, and images are the page's or the pack's", async () => {
  const files = [{ path: "assets/spark.png", data: new Uint8Array(1) }, { path: "assets/skins/skin1.png", data: new Uint8Array(1) }, { path: GLOW_PATH, data: new Uint8Array(1) }];
  const low = effect({ emitters: [{ ...structuredClone(STARTS.embers.emitters[0]), rate: 2 }] });
  const { $, ed } = setup({ design: { ...structuredClone(BLANK_DESIGN), name_effects: [low] }, files });
  $("n-glow-on").checked = false;
  await $("n-glow-on").fire("change");
  assert.equal(ed.design.name_effects[0].glow, undefined);
  assert.equal($("n-glow-colour"), null);
  $("n-glow-on").checked = true;
  await $("n-glow-on").fire("change");
  assert.equal(ed.design.name_effects[0].glow.image, GLOW_PATH);
  const options = $("n-em-0-image").children.map((o) => o.value);
  assert.deepEqual(options, [DOT_PATH, "", "assets/spark.png"], "the page's dot, a square, the pack's own (not the skins' or the tab's)");
  $("n-em-0-image").value = "";
  await $("n-em-0-image").fire("change");
  assert.equal(ed.design.name_effects[0].emitters[0].image, undefined, "a square");
  $("n-em-0-image").value = "assets/spark.png";
  await $("n-em-0-image").fire("change");
  assert.equal(ed.design.name_effects[0].emitters[0].image, "assets/spark.png");
  $("n-em-0-from").value = "around";
  await $("n-em-0-from").fire("change");
  assert.equal(ed.design.name_effects[0].emitters[0].from, "around");
  for (let i = 0; i < 2; i++) $("n-em-add").click();
  assert.equal(ed.design.name_effects[0].emitters.length, 3, "2 + 8 + 8 alive");
  await setValue($("n-em-1-rate"), 2);
  await setValue($("n-em-2-rate"), 2);
  $("n-em-add").click();
  assert.equal(ed.design.name_effects[0].emitters.length, 4);
  assert.equal($("n-em-add").disabled, true, "at most four");
  $("n-em-3-remove").click();
  assert.equal(ed.design.name_effects[0].emitters.length, 3);
  $("n-em-0-add").checked = false;
  await $("n-em-0-add").fire("change");
  assert.equal(ed.design.name_effects[0].emitters[0].blend, "normal");
});

test("an effect written by hand: nils in the list are skipped, a missing 'who may wear it' is asked for, and the settings hold back what they'd misread", async () => {
  const bare = { id: 2, name: "Bare", glow: { color: "#ffffff" } };
  const { $, ed } = setup({ design: { ...structuredClone(BLANK_DESIGN), name_effects: [null, effect(), bare, effect({ id: 3, name: "x;y" })] } });
  assert.ok($("n-row-1") && $("n-row-2") && $("n-row-3"), "the tab opens, with the effects");
  $("n-row-2").click();
  assert.equal($("n-access").children[0].textContent, "Pick who may wear it");
  assert.equal($("n-access").children[0].selected, true, "not shown as Anyone");
  assert.match($("n-access-msg").textContent, /Pick who may wear it/);
  assert.match($("n-held").textContent, /^Left out until fixed: Bare, x;y\./);
  assert.doesNotMatch($("n-config").value, /Effect2|Effect3/);
  $("n-access").value = "staff";
  await $("n-access").fire("change");
  assert.equal(ed.design.name_effects.find((x) => x?.id === 2).access, "staff");
  assert.match($("n-config").value, /Effect2 = Bare\nFree = 1\nStaff = 2\n/);
  assert.match($("n-held").textContent, /^Left out until fixed: x;y\.$/);
  const past = JSON.stringify(ed.design), steps = ed.past.length;
  await setValue($("n-id"), 2);
  assert.equal(JSON.stringify(ed.design), past, "its own id again changes nothing");
  assert.equal(ed.past.length, steps, "and adds no undo step");
  ed.undo();
  assert.equal(ed.design.name_effects.find((x) => x?.id === 2).access, undefined, "the undo takes back the last real change");
  assert.equal($("n-msg").textContent, "");
});

test("removing an effect selects the next; a name_effects that isn't a list says so", async () => {
  const { $, ed, view } = setup({ design: { ...structuredClone(BLANK_DESIGN), name_effects: [effect(), effect({ id: 4, name: "Frost" })] } });
  $("n-remove").click();
  assert.deepEqual(ed.design.name_effects.map((x) => x.id), [4]);
  assert.equal(view.selected(), 4);
  const keyed = setup({ design: { ...structuredClone(BLANK_DESIGN), name_effects: { a: effect() } } });
  assert.match(keyed.$("n-none").textContent, /isn't a list/);
  keyed.$("n-add").click();
  assert.equal(keyed.ed.design.name_effects.length, 1, "adding makes it a list");
});
