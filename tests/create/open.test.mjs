// Tests for opening any pack in the pack creator: the TOML and zip readers, the opened-pack
// report, a design on top, writing an opened pack back out, and packs kept in the browser.
// Run: node --test tests/create/
import { readFile } from "node:fs/promises";
import { Editor } from "../../static/create/editor.js";
import { editorFiles } from "../../static/create/editor-page.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readToml } from "../../static/create/toml.js";
import { readZip } from "../../static/create/unzip.js";
import { writeZip } from "../../static/create/zip.js";
import { buildPack, sha256Hex } from "../../static/create/core.js";
import { writeManifest } from "../../static/create/manifest.js";
import { designerFiles, DESIGN_PATH, RUNTIME_PATH, MAIN_PATH, RUNTIME_VERSION } from "../../static/create/design.js";
import { TONES, wavBytes, soundPath } from "../../static/create/sounds.js";
import { ogg } from "./ogg.mjs";
import { openPack, ownPackId, addDesignOnTop, rewriteManifest, packBytes, ON_TOP_LINES, BLANK_DESIGN } from "../../static/create/open.js";
import { packStore, memoryBackend, savedWhen } from "../../static/create/store.js";

const enc = new TextEncoder();
const dec = new TextDecoder();
const meta = (extra = {}) => ({
  pack_id: "someone.neon-hud", version: "1.2.0", name: "Neon HUD", description: "A HUD.",
  authors: ["Someone"], license: "GPL-2.0-or-later", homepage: "", ...extra,
});
const lua = { path: "scripts/main.lua", data: enc.encode("function on_load()\nend\n") };
const chime = { path: soundPath("chime"), data: wavBytes(TONES.chime.make()) };

async function pack(files, extra = {}) {
  const r = await buildPack({ meta: meta(extra), files });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  return r.zip;
}

// ---- TOML ------------------------------------------------------------------------------------

test("readToml reads what manifests use", () => {
  const r = readToml(`# top
pack_id = "a.b"   # trailing
version = '1.0.0'
api_version = 2
cosmetic = true
authors = [
  "One",
  "Two", # comment
]
scale = 1.5e1
dotted.key = "x"
point = { x = 1, y = -2 }
long = """
line one
line \\"two\\""""

[[ship_sheet]]
id = 7
asset = "assets/ship-7.png"

[[ship_sheet]]
id = 8
asset = "assets/ship-8.png"

[files]
"scripts/main.lua" = "ab"
`);
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.value, {
    pack_id: "a.b", version: "1.0.0", api_version: 2, cosmetic: true, authors: ["One", "Two"], scale: 15,
    dotted: { key: "x" }, point: { x: 1, y: -2 }, long: 'line one\nline "two"',
    ship_sheet: [{ id: 7, asset: "assets/ship-7.png" }, { id: 8, asset: "assets/ship-8.png" }],
    files: { "scripts/main.lua": "ab" },
  });
});

test("readToml refuses with a line number", () => {
  for (const [src, line, re] of [
    ['a = "open', 1, /not closed/],
    ["a = 1\na = 2", 2, /set twice/],
    ["[t]\nx = 1\n[t]", 3, /defined twice/],
    ["a = 1 2", 1, /after a value/],
    ["a = 1979-05-27", 1, /dates/],
    ["\n\n= 3", 3, /expected a key/],
  ]) {
    const r = readToml(src);
    assert.equal(r.ok, false, src);
    assert.equal(r.line, line, src);
    assert.match(r.message, re);
  }
});

// ---- zip -------------------------------------------------------------------------------------

test("readZip reads stored and deflated entries back", async () => {
  const files = [{ path: "a.txt", data: enc.encode("x".repeat(5000)) }, { path: "b/c.bin", data: new Uint8Array([1, 2, 3]) }];
  for (const deflate of [undefined, async () => null]) {
    const zip = await writeZip(files, deflate ? { deflate } : {});
    const r = await readZip(zip);
    assert.equal(r.ok, true, r.message);
    assert.deepEqual(r.files.map((f) => [f.path, f.data.length]), [["a.txt", 5000], ["b/c.bin", 3]]);
    assert.deepEqual(r.files[1].data, files[1].data);
  }
});

test("readZip refuses what isn't a readable pack zip", async () => {
  assert.match((await readZip(enc.encode("hello"))).message, /^The pack is not a readable zip archive\.$/);
  const zip = await writeZip([{ path: "a.txt", data: enc.encode("hello hello") }], { deflate: async () => null });
  const at = dec.decode(zip).indexOf("hello hello"); // a.txt's data, stored
  const bad2 = zip.slice();
  bad2[at] ^= 0xff;
  assert.match((await readZip(bad2)).message, /a\.txt is damaged: its contents do not match the zip directory\./);
  const enc1 = zip.slice();
  const cd = dec.decode(zip).lastIndexOf("PK\x01\x02");
  enc1[cd + 8] |= 1; // the encrypted flag in the central directory
  assert.match((await readZip(enc1)).message, /encrypted or uses a compression method other than stored or deflate/);
});

// ---- opening a pack ----------------------------------------------------------------------------

test("a Lua pack opens as files, with every check passing", async () => {
  const r = await openPack(await pack([lua, chime]));
  assert.equal(r.ok, true, JSON.stringify(r.checks));
  assert.equal(r.kind, "lua");
  assert.equal(r.meta.pack_id, "someone.neon-hud");
  assert.equal(r.meta.license, "GPL-2.0-or-later");
  assert.equal(r.mainLines, 3);
  assert.equal(r.mainIsText, true);
  const latin = await openPack(await pack([{ path: lua.path, data: new Uint8Array([0x2d, 0x2d, 0x20, 0xe9, 0x0a]) }]));
  assert.equal(latin.mainIsText, false); // so "Add a design on top" isn't offered
  assert.deepEqual(r.checks.map((c) => c.ok), [true, true, true, true, true]);
  assert.match(r.checks[2].text, /^Limits: .* of 4 MiB, 3 of 256 files$/);
  assert.equal(r.checks[3].text, "Sounds: 1 WAV, each one the client reads");
  assert.equal(r.checks[4].text, "Sound limits: every sound within the pack format's channels, sample rates and 10 seconds");
});

test("an opened pack's sounds are held to the pack format's sound limits, Ogg Vorbis too", async () => {
  // With an .ogg added as the designer adds one (packBytes; buildPack's own path check predates Ogg).
  const withFiles = async (files) => {
    const base = await openPack(await pack([lua], { api_version: 2 }));
    return openPack(await packBytes(base, { files: [...base.files, ...files] }));
  };
  const theme = { path: "sounds/theme.ogg", data: ogg({ samples: 44100 * 60 }) };
  const good = await withFiles([chime, theme]);
  const soundChecks = (r) => r.checks.filter((c) => /^(Sound|sounds\/)/.test(c.text)).map((c) => [c.note ? "note" : c.ok ? "pass" : "fail", c.text]);
  // A long track plays as music; as a sound it's cut at 10 s, which a note says. The pack still
  // loads, so it opens.
  assert.deepEqual(soundChecks(good), [
    ["pass", "Sounds: 1 WAV and 1 Ogg Vorbis, each one the client reads"],
    ["note", "Sound limits: sounds/theme.ogg: A sound plays at most 10 seconds and is cut off after that; music plays a track of any length."],
  ]);
  assert.equal(good.ok, true);
  assert.deepEqual(good.sounds.map((x) => [x.path, x.ok, x.plays, x.seconds]),
    [["sounds/chime.wav", true, true, good.sounds[0].seconds], ["sounds/theme.ogg", true, true, 60]]);
  // Within every limit, it says so; only where it ran: an .ogg that gives no length isn't "10 seconds".
  assert.deepEqual(soundChecks(await withFiles([chime])), [
    ["pass", "Sounds: 1 WAV, each one the client reads"],
    ["pass", "Sound limits: every sound within the pack format's channels, sample rates and 10 seconds"]]);
  assert.deepEqual(soundChecks(await withFiles([{ path: "sounds/first.ogg", data: ogg().subarray(0, 58) }]))[1],
    ["pass", "Sound limits: every sound within the pack format's channels and sample rates"]);
  // One outside the channels plays nothing: a note that says what to do, and the pack still opens.
  // One the decoder can't read at all fails, as a bad WAV always has.
  const wide = await withFiles([{ path: "sounds/wide.ogg", data: ogg({ channels: 6 }) }]);
  assert.deepEqual(soundChecks(wide), [
    ["pass", "Sounds: 1 Ogg Vorbis, each one the client reads"],
    ["note", "Sound limits: sounds/wide.ogg: A pack's sounds are mono or stereo: save this as 1 or 2 channels. As it is, it plays nothing."]]);
  assert.equal(wide.ok, true);
  assert.equal(wide.sounds[0].plays, false);
  const opus = await withFiles([{ path: "sounds/opus.ogg", data: ogg({ head: new TextEncoder().encode("OpusHead".padEnd(30, "\0")) }) }]);
  assert.deepEqual(soundChecks(opus), [
    ["fail", "sounds/opus.ogg: This is Ogg Opus. Sounds and music play Ogg Vorbis: export it as Ogg Vorbis and try again."]]);
  assert.equal(opus.ok, false);
});

test("an opened pack lists what its own Lua plays, and the files it names that aren't there", async () => {
  const main = { path: "scripts/main.lua", data: enc.encode("oss.sound('sounds/chime.wav')\r\noss.music('sounds/gone.ogg')\r\noss.sound(name)\n") };
  const helper = { path: "scripts/lib/fx.lua", data: enc.encode("-- oss.sound('sounds/no.wav')\noss.sound('sounds/fx.wav')\n") };
  const r = await openPack(await pack([main, helper, chime]));
  assert.deepEqual(r.luaSounds.map((c) => [`${c.path}:${c.line}`, `oss.${c.fn}(${c.arg})`, c.missing]), [
    ["scripts/lib/fx.lua:2", "oss.sound('sounds/fx.wav')", true],
    ["scripts/main.lua:1", "oss.sound('sounds/chime.wav')", false],
    ["scripts/main.lua:2", "oss.music('sounds/gone.ogg')", true],
    ["scripts/main.lua:3", "oss.sound(name)", false],
  ]);
  assert.deepEqual((await openPack(await pack([lua]))).luaSounds, [], "none in a pack whose Lua plays nothing");
});

test("a designer pack opens as a design", async () => {
  const files = designerFiles({ ...BLANK_DESIGN, elements: [{ id: "t", kind: "text", text: "hi" }] }, "-- runtime");
  const r = await openPack(await pack(files, { api_version: 2 }));
  assert.equal(r.kind, "design");
  assert.equal(r.design.elements[0].id, "t");
});

test("a broken design still opens, as files, and says why", async () => {
  const files = [lua, { path: DESIGN_PATH, data: enc.encode("return { x = os.exit() }") }];
  const r = await openPack(await pack(files));
  assert.equal(r.ok, true); // the client would still load it
  assert.equal(r.kind, "lua");
  assert.match(r.designProblem, /design\.lua line 1: .*only plain values/);
  // A design of named fields where the editor and the runtime walk a list opens as files too.
  const named = [lua, { path: DESIGN_PATH, data: enc.encode("return {\n  format = 1,\n  elements = { a = { id = 'a', kind = 'text' } },\n}") }];
  const n = await openPack(await pack(named));
  assert.equal(n.kind, "lua");
  assert.equal(n.design, null);
  assert.match(n.designProblem, /design\.lua line 3: elements should be a list of tables, .*not a table of named fields\./);
});

test("what the client refuses fails a check, in the spec's words", async () => {
  const hashes = [[lua.path, await sha256Hex(enc.encode("other"))]];
  const badHash = await writeZip([{ path: "manifest.toml", data: enc.encode(writeManifest(meta(), hashes)) }, lua]);
  let r = await openPack(badHash);
  assert.equal(r.ok, false);
  assert.match(r.checks[1].text, /scripts\/main\.lua does not match its hash in \[files\]/);

  const unlisted = await writeZip([{ path: "manifest.toml", data: enc.encode(writeManifest(meta(), [])) }, lua]);
  assert.match((await openPack(unlisted)).checks[1].text, /not listed in \[files\]/);

  const noManifest = await writeZip([lua]);
  r = await openPack(noManifest);
  assert.equal(r.ok, false);
  assert.equal(r.message, "The pack has no manifest.toml at its root.");

  // Refused before the manifest, as the client does: a second manifest, a directory outside the
  // pack's folders, a symlink.
  const two = await writeZip([{ path: "manifest.toml", data: enc.encode("a = 1") }, { path: "manifest.toml", data: enc.encode("a = 2") }]);
  assert.equal((await openPack(two)).message, "manifest.toml appears more than once in the pack.");
  const dir = await writeZip([{ path: "manifest.toml", data: enc.encode("a = 1") }, { path: "notes/", data: new Uint8Array() }]);
  assert.equal((await openPack(dir)).message, "notes/ is outside manifest.toml, scripts/, assets/ and sounds/.");
  const link = await writeZip([{ path: "manifest.toml", data: enc.encode("a = 1") }, lua]);
  const cd = dec.decode(link).lastIndexOf("PK\x01\x02");
  link[cd + 40] = 0; link[cd + 41] = 0xa0; // unix mode 0xa000 (a link) in the external attributes
  assert.match((await openPack(link)).message, /is a symbolic link; packs may not contain links\./);

  const badId = await writeZip([{ path: "manifest.toml", data: enc.encode(writeManifest(meta({ pack_id: "Bad Id" }), [])) }]);
  assert.match((await openPack(badId)).checks[0].text, /is not a valid pack id/);

  const outside = await writeZip([{ path: "manifest.toml", data: enc.encode(writeManifest(meta(), [["notes.txt", "0".repeat(64)]])) },
    { path: "notes.txt", data: enc.encode("x") }]);
  assert.equal((await openPack(outside)).message, "notes.txt is outside manifest.toml, scripts/, assets/ and sounds/.");

  assert.equal((await openPack(enc.encode("nope"))).ok, false);
});

test("an unchanged pack downloads byte for byte", async () => {
  const zip = await pack([lua, chime]);
  const r = await openPack(zip);
  assert.equal(await packBytes(r), zip);
  assert.equal(await packBytes(r, { set: { pack_id: "someone.neon-hud" } }), zip);
});

test("a changed pack keeps the author's manifest and is hashed afresh", async () => {
  const hashes = [[lua.path, await sha256Hex(lua.data)]];
  const text = writeManifest(meta({ api_version: 1 }), hashes).replace("[files]", "cosmetic = false\n\n[effects]\nglow = 3\n\n[files]");
  const zip = await writeZip([{ path: "manifest.toml", data: enc.encode(text) }, lua]);
  const r = await openPack(zip);
  assert.equal(r.ok, true, JSON.stringify(r.checks));
  const out = await packBytes(r, { files: addDesignOnTop(r.files, "-- runtime"), set: { pack_id: "myzone.neon-hud", api_version: 2 } });
  const again = await openPack(out);
  assert.equal(again.ok, true, JSON.stringify(again.checks));
  assert.equal(again.meta.pack_id, "myzone.neon-hud");
  assert.equal(again.meta.api_version, 2);
  assert.equal(again.kind, "design");
  assert.deepEqual(again.manifest.effects, { glow: 3 });
  assert.equal(again.manifest.cosmetic, false);
  assert.equal(again.meta.license, "GPL-2.0-or-later");
});

test("rewriteManifest sets top keys and replaces [files] only", () => {
  const text = 'pack_id = "a.b"\nversion = "1.0.0"\n\n[files]\n"x" = "1"\n\n[[ship_sheet]]\nid = 1\n';
  const out = rewriteManifest(text, { pack_id: "c.d", api_version: 2 }, [["scripts/main.lua", "f".repeat(64)]]);
  const back = readToml(out);
  assert.equal(back.ok, true, back.message);
  assert.equal(back.value.pack_id, "c.d");
  assert.equal(back.value.api_version, 2);
  assert.deepEqual(back.value.ship_sheet, [{ id: 1 }]);
  assert.deepEqual(back.value.files, { "scripts/main.lua": "f".repeat(64) });
});

test("adding a design on top keeps the pack's Lua and marks its lines", () => {
  const files = addDesignOnTop([lua], "-- runtime");
  const main = dec.decode(files.find((f) => f.path === MAIN_PATH).data);
  assert.ok(main.startsWith("function on_load()\nend\n\n"));
  assert.ok(main.endsWith(ON_TOP_LINES.join("\n") + "\n"));
  assert.equal(ON_TOP_LINES.length, 3);
  assert.ok(ON_TOP_LINES.every((l) => l.endsWith("-- designer")));
  assert.deepEqual(files.map((f) => f.path).sort(), [DESIGN_PATH, MAIN_PATH, RUNTIME_PATH].sort());
  assert.equal(addDesignOnTop(files, "-- runtime"), files, "a pack with a design is left alone");
  assert.equal(dec.decode(addDesignOnTop([], "-- r").find((f) => f.path === MAIN_PATH).data), ON_TOP_LINES.join("\n") + "\n");
});

test("a design goes before a main.lua's final return; a main.lua that isn't UTF-8 is refused", () => {
  const ret = { path: MAIN_PATH, data: enc.encode("local M = {}\nfunction on_load() end\nreturn M\n-- end\n") };
  const main = dec.decode(addDesignOnTop([ret], "-- r").find((f) => f.path === MAIN_PATH).data);
  assert.equal(main, ["local M = {}", "function on_load() end", ...ON_TOP_LINES, "", "return M", "-- end", ""].join("\n"));
  const multi = { path: MAIN_PATH, data: enc.encode("local a = 1\nreturn {\n  a = a,\n}\n") };
  const main2 = dec.decode(addDesignOnTop([multi], "-- r").find((f) => f.path === MAIN_PATH).data);
  assert.equal(main2, ["local a = 1", ...ON_TOP_LINES, "", "return {", "  a = a,", "}", ""].join("\n"));
  const latin = { path: MAIN_PATH, data: new Uint8Array([0x2d, 0x2d, 0x20, 0xe9, 0x0a]) };
  assert.throws(() => addDesignOnTop([latin], "-- r"), /isn't UTF-8/);
});

test("readToml: a multi-line string may end with quotes", () => {
  assert.deepEqual(readToml('a = """x""""\nb = """y"""""').value, { a: 'x"', b: 'y""' });
});

test("someone else's pack gets your own pack id", () => {
  assert.equal(ownPackId("foundation.neon-hud"), "myzone.neon-hud");
  assert.equal(ownPackId("solo", "kestrel"), "kestrel.solo");
});

// ---- kept in this browser ----------------------------------------------------------------------

test("packs kept in the browser, newest first", async () => {
  const s = packStore(memoryBackend());
  await s.keep({ pack_id: "a.one", name: "One", version: "1.0.0", bytes: new Uint8Array([1]) }, 1000);
  await s.keep({ pack_id: "a.two", name: "Two", version: "0.1.0", bytes: new Uint8Array([2]), mine: true }, 2000);
  await s.keep({ pack_id: "a.one", name: "One", version: "1.0.1", bytes: new Uint8Array([3]) }, 3000);
  const list = await s.list();
  assert.deepEqual(list.map((r) => [r.pack_id, r.version]), [["a.one", "1.0.1"], ["a.two", "0.1.0"]]);
  assert.deepEqual((await s.get("a.one")).bytes, new Uint8Array([3]));
  await s.remove("a.one");
  assert.equal(await s.get("a.one"), null);
  const none = packStore(null);
  assert.equal(none.available, false);
  assert.deepEqual(await none.list(), []);
});

test("savedWhen says it plainly", () => {
  const now = Date.UTC(2026, 11, 7, 12);
  assert.equal(savedWhen(now - 60000, now), "today");
  assert.equal(savedWhen(now - 86400000, now), "yesterday");
  assert.equal(savedWhen(now - 4 * 86400000, now), "4 days ago");
  assert.equal(savedWhen(now - 40 * 86400000, now), "2026-10-28");
});

test("saving a one-at-a-time group upgrades the opened pack's runtime", async (t) => {
  const runtime = await readFile(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");
  const old = "-- Foundation pack designer runtime 1.2.1. MIT licence\nlocal M = { version = '1.2.1' }";
  const files = designerFiles({ ...BLANK_DESIGN, runtime: "1.2.1" }, old);
  const report = await openPack(await pack(files, { api_version: 2 }));
  const ed = new Editor(report.design);
  const other = report.files.filter((f) => f.path !== DESIGN_PATH);
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "/static/create/designer/runtime.lua");
    return new Response(runtime);
  });
  const group = ed.group(ed.add("text"));
  const unchanged = await editorFiles(other, ed.design);
  assert.equal(dec.decode(unchanged.find((f) => f.path === RUNTIME_PATH).data), old);
  ed.set(group, "one_at_a_time", true);
  const saved = await openPack(await packBytes(report, { files: await editorFiles(other, ed.design) }));
  assert.equal(saved.design.runtime, RUNTIME_VERSION);
  assert.equal(dec.decode(saved.files.find((f) => f.path === RUNTIME_PATH).data), runtime);
});
