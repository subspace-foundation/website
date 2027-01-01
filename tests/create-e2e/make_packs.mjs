// Makes packs with the pack creator's own modules (no browser), for oss-pack to check:
//   node tests/create-e2e/make_packs.mjs <out-dir>
// writes <out-dir>/good/*.zip (packs the creator builds) and <out-dir>/bad/*.zip (broken packs,
// written past the creator's checks), and prints a JSON summary. Every bad pack is also put to
// the creator's own checks here, and the script fails if those would have let it through.
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildPack, sha256Hex } from "../../static/create/core.js";
import { writeManifest, LIMITS } from "../../static/create/manifest.js";
import { writeZip } from "../../static/create/zip.js";
import { TONES, wavBytes, soundPath } from "../../static/create/sounds.js";
import { png } from "../create/png.mjs";
import { ogg } from "../create/ogg.mjs";
import { labPack } from "../../static/create/lab/page.js";
import { ship, shipSet, sheet as shipSheet } from "../../static/create/lab/procgen.js";
import { openPack, packBytes } from "../../static/create/open.js";
import { TYPES } from "../../static/create/look.js";
import { newSetting } from "../../static/create/look-page.js";
import { newSet, newVariant } from "../../static/create/variants-page.js";
import { createSkinsView, skinChecks, sheetPath } from "../../static/create/skins-page.js";
import { Editor } from "../../static/create/editor.js";
import { page, installDocument } from "../create/dom.mjs";
import { skinsSave, skinsSetFor, savedSet, editorFiles } from "../../static/create/editor-page.js";
import { makeNewPack, newDesignFields } from "../../static/create/new-design.js";
import { openDesign } from "../../static/create/files-page.js";
import { withPack, DESIGN_PATH } from "../../static/create/design.js";
import { blank, encodePng, sheetOf, artRows } from "../../static/create/skin-art.js";

const enc = new TextEncoder();
const out = process.argv[2];
if (!out) { console.error("usage: make_packs.mjs <out-dir>"); process.exit(2); }

const meta = (id, extra = {}) => ({
  pack_id: `e2e.${id}`, version: "1.0.0", name: `E2E ${id}`, description: `The creator's ${id} pack.`,
  authors: ["Open SubSpace contributors"], license: "MIT", homepage: "", ...extra,
});

const script = { path: "scripts/main.lua", data: enc.encode("function on_load()\n  oss.sound('sounds/chime.wav')\nend\n") };
const sound = { path: soundPath("chime"), data: wavBytes(TONES.chime.make()) };
// A 10x4 sheet of 32-pixel frames, a wedge turned 9 degrees per frame.
const sheetPng = png(320, 128, (x, y) => {
  const n = Math.floor(y / 32) * 10 + Math.floor(x / 32);
  const dx = (x % 32) - 15.5, dy = (y % 32) - 15.5, a = (n * 9 * Math.PI) / 180;
  const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
  return v > -12 && v < 10 && Math.abs(u) < (v + 12) / 3 ? [230, 180, 60, 255] : [0, 0, 0, 0];
});
const sheet = { path: "assets/ship-7.png", data: sheetPng };
// Ten seconds of Ogg Vorbis (pack-format 0.3.0): for script API 2 only.
const music = { path: "sounds/theme.ogg", data: ogg() };

const GOOD = {
  blank: { files: [], sheets: [] },
  script: { files: [script], sheets: [] },
  sound: { files: [script, sound], sheets: [] },
  sheet: { files: [sheet], sheets: [{ id: 7, asset: sheet.path }] },
  everything: {
    files: [sheet, script, ...Object.keys(TONES).map((k) => ({ path: soundPath(k), data: wavBytes(TONES[k].make()) }))],
    sheets: [{ id: 7, asset: sheet.path }],
  },
  ogg: { meta: meta("ogg", { api_version: 2 }), files: [script, sound, music], sheets: [] },
};

// The Ship Lab's packs: one procedural ship, and a set of eight (sheet ids 1-8), as its page builds them.
const pngOf = (pic) => png(pic.width, pic.height, (x, y) => [...pic.data.subarray((y * pic.width + x) * 4, (y * pic.width + x) * 4 + 4)]);
for (const [name, ships] of [
  ["lab-ship", [{ slot: 1, id: 2, png: pngOf(shipSheet(ship(12345))) }]],
  ["lab-set", shipSet(777).map((s) => ({ slot: s.slot, id: s.slot + 1, png: pngOf(shipSheet(s.picture)) }))],
]) {
  const { meta: m, files, sheets } = labPack({ name: `E2E ${name}`, packId: `e2e.${name}`, author: "Open SubSpace contributors", description: `The Ship Lab's ${name} pack.`, ships });
  GOOD[name] = { meta: m, files, sheets };
}

// A zip with the creator's manifest writer and zip writer but none of its checks.
async function rawPack(m, files, sheets = [], hashOf = (f) => f.data) {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : 1));
  const hashes = [];
  for (const f of sorted) hashes.push([f.path, await sha256Hex(hashOf(f))]);
  return writeZip([{ path: "manifest.toml", data: enc.encode(writeManifest(m, hashes, sheets)) }, ...sorted]);
}

// Each broken pack, and the creator check that refuses it (a problem code from buildPack).
const BAD = {
  // A file whose bytes don't match its [files] hash.
  "bad-hash": {
    code: null, // the creator hashes what it zips, so it can't write this one: see below
    zip: () => rawPack(meta("bad-hash"), [script], [], () => enc.encode("something else")),
  },
  "script-over-limit": {
    code: "script_too_large",
    input: () => ({ meta: meta("big"), files: [{ path: "scripts/main.lua", data: enc.encode("-- " + "x".repeat(LIMITS.script)) }] }),
  },
  "bad-path": {
    code: "unsafe_path",
    input: () => ({ meta: meta("bad-path"), files: [{ path: "scripts/Main.lua", data: script.data }] }),
  },
  "wrong-folder": {
    code: "unexpected_path",
    input: () => ({ meta: meta("wrong-folder"), files: [{ path: "music/theme.wav", data: sound.data }] }),
  },
  "too-many-files": {
    code: "too_many_files",
    input: () => ({ meta: meta("many"), files: Array.from({ length: LIMITS.files }, (_, i) => ({ path: `assets/n${String(i).padStart(3, "0")}.txt`, data: enc.encode(String(i)) })) }),
  },
  // The same Ogg sound in a pack at script API 1.
  "ogg-api-1": {
    code: "needs_api_2",
    input: () => ({ meta: meta("ogg-api-1"), files: [script, music] }),
  },
  "bad-version": {
    code: "invalid_version",
    input: () => ({ meta: meta("bad-version", { version: "1.0" }), files: [script] }),
  },
};

await mkdir(join(out, "good"), { recursive: true });
await mkdir(join(out, "bad"), { recursive: true });
const summary = { good: {}, bad: {} };

for (const [name, { meta: own, files, sheets }] of Object.entries(GOOD)) {
  const r = await buildPack({ meta: own ?? meta(name), files, sheets });
  if (!r.ok) { console.error(`the creator refused the ${name} pack: ${JSON.stringify(r.problems)}`); process.exit(1); }
  await writeFile(join(out, "good", `${name}.zip`), r.zip);
  summary.good[name] = { sha256: r.sha256, files: files.length };
}

for (const [name, bad] of Object.entries(BAD)) {
  let zip;
  if (bad.input) {
    const { meta: m, files } = bad.input();
    const r = await buildPack({ meta: m, files, sheets: [] });
    const codes = r.ok ? [] : r.problems.map((p) => p.code);
    if (!codes.includes(bad.code)) {
      console.error(`the creator should refuse ${name} with ${bad.code}, got ${r.ok ? "a pack" : codes.join(", ")}`);
      process.exit(1);
    }
    zip = await rawPack(m, files);
    // The spec gives the exact message; oss-pack should say the same.
    summary.bad[name] = { code: bad.code, message: r.problems.find((p) => p.code === bad.code).message };
  } else {
    zip = await bad.zip();
    summary.bad[name] = { code: null, message: null };
  }
  await writeFile(join(out, "bad", `${name}.zip`), zip);
}

// A pack with variants, opened in the creator and saved with a setting of every type as the Look
// tab adds them (pack-format 0.5.0): its [[variant]] tables are kept as written, the settings written.
{
  const m = meta("look", { api_version: 2 });
  const files = [script, ...["blue", "red"].map((v) => ({ path: `assets/sky/${v}/stars.png`, data: png(2, 2, () => [9, 9, 9, 255]) }))];
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : 1));
  const hashes = [];
  for (const f of sorted) hashes.push([f.path, await sha256Hex(f.data)]);
  const variants = ["blue", "red"].map((v) => `\n[[variant]]\nset = "sky"\nid = "${v}"\nname = "${v}"\ndir = "assets/sky/${v}"\n`).join("");
  const text = writeManifest(m, hashes, []).replace("\n[files]", `${variants}\n[files]`);
  const opened = await openPack(await writeZip([{ path: "manifest.toml", data: enc.encode(text) }, ...sorted]));
  const rows = [];
  for (const type of TYPES) rows.push(newSetting(type, rows, ["sky"]));
  rows.find((r) => r.type === "color").per_team = 2;
  rows.find((r) => r.type === "color").default = ["#FF0000", "#00FF00"];
  rows.find((r) => r.type === "scale").show_if = { key: "bool", equals: true };
  if (!opened.ok) { console.error(`the creator could not open the look pack: ${opened.message}`); process.exit(1); }
  const zip = await packBytes(opened, { set: { setting: rows } });
  await writeFile(join(out, "good", "look.zip"), zip);
  summary.look = { sha256: await sha256Hex(zip), settings: rows.map((r) => r.key), variants: 2 };

  // The same pack given variants as the Look tab's panel makes them: a new set from the author's
  // files, a variant of it copied from its default with one file replaced and one gone back to the
  // default's, the copied preview its own, and a variant setting picking from the new set.
  const made = newSet(opened.look.variant, "banner", [
    { name: "Wide.png", data: png(4, 2, () => [200, 40, 40, 255]) },
    { name: "edge.png", data: png(2, 2, () => [240, 240, 240, 255]) },
    { name: "preview.png", data: png(16, 9, () => [20, 20, 60, 255]) },
  ], opened.files);
  if (made.problem) { console.error(`newSet: ${made.problem}`); process.exit(1); }
  const vrows = [...opened.look.variant, { ...made.row, preview: `${made.row.dir}/preview.png` }];
  let vfiles = [...opened.files, ...made.files];
  const copy = newVariant(vrows, "banner", vfiles);
  copy.row.name = "Neon";
  vrows.push(copy.row);
  vfiles = [...vfiles, ...copy.copies]
    .map((f) => (f.path === `${copy.row.dir}/wide.png` ? { ...f, data: png(4, 2, () => [40, 240, 200, 255]) } : f))
    .filter((f) => f.path !== `${copy.row.dir}/edge.png`);
  const vsettings = [...rows, { key: "banner", type: "variant", name: "Banner", from: "banner" }];
  const vzip = await packBytes(opened, { files: vfiles, set: { variant: vrows, setting: vsettings } });
  await writeFile(join(out, "good", "variants.zip"), vzip);
  summary.variants = {
    sha256: await sha256Hex(vzip), variants: vrows.map((v) => `${v.set}/${v.id}`), settings: vsettings.map((s) => s.key),
    copy: copy.row.dir, preview: copy.row.preview,
  };
}

// A pack with a ship sheet of its own, opened in the creator and given two skins by the Skins tab
// itself (on the tests' small DOM, with the design editor), saved as the editor saves: the files
// the tab writes for the design, and the manifest rows naming the roll images among them (spec
// page ship-visual, "Skins"). The simple hull gets its roll image made from the art; a thin ship
// passes level but its made roll frames don't, so it's written with none. The pack's own sheet is
// kept as written, and the author made it cosmetic. Then the saved pack is opened again and its
// first skin removed: the sheet and its row go together.
{
  const { $, el, body } = page(["s-view"]);
  const restore = installDocument(body);
  // As the editor saves (editor-page.js skinsSave): the design taken once, the tab's files for it.
  const save = async (opened, ed, view) => {
    const design = ed.design;
    const { files, set } = skinsSave(design, opened.files, await view.files(design), opened.manifest);
    return packBytes(opened, { files, set });
  };
  const tab = (opened, design) => {
    const ed = new Editor(design);
    const session = { packId: opened.manifest.pack_id, version: opened.manifest.version, files: opened.files, report: opened };
    const view = createSkinsView({ host: $("s-view"), el, ed: () => ed, session: () => session });
    ed.onChange(() => view.render());
    return { ed, view };
  };
  const m = meta("skins", { api_version: 2 });
  const hashes = [[sheet.path, await sha256Hex(sheet.data)]];
  const text = writeManifest(m, hashes, [{ id: 7, asset: sheet.path }]);
  const opened = await openPack(await writeZip([{ path: "manifest.toml", data: enc.encode(text) }, sheet]));
  if (!opened.ok) { console.error(`the creator could not open the skins pack: ${opened.message}`); process.exit(1); }
  const thin = blank();
  for (let y = 4; y < 32; y++) for (let x = 7; x < 29; x++) if (y < 14 || Math.abs(x - 18) < 3) thin.data.set([255, 255, 255, 255], (y * 36 + x) * 4);
  const { ed, view } = tab(opened, { cosmetic: true, skins: [] });
  await view.open();
  $("s-add").click();
  await $("s-name").type("Ember");
  $("s-ship-1").checked = true;
  await $("s-ship-1").fire("change");
  $("s-add").click();
  await $("s-name").type("Thin, the second");
  $("s-ship-0").checked = false;
  await $("s-ship-0").fire("change");
  $("s-ship-7").checked = true;
  await $("s-ship-7").fire("change");
  ed.change((d) => { d.skins[1].art = artRows(thin); });
  const [first, second] = ed.design.skins;
  if (skinChecks(thin).sheet || !skinChecks(thin).roll) { console.error("the thin skin's checks aren't as expected"); process.exit(1); }
  const zip = await save(opened, ed, view);
  await writeFile(join(out, "good", "skins.zip"), zip);
  summary.skins = {
    sha256: await sha256Hex(zip), ids: [first.id, second.id], names: [first.name, second.name],
    second_roll: skinChecks(thin).roll.message,
  };

  // Opened again, as the kept pack is: its design.lua isn't in these files, so the tab starts from
  // the skins as the design held them, and the first is removed.
  const again = await openPack(zip);
  if (!again.ok) { console.error(`the creator could not open its own skins pack: ${again.message}`); process.exit(1); }
  const reopened = tab(again, structuredClone(ed.design));
  await reopened.view.open();
  reopened.view.select(first.id);
  $("s-remove").click();
  const removed = await save(again, reopened.ed, reopened.view);
  await writeFile(join(out, "good", "skins-removed.zip"), removed);
  const back = await openPack(removed);
  if (!back.ok) { console.error(`the pack with a skin removed doesn't open: ${back.message}`); process.exit(1); }
  summary["skins-removed"] = { sha256: await sha256Hex(removed), ids: back.manifest.ship_sheet.map((s) => s.id) };
  restore();
}

// "Start a cosmetic pack" on the start page: the pack "Make the pack" makes (makeNewPack, as
// start.js calls it, with the designer's runtime from the site), then its first save as the editor
// makes it when it opens on the Skins tab: design.lua and the skin's sheet and made roll image,
// with the [[ship_sheet]] row and cosmetic = true in the manifest.
{
  const { $, el, body } = page(["s-view"]);
  const restore = installDocument(body);
  const runtimeText = await readFile(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");
  const { meta: fields, problem } = newDesignFields("E2E cosmetic", "e2e.cosmetic", new Set());
  if (problem) { console.error(`the new-pack form refuses its fields: ${problem}`); process.exit(1); }
  const made = await makeNewPack({ fields, kind: "cosmetic", runtimeText });
  if (!made.report.ok) { console.error(`the creator could not open the cosmetic pack it made: ${made.report.message}`); process.exit(1); }
  if (made.editor.tab !== "skins" || made.editor.files === made.report.files) { console.error("the cosmetic start doesn't open on the Skins tab to save at once"); process.exit(1); }
  await writeFile(join(out, "good", "cosmetic-made.zip"), made.zip);
  // The editor's first save (editor-page.js open, then filesNow and savedSet).
  const { report, packId } = made.editor;
  const session = {
    packId, version: report.manifest.version, report,
    files: made.editor.files.filter((f) => f.path !== DESIGN_PATH),
    set: { pack_id: packId },
  };
  const { design } = openDesign(made.editor.files);
  const ed = new Editor(design);
  const view = createSkinsView({ host: $("s-view"), el, ed: () => ed, session: () => session });
  await view.open();
  const skins = skinsSave(design, session.files, await view.files(design), report.manifest);
  const files = await editorFiles(skins.files, withPack(design, packId));
  const saved = await packBytes(report, { files, set: savedSet(session, skinsSetFor(design, files, report.manifest)) });
  await writeFile(join(out, "good", "cosmetic-start.zip"), saved);
  const back = await openPack(saved);
  if (!back.ok) { console.error(`the saved cosmetic pack doesn't open: ${back.message}`); process.exit(1); }
  summary["cosmetic-made"] = { sha256: await sha256Hex(made.zip) };
  summary["cosmetic-start"] = { sha256: await sha256Hex(saved), skin: design.skins[0].name, id: design.skins[0].id };
  restore();
}

// A skin the Skins tab refuses (too few solid pixels in a frame), written past its checks: oss-pack
// won't draw it either, and the reason the tab gives is the one oss-pack gives.
{
  const art = blank();
  for (let y = 12; y < 24; y++) for (let x = 12; x < 24; x++) art.data.set([255, 255, 255, 255], (y * 36 + x) * 4);
  const c = skinChecks(art);
  if (!c.sheet) { console.error("the Skins tab let a 144-pixel skin through"); process.exit(1); }
  const data = await encodePng(sheetOf(art));
  const zip = await rawPack(meta("thin-skin"), [{ path: sheetPath(1), data }], [{ id: 1, asset: sheetPath(1), skin_ships: [0] }]);
  await writeFile(join(out, "good", "thin-skin.zip"), zip);
  summary["thin-skin"] = { message: c.sheet };
}
console.log(JSON.stringify(summary, null, 2));
