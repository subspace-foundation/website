// Team spawns an owner places on the arena's map (static/owner-spawns.js, website#118), in the
// Settings editor's Spawns panel (static/owner-settings.js), against a stub zone: with the zone's
// Spawn:TeamN-X/Y/Radius settings and without them.
// Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "./dom.mjs";
import { spawnTeams, placeTeam, ringOf, within, spawnWords, isSpawnSetting } from "../../static/owner-spawns.js";
import { settingsEditor, panelOf } from "../../static/owner-settings.js";

const settle = async (n = 20) => { for (let i = 0; i < n; i++) await tick(); };
const int = (section, key, min, max, value = null, more = {}) => ({ section, key, type: { type: "int", min, max }, value, ...more });
const LVL = Buffer.from([10, 0xa0, 0, 1]).toString("base64"); // one wall tile

const SPAWNS = () => [
  int("Spawn", "Team0-X", 0, 1023, "100"), int("Spawn", "Team0-Y", 0, 1023, "200"), int("Spawn", "Team0-Radius", 0, 50, "5"),
  int("Spawn", "Team1-X", 0, 1023), int("Spawn", "Team1-Y", 0, 1023), int("Spawn", "Team1-Radius", 0, 50),
  int("Team", "MaxPerTeam", 1, 16, "8"),
];

function open(settings, { map = LVL } = {}) {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  let n = 0;
  const calls = [];
  const ask = async (op, args) => {
    calls.push({ op, args: structuredClone(args) });
    await tick();
    if (op === "get_map") return map ? { ok: true, data: { ok: { arena: args.arena, map: { name: "duel.lvl", size: 4, sha256: "aa", data: map } } } } : { ok: false, status: 409, data: { error: { zone_code: "no_map" } } };
    if (op === "set_arena_settings" && args.dry_run) return { ok: true, data: { ok: { changes: args.changes.map((c) => ({ ...c, from: null, to: c.value })), refused: [] } } };
    return { ok: true, data: { ok: {} } };
  };
  const sec = el("div");
  settingsEditor(sec, settings, {
    el, id: (p) => `${p}-${++n}`, name: "duel-pit", op: "set_arena_settings",
    button: (w, cls = "btn") => { const b = el("button", cls, w); b.type = "button"; return b; },
    status: () => el("p"), say: (node, t) => { node.textContent = t || ""; }, ask, refused: () => "",
  });
  const box = (k) => sec.all().find((e) => e.dataset.setting === k);
  const canvas = sec.querySelector(".sp-canvas");
  if (canvas) canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 1024 });
  return { sec, calls, box, canvas };
}

const at = (x, y) => ({ clientX: x + 0.5, clientY: y + 0.5, pointerId: 1 });

test("the teams the zone lets owners place, from Spawn:TeamN-X/Y/Radius", () => {
  const t = spawnTeams(SPAWNS());
  assert.deepEqual(t.map((x) => x.team), [0, 1]);
  assert.equal(t[0].radius.key, "Team0-Radius");
  assert.deepEqual(spawnTeams([int("Spawn", "Team2-X", 0, 1023), { section: "Spawn", key: "Team3-X", type: { type: "text", max: 4 } }]).map((x) => x.team), [2], "ints only");
  assert.deepEqual(spawnTeams([int("Misc", "Team0-X", 0, 1023)]), [], "only section Spawn");
  assert.ok(isSpawnSetting({ section: "spawn", key: "team0-radius" }));
  assert.equal(panelOf({ section: "Spawn", key: "Team0-X", group: "Teams" }), "Spawns", "kept together for the map");
});

test("a press places the team, a drag sizes the ring, always within the zone's limits", () => {
  const [t0] = spawnTeams(SPAWNS());
  assert.deepEqual(placeTeam(t0, [300, 400]), { X: "300", Y: "400" }, "a click keeps the radius");
  assert.deepEqual(placeTeam(t0, [300, 400], [303, 404]), { X: "300", Y: "400", Radius: "5" });
  assert.deepEqual(placeTeam(t0, [300, 400], [900, 400]), { X: "300", Y: "400", Radius: "50" }, "the radius at most its max");
  const tight = spawnTeams([int("Spawn", "Team0-X", 100, 200), int("Spawn", "Team0-Y", 100, 200)])[0];
  assert.deepEqual(placeTeam(tight, [900, 5], [910, 5]), { X: "200", Y: "100" }, "no radius setting, no radius; centre clamped");
  assert.equal(within(null, 2.6), 3);
});

test("a team's ring from the editor's values; none without X and Y", () => {
  const [t0, t1] = spawnTeams(SPAWNS());
  const v = { "Spawn:Team0-X": "100", "Spawn:Team0-Y": "200", "Spawn:Team0-Radius": "" };
  const value = (k) => v[k] ?? "";
  assert.deepEqual(ringOf(t0, value), { x: 100, y: 200, r: 0 });
  assert.equal(ringOf(t1, value), null);
  assert.equal(spawnWords(t1, null), "Team 1: no spawn of its own (the zone's default).");
  assert.equal(spawnWords(t0, { x: 100, y: 200, r: 1 }), "Team 0: tile 100, 200, radius 1 tile.");
});

test("with the keys: a Spawns panel on the arena's map; dragging fills the boxes, which stay editable", async () => {
  const { sec, calls, box, canvas } = open(SPAWNS());
  await settle();
  const panel = sec.all().find((e) => e.dataset.panel === "spawns");
  assert.ok(panel && panel.querySelector(".sp"), "the placer is in the Spawns panel");
  assert.deepEqual(calls.filter((c) => c.op === "get_map").map((c) => c.args), [{ arena: "duel-pit" }]);
  assert.equal(canvas.hidden, false);
  assert.match(sec.textContent, /Team 0: tile 100, 200, radius 5 tiles\./);
  assert.match(sec.textContent, /Team 1: no spawn of its own/);
  assert.doesNotMatch(sec.textContent, /doesn't let owners move team spawns/);

  await sec.button("Team 1").click();
  assert.equal(sec.button("Team 1").getAttribute("aria-pressed"), "true");
  await canvas.fire("pointerdown", at(512, 300));
  await canvas.fire("pointermove", at(520, 306));
  await canvas.fire("pointerup", at(520, 306));
  assert.equal(box("Spawn:Team1-X").value, "512");
  assert.equal(box("Spawn:Team1-Y").value, "300");
  assert.equal(box("Spawn:Team1-Radius").value, "10");
  assert.match(sec.textContent, /Team 1: tile 512, 300, radius 10 tiles\./);
  assert.equal(calls.filter((c) => c.op === "set_arena_settings").length, 0, "placing sends nothing");

  await box("Spawn:Team1-Radius").type_("12"); // still editable, and the list follows
  assert.match(sec.textContent, /Team 1: tile 512, 300, radius 12 tiles\./);
  await box("Spawn:Team1-Radius").type_("51");
  assert.match(sec.textContent, /From 0 to 50\./, "checked against the zone's limits");
  await box("Spawn:Team1-Radius").type_("12");
  await sec.querySelector("form").fire("submit");
  await settle();
  const sent = calls.find((c) => c.op === "set_arena_settings").args;
  assert.equal(sent.dry_run, true);
  assert.deepEqual(sent.changes, [
    { section: "Spawn", key: "Team1-X", value: "512" }, { section: "Spawn", key: "Team1-Y", value: "300" }, { section: "Spawn", key: "Team1-Radius", value: "12" },
  ]);
});

test("a click with no drag moves the spawn and keeps its radius", async () => {
  const { box, canvas } = open(SPAWNS());
  await settle();
  await canvas.fire("pointerdown", at(40, 50));
  await canvas.fire("pointerup", at(40, 50));
  assert.deepEqual(["X", "Y", "Radius"].map((p) => box(`Spawn:Team0-${p}`).value), ["40", "50", "5"]);
});

test("without the keys: no Spawns panel, and a note that the zone doesn't let owners move spawns", async () => {
  const { sec, calls } = open([int("Team", "MaxPerTeam", 1, 16, "8")]);
  await settle();
  assert.equal(sec.all().find((e) => e.dataset.panel === "spawns"), undefined);
  assert.match(sec.textContent, /Spawns: this zone doesn't let owners move team spawns\./);
  assert.equal(calls.filter((c) => c.op === "get_map").length, 0, "no map read");
});

test("when the map can't be read, the boxes still take the values", async () => {
  const { sec, canvas, box } = open(SPAWNS(), { map: null });
  await settle();
  assert.equal(canvas.hidden, true);
  assert.match(sec.textContent, /The arena's map could not be read, so type the values below\./);
  await box("Spawn:Team0-X").type_("300");
  assert.match(sec.textContent, /Team 0: tile 300, 200/);
});
