import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadLook, lookScalar, lookRoom, settingsToml, variantsToml, tomlValue, LOOK_ROOM } from "../../static/create/look.js";
import { readToml, TomlFloat } from "../../static/create/toml.js";
import { openPack, rewriteManifest, rewriteProblem, packBytes } from "../../static/create/open.js";
import { tomlString } from "../../static/create/manifest.js";
import { sha256Hex } from "../../static/create/core.js";
import { writeZip, byteOrder } from "../../static/create/zip.js";

const enc = new TextEncoder();

// The spec's vectors, a float (2.0) kept a float as Python's json keeps it.
const floats = (key, v, ctx) => (typeof v === "number" && ctx && /[.eE]/.test(ctx.source) ? new TomlFloat(v) : v);
const vectors = JSON.parse(readFileSync(new URL("../vectors/look/look.json", import.meta.url), "utf8"), floats);

test("the spec's look vectors: each table's first problem, or what the pack offers", () => {
  assert.equal(vectors.spec_version, "0.5.0");
  assert.equal(vectors.cases.length, 88);
  for (const c of vectors.cases) {
    const { setting, variant, files } = c.input;
    assert.deepEqual(loadLook(setting, variant, files), c.expect.ok, c.id);
  }
});

test("TOML floats stay floats when asked, so an int setting refuses a min of 1.0", () => {
  const read = (text) => readToml(text, { floats: true }).value;
  assert.ok(read("a = 1.0").a instanceof TomlFloat);
  assert.equal(read("a = 1").a, 1);
  assert.equal(readToml("a = 1.0").value.a, 1, "plain numbers otherwise");
  assert.equal(read("a = 2.5").a + 1, 3.5, "it is a number");
  const look = (min) => loadLook(read(`[[setting]]\nkey = "n"\ntype = "int"\nname = "N"\ndefault = 1\nmin = ${min}`).setting, null, []);
  assert.deepEqual(look("1").problems, []);
  assert.deepEqual(look("1.0").problems.map((p) => p.code), ["setting_range"]);
  const scale = loadLook(read('[[setting]]\nkey = "s"\ntype = "scale"\nname = "S"\nmax = 2').setting, null, []);
  assert.deepEqual(scale.problems, [], "a scale's range may be a whole number");
  const step = loadLook(read('[[setting]]\nkey = "n"\ntype = "int"\nname = "N"\ndefault = 0\nstep = 2.0').setting, null, []);
  assert.deepEqual(step.problems.map((p) => p.where), ["setting.1.step"], "an int's step is whole");
});

test("the room a look takes in the settings store, at worst", () => {
  const read = (text) => loadLook(readToml(text, { floats: true }).value.setting, null, []).settings;
  const room = (text) => lookRoom(read(text));
  assert.deepEqual(room('[[setting]]\nkey = "on"\ntype = "bool"\nname = "On"'), { keys: 1, bytes: 7 + 1 });
  assert.deepEqual(room('[[setting]]\nkey = "c"\ntype = "color"\nname = "C"\ndefault = "#ffffff"\nper_team = 8'), { keys: 1, bytes: 6 + 8 * 9 + 7 });
  assert.deepEqual(room('[[setting]]\nkey = "t"\ntype = "text"\nname = "T"\ndefault = ""\nmax = 64'), { keys: 1, bytes: 6 + 64 });
  // The spec's worst: a per_team number of 8 teams, 135 bytes, with a key of 24.
  const worst = room(`[[setting]]\nkey = "${"k".repeat(24)}"\ntype = "number"\nname = "N"\ndefault = 0\nper_team = 8`);
  assert.deepEqual(worst, { keys: 1, bytes: 29 + 135 });
  assert.equal(LOOK_ROOM.bytes, 32 * (29 + 135));
  // Every other type at its widest text form, after "look.k" (6 bytes).
  const V = [{ set: "sky", id: "a", name: "A", dir: "d" }, { set: "sky", id: "longer-id", name: "L", dir: "d" }, { set: "hud", id: "x".repeat(32), name: "X", dir: "d" }];
  const one = (row) => lookRoom(loadLook([{ key: "k", name: "K", ...row }], V, ["d/f"]).settings, V).bytes - 6;
  assert.equal(one({ type: "int", default: 0 }), "-2147483648".length);
  assert.equal(one({ type: "int", default: 5, min: 0, max: 99 }), 2);
  assert.equal(one({ type: "number", default: 0 }), 16);
  assert.equal(one({ type: "scale" }), "0.50".length);
  assert.equal(one({ type: "volume" }), "100".length);
  assert.equal(one({ type: "choice", choices: [{ id: "a", name: "A" }, { id: "three", name: "T" }] }), 5);
  assert.equal(one({ type: "variant", from: "sky" }), "longer-id".length, "the set's own ids only");
  assert.equal(one({ type: "anchor", default: { anchor: "tl" } }), "tl,-200,-200".length);
  assert.equal(one({ type: "color", default: "#FFFFFF" }), "#RRGGBBAA".length);
  assert.equal(one({ type: "color", default: "#FFFFFF", palette: ["#FFFFFF", "#000000"] }), 7);
  assert.equal(one({ type: "bool", per_team: 3 }), 3 * 1 + 2);
});

test("a value checked against its setting", () => {
  const s = { type: "text", max: 8, tokens: ["team"] };
  assert.equal(lookScalar(s, [], "{team} 1"), "{team} 1");
  assert.equal(lookScalar(s, [], "{player}"), null, "a token it doesn't take");
  assert.equal(lookScalar(s, [], "ééééé"), null, "8 bytes at most, not characters");
  assert.equal(lookScalar({ type: "color", palette: null }, [], "#aabbcc"), "#AABBCC");
  assert.deepEqual(lookScalar({ type: "anchor" }, [], { anchor: "tl" }), { anchor: "tl", dx: 0, dy: 0 });
});

// ---- writing [[setting]] and opened packs ---------------------------------------------------

const HASH = [["scripts/main.lua", "f".repeat(64)]];
const exact = (text) => {
  const r = readToml(text, { floats: true });
  assert.equal(r.ok, true, r.message);
  return r.value;
};

test("settingsToml writes each row so it reads back the same, floats as floats", () => {
  const rows = [
    { key: "teams", type: "color", name: "Team \"colours\"", per_team: 2, default: ["#FF0000", "#0000FF"], palette: ["#FF0000", "#0000FF"] },
    { key: "size", type: "scale", name: "Size", min: new TomlFloat(0.5), max: new TomlFloat(2), default: 1.25, player: true },
    { key: "mode", type: "choice", name: "Mode", choices: [{ id: "a", name: "A" }, { id: "b-2", name: "B" }], future_field: { deep: [1, new TomlFloat(3)] } },
    { key: "where", type: "anchor", name: "Where", default: { anchor: "tl", dx: -4, dy: 0 }, show_if: { key: "mode", equals: "a" }, "odd key": "x" },
    { key: "gone", type: "bool", name: "Gone", help: undefined },
  ];
  const text = settingsToml(rows);
  assert.match(text, /^\n\[\[setting\]\]\nkey = "teams"\ntype = "color"\nname = "Team \\"colours\\""\npalette = /);
  assert.match(text, /^max = 2\.0$/m, "a whole float keeps its point");
  assert.match(text, /^default = 1\.25$/m);
  assert.ok(!/help/.test(text), "an unset field is left out");
  const back = exact(text).setting;
  assert.equal(back.length, 5);
  assert.ok(back[1].max instanceof TomlFloat && back[1].min instanceof TomlFloat);
  assert.deepEqual(back[2].future_field.deep.map(Number), [1, 3], "a field the creator doesn't know is kept");
  assert.ok(back[2].future_field.deep[1] instanceof TomlFloat);
  assert.equal(back[3]["odd key"], "x");
  assert.deepEqual(loadLook(back, null, []).problems, []);
  assert.equal(settingsToml([]), "");
  assert.equal(tomlValue(new TomlFloat(Infinity)), "inf");
  assert.equal(tomlValue(7), "7");
});

test("rewriteManifest replaces the settings wherever they were written, and keeps the rest", () => {
  const text = [
    'pack_id = "a.b"',
    'setting = [{ key = "old", type = "bool", name = "Old" }]',
    'help = """',
    '[[setting]] is not a header inside a string',
    '"""',
    "",
    "[[variant]]",
    'set = "sky"',
    'id = "blue"',
    'name = "Blue"',
    'dir = "assets/sky/blue"',
    "",
    "# the look",
    "[[setting]]",
    'key = "older"',
    'type = "choice"',
    'name = "Older"',
    "choices = [",
    '  { id = "x", name = "X" },',
    "]",
    "[setting.show_if]",
    'key = "a"',
    "equals = true",
    "",
    '[[ "setting" ]]',
    'key = "quoted"',
    "",
    "[owner]",
    "settings.size = { min = 1.0 }",
    "setting = \"a key of [owner], not the look's\"",
    "",
    "[files]",
    '"x" = "1"',
  ].join("\n");
  const rows = [{ key: "size", type: "scale", name: "Size" }];
  const out = rewriteManifest(text, { setting: rows }, HASH);
  const back = exact(out);
  assert.deepEqual(back.setting, [{ key: "size", type: "scale", name: "Size" }]);
  assert.equal(back.help, "[[setting]] is not a header inside a string\n");
  assert.deepEqual(back.variant, [{ set: "sky", id: "blue", name: "Blue", dir: "assets/sky/blue" }]);
  assert.ok(back.owner.settings.size.min instanceof TomlFloat, "the owner's float stays a float");
  assert.equal(back.owner.setting, "a key of [owner], not the look's", "a setting key inside another table stays");
  assert.deepEqual(back.files, { "scripts/main.lua": "f".repeat(64) });
  assert.match(out, /# the look\n\n\[owner\]/, "comments before a dropped table stay, and the blank line heading the next");
  assert.equal(rewriteProblem(text, { setting: rows }, HASH, out), "");
  // None left: no [[setting]] at all.
  const none = exact(rewriteManifest(text, { setting: [] }, HASH));
  assert.equal(none.setting, undefined);
  assert.equal(exact(rewriteManifest(text, { setting: null }, HASH)).setting, undefined);
  // Comments at the end of a dropped table that head the next one stay with it; one a dropped
  // key follows goes with its table.
  const mid = [
    'pack_id = "a.b"', "", "[[setting]]", 'key = "a"', "# about b, in the dropped table", 'type = "bool"', 'name = "A"', "",
    "# Owner limits: keep sizes small", "[owner]", "x = 1", "", "[files]",
  ].join("\n");
  const midOut = rewriteManifest(mid, { setting: [] }, HASH);
  assert.match(midOut, /\n\n# Owner limits: keep sizes small\n\[owner\]\nx = 1\n/);
  assert.doesNotMatch(midOut, /about b/);
  assert.equal(rewriteProblem(mid, { setting: [] }, HASH, midOut), "");
  // Files written as a top-level key go as [files] does, so they aren't written twice.
  for (const form of ['files = { "old" = "1" }', 'files.old = "1"', '"files" = {}']) {
    const was = `pack_id = "a.b"\n${form}\n`;
    const now = rewriteManifest(was, { pack_id: "c.d" }, HASH);
    assert.deepEqual(exact(now).files, { "scripts/main.lua": "f".repeat(64) }, form);
    assert.equal(now.match(/files/g).length, 1, form);
  }
  // [files] in any header form goes, and comments after the last dropped table go with it.
  for (const form of ['["files"]', "[ files ] # hashes", "[files.more]"]) {
    const was = `pack_id = "a.b"\n\n[owner]\nx = 1\n\n${form}\n"old" = "1"\n# trailing, the dropped table's\n`;
    const now = rewriteManifest(was, { pack_id: "c.d" }, HASH);
    assert.deepEqual(exact(now).files, { "scripts/main.lua": "f".repeat(64) }, form);
    assert.doesNotMatch(now, /old|trailing/, form);
    assert.equal(rewriteProblem(was, { pack_id: "c.d" }, HASH, now), "", form);
  }
  // Not given: the author's settings are kept as they were.
  const kept = rewriteManifest(text, { pack_id: "c.d" }, HASH);
  assert.equal(kept.includes('key = "older"'), true);
});

test("a rewrite that wouldn't read back as the manifest said is refused", async () => {
  const text = 'pack_id = "a.b"\nversion = "1.0.0"\n\n[files]\n';
  assert.equal(rewriteProblem(text, { pack_id: "c.d" }, HASH, 'pack_id = "c.d"\nversion = "1.0.0"\n[files]\n"scripts/main.lua" = "' + "f".repeat(64) + '"\n'), "");
  assert.equal(rewriteProblem(text, { pack_id: "c.d" }, HASH, 'pack_id = "c.d"\n[files]\n"scripts/main.lua" = "' + "f".repeat(64) + '"\n'),
    'its "version" would not read back as it was');
  assert.match(rewriteProblem(text, {}, HASH, "pack_id = \n"), /would not read as TOML \(line 1/);
  assert.equal(rewriteProblem(text, { setting: [{ key: "n", type: "number", name: "N", default: 0.5 }] }, HASH,
    rewriteManifest(text, { setting: [{ key: "n", type: "number", name: "N", default: 0.5 }] }, HASH)), "", "0.5 reads back as a float");
  const files = '[files]\n"scripts/main.lua" = "' + "f".repeat(64) + '"\n';
  // A float that would come back a whole number, or a whole number a float.
  assert.equal(rewriteProblem('x = 2.0\n[files]\n', {}, HASH, `x = 2\n${files}`), 'its "x" would not read back as it was');
  assert.equal(rewriteProblem('x = 2\n[files]\n', {}, HASH, `x = 2.0\n${files}`), 'its "x" would not read back as it was');
  // A key more in a table.
  assert.equal(rewriteProblem('[owner]\na = 1\n[files]\n', {}, HASH, `[owner]\na = 1\nb = 2\n${files}`), 'its "owner" would not read back as it was');
  // A manifest that doesn't read now: no rewrite can be said to keep it.
  assert.match(rewriteProblem("pack_id = \n", {}, HASH, `pack_id = "a"\n${files}`), /^it doesn't read as TOML now \(line 1: /);
  // No settings left: none expected.
  const had = 'pack_id = "a.b"\n[[setting]]\nkey = "k"\ntype = "bool"\nname = "K"\n[files]\n';
  assert.equal(rewriteProblem(had, { setting: [] }, HASH, rewriteManifest(had, { setting: [] }, HASH)), "");
  // packBytes won't write a manifest that doesn't read back: here a quoted key the rewrite doesn't
  // take for the one it sets, so it would be written twice.
  const report = { manifestText: '"pack_id" = "a.b"\n', manifest: {}, files: [], bytes: new Uint8Array() };
  await assert.rejects(packBytes(report, { files: [], set: { pack_id: "c.d" } }),
    /^Error: manifest\.toml can't be rewritten safely: it would not read as TOML \(line 3: "pack_id" is set twice\), so the pack is left as it was$/);
});

test("checks the spec's vectors don't reach: a step past 1e9, a show_if on itself", () => {
  const one = (row) => loadLook([row], null, []).problems.map((p) => p.message);
  assert.deepEqual(one({ key: "n", type: "number", name: "N", default: 0, step: 2000000000 }), ["setting 1 step is not valid for a number setting."]);
  assert.deepEqual(one({ key: "n", type: "number", name: "N", default: 0, step: 1000000000 }), []);
  assert.deepEqual(one({ key: "b", type: "bool", name: "B", show_if: { key: "b", equals: true } }),
    ["setting 1 show_if must name another setting that is a bool, choice or variant, and one of its values."]);
  const onTeams = loadLook([{ key: "t", type: "bool", name: "T", per_team: 2 }, { key: "b", type: "bool", name: "B", show_if: { key: "t", equals: true } }], null, []);
  assert.deepEqual(onTeams.problems.map((p) => p.message), ["setting 2 show_if must name another setting that is a bool, choice or variant, and one of its values."]);
});

test("tomlValue writes what TOML reads: nan and inf, and leaves unset fields of a table out", () => {
  assert.equal(tomlValue(new TomlFloat(NaN)), "nan");
  assert.equal(tomlValue(new TomlFloat(-Infinity)), "-inf");
  assert.equal(tomlValue(Infinity), "inf");
  assert.equal(tomlValue({ key: "a", equals: undefined }), '{ key = "a" }');
  assert.equal(tomlValue({}), "{}");
  // -0 as typed, so it reads back as it was (String(-0) is "0").
  assert.equal(tomlValue(-0), "-0");
  assert.equal(tomlValue(new TomlFloat(-0)), "-0.0");
  const zeros = 'z = 1\n[files]\n';
  for (const v of [-0, new TomlFloat(-0)]) {
    const rows = [{ key: "n", type: "number", name: "N", default: v }];
    assert.equal(rewriteProblem(zeros, { setting: rows }, HASH, rewriteManifest(zeros, { setting: rows }, HASH)), "", String(v));
  }
  assert.equal(tomlValue(new TomlFloat(1e21)), "1e+21");
  assert.ok(readToml(`x = ${tomlValue(new TomlFloat(1e21))}`, { floats: true }).value.x instanceof TomlFloat);
});

// A pack whose manifest has `look` (TOML) before [files].
async function lookPack(look, extraFiles = []) {
  const files = [{ path: "scripts/main.lua", data: enc.encode("function on_load() end\n") }, ...extraFiles]
    .sort((a, b) => byteOrder(a.path, b.path));
  const hashes = [];
  for (const f of files) hashes.push(`${tomlString(f.path)} = "${await sha256Hex(f.data)}"`);
  const manifest = ['pack_id = "someone.look"', 'version = "1.0.0"', "api_version = 2", 'name = "Look"',
    'description = "A look."', 'authors = ["Someone"]', look, "", "[files]", ...hashes, ""].join("\n");
  return writeZip([{ path: "manifest.toml", data: enc.encode(manifest) }, ...files]);
}

test("the opened-pack report says what look a pack has, or why the game leaves it out", async () => {
  const sky = (id) => ({ path: `assets/sky/${id}/stars.png`, data: new Uint8Array([1]) });
  const variants = '[[variant]]\nset = "sky"\nid = "blue"\nname = "Blue"\ndir = "assets/sky/blue"\n\n[[variant]]\nset = "sky"\nid = "red"\nname = "Red"\ndir = "assets/sky/red"\n';
  const good = await openPack(await lookPack(`${variants}\n[[setting]]\nkey = "sky"\ntype = "variant"\nname = "Sky"\nfrom = "sky"\n\n[[setting]]\nkey = "size"\ntype = "scale"\nname = "Size"\nmax = 1.5\n`, [sky("blue"), sky("red")]));
  assert.equal(good.ok, true);
  assert.ok(good.checks.some((c) => c.ok && c.text === "Look: 2 settings, 2 variants in 1 set, each within the pack format"), JSON.stringify(good.checks));
  assert.equal(good.look.settings.length, 2);
  assert.ok(good.look.setting[1].max instanceof TomlFloat, "the rows keep their floats");

  // A variant folder that isn't there: no variants, so no setting that picks one; the pack still loads.
  const bad = await openPack(await lookPack(`${variants}\n[[setting]]\nkey = "sky"\ntype = "variant"\nname = "Sky"\nfrom = "sky"\n`, [sky("blue")]));
  assert.equal(bad.ok, true, "a bad look doesn't fail the pack");
  const notes = bad.checks.filter((c) => c.note).map((c) => c.text);
  assert.deepEqual(notes, [
    'Look: variant 2 dir "assets/sky/red" is not a folder of the pack. As it is, the game loads the pack without its variants.',
    'Look: setting 1 from "sky" names no variant set of the pack. As it is, the game loads the pack without its look settings.',
  ]);

  const plain = await openPack(await lookPack(""));
  assert.ok(!plain.checks.some((c) => c.text.startsWith("Look")), "a pack with no look says nothing of one");
  assert.deepEqual(plain.look, { setting: null, variant: null, variants: [], settings: [], problems: [] });
});

test("variantsToml writes the spec's field order, then fields it doesn't know, as they came", () => {
  const rows = [
    { dir: "assets/sky/blue", name: "Blue", id: "blue", set: "sky", future: [1, 2], preview: "assets/sky/blue/p.png" },
    { set: "sky", id: "red", name: "Red \"giant\"", description: "Warm.", dir: "assets/sky/red", preview: undefined },
  ];
  const text = variantsToml(rows);
  assert.equal(text, [
    "", "[[variant]]", 'set = "sky"', 'id = "blue"', 'name = "Blue"', 'dir = "assets/sky/blue"', 'preview = "assets/sky/blue/p.png"', "future = [1, 2]",
    "", "[[variant]]", 'set = "sky"', 'id = "red"', 'name = "Red \\"giant\\""', 'description = "Warm."', 'dir = "assets/sky/red"',
  ].join("\n"));
  assert.deepEqual(readToml(text).value.variant, [rows[0], { set: "sky", id: "red", name: "Red \"giant\"", description: "Warm.", dir: "assets/sky/red" }]);
  assert.equal(variantsToml([]), "");
});

test("rewriteManifest replaces the variants wherever they were written, before the settings, and keeps the rest", () => {
  const text = [
    'pack_id = "a.b"',
    'variant = [{ set = "old", id = "x", name = "X", dir = "d" }]',
    "",
    "# the sky",
    '[["variant"]]',
    'set = "sky"',
    'id = "blue"',
    'name = "Blue" # its name',
    'dir = "assets/sky/blue"',
    "",
    "# the settings, kept",
    "[[setting]]",
    'key = "k"',
    'type = "bool"',
    'name = "K"',
    "",
    "[[ variant ]]",
    'set = "sky"',
    'id = "red"',
    'name = "Red"',
    'dir = "assets/sky/red"',
    "",
    "[files]",
    '"a" = "00"',
  ].join("\n");
  const variant = [{ set: "night", id: "dark", name: "Dark", dir: "assets/night/dark" }];
  const out = rewriteManifest(text, { variant }, [["x", "11"]]);
  const back = readToml(out, { floats: true });
  assert.equal(back.ok, true, back.message);
  assert.deepEqual(back.value.variant, variant);
  assert.deepEqual(back.value.setting, [{ key: "k", type: "bool", name: "K" }], "the settings, not set, are kept as written");
  assert.deepEqual(back.value.files, { x: "11" });
  assert.match(out, /# the settings, kept\n\[\[setting\]\]/, "a comment heading a kept table stays with it");
  assert.doesNotMatch(out, /# its name|old|"red"/, "the old variants go, and the comments inside them");
  assert.ok(out.indexOf("[[variant]]") < out.indexOf("[files]"));
  assert.equal(rewriteProblem(text, { variant }, [["x", "11"]], out), "");
  // Both set: the variants come before the settings.
  const both = rewriteManifest(text, { variant, setting: [{ key: "n", type: "bool", name: "N" }] }, []);
  assert.ok(both.indexOf("[[variant]]") < both.indexOf("[[setting]]"));
  assert.equal(readToml(both).value.setting.length, 1);
  // None left: the pack has no [[variant]] at all.
  const none = rewriteManifest(text, { variant: [] }, []);
  assert.equal("variant" in readToml(none).value, false);
  assert.equal(rewriteProblem(text, { variant: [] }, [], none), "");
});

test("an opened pack saved with new variants and their files opens with them, its settings as written", async () => {
  const blue = { path: "assets/sky/blue/stars.png", data: new Uint8Array([1]) };
  const r = await openPack(await lookPack([
    '[[variant]]\nset = "sky"\nid = "blue"\nname = "Blue"\ndir = "assets/sky/blue"',
    '[[setting]]\nkey = "sky"\ntype = "variant"\nfrom = "sky"\nname = "Sky" # which sky',
  ].join("\n\n"), [blue]));
  const red = { path: "assets/sky/red/stars.png", data: new Uint8Array([2]) };
  const variant = [...r.look.variant, { set: "sky", id: "red", name: "Red", dir: "assets/sky/red", preview: "assets/sky/red/stars.png" }];
  const again = await openPack(await packBytes(r, { files: [...r.files, red], set: { variant } }));
  assert.equal(again.ok, true);
  assert.deepEqual(again.look.variant, variant);
  assert.deepEqual(again.look.problems, []);
  assert.deepEqual(again.look.variants.map((v) => v.id), ["blue", "red"]);
  assert.match(again.manifestText, /name = "Sky" # which sky/, "the settings' own lines, comments and all");
});

test("an opened pack saved with new settings keeps its variants, and opens with the settings", async () => {
  const sky = { path: "assets/sky/blue/stars.png", data: new Uint8Array([1]) };
  const r = await openPack(await lookPack('[[variant]]\nset = "sky"\nid = "blue"\nname = "Blue"\ndir = "assets/sky/blue"\nfuture = 1\n', [sky]));
  const rows = [{ key: "accent", type: "color", name: "Accent", default: "#00FF88", player: true }];
  const again = await openPack(await packBytes(r, { set: { setting: rows } }));
  assert.equal(again.ok, true);
  assert.deepEqual(again.look.setting, rows);
  assert.equal(again.look.variant[0].future, 1, "a field of the variant the creator doesn't know is kept");
  assert.deepEqual(again.look.problems, []);
});
