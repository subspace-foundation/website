// Writes a pack made by the creator's own code to the path given, for the Python and oss-pack
// checks: node tests/create/make_pack.mjs out.zip [stored]
import { writeFile } from "node:fs/promises";
import { buildPack } from "../../static/create/core.js";

const enc = new TextEncoder();
const [out, mode] = process.argv.slice(2);
const wav = new Uint8Array(44 + 800);
const v = new DataView(wav.buffer);
enc.encodeInto("RIFF", wav); v.setUint32(4, 36 + 800, true); enc.encodeInto("WAVEfmt ", wav.subarray(8));
v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true);
v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
enc.encodeInto("data", wav.subarray(36)); v.setUint32(40, 800, true);
for (let i = 0; i < 800; i++) wav[44 + i] = 128 + Math.round(60 * Math.sin(i / 4));

const res = await buildPack({
  meta: {
    pack_id: "creator.fixture", version: "1.2.3", name: 'Fixture "quoted" \\ pack',
    description: "Made by the website's pack creator code.\nSecond line.", authors: ["Open SubSpace contributors"],
    license: "MIT", homepage: "https://example.org/pack",
  },
  files: [
    { path: "scripts/main.lua", data: enc.encode("function on_load()\n  print('fixture')\nend\n".repeat(20)) },
    { path: "sounds/tone.wav", data: wav },
    { path: "assets/notes.txt", data: enc.encode("x") },
  ],
}, mode === "stored" ? { deflate: async () => null } : {});
if (!res.ok) { console.error(JSON.stringify(res.problems)); process.exit(1); }
await writeFile(out, res.zip);
console.log(res.sha256);
