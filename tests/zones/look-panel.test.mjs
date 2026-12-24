// Unit tests for the shared Look panel (static/look-editor.js showLookPanel, website#548): the
// "Look of" picker, the editor for the picked target, and the ops its caller hands it.
// Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "./dom.mjs";
import { lookRows, showLookPanel } from "../../static/look-editor.js";

const settle = async (n = 20) => { for (let i = 0; i < n; i++) await tick(); };
const S = (o) => ({ group: null, help: null, player: false, per_team: null, show_if: null, ...o });
/** An invented beacon HUD's look. */
const LOOK = {
  variants: [
    { set: "frame", id: "plain", name: "Plain", description: null, dir: "frames/plain", preview: null },
    { set: "frame", id: "glow", name: "Glow", description: null, dir: "frames/glow", preview: null },
  ],
  settings: [
    S({ key: "frame", type: "variant", name: "Frame", group: "Style", from: "frame", default: "plain" }),
    S({ key: "accent", type: "color", name: "Accent", group: "Colours", palette: null, default: "#46E0EE" }),
  ],
};

function panelFor(more = {}) {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const say = (node, text, kind = "err") => { node.textContent = text || ""; node.dataset.kind = text ? kind : ""; };
  const calls = [];
  const panel = el("div");
  const kit = {
    el, say, label: "Beacon HUD", look: LOOK, rows: lookRows(LOOK, { staff: true }),
    targets: ["north", "south"],
    values: { zone: { "look.accent": "#112233" }, south: { "look.frame": "glow" } },
    check: async (target, settings) => { calls.push({ op: "check", target, settings }); return { ok: true, data: { ok: { changes: [] } } }; },
    save: async (target, settings) => { calls.push({ op: "save", target, settings }); return { ok: true, data: { ok: {} } }; },
    reread: async () => null,
    refused: () => "The zone said no.",
    ...more,
  };
  const out = showLookPanel(panel, kit);
  return { panel, calls, out };
}
const editor = (panel) => panel.querySelector(".lk");
const rowOf = (panel, key) => editor(panel).all().find((e) => e.dataset.key === key);
const picked = (panel, key) => rowOf(panel, key).all().find((e) => e.type === "radio" && e.checked)?.value;
const hex = (panel) => rowOf(panel, "accent").all().find((e) => e.className.includes("lk-hex"));
const pick = async (panel, t) => { const p = panel.querySelector("#fx-look-target"); p.value = t; await p.fire("change"); };
async function apply(panel) {
  await editor(panel).button("Save…").click();
  await settle();
  await editor(panel).querySelector(".lk-review").button("Apply").click();
  await settle();
}

test("a picker per target; each target starts from its own values, else the zone's", async () => {
  const { panel, out } = panelFor();
  const p = panel.querySelector("#fx-look-target");
  assert.ok(p, "more than one target: a picker");
  assert.deepEqual(p.querySelectorAll("option").map((o) => o.value), ["north", "south"]);
  assert.equal(p.value, "north", "the first target to start");
  assert.deepEqual(panel.children, [out.head, out.box]);
  assert.equal(picked(panel, "frame"), "plain", "north has none of its own: the pack's default");
  assert.equal(hex(panel).value, "#112233", "else the zone's value");
  await pick(panel, "south");
  assert.equal(picked(panel, "frame"), "glow", "south's own");
  assert.equal(panel.querySelectorAll(".lk").length, 1, "one editor, for the picked target");
});

test("the preview and the write go to the picked target, with the settings changed", async () => {
  const { panel, calls } = panelFor();
  await pick(panel, "south");
  await hex(panel).type_("#000000");
  await apply(panel);
  assert.deepEqual(calls, [
    { op: "check", target: "south", settings: { "look.accent": "#000000" } },
    { op: "save", target: "south", settings: { "look.accent": "#000000" } },
  ]);
  assert.match(editor(panel).textContent, /Applied\. Players in the arena see the new look now\./);
});

test("after a write the panel takes what reread gives; null keeps what it had", async () => {
  const fresh = { zone: { "look.accent": "#445566" }, north: { "look.frame": "glow" } };
  let next = fresh;
  let reads = 0;
  const { panel } = panelFor({ reread: async () => { reads++; return next; } });
  await hex(panel).type_("#000000");
  await apply(panel);
  assert.equal(reads, 1);
  await pick(panel, "south");
  assert.equal(picked(panel, "frame"), "plain", "south has none of its own now");
  assert.equal(hex(panel).value, "#445566", "the zone's new value");
  await pick(panel, "north");
  assert.equal(picked(panel, "frame"), "glow", "north's new own value");
  next = null;
  await hex(panel).type_("#010203");
  await apply(panel);
  assert.equal(reads, 2);
  await pick(panel, "south");
  assert.equal(hex(panel).value, "#445566", "a null reread keeps the values it had");
  next = {};
  await hex(panel).type_("#010203");
  await apply(panel);
  await pick(panel, "north");
  assert.equal(picked(panel, "frame"), "plain", "a record with no values: none of north's own");
  assert.equal(hex(panel).value, "#46E0EE", "and no zone value: the pack's default");
});

test("one target, or none: no picker, and the zone's own values against the pack's defaults", async () => {
  for (const targets of [["zone"], []]) {
    const { panel, calls } = panelFor({ targets });
    assert.equal(panel.querySelector("#fx-look-target"), null, `${JSON.stringify(targets)}: no picker`);
    assert.equal(hex(panel).value, "#112233", "the zone's own");
    await hex(panel).type_("#000000");
    await apply(panel);
    assert.deepEqual(calls.map((c) => c.target), ["zone", "zone"]);
  }
});

test("a picker id of its caller's own", () => {
  const { panel } = panelFor({ pickId: "zp-look-target" });
  assert.equal(panel.querySelector("#fx-look-target"), null);
  const p = panel.querySelector("#zp-look-target");
  assert.ok(p);
  assert.equal(panel.querySelector("label").getAttribute("for"), "zp-look-target");
});
