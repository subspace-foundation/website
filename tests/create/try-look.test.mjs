// "Try the look" (website#559): the text forms set_look gets, slider rounding, what the owner and a
// player may set, the client's dropped keys, the values kept in this browser, and the strip on the
// DOM stand-in (dom.mjs). Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { page, installDocument } from "./dom.mjs";
import { loadLook } from "../../static/create/look.js";
import { TomlFloat } from "../../static/create/toml.js";
import {
  textForm, numberText, roundFor, settingsFor, checkTried, lookToTry, valueNow, shows, droppedFor,
  readTried, writeTried, TRIED_PREFIX, createTryLook,
} from "../../static/create/try-look.js";

const F = (n) => new TomlFloat(n);
const ROWS = [
  { key: "team_colors", type: "color", name: "Team colours", per_team: 2, default: ["#F5D04A", "#4AA8F5"], player: true },
  { key: "title", type: "text", name: "Title", default: "GO {team}", tokens: ["team"] },
  { key: "size", type: "scale", name: "Size", player: true },
  { key: "loud", type: "volume", name: "Loud", player: true },
  { key: "count", type: "int", name: "Count", min: 0, max: 10, step: 2, default: 4 },
  { key: "speed", type: "number", name: "Speed", min: F(0), max: F(10), default: F(1.5), unit: "m/s" },
  { key: "show", type: "bool", name: "Banner on" },
  { key: "style", type: "choice", name: "Style", choices: [{ id: "neon", name: "Neon" }, { id: "flat", name: "Flat" }], show_if: { key: "show", equals: true } },
  { key: "skin", type: "variant", name: "Skin", from: "ships" },
  { key: "where", type: "anchor", name: "Where", default: { anchor: "br", dx: -16, dy: 8 } },
];
const VARIANTS = [{ set: "ships", id: "red", name: "Red", dir: "v/red" }, { set: "ships", id: "blue", name: "Blue", dir: "v/blue" }];
const LOOK = loadLook(ROWS, VARIANTS, ["v/red/a.png", "v/blue/a.png"]);
const S = Object.fromEntries(LOOK.settings.map((s) => [s.key, s]));

test("the look the tests use loads without a problem", () => {
  assert.deepEqual(LOOK.problems, []);
  assert.equal(LOOK.settings.length, ROWS.length);
});

test("each type's value goes in the text form a zone writes (pack-format, look values)", () => {
  assert.equal(textForm(S.team_colors, ["#f5d04a", "#112233aa"]), "#F5D04A;#112233AA", "per team, upper-case, joined by ;");
  assert.equal(textForm(S.title, "GO {team}"), "GO {team}");
  assert.equal(textForm(S.count, 6), "6");
  assert.equal(textForm(S.loud, 0), "0");
  assert.equal(textForm(S.speed, F(1.5)), "1.5");
  assert.equal(textForm(S.speed, 2), "2", "no trailing zeros");
  assert.equal(textForm(S.speed, 0.1 + 0.2), "0.3", "at most 6 digits after the point");
  assert.equal(textForm(S.speed, -0.000001), "-0.000001", "no exponent");
  assert.equal(textForm(S.size, F(1)), "1");
  assert.equal(textForm(S.size, 1.25), "1.25");
  assert.equal(textForm(S.show, true), "1");
  assert.equal(textForm(S.show, false), "0");
  assert.equal(textForm(S.style, "flat"), "flat");
  assert.equal(textForm(S.skin, "blue"), "blue");
  assert.equal(textForm(S.where, { anchor: "br", dx: 0, dy: 0 }), "br", "an anchor alone when both offsets are 0");
  assert.equal(textForm(S.where, { anchor: "br", dx: -16, dy: 8 }), "br,-16,8");
  assert.equal(textForm(S.where, { anchor: "tl", dx: 0, dy: 5 }), "tl,0,5");
  assert.equal(numberText(F(1e9), 6), "1000000000");
});

test("a control's number is rounded to a value of its kind before it is sent", () => {
  assert.equal(roundFor(S.count, 3), 4, "an int in whole steps from its min");
  assert.equal(roundFor(S.count, 2.9), 2);
  assert.equal(roundFor({ type: "int", min: 1, step: 2 }, 4), 5, "steps count from min, not from 0");
  assert.equal(roundFor({ type: "int", min: -5, step: 5 }, -3), -5);
  assert.equal(roundFor(S.loud, 33.6), 34, "a whole volume");
  assert.equal(roundFor(S.size, "1.1500000000000001"), 1.15, "a slider's float to 2 digits for a scale");
  assert.equal(roundFor(S.speed, 0.1 + 0.2), 0.3, "6 digits for a number");
  assert.equal(roundFor(S.speed, "1.23456789"), 1.234568);
  assert.equal(roundFor(S.speed, ""), null, "an empty box is no number, not 0");
  assert.equal(roundFor(S.speed, "  "), null);
  assert.equal(roundFor(S.speed, "abc"), null);
  assert.equal(roundFor(S.speed, Infinity), null);
});

test("the arena's owner may set every setting; a player only the player ones", () => {
  assert.deepEqual(settingsFor(LOOK.settings, "owner").map((s) => s.key), ROWS.map((r) => r.key));
  assert.deepEqual(settingsFor(LOOK.settings, "player").map((s) => s.key), ["team_colors", "size", "loud"]);
});

test("tried values are checked against the look as it is now", () => {
  assert.deepEqual(checkTried(S.team_colors, [], ["#aabbcc", "#112233"]), ["#AABBCC", "#112233"]);
  assert.equal(checkTried(S.team_colors, [], ["#aabbcc"]), null, "one value too few for per_team 2");
  assert.equal(checkTried(S.team_colors, [], "#aabbcc"), null, "a per_team value is a list");
  assert.equal(checkTried(S.count, [], [4]), null, "a list for a setting that isn't per_team");
  assert.equal(checkTried(S.count, [], 3), null, "not a whole step");
  assert.equal(checkTried(S.count, [], 12), null, "past max");
  assert.equal(checkTried(S.skin, LOOK.variants, "green"), null, "no such variant");
  assert.deepEqual(checkTried(S.where, [], { anchor: "mc", dx: 3, dy: 0 }), { anchor: "mc", dx: 3, dy: 0 });
});

test("set_look gets the role's tried values in text form, and stale ones are named, not sent", () => {
  const tried = {
    team_colors: ["#aabbcc", "#112233"], count: 6, speed: 2.5, show: true, where: { anchor: "tl", dx: 4, dy: 0 },
    gone: 1, title: 7, size: 3,
  };
  assert.deepEqual(lookToTry(LOOK, tried, "owner"), {
    json: { team_colors: "#AABBCC;#112233", count: "6", speed: "2.5", show: "1", where: "tl,4,0" },
    stale: ["gone", "title", "size"],
  });
  assert.deepEqual(lookToTry(LOOK, tried, "player"), {
    json: { team_colors: "#AABBCC;#112233" },
    stale: ["gone", "title", "size"],
  }, "as a player only player settings go; the stale list is the same");
  assert.deepEqual(lookToTry(LOOK, {}, "owner"), { json: {}, stale: [] });
  // A look with a problem has no settings: every tried value is kept but none is sent.
  assert.deepEqual(lookToTry({ settings: [], variants: [] }, { count: 6 }, "owner"), { json: {}, stale: ["count"] });
});

test("a setting's value now is its tried value while that is valid, and show_if follows it", () => {
  assert.equal(valueNow(S.count, [], { count: 8 }), 8);
  assert.equal(valueNow(S.count, [], { count: 9 }), 4, "an invalid tried value: the default");
  assert.equal(valueNow(S.count, [], {}), 4);
  assert.equal(shows(S.style, LOOK, {}), false, "show is false by default");
  assert.equal(shows(S.style, LOOK, { show: true }), true);
  assert.equal(shows(S.count, LOOK, {}), true, "no show_if");
});

test("the client's report names the keys dropped for this pack", () => {
  const report = [{ pack_id: "other", dropped: ["x"] }, { pack_id: "me", dropped: ["count", 3, "skin"] }];
  assert.deepEqual(droppedFor(report, "me"), ["count", "skin"]);
  assert.deepEqual(droppedFor([{ pack_id: "me", dropped: [] }], "me"), []);
  assert.equal(droppedFor(report, "nobody"), null);
  assert.equal(droppedFor({ pack_id: "me" }, "me"), null, "not a list");
  assert.equal(droppedFor([null, { pack_id: "me" }], "me"), null, "no dropped list");
});

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}

test("tried values are kept in this browser per pack; the defaults as the owner keep nothing", () => {
  const st = memoryStorage();
  assert.deepEqual(readTried(st, "p"), { role: "owner", values: {} });
  writeTried(st, "p", { role: "player", values: { size: 1.5 } });
  assert.deepEqual(readTried(st, "p"), { role: "player", values: { size: 1.5 } });
  assert.deepEqual(readTried(st, "q"), { role: "owner", values: {} }, "another pack's are its own");
  writeTried(st, "p", { role: "player", values: {} });
  assert.ok(st.map.has(TRIED_PREFIX + "p"), "a player's role is kept even with no values");
  writeTried(st, "p", { role: "owner", values: {} });
  assert.ok(!st.map.has(TRIED_PREFIX + "p"));
  st.setItem(TRIED_PREFIX + "p", "{not json");
  assert.deepEqual(readTried(st, "p"), { role: "owner", values: {} }, "unreadable: the defaults");
  st.setItem(TRIED_PREFIX + "p", JSON.stringify({ role: "boss", values: [1] }));
  assert.deepEqual(readTried(st, "p"), { role: "owner", values: {} });
  st.setItem(TRIED_PREFIX + "p", JSON.stringify({ role: "boss", values: { a: 1 } }));
  assert.deepEqual(readTried(st, "p"), { role: "owner", values: { a: 1 } }, "an unknown role is the owner");
  const throws = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("full"); }, removeItem() { throw new Error("denied"); } };
  assert.deepEqual(readTried(throws, "p"), { role: "owner", values: {} });
  writeTried(throws, "p", { role: "player", values: {} });
  writeTried(null, "p", { role: "player", values: {} });
});

// ---- the strip --------------------------------------------------------------------------------

let undo = () => {};
after(() => undo());

function strip({ look = LOOK, storage = memoryStorage(), packId = "me", support = "sent", browserSliders = false } = {}) {
  undo();
  const { $, el: plain, body } = page(["e-try"]);
  const el = browserSliders ? sliderEl(plain) : plain;
  undo = installDocument(body);
  const sent = [];
  const pack = { id: packId };
  const view = createTryLook({
    host: $("e-try"), el, look: () => look, packId: () => pack.id, storage,
    send: (json) => { if (support === "sent") sent.push(json); return support; },
  });
  view.render();
  const host = $("e-try");
  return { view, host, sent, storage, pack, $, status: () => host.all().find((e) => e.id === "e-try-status").textContent };
}
const byLabel = (host, label) => host.labelled(label);

// A range input as a browser keeps one: setting its value fits it to the min, max and step it has
// at that moment (0, 100 and 1 until they are set), so a value set before them can move.
function sliderEl(el) {
  return (tag, props = {}, ...kids) => {
    if (tag !== "input" || props.type !== "range") return el(tag, props, ...kids);
    const e = el(tag, {}, ...kids);
    const range = { min: 0, max: 100, step: 1 };
    let value = "50";
    for (const k of ["min", "max", "step"]) Object.defineProperty(e, k, { get: () => range[k], set: (x) => { range[k] = Number(x); }, configurable: true });
    Object.defineProperty(e, "value", {
      get: () => value,
      set: (x) => {
        const n = Math.min(range.max, Math.max(range.min, Number(x)));
        const fitted = range.min + Math.round((n - range.min) / range.step) * range.step;
        value = String(Number(Math.min(range.max, fitted).toFixed(6)));
      },
      configurable: true,
    });
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") e.className = v;
      else if (k.includes("-")) e.setAttribute(k, v);
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e[k] = v;
    }
    return e;
  };
}
const button = (host, text) => host.all().find((e) => e.tagName === "BUTTON" && e.textContent === text);

test("the strip shows a control for each setting the owner may set, from the defaults", () => {
  const { host } = strip();
  assert.equal(byLabel(host, "Count").value, "4");
  assert.equal(byLabel(host, "Speed").value, "1.5");
  assert.equal(byLabel(host, "Size").value, "1");
  assert.equal(byLabel(host, "Size").type, "range");
  assert.equal(byLabel(host, "Loud").value, "100");
  assert.equal(byLabel(host, "Banner on").checked, false);
  assert.equal(byLabel(host, "Style"), null, "hidden by its show_if while the banner is off");
  assert.equal(byLabel(host, "Skin").value, "red", "a variant set's first variant");
  assert.equal(byLabel(host, "Where").value, "br");
  assert.equal(byLabel(host, "Where: across").value, "-16");
  assert.equal(byLabel(host, "Team colours, team 0").value, "#f5d04a");
  assert.equal(byLabel(host, "Team colours, team 1").value, "#4aa8f5");
  assert.equal(button(host, "Reset to the defaults").disabled, true, "nothing tried yet");
  assert.ok(host.textContent.includes("m/s"), "a number's unit");
});

test("a changed control sends the tried values, keeps them, and offers the default back", async () => {
  const { host, sent, storage } = strip();
  const count = byLabel(host, "Count");
  count.value = "7";
  await count.fire("change");
  assert.deepEqual(sent.at(-1), { count: "8" }, "rounded to a whole step");
  assert.deepEqual(readTried(storage, "me").values, { count: 8 });
  assert.equal(byLabel(host, "Count").value, "8", "the box shows what was sent");
  assert.ok(button(host, "Reset to the defaults").disabled === false);
  const show = byLabel(host, "Banner on");
  show.checked = true;
  await show.fire("change");
  assert.deepEqual(sent.at(-1), { count: "8", show: "1" });
  assert.ok(byLabel(host, "Style"), "the banner's style shows once it is on");
  await byLabel(host, "Count: back to the default").fire("click");
  assert.deepEqual(sent.at(-1), { show: "1" });
  assert.equal(byLabel(host, "Count").value, "4");
});

test("a per_team colour sends every team, the other teams as they were", async () => {
  const { host, sent } = strip();
  const t1 = byLabel(host, "Team colours, team 1");
  t1.value = "#112233";
  await t1.fire("change");
  assert.deepEqual(sent.at(-1), { team_colors: "#F5D04A;#112233" });
  const t0 = byLabel(host, "Team colours, team 0");
  t0.value = "#abcdef";
  await t0.fire("input");
  assert.deepEqual(sent.at(-1), { team_colors: "#ABCDEF;#112233" });
  // Still moving: the same picker, not a rebuilt one, so the picker stays open.
  assert.equal(byLabel(host, "Team colours, team 0"), t0);
  t0.value = "#abcde0";
  await t0.fire("input");
  assert.deepEqual(sent.at(-1), { team_colors: "#ABCDE0;#112233" }, "a second move keeps team 1");
  // Team 1 set while team 0's picker is still open (no rebuild between): team 0's move stays.
  const t1again = byLabel(host, "Team colours, team 1");
  t1again.value = "#445566";
  await t1again.fire("change");
  assert.deepEqual(sent.at(-1), { team_colors: "#ABCDE0;#445566" });
});

test("a slider shows a tried value off its min's whole steps, as its value is set after its range", () => {
  const storage = memoryStorage();
  writeTried(storage, "me", { role: "owner", values: { size: 2, loud: 37 } });
  const { host } = strip({ storage, browserSliders: true });
  assert.equal(byLabel(host, "Size").value, "2", "not fitted to 0.5's whole steps (1.5 or 2.5)");
  assert.equal(byLabel(host, "Loud").value, "37");
});

test("a slider sends as it moves without rebuilding, rounded, and rebuilds once let go", async () => {
  const { host, sent } = strip();
  const size = byLabel(host, "Size");
  size.value = "1.1500000000000001";
  await size.fire("input");
  assert.deepEqual(sent.at(-1), { size: "1.15" });
  assert.equal(byLabel(host, "Size"), size, "not rebuilt mid-drag");
  assert.ok(host.textContent.includes("1.15"), "the slider's readout");
  await size.fire("change");
  assert.notEqual(byLabel(host, "Size"), size, "rebuilt once let go");
  assert.equal(sent.length, 1, "the same values aren't sent twice");
});

test("a value that isn't one of the setting is named and not sent", async () => {
  const { host, sent } = strip();
  const speed = byLabel(host, "Speed");
  speed.value = "11";
  await speed.fire("change");
  assert.deepEqual(sent, []);
  assert.ok(host.textContent.includes("Not a value of this setting"));
  speed.value = "";
  await speed.fire("change");
  assert.deepEqual(sent, [], "an empty box isn't 0");
  const title = byLabel(host, "Title");
  title.value = "a { b";
  await title.fire("change");
  assert.deepEqual(sent, []);
  title.value = "GO";
  await title.fire("change");
  assert.deepEqual(sent.at(-1), { title: "GO" });
  assert.ok(!host.textContent.includes("Not a value of this setting"));
});

test("an anchor's place and offsets send its text form", async () => {
  const { host, sent } = strip();
  const where = byLabel(host, "Where");
  where.value = "tc";
  await where.fire("change");
  assert.deepEqual(sent.at(-1), { where: "tc,-16,8" });
  const dx = byLabel(host, "Where: across");
  dx.value = "0";
  await dx.fire("change");
  const dy = byLabel(host, "Where: down");
  dy.value = "0";
  await dy.fire("change");
  assert.deepEqual(sent.at(-1), { where: "tc" });
  const far = byLabel(host, "Where: down");
  far.value = "300";
  await far.fire("change");
  assert.deepEqual(sent.at(-1), { where: "tc" }, "past 200 isn't sent");
});

test("as a player only the player settings show and go; the owner's tried values wait", async () => {
  const { host, sent, storage } = strip();
  const count = byLabel(host, "Count");
  count.value = "6";
  await count.fire("change");
  await button(host, "As a player").fire("click");
  assert.deepEqual(sent.at(-1), {}, "the owner's count isn't a player's to set");
  assert.equal(byLabel(host, "Count"), null);
  assert.ok(byLabel(host, "Size"));
  assert.equal(button(host, "As a player").getAttribute("aria-pressed"), "true");
  assert.ok(host.textContent.includes("client's own Look page wins"), "a player's own value wins over a tried one");
  assert.equal(readTried(storage, "me").role, "player");
  await button(host, "As the owner").fire("click");
  assert.deepEqual(sent.at(-1), { count: "6" });
});

test("Reset goes back to the defaults on the stage and forgets the tried values", async () => {
  const { host, sent, storage } = strip();
  const count = byLabel(host, "Count");
  count.value = "6";
  await count.fire("change");
  await button(host, "Reset to the defaults").fire("click");
  assert.deepEqual(sent.at(-1), {});
  assert.equal(byLabel(host, "Count").value, "4");
  assert.equal(storage.getItem(TRIED_PREFIX + "me"), null);
  assert.equal(button(host, "Reset to the defaults").disabled, true);
});

test("the tried values outlast the page and go to a newly started client; each pack has its own", async () => {
  const storage = memoryStorage();
  writeTried(storage, "me", { role: "owner", values: { count: 2 } });
  writeTried(storage, "you", { role: "owner", values: { count: 10 } });
  const { view, sent, host, pack } = strip({ storage });
  assert.equal(byLabel(host, "Count").value, "2");
  view.restarted();
  assert.deepEqual(sent, [{ count: "2" }]);
  view.apply();
  assert.equal(sent.length, 1, "unchanged: not sent again");
  view.restarted();
  assert.equal(sent.length, 2, "a new client gets them again");
  pack.id = "you";
  view.render();
  assert.equal(byLabel(host, "Count").value, "10");
  view.apply();
  assert.deepEqual(sent.at(-1), { count: "10" });
});

test("a changed look sends what is still valid and names what isn't", async () => {
  let look = LOOK;
  const storage = memoryStorage();
  writeTried(storage, "me", { role: "owner", values: { count: 8, skin: "blue" } });
  undo();
  const { $, el, body } = page(["e-try"]);
  undo = installDocument(body);
  const sent = [];
  const view = createTryLook({ host: $("e-try"), el, look: () => look, packId: () => "me", storage, send: (j) => { sent.push(j); return "sent"; } });
  view.restarted();
  assert.deepEqual(sent.at(-1), { count: "8", skin: "blue" });
  look = loadLook(ROWS.map((r) => (r.key === "count" ? { ...r, max: 6 } : r)), VARIANTS, ["v/red/a.png", "v/blue/a.png"]);
  view.apply();
  assert.deepEqual(sent.at(-1), { skin: "blue" });
  view.render();
  const status = $("e-try").all().find((e) => e.id === "e-try-status").textContent;
  assert.match(status, /Not sent, as the look has changed: count\./);
  assert.deepEqual(readTried(storage, "me").values, { count: 8, skin: "blue" }, "kept until reset");
});

test("the client's dropped keys are shown, and a client without set_look says so", () => {
  const a = strip();
  a.view.report([{ pack_id: "me", dropped: ["count"] }, { pack_id: "other", dropped: ["x"] }]);
  assert.match(a.status(), /The client dropped count: it draws its default\./);
  a.view.report([{ pack_id: "me", dropped: ["count", "skin"] }]);
  assert.match(a.status(), /dropped count, skin: they draw their default/);
  a.view.report([{ pack_id: "me", dropped: [] }]);
  assert.equal(a.status(), "");
  const b = strip({ support: "unsupported" });
  b.view.restarted();
  assert.match(b.status(), /can't try looks: it has no set_look/);
});

test("with no look settings, or none a player's, the strip says where to add them", async () => {
  const none = strip({ look: { settings: [], variants: [], problems: [] } });
  assert.match(none.host.textContent, /no look settings: add them in the Look tab/);
  const owner = loadLook(ROWS.filter((r) => !r.player), VARIANTS, ["v/red/a.png", "v/blue/a.png"]);
  const s = strip({ look: owner });
  await button(s.host, "As a player").fire("click");
  assert.match(s.host.textContent, /None of the pack's settings is a player's/);
});
