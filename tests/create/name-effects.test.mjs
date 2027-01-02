// The Name effects tab's model (name-effects-page.js): the particle budget, an effect's checks,
// new effects and the starts, the zone's settings and grant lines, the images a save writes, the
// preview's particles, and how the design, its runtime and the page carry the effects.
// Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  particleCount, emitterCount, nfxProblems, newEffect, STARTS, PER_NAME, nameEffectsConfig, nfxGrantLines,
  nfxSave, nfxImagesUsed, forTheZone, GLOW_PATH, DOT_PATH, isNfxFile, glowImage, dotImage, packImages, stepPreview, emitAt, pairOf, nfxList,
} from "../../static/create/name-effects-page.js";
import { decodePng } from "../../static/create/skin-art.js";
import { writeDesign, readDesign, RUNTIME_VERSION } from "../../static/create/design.js";
import { Editor, runtimeNeeded } from "../../static/create/editor.js";
import { BLANK_DESIGN } from "../../static/create/open.js";
import { startingDesign } from "../../static/create/new-design.js";
import { withScripts } from "../../static/create/files-page.js";

const fx = (over = {}) => ({ id: 1, name: "Embers", access: "free", ...structuredClone(STARTS.embers), ...over });

test("the particles an effect keeps alive: each emitter's rate times its longest life, summed", () => {
  assert.equal(particleCount(fx()), 8);
  assert.equal(emitterCount({ rate: 10, life: [2, 0.5] }), 20, "the longest life, in either place");
  assert.equal(emitterCount({ rate: 100, life: 1 }), 64, "a rate is held to 64, as the runtime holds it");
  assert.equal(emitterCount({ rate: 4, life: 9 }), 20, "a life to 5 seconds");
  assert.equal(emitterCount({ rate: 4 }), 4, "no life: the runtime's 0.5 to 1");
  assert.equal(particleCount({ emitters: [{ rate: 8, life: 1 }, { rate: 6, life: [0.5, 2] }] }), 20);
  assert.equal(particleCount({}), 0);
  assert.deepEqual(pairOf(3, 0, 5, 1, 1), [3, 3]);
  assert.deepEqual(pairOf(["x", 9], 0, 5, 1, 2), [1, 5]);
});

test("an effect's checks: its name for the settings, its id, its squad and the budget", () => {
  const fields = (f, all) => nfxProblems(f, all).map((p) => p.field);
  assert.deepEqual(nfxProblems(fx()), []);
  assert.deepEqual(fields(fx({ name: "" })), ["name"]);
  assert.deepEqual(fields(fx({ name: "x".repeat(33) })), ["name"]);
  assert.deepEqual(fields(fx({ name: " Flames" })), ["name"]);
  assert.deepEqual(fields(fx({ name: "Hot;Cold" })), ["name"]);
  assert.deepEqual(fields(fx({ name: "Flammé" })), ["name"]);
  assert.deepEqual(fields(fx({ name: "12" })), ["name"], "?nameeffect 12 would pick id 12");
  assert.deepEqual(fields(fx({ name: "Off" })), ["name"], "?nameeffect off goes plain");
  assert.deepEqual(fields(fx({ id: 0 })), ["id"]);
  assert.deepEqual(fields(fx({ id: 256 })), ["id"]);
  assert.deepEqual(fields(fx({ id: 1.5 })), ["id"]);
  const a = fx(), b = fx({ name: "Other" });
  assert.deepEqual(fields(a, [a, b]), ["id"]);
  assert.match(nfxProblems(a, [a, b])[0].message, /Effect id 1 is used twice/);
  assert.deepEqual(fields(fx({ access: undefined })), ["access"], "by hand, with no one to wear it");
  assert.deepEqual(fields(fx({ access: "everyone" })), ["access"]);
  assert.deepEqual(fields(fx({ access: "squad" })), ["squad"]);
  assert.deepEqual(fields(fx({ access: "squad", squad: "A=B" })), ["squad"]);
  assert.deepEqual(fields(fx({ access: "squad", squad: "Vanguard" })), []);
  assert.deepEqual(fields(fx({ access: "squad", squad: "#staff" })), ["squad"], "a line starting # is a directive");
  assert.deepEqual(fields(fx({ access: "squad", squad: "/dev" })), ["squad"], "and one starting / a comment");
  assert.match(nfxProblems(fx({ access: "squad", squad: "/dev" }))[0].message, /doesn't start with "#" or "\/"/);
  const v1 = fx({ id: 1, name: "One", access: "squad", squad: "Vanguard" }), v2 = fx({ id: 2, name: "Two", access: "squad", squad: "vanguard" });
  const v3 = fx({ id: 3, name: "Three", access: "squad", squad: "Vanguard" });
  assert.deepEqual(fields(v1, [v1, v2, v3]), [], "the first sets how the squad is written");
  assert.deepEqual(fields(v3, [v1, v2, v3]), [], "and one written the same way is fine");
  assert.deepEqual(fields(v2, [v1, v2, v3]), ["squad"]);
  assert.match(nfxProblems(v2, [v1, v2, v3])[0].message, /^Write the squad as Vanguard, as another effect does/);
  const n1 = fx({ id: 1, name: "Flames" }), n2 = fx({ id: 2, name: "flames" }), n3 = fx({ id: 3, name: "Frost" });
  assert.deepEqual(fields(n1, [n1, n2, n3]), ["name"], "names are read whatever their case");
  assert.deepEqual(fields(n2, [n1, n2, n3]), ["name"]);
  assert.deepEqual(fields(n3, [n1, n2, n3]), []);
  assert.match(nfxProblems(n2, [n1, n2, n3])[0].message, /^Another effect is called flames/);
  assert.deepEqual(forTheZone([n1, n2, n3]).held, ["Flames", "flames"], "neither goes in the settings until one is renamed");
  const over = fx({ emitters: [{ rate: 25, life: 1 }] });
  assert.deepEqual(fields(over), ["particles"]);
  assert.match(nfxProblems(over)[0].message, /25 particles alive on a name; the game draws at most 24/);
  assert.deepEqual(fields(fx({ emitters: [{ rate: 24, life: 1 }] })), [], "24 is within it");
  assert.deepEqual(fields({ id: 2, name: "Nothing", access: "free", emitters: [] }), ["particles"], "no glow and no emitters draws nothing");
  assert.deepEqual(fields({ id: 2, name: "Glow", access: "free", glow: { color: "#ffffff" }, emitters: [] }), []);
});

test("each start is within the budget and has no problems", () => {
  for (const [k, s] of Object.entries(STARTS)) {
    const f = { id: 1, access: "free", ...structuredClone(s) };
    assert.ok(particleCount(f) <= PER_NAME, k);
    assert.deepEqual(nfxProblems(f), [], k);
  }
});

test("a new effect takes the next free id and a name not taken; none past 255", () => {
  const d = { name_effects: [fx(), fx({ id: 3, name: "Sparkles" })] };
  const e = newEffect(d, "embers");
  assert.equal(e.id, 2);
  assert.equal(e.name, "Embers 2", "Embers is taken");
  assert.equal(newEffect(d, "frost").name, "Frost");
  assert.equal(newEffect(d, "smoke").glow, undefined, "smoke has no glow");
  assert.equal(newEffect(d, "nonsense").name, "Embers 2", "an unknown start is embers");
  assert.equal(newEffect({}, "embers").id, 1);
  assert.equal(newEffect({ name_effects: [fx({ id: 1, name: "embers" })] }, "embers").name, "Embers 2", "taken in any case");
  assert.equal(newEffect({ name_effects: [fx({ id: 1 }), fx({ id: 3, name: "embers 2" })] }, "embers").name, "Embers 3", "and its number too");
  const full = { name_effects: Array.from({ length: 255 }, (_, i) => fx({ id: i + 1 })) };
  assert.equal(newEffect(full), null);
  assert.deepEqual(nfxList({ name_effects: { 1: fx() } }), [], "a keyed table by hand is no list");
  assert.deepEqual(nfxList({ name_effects: [null, fx(), 3, "x", [1]] }).map((x) => x.id), [1], "a nil or a number in the list is no effect");
});

test("the zone's settings: [NameEffects] and [NameEffectSquads] as oss-server reads them, and the grant lines", () => {
  const list = [
    fx({ id: 1, name: "Flames", access: "free" }),
    fx({ id: 2, name: "Sparkles", access: "free" }),
    fx({ id: 6, name: "Orbit", access: "staff" }),
    fx({ id: 7, name: "Gold", access: "earned" }),
    fx({ id: 9, name: "Blue", access: "squad", squad: " Vanguard " }),
    fx({ id: 10, name: "Teal", access: "squad", squad: "Vanguard" }),
  ];
  assert.equal(nameEffectsConfig("myzone.fx", "0.2.0", list), [
    "; The pack must be offered too: in [Packs], Optional = myzone.fx 0.2.0",
    "[NameEffects]",
    "Pack = myzone.fx",
    "Effect1 = Flames",
    "Effect2 = Sparkles",
    "Effect6 = Orbit",
    "Effect7 = Gold",
    "Effect9 = Blue",
    "Effect10 = Teal",
    "Free = 1 2",
    "Staff = 6",
    "",
    "[NameEffectSquads]",
    "Vanguard = 9 10",
    "",
  ].join("\n"));
  assert.deepEqual(nfxGrantLines(list), ["?grant name-effect <player>:7"]);
  assert.doesNotMatch(nameEffectsConfig("a.b", "1.0.0", [fx({ access: "earned" })]), /Free|Staff|Squads/, "an earned effect is named, and given by grants alone");
  const mixed = [fx({ id: 1 }), fx({ id: 2, name: "Bad;Name" }), fx({ id: 3, name: "Open", access: undefined }), fx({ id: 4, name: "Busy", emitters: [{ rate: 40, life: 1 }] }), fx({ id: 0, name: "Zero" })];
  assert.deepEqual(forTheZone(mixed).listed.map((x) => x.id), [1, 4], "too many particles doesn't hold one back");
  assert.deepEqual(forTheZone(mixed).held, ["Bad;Name", "Open", "Zero"]);
});

test("a save writes the page's glow and dot only while an effect uses them, white so the game tints them", async () => {
  const other = { path: "assets/hud.png", data: new Uint8Array([1]) };
  const stale = { path: GLOW_PATH, data: new Uint8Array([9]) };
  assert.equal(await nfxSave({ elements: [] }, [other, stale]).then((f) => f.length), 2, "no list: the files as they are");
  const both = await nfxSave({ name_effects: [fx()] }, [other, stale]);
  assert.deepEqual(both.map((f) => f.path), ["assets/hud.png", GLOW_PATH, DOT_PATH]);
  const glow = await decodePng(both[1].data), dot = await decodePng(both[2].data);
  assert.deepEqual([glow.width, glow.height, dot.width, dot.height], [64, 24, 6, 6]);
  assert.deepEqual([...glow.data.subarray(0, 3)], [255, 255, 255]);
  const mid = (32 + 12 * 64) * 4;
  assert.ok(glow.data[mid + 3] > 200 && glow.data[3] < 10, "bright in the middle, clear at the corner");
  assert.deepEqual([...glow.data], [...glowImage().data]);
  assert.deepEqual([...dot.data], [...dotImage().data]);
  const none = await nfxSave({ name_effects: [fx({ glow: { color: "#fff" }, emitters: [{ rate: 1 }] })] }, [other, stale]);
  assert.deepEqual(none.map((f) => f.path), ["assets/hud.png"], "a box glow and squares use neither: the stale glow goes");
  // A tab image something else uses stays, as it is, while no effect uses it.
  const enc = (t) => new TextEncoder().encode(t);
  const byElement = await nfxSave({ name_effects: [], elements: [{ id: "g", kind: "image", asset: GLOW_PATH }] }, [other, stale]);
  assert.deepEqual(byElement, [other, stale], "a design element uses the glow");
  const script = { path: "scripts/main.lua", data: enc(`g.image("${DOT_PATH}", 0, 0)`) };
  const dotFile = { path: DOT_PATH, data: new Uint8Array([7]) };
  assert.deepEqual(await nfxSave({ name_effects: [] }, [script, dotFile]), [script, dotFile], "the pack's script names the dot");
  const commented = { path: "scripts/main.lua", data: enc(`-- g.image("${DOT_PATH}")`) };
  assert.deepEqual(await nfxSave({ name_effects: [] }, [commented, dotFile]), [commented], "in a comment it isn't used");
  const long = { path: "scripts/main.lua", data: enc(`--[[ g.image("${DOT_PATH}") ]] local x = 1`) };
  assert.deepEqual(await nfxSave({ name_effects: [] }, [long, dotFile]), [long], "nor in a long comment");
  const dashes = { path: "scripts/main.lua", data: enc(`local s = "-- " .. "${DOT_PATH}"`) };
  assert.deepEqual(await nfxSave({ name_effects: [] }, [dashes, dotFile]), [dashes, dotFile], "-- inside a string starts no comment");
  // What the page gives nfxSave: the pack's files with the scripts as they are in the editor.
  const edited = await nfxSave({ name_effects: [] }, withScripts([dotFile], { "scripts/main.lua": `g.image("${DOT_PATH}", 0, 0)` }));
  assert.ok(edited.includes(dotFile), "a script written in the editor keeps the dot");
  const opened = { path: "scripts/main.lua", data: enc(`g.image("${DOT_PATH}", 0, 0)`) };
  const since = await nfxSave({ name_effects: [] }, withScripts([opened, dotFile], { "scripts/main.lua": "-- no image now" }));
  assert.ok(!since.includes(dotFile), "and one that no longer names it lets it go, whatever the pack had when opened");
  const designer = { path: "scripts/designer/extra.lua", data: enc(`"${DOT_PATH}"`) };
  assert.deepEqual(await nfxSave({ name_effects: [] }, [designer, dotFile]), [designer], "the designer's own scripts don't count");
  const keptToo = await nfxSave({ name_effects: [fx()], elements: [{ id: "g", kind: "image", asset: GLOW_PATH }] }, [other, stale]);
  assert.deepEqual(keptToo.map((f) => f.path), ["assets/hud.png", GLOW_PATH, DOT_PATH]);
  assert.equal(keptToo[1], stale, "used by both: kept as it is, not drawn afresh");
  assert.deepEqual(nfxImagesUsed({ name_effects: [fx({ glow: null })] }), [DOT_PATH]);
  assert.ok(isNfxFile(DOT_PATH) && !isNfxFile("assets/name-effects/mine.png"), "only the page's two are the tab's");
  assert.deepEqual(packImages([{ path: "b.png" }, { path: "a.bmp" }, { path: "s.wav" }, { path: GLOW_PATH }, { path: "assets/skins/skin1.png" }]), ["a.bmp", "b.png"]);
});

test("the preview starts particles as they build up, never more than 24 alive, from the label's sides", async () => {
  const box = { x: 10, y: 20, w: 40, h: 12 };
  let seed = 1;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const state = { parts: [], acc: [], t: 0 };
  const big = fx({ emitters: [{ rate: 64, life: 5, speed: 0 }, { rate: 64, life: 5, speed: 0 }] });
  let most = 0;
  for (let i = 0; i < 60; i++) { stepPreview(state, big, box, 0.1, rnd); most = Math.max(most, state.parts.length); }
  assert.equal(most, 24);
  const one = { parts: [], acc: [], t: 0 };
  stepPreview(one, fx({ emitters: [{ rate: 10, life: 0.2, speed: 0 }] }), box, 0.5, rnd);
  assert.equal(one.parts.length, 5, "half a second at 10 a second");
  for (let i = 0; i < 5; i++) stepPreview(one, fx({ emitters: [] }), box, 0.1, rnd);
  assert.equal(one.parts.length, 0, "each lives its life, then goes");
  // Drag slows a particle as the client does, by e^(-drag × dt): at drag 20 over a tenth of a
  // second, to e^-2 of its speed, not to nothing.
  const slow = { parts: [], acc: [], t: 0 };
  stepPreview(slow, fx({ emitters: [{ rate: 10, life: 5, speed: 100, angle: 0, drag: 20 }] }), box, 0.1, rnd);
  const p = slow.parts[0];
  stepPreview(slow, fx({ emitters: [] }), box, 0.1, rnd);
  assert.ok(Math.abs(p.vx - 100 * Math.exp(-2)) < 1e-9, `${p.vx}`);
  const src = await readFile(new URL("../../static/create/name-effects-page.js", import.meta.url), "utf8");
  assert.match(src, /const side = \(p\.dot \? 6 : 4\) \* s;/, "drawn at the client's size, in HUD units like the label");
  for (let i = 0; i < 50; i++) {
    const [ax, ay] = emitAt("above", box, rnd);
    assert.ok(ay === 20 && ax >= 10 && ax <= 50);
    const [, by] = emitAt("below", box, rnd);
    assert.equal(by, 32);
    const [sx] = emitAt("sides", box, rnd);
    assert.ok(sx === 10 || sx === 50);
    const [rx, ry] = emitAt("around", box, rnd);
    assert.ok(rx === 10 || rx === 50 || ry === 20 || ry === 32, `on the edge: ${rx}, ${ry}`);
  }
});

test("design.lua keeps the effects; a design with one needs runtime 1.11.0 and moves to it", () => {
  const d = { ...structuredClone(BLANK_DESIGN), name_effects: [fx()] };
  const back = readDesign(writeDesign(d));
  assert.ok(back.ok, back.message);
  assert.deepEqual(back.design.name_effects, d.name_effects);
  assert.equal(runtimeNeeded(d), "1.11.0");
  assert.equal(RUNTIME_VERSION, "1.11.1");
  assert.notEqual(runtimeNeeded({ ...BLANK_DESIGN, name_effects: [] }), "1.11.0", "an empty list draws nothing");
  const ed = new Editor({ ...structuredClone(BLANK_DESIGN), runtime: "1.2.0" });
  ed.change((x) => { x.name_effects = [fx()]; });
  assert.equal(ed.design.runtime, RUNTIME_VERSION);
});

test("a cosmetic start has a list for name effects, and the page wires the tab", async () => {
  assert.deepEqual(startingDesign("cosmetic").name_effects, []);
  assert.equal(startingDesign("blank").name_effects, undefined);
  const html = await readFile(new URL("../../templates/create2.html", import.meta.url), "utf8");
  assert.match(html, /id="e-tab-nfx"[^>]*data-tab="nfx"[^>]*aria-controls="n-view">Name effects</);
  assert.match(html, /<section class="[^"]*" id="n-view" hidden aria-labelledby="n-title">/);
  assert.ok(html.indexOf('id="e-tab-skins"') < html.indexOf('id="e-tab-nfx"'), "beside Skins");
  const src = await readFile(new URL("../../static/create/editor-page.js", import.meta.url), "utf8");
  assert.match(src, /const tabFilesWith = async \(design\) => nfxSave\(design, \[\.\.\.withScripts\(await skinFilesWith\(design\), ed\.scripts\)\]\);/);
  assert.equal(src.split("await tabFilesWith(design)").length - 1, 2, "a save and the stage's pack both write the tab's images");
  assert.equal(src.split("withScripts(await skinFilesWith").length - 1, 1, "nothing writes the skins' files past the Name effects tab");
  assert.match(src, /\$\("n-view"\)\.hidden = t !== "nfx";/);
  assert.match(src, /skinsReady = skinsView\.open\(\);\n    nfxView\.open\(\);/, "a repaired design.lua opens the tab again too");
});
