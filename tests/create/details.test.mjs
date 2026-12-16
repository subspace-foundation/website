// The designer's Details panel: the manifest fields it edits survive Download and opening the zip
// again, and the helpers that name a blank design. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { readToml } from "../../static/create/toml.js";
import { buildPack } from "../../static/create/core.js";
import { DETAILS, fieldProblems, authorsFrom, idFromName, freeId, detailsSet } from "../../static/create/manifest.js";
import { designerFiles } from "../../static/create/design.js";
import { openPack, packBytes, rewriteManifest, BLANK_DESIGN } from "../../static/create/open.js";

const blankMeta = {
  pack_id: "kill-counter", version: "0.1.0", name: "Kill Counter", description: "Made in the Foundation pack creator.",
  authors: [], api_version: 2,
};

async function blankPack() {
  const built = await buildPack({ meta: blankMeta, files: designerFiles(BLANK_DESIGN, "-- runtime") });
  assert.equal(built.ok, true, JSON.stringify(built.problems));
  return openPack(built.zip);
}

test("the Details fields are the seven manifest fields, with v1's help", () => {
  assert.deepEqual(DETAILS.map((f) => f.key).sort(),
    ["authors", "description", "homepage", "license", "name", "pack_id", "version"]);
  assert.deepEqual(DETAILS.filter((f) => f.required).map((f) => f.key), ["name", "pack_id", "version", "description"]);
  assert.match(DETAILS.find((f) => f.key === "pack_id").hint, /Prefix it with your zone or name/);
  assert.match(DETAILS.find((f) => f.key === "version").hint, /Raise it for every change you publish/);
  assert.match(DETAILS.find((f) => f.key === "license").hint, /SPDX/);
});

test("every Details field round-trips through Download and opening the zip again", async () => {
  const r = await blankPack();
  const next = {
    pack_id: "dare.multi-kill", version: "1.2.3", name: "Multi Kill \"Deluxe\"",
    description: "Calls out double, triple and more.\nTwo lines.", authors: ["The maintainer", "A friend, Jr"].flatMap(authorsFrom),
    license: "MIT", homepage: "https://example.org/multi-kill",
  };
  assert.deepEqual(fieldProblems(next), []);
  const again = await openPack(await packBytes(r, { set: { pack_id: next.pack_id, ...detailsSet(r.meta, next) } }));
  assert.equal(again.ok, true, JSON.stringify(again.checks));
  for (const { key } of DETAILS) assert.deepEqual(again.meta[key], next[key], key);
  assert.equal(again.kind, "design");

  // Clearing the licence and homepage removes them; the other fields stay.
  const cleared = { ...next, license: "", homepage: "", authors: [] };
  const third = await openPack(await packBytes(again, { set: detailsSet(again.meta, cleared) }));
  assert.equal(third.ok, true, JSON.stringify(third.checks));
  assert.equal(third.manifest.license, undefined);
  assert.equal(third.manifest.homepage, undefined);
  assert.deepEqual(third.meta.authors, []);
  assert.equal(third.meta.name, next.name);
});

test("detailsSet holds only what changed", () => {
  const meta = { ...blankMeta, license: "", homepage: "" };
  assert.deepEqual(detailsSet(meta, { ...meta }), {});
  assert.deepEqual(detailsSet(meta, { ...meta, authors: ["A"], license: "MIT" }), { authors: ["A"], license: "MIT" });
  assert.deepEqual(detailsSet({ ...meta, homepage: "https://x.org" }, meta), { homepage: null });
});

test("rewriteManifest replaces values that run over several lines, and removes keys", () => {
  const text = [
    'pack_id = "a.b"',
    "authors = [",
    '  "One", # first',
    '  "Two ] still a string",',
    "]",
    'description = """',
    "Long",
    'text with "quotes" and ] brackets',
    '"""',
    "license = 'MIT' # a comment",
    'homepage = "https://a.org"',
    "",
    "[effects]",
    "glow = 3",
    "",
    "[files]",
  ].join("\n");
  const out = rewriteManifest(text, { authors: ["Three"], description: "Short", license: null, homepage: null, version: "2.0.0" },
    [["scripts/main.lua", "f".repeat(64)]]);
  const back = readToml(out);
  assert.equal(back.ok, true, `${back.message}\n${out}`);
  assert.deepEqual(back.value.authors, ["Three"]);
  assert.equal(back.value.description, "Short");
  assert.equal(back.value.license, undefined);
  assert.equal(back.value.homepage, undefined);
  assert.equal(back.value.version, "2.0.0");
  assert.equal(back.value.pack_id, "a.b");
  assert.deepEqual(back.value.effects, { glow: 3 });
  assert.ok(out.indexOf('version = "2.0.0"') < out.indexOf("[effects]"), "a new key goes above the first table");
});

test("a blank design's id comes from its name and can be made free", () => {
  assert.equal(idFromName("Kill Counter"), "kill-counter");
  assert.equal(idFromName("  Café  Déjà Vu! "), "cafe-deja-vu");
  assert.equal(idFromName("dare.Multi_Kill"), "dare.multi_kill");
  assert.equal(idFromName("!!!"), "my-design");
  assert.equal(idFromName("x".repeat(80)).length, 64);
  for (const n of ["Kill Counter", "a b c", "x".repeat(80), "--a--"]) assert.deepEqual(fieldProblems({ ...blankMeta, pack_id: idFromName(n) }), []);
  assert.equal(freeId("kill-counter", new Set()), "kill-counter");
  assert.equal(freeId("kill-counter", new Set(["kill-counter", "kill-counter-2"])), "kill-counter-3");
  assert.equal(freeId("x".repeat(64), new Set(["x".repeat(64)])), "x".repeat(62) + "-2");
});

test("rewriteManifest replaces literal ''' strings, whatever they hold", () => {
  const text = [
    "description = '''",
    'Holds """ and ] and [ and a # that is not a comment',
    "and a ' or two ''",
    "'''",
    "name = '''one line ''' # a comment",
    "license = 'C:\\path\\' # a literal string keeps its backslash",
    "homepage = '''https://a.org'''",
    "",
    "[files]",
  ].join("\n");
  const out = rewriteManifest(text, { description: "Short", name: "N", license: "MIT", homepage: null }, []);
  const back = readToml(out);
  assert.equal(back.ok, true, `${back.message}\n${out}`);
  assert.deepEqual(Object.keys(back.value).sort(), ["description", "files", "license", "name"]);
  assert.equal(back.value.description, "Short");
  assert.equal(back.value.name, "N");
  assert.equal(back.value.license, "MIT");
  assert.equal(out.split("\n").filter((l) => l.startsWith("description") || l.startsWith("name")).length, 2);
});
