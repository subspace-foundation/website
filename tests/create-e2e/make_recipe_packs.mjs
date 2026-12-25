// Makes packs from what the HUD timer recipe builds (recipes.js), with the shipped runtime, for
// oss-pack to check and run headless:
//   node tests/create-e2e/make_recipe_packs.mjs <out-dir>
// writes <out-dir>/<name>.zip for each pack below and prints {name: file count} as JSON.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildPack } from "../../static/create/core.js";
import { designerFiles, withPack, MAIN_LUA_STUB } from "../../static/create/design.js";
import { BLANK_DESIGN } from "../../static/create/open.js";
import { HUD_TIMER, applyRecipe } from "../../static/create/recipes.js";

const out = process.argv[2];
if (!out) { console.error("usage: make_recipe_packs.mjs <out-dir>"); process.exit(2); }
const enc = new TextEncoder();
const runtime = await readFile(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");

const meta = (id) => ({
  pack_id: `e2e.recipe-${id}`, version: "1.0.0", name: `Recipe ${id}`, api_version: 2,
  description: `A HUD timer recipe test pack (${id}).`, authors: ["Open SubSpace contributors"], license: "MIT", homepage: "",
});

// oss-pack has no HUD panels, so the pack's own Lua stands in for the client: oss.hud_panel prints
// what it was asked, and ui.slot gives this pack's panels at 100,200, `grow` times the size asked.
// oss-pack's trace leaves out a text's colour, so each change of the clock (the last text drawn,
// over its outline's copies) prints `clock <text> <colour> <scale>`.
const panelStub = (packId, grow) => `local OWN = '${packId}:'
local placed = {}
oss.hud_panel = function(name, spec)
  placed[name] = spec
  print(string.format('hud_panel %s %dx%d %s %d %d range %d-%d %d-%d', name, spec.w, spec.h, spec.place.anchor,
    spec.place.dx, spec.place.dy, spec.min_w, spec.max_w, spec.min_h, spec.max_h))
  return true
end
local shown = nil
function on_draw_hud(ui)
  local last = nil
  local text = ui.text
  ui.text = function(x, y, s, o)
    last = string.format('clock %s %s %s', s, tostring(o and o.color), tostring(o and o.scale))
    return text(x, y, s, o)
  end
  ui.slot = function(full)
    local name = string.sub(full, 1, #OWN) == OWN and string.sub(full, #OWN + 1) or nil
    local spec = name and placed[name]
    if not spec then return nil end
    return { x = 100, y = 200, w = spec.w * ${grow}, h = spec.h * ${grow}, shown = true, by = 'player' }
  end
  design.on_draw_hud(ui)
  if last ~= shown then shown = last; print(last) end
end
`;

const answers = (change) => {
  const a = HUD_TIMER.start(BLANK_DESIGN);
  return { ...a, ...change, sounds: { ...a.sounds, ...(change.sounds || {}) } };
};

const PACKS = {
  // Counts down 6 s once F9 starts it: F10 stops it at 3 s, F11 puts it back at 3.5 s, F9 starts
  // it again at 4 s. Red in the last 3 seconds, a blip each of them and the alarm at the end.
  keys: {
    answers: answers({
      seconds: 6, shape: "plain", style: "client", warnAt: 3,
      start: { kind: "key", key: "F9" }, stop: { kind: "key", key: "F10" }, reset: { kind: "key", key: "F11" },
      sounds: { tick: { kind: "tone", tone: "blip" }, end: { kind: "tone", tone: "alarm" } },
    }),
  },
  // The defaults: down from 2:00 as the pack starts, in a box, in the LCD digits (a grid font made
  // here, which oss-pack checks as an image), at the top left. The player made the panel twice as big.
  defaults: { answers: answers({}), grow: 2 },
  // Up from 0:00 to 0:04 as the pack starts, titled, red in its last 2 seconds, a ding to start.
  up: {
    answers: answers({ count: "up", seconds: 4, shape: "titled", title: "ROUND", warnAt: 2, style: "digits:pixel",
      anchor: "bottom", size: "m", sounds: { start: { kind: "tone", tone: "ding" } } }),
  },
  // The arena's timer: no counter and no rules, only the {scores.timer} token.
  arena: { answers: answers({ count: "arena", style: "client", anchor: "right" }) },
};

await mkdir(out, { recursive: true });
const summary = {};
for (const [name, p] of Object.entries(PACKS)) {
  const problems = HUD_TIMER.problems(p.answers);
  if (Object.keys(problems).length) { console.error(name, JSON.stringify(problems)); process.exit(1); }
  const parts = await HUD_TIMER.build(p.answers, BLANK_DESIGN);
  const packId = meta(name).pack_id;
  const design = withPack(applyRecipe(BLANK_DESIGN, parts), packId);
  const main = `${MAIN_LUA_STUB}\n${panelStub(packId, p.grow ?? 1)}`;
  const files = designerFiles(design, runtime, main);
  files.push({ path: "scripts/main.lua", data: enc.encode(main) });
  files.push(...parts.files);
  const r = await buildPack({ meta: meta(name), files });
  if (!r.ok) { console.error(name, JSON.stringify(r.problems)); process.exit(1); }
  await writeFile(join(out, `${name}.zip`), r.zip);
  summary[name] = files.length;
}
console.log(JSON.stringify(summary));
