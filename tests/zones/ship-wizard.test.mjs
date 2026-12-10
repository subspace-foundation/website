// The ship wizard (static/ship-wizard.js, website#121): each role, pace and items over the ship
// settings a stub zone lists, always within each setting's own range from owner_settings, and the
// editor's boxes filled (and still editable) with what each choice changed.
// Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "./dom.mjs";
import { SHIPS, ROLES, PACES, ITEMS, shipOf, valueAt, shipChanges, wizardShips } from "../../static/ship-wizard.js";
import { settingsEditor } from "../../static/owner-settings.js";

const int = (section, key, min, max, value = null) => ({ section, key, type: { type: "int", min, max }, value });

/** Every setting the wizard shapes, for Warbird, with ranges an operator might set (some odd). */
const WARBIRD = [
  int("Warbird", "BulletSpeed", 1000, 5000, "2000"), int("Warbird", "BulletFireDelay", 10, 100),
  int("Warbird", "BulletFireEnergy", 0, 400), int("Warbird", "InitialGuns", 1, 3), int("Warbird", "MaxGuns", 1, 3),
  int("Warbird", "InitialBombs", 0, 3), int("Warbird", "MaxBombs", 0, 3), int("Warbird", "BombSpeed", 500, 3000),
  int("Warbird", "BombFireDelay", 25, 200), int("Warbird", "BombFireEnergy", 100, 1500),
  int("Warbird", "InitialEnergy", 500, 2000), int("Warbird", "MaximumEnergy", 800, 2500),
  int("Warbird", "InitialRecharge", 100, 1000), int("Warbird", "MaximumRecharge", 400, 1400),
  int("Warbird", "InitialSpeed", 1000, 4000), int("Warbird", "MaximumSpeed", 2000, 6000),
  int("Warbird", "InitialThrust", 10, 30), int("Warbird", "MaximumThrust", 15, 40),
  int("Warbird", "InitialRotation", 150, 400), int("Warbird", "MaximumRotation", 200, 450),
  int("Warbird", "InitialRepel", 0, 3), int("Warbird", "InitialBurst", 0, 3), int("Warbird", "InitialDecoy", 0, 2),
  int("Warbird", "InitialThor", 0, 1), int("Warbird", "InitialBrick", 0, 2), int("Warbird", "InitialRocket", 0, 2),
  int("Warbird", "InitialPortal", 0, 3),
  { section: "Warbird", key: "MultiFireEnabled", type: { type: "bool" }, value: null },
  int("Javelin", "BulletSpeed", 1000, 5000),
];

const inRange = (changes, settings) => {
  for (const c of changes) {
    const s = settings.find((x) => x.section === c.section && x.key === c.key);
    const v = Number(c.value);
    assert.ok(Number.isInteger(v) && v >= s.type.min && v <= s.type.max, `${c.key} ${c.value} not in ${s.type.min}..${s.type.max}`);
    assert.equal(String(v), c.value, "written as the zone reads ints");
  }
};

test("ships by name or Ship1 to Ship8", () => {
  assert.equal(SHIPS.length, 8);
  assert.equal(shipOf("warbird"), 0);
  assert.equal(shipOf("Shark"), 7);
  assert.equal(shipOf("Ship3"), 2);
  assert.equal(shipOf("Ship9"), -1);
  assert.equal(shipOf("Misc"), -1);
});

test("a value at a level stays a whole number within the setting's own range", () => {
  assert.equal(valueAt({ min: 0, max: 3 }, 0.5), "2");
  assert.equal(valueAt({ min: 10, max: 10 }, 0.8), "10");
  assert.equal(valueAt({ min: -5, max: 5 }, 2), "5", "levels past 1 are clamped");
  assert.equal(valueAt({ min: -5, max: 5 }, -1), "-5");
});

for (const role of ROLES) {
  test(`role ${role.name}: shapes only listed int settings of that ship, within their limits`, () => {
    const changes = shipChanges(WARBIRD, 0, { role: role.id, pace: "", items: "" });
    assert.ok(changes.length > 0, "changes something");
    inRange(changes, WARBIRD);
    assert.ok(changes.every((c) => c.section === "Warbird"), "the Javelin is left alone");
    assert.ok(!changes.some((c) => c.key === "MultiFireEnabled"), "bools are left alone");
    assert.ok(changes.every((c) => c.why.includes(role.name)), "each change says it came from the role");
  });
}

test("roles differ where they should: a gunner fires faster than a sniper, whose bullets are faster", () => {
  const v = (role, key) => Number(shipChanges(WARBIRD, 0, { role, pace: "", items: "" }).find((c) => c.key === key).value);
  assert.ok(v("gunner", "BulletFireDelay") < v("sniper", "BulletFireDelay"));
  assert.ok(v("sniper", "BulletSpeed") > v("gunner", "BulletSpeed"));
  assert.ok(v("bomber", "InitialBombs") > v("gunner", "InitialBombs"));
  assert.ok(v("tank", "MaximumEnergy") > v("scout", "MaximumEnergy"));
  assert.equal(v("sniper", "BulletSpeed"), 5000, "the operator's max");
});

test("pace sets the speed settings; tank and scout move it", () => {
  const speed = (choice) => Number(shipChanges(WARBIRD, 0, choice).find((c) => c.key === "MaximumSpeed").value);
  for (const p of PACES) inRange(shipChanges(WARBIRD, 0, { role: "", pace: p.id, items: "" }), WARBIRD);
  assert.ok(speed({ pace: "slow" }) < speed({ pace: "normal" }));
  assert.ok(speed({ pace: "normal" }) < speed({ pace: "fast" }));
  assert.ok(speed({ role: "tank", pace: "normal" }) < speed({ pace: "normal" }));
  assert.ok(speed({ role: "scout", pace: "normal" }) > speed({ pace: "normal" }));
  assert.equal(speed({ role: "scout", pace: "fast" }), 6000, "clamped at the max");
  const why = shipChanges(WARBIRD, 0, { role: "tank", pace: "fast" }).find((c) => c.key === "MaximumSpeed").why;
  assert.equal(why, "Fast pace, Tank");
  assert.equal(shipChanges(WARBIRD, 0, { role: "gunner" }).find((c) => c.key === "MaximumSpeed"), undefined, "a gunner leaves the pace as it is");
});

test("items set the item counts; support keeps at least its own", () => {
  for (const p of ITEMS) inRange(shipChanges(WARBIRD, 0, { items: p.id }), WARBIRD);
  const n = (choice, key) => Number(shipChanges(WARBIRD, 0, choice).find((c) => c.key === key).value);
  assert.equal(n({ items: "none" }, "InitialThor"), 0);
  assert.ok(n({ items: "plenty" }, "InitialRepel") > n({ items: "few" }, "InitialRepel"));
  assert.ok(n({ role: "support", items: "none" }, "InitialRepel") > 0, "support's repels stay with no items");
});

test("the ships the wizard can shape: those with a setting it knows", () => {
  assert.deepEqual(wizardShips(WARBIRD), [{ ship: 0, name: "Warbird" }, { ship: 1, name: "Javelin" }]);
  assert.deepEqual(wizardShips([{ section: "Warbird", key: "Gravity", type: { type: "int", min: 0, max: 9 } }]), []);
});

test("in the editor: Fill in sets the boxes, says what each choice changed, and sends nothing", async () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  let n = 0;
  const calls = [];
  const sec = el("div");
  const settings = structuredClone(WARBIRD);
  settingsEditor(sec, settings, {
    el, id: (p) => `${p}-${++n}`, name: "duel-pit", op: "set_arena_settings",
    button: (w) => { const b = el("button", "btn", w); b.type = "button"; return b; },
    status: () => el("p"), say: (node, t) => { node.textContent = t || ""; },
    ask: async (op, args) => { calls.push({ op, args }); await tick(); return { ok: true, data: { ok: { changes: [], refused: [] } } }; },
    refused: () => "",
  });
  const panel = sec.all().find((e) => e.dataset.panel === "ships");
  assert.ok(panel.querySelector(".sw"), "the wizard sits in the Ships panel");
  const row = panel.all().find((e) => e.dataset.ship === "warbird");
  const [role, pace] = row.all().filter((e) => e.tagName === "SELECT");
  role.value = "sniper";
  pace.value = "fast";
  await sec.button("Fill in the ship settings").click();
  const box = (key) => sec.all().find((e) => e.dataset.setting === `Warbird:${key}`);
  assert.equal(box("BulletSpeed").value, "5000");
  assert.match(sec.textContent, /Warbird BulletSpeed: 2000 → 5000 \(Sniper\)/);
  assert.match(sec.textContent, /Warbird MaximumSpeed: default → 5200 \(Fast pace\)/);
  assert.equal(calls.length, 0, "the wizard only fills boxes");
  box("BulletSpeed").value = "4500"; // still editable
  await sec.querySelector("form").fire("submit");
  for (let i = 0; i < 10; i++) await tick();
  const sent = calls[0].args.changes;
  assert.equal(calls[0].args.dry_run, true);
  assert.deepEqual(sent.find((c) => c.key === "BulletSpeed"), { section: "Warbird", key: "BulletSpeed", value: "4500" });
  inRange(sent, settings);
});

test("with no ship setting the wizard knows, it says so", () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const sec = el("div");
  settingsEditor(sec, [{ section: "Warbird", key: "Gravity", type: { type: "int", min: 0, max: 9 }, value: null }], {
    el, id: (p) => p, name: "x", op: "set_arena_settings", button: (w) => el("button", "", w), status: () => el("p"), say: () => {}, ask: async () => null, refused: () => "",
  });
  assert.match(sec.textContent, /None of the ship settings this zone lists are ones the wizard shapes/);
});
