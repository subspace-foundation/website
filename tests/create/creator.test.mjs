// Unit tests for the pack creator's modules. Run: node --test tests/create/
import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, writeZip, byteOrder } from "../../static/create/zip.js";
import { fieldProblems, pathProblem, tomlString, writeManifest, safeName, validVersion } from "../../static/create/manifest.js";
import { buildPack, fileProblems, oggProblems, sha256Hex } from "../../static/create/core.js";
import { ogg } from "./ogg.mjs";

const enc = new TextEncoder();
const META = { pack_id: "test.hello", version: "1.0.0", name: "Hello", description: "Says hello.", authors: ["A"], license: "MIT", homepage: "" };
const codes = (ps) => ps.map((p) => p.code);

test("crc32 check value", () => {
  assert.equal(crc32(enc.encode("123456789")), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
});

test("byte order puts upper case and '-' before lower case like oss-pack", () => {
  const names = ["sounds/a.wav", "manifest.toml", "assets/x.png", "scripts/main.lua", "scripts/a-b.lua"];
  assert.deepEqual([...names].sort(byteOrder), ["assets/x.png", "manifest.toml", "scripts/a-b.lua", "scripts/main.lua", "sounds/a.wav"]);
});

test("zips are deterministic, sorted, dated 1980-01-01", async () => {
  const files = [{ path: "b.txt", data: enc.encode("b".repeat(500)) }, { path: "a.txt", data: enc.encode("a") }];
  const z1 = await writeZip(files), z2 = await writeZip([...files].reverse());
  assert.deepEqual(z1, z2);
  const v = new DataView(z1.buffer);
  assert.equal(v.getUint32(0, true), 0x04034b50);
  assert.equal(new TextDecoder().decode(z1.subarray(30, 35)), "a.txt");
  assert.equal(v.getUint16(10, true), 0); // time
  assert.equal(v.getUint16(12, true), 33); // date
  assert.equal(v.getUint16(8, true), 0); // "a" is not smaller deflated: stored
});

test("a repetitive file is deflated, an incompressible one stored", async () => {
  const z = await writeZip([{ path: "a.txt", data: enc.encode("x".repeat(4096)) }]);
  assert.equal(new DataView(z.buffer).getUint16(8, true), 8);
  assert.ok(z.length < 4096);
  const stored = await writeZip([{ path: "a.txt", data: enc.encode("x".repeat(4096)) }], { deflate: async () => null });
  assert.equal(new DataView(stored.buffer).getUint16(8, true), 0);
});

test("versions", () => {
  for (const ok of ["0.1.0", "1.0.0", "65535.0.10"]) assert.ok(validVersion(ok), ok);
  for (const bad of ["1.0", "01.0.0", "1.0.65536", "1.0.0-beta", "a.b.c", ""]) assert.ok(!validVersion(bad), bad);
});

test("field problems use the spec's codes and messages", () => {
  assert.deepEqual(fieldProblems(META), []);
  assert.deepEqual(fieldProblems({ ...META, pack_id: "Bad Id" })[0], {
    code: "invalid_pack_id", where: "pack_id",
    message: 'pack_id "Bad Id" is not a valid pack id: use lowercase letters, digits, ".", "_" or "-" (at most 64).',
  });
  assert.equal(fieldProblems({ ...META, version: "1.0" })[0].message, 'version "1.0" is not a version like "1.0.0" (each part at most 65535).');
  assert.equal(fieldProblems({ ...META, name: "" })[0].message, 'manifest.toml is missing the required field "name".');
  assert.equal(fieldProblems({ ...META, name: "x".repeat(65) })[0].message, "name must be 1 to 64 characters long.");
  assert.deepEqual(codes(fieldProblems({ ...META, description: "é".repeat(280) })), []); // characters, not bytes
  assert.deepEqual(codes(fieldProblems({ ...META, authors: Array(17).fill("a") })), ["too_many"]);
  assert.equal(fieldProblems({ ...META, authors: ["x".repeat(65)] })[0].message, "each of authors must be 1 to 64 characters long.");
  assert.deepEqual(codes(fieldProblems({ ...META, homepage: "ftp://x" })), ["bad_homepage"]);
  assert.deepEqual(codes(fieldProblems({ ...META, pack_id: "", version: "" })), ["missing_field", "missing_field"]);
});

test("path problems", () => {
  for (const ok of ["scripts/main.lua", "sounds/a.wav", "sounds/theme.ogg", "assets/graphics/ship.png", "assets/data.json", "manifest.toml"])
    assert.equal(pathProblem(ok), null, ok);
  const cases = {
    "Scripts/main.lua": "unsafe_path", "scripts/../x.lua": "unsafe_path", "/scripts/a.lua": "unsafe_path",
    "scripts//a.lua": "unsafe_path", "scripts/a b.lua": "unsafe_path", ["scripts/" + "a".repeat(130) + ".lua"]: "unsafe_path",
    "main.lua": "unexpected_path", "docs/readme.txt": "unexpected_path",
    "scripts/a.txt": "file_type", "sounds/a.mp3": "file_type", "assets/a.ogg": "file_type", "scripts/a.ogg": "file_type", "assets/a.exe": "file_type", "scripts/noext": "file_type",
  };
  for (const [p, code] of Object.entries(cases)) assert.equal(pathProblem(p)?.code, code, p);
  assert.equal(pathProblem("main.lua").message, "main.lua is outside manifest.toml, scripts/, assets/ and sounds/.");
});

test("safe names", () => {
  assert.equal(safeName("My Clip (1).WAV"), "my-clip-1.wav");
  assert.equal(safeName("..hidden.lua"), "hidden.lua");
  assert.equal(safeName("???"), "file");
});

test("TOML strings escape quotes, backslashes and control characters", () => {
  assert.equal(tomlString('a "b" \\ c\nd\u0001é'), '"a \\"b\\" \\\\ c\\nd\\u0001é"');
});

test("manifest lists sheets and files", () => {
  const m = writeManifest(META, [["scripts/main.lua", "a".repeat(64)]], [{ id: 1, asset: "assets/s.png" }]);
  assert.match(m, /^pack_id = "test.hello"$/m);
  assert.match(m, /^api_version = 1$/m);
  assert.match(m, /\[\[ship_sheet\]\]\nid = 1\nasset = "assets\/s.png"\n/);
  assert.match(m, /\[files\]\n"scripts\/main.lua" = "a{64}"\n$/);
  assert.doesNotMatch(writeManifest({ ...META, license: "" }, []), /license/);
});

test("file problems: duplicates, limits, count", () => {
  const f = (path, n = 1) => ({ path, data: new Uint8Array(n) });
  assert.deepEqual(codes(fileProblems([f("scripts/a.lua"), f("scripts/a.lua")])), ["duplicate_path"]);
  assert.deepEqual(codes(fileProblems([f("manifest.toml")])), ["duplicate_path"]);
  assert.deepEqual(codes(fileProblems([f("scripts/a.lua", 262145)])), ["script_too_large"]);
  assert.deepEqual(codes(fileProblems([f("scripts/a.lua", 262144)])), []);
  assert.deepEqual(codes(fileProblems(Array.from({ length: 256 }, (_, i) => f(`assets/${i}.txt`)))), ["too_many_files"]);
  assert.deepEqual(codes(fileProblems(Array.from({ length: 255 }, (_, i) => f(`assets/${i}.txt`)))), []);
  const big = Array.from({ length: 5 }, (_, i) => f(`assets/${i}.bmp`, 4 * 1048576));
  assert.deepEqual(codes(fileProblems(big)), ["too_large_unpacked"]);
});

test("buildPack makes a zip with every file hashed in [files]", async () => {
  const lua = enc.encode("function on_load() print('hi') end\n");
  const out = await buildPack({ meta: META, files: [{ path: "scripts/main.lua", data: lua }] });
  assert.ok(out.ok, JSON.stringify(out.problems));
  assert.equal(out.name, "test.hello-1.0.0.zip");
  assert.equal(out.size, out.zip.length);
  assert.equal(out.sha256, await sha256Hex(out.zip));
  assert.ok(out.manifest.includes(`"scripts/main.lua" = "${await sha256Hex(lua)}"`));
});

test("buildPack refuses a bad pack and says why", async () => {
  const out = await buildPack({ meta: { ...META, pack_id: "X" }, files: [{ path: "x.lua", data: new Uint8Array(1) }] });
  assert.equal(out.ok, false);
  assert.deepEqual(codes(out.problems), ["invalid_pack_id", "unexpected_path"]);
});

test("buildPack writes an Ogg Vorbis sound at script API 2 and refuses it at API 1 (needs_api_2)", async () => {
  const lua = { path: "scripts/main.lua", data: new TextEncoder().encode("-- hi\n") };
  const files = [lua, { path: "sounds/theme.ogg", data: ogg() }, { path: "sounds/intro.ogg", data: ogg({ samples: 44100 }) }];
  const two = await buildPack({ meta: { ...META, api_version: 2 }, files });
  assert.equal(two.ok, true, JSON.stringify(two.problems));
  assert.match(two.manifest, /^api_version = 2$/m);
  assert.match(two.manifest, /"sounds\/theme\.ogg" = "[0-9a-f]{64}"/);
  for (const meta of [META, { ...META, api_version: 1 }]) {
    const one = await buildPack({ meta, files });
    assert.equal(one.ok, false);
    assert.deepEqual(one.problems, [
      { code: "needs_api_2", where: "sounds/intro.ogg", message: "sounds/intro.ogg is Ogg Vorbis audio, which needs api_version 2 or later." },
      { code: "needs_api_2", where: "sounds/theme.ogg", message: "sounds/theme.ogg is Ogg Vorbis audio, which needs api_version 2 or later." },
    ], "each one, in the zip's order, not the order given");
  }
  // The zip's order is byte order ("-" before "." before "_", where a locale puts "_" first), and
  // sounds/.ogg is an Ogg sound too.
  const more = [...files, ...["sounds/a_b.ogg", "sounds/a.ogg", "sounds/.ogg", "sounds/a-b.ogg"].map((path) => ({ path, data: ogg() }))];
  assert.deepEqual((await buildPack({ meta: META, files: more })).problems.map((p) => p.where),
    ["sounds/.ogg", "sounds/a-b.ogg", "sounds/a.ogg", "sounds/a_b.ogg", "sounds/intro.ogg", "sounds/theme.ogg"]);
  // As the spec orders its checks, needs_api_2 comes after the field and path checks: a pack with
  // those problems reports them, not this.
  const both = await buildPack({ meta: { ...META, version: "1.0" }, files: [...files, { path: "sounds/x.mp3", data: lua.data }] });
  assert.deepEqual(both.problems.map((p) => p.code), ["invalid_version", "file_type"]);
  assert.deepEqual(oggProblems(files, 3), []);
  assert.equal(oggProblems([{ path: "assets/a.ogg", data: lua.data }], 1).length, 0, "only sounds/ holds Ogg");
});

test("buildPack refuses a zip over 4 MiB", async () => {
  const noise = new Uint8Array(4 * 1048576 + 10);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
  const out = await buildPack({ meta: META, files: [{ path: "assets/noise.bmp", data: noise }] }, { deflate: async () => null });
  assert.deepEqual(codes(out.problems), ["too_large"]);
});
