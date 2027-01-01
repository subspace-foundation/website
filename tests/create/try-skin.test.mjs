// "Try on the stage" (website#606): the JSON try_skin gets for each choice, the scene the stage
// starts in, the tried skins sent again after a reload or a restart and forgotten for another pack,
// a stand-in client without the hook sent nothing, and the editor page's wiring. Run with:
// node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PARTS, SOLO, NO_HOOK, cantRun, sceneFor, skinsToSend, triedText, sendText, createTrySkin, tryThenShow } from "../../static/create/try-skin.js";
import { createLiveStage } from "../../static/create/stage.js";

const ember = { id: 3, name: "Ember", ships: [0, 1], roll: "made", access: "free" };
const frost = { id: 7, name: "Frost", ships: [5], roll: "none", access: "free" };
const bare = { id: 9, name: "Bare", ships: [], roll: "made", access: "free" };

test("the parts are your ship and the pair scene's other one", () => {
  assert.deepEqual(PARTS.map((p) => p.id), ["me", "other"]);
});

test("the stage starts in pair only with a client that has try_skin", () => {
  assert.equal(sceneFor("pair", true), "pair");
  assert.equal(sceneFor("pair", false), "solo", "an older client refuses pair");
  assert.equal(sceneFor("solo", true), "solo", "the author's own choice of solo stays");
  assert.equal(sceneFor("", true), "solo");
});

test("the JSON sent for each choice: each part's ship and the skin's sheet id", () => {
  assert.deepEqual(skinsToSend({ me: { skin: 3, ship: 1 }, other: null }, [ember, frost]).json, { me: { ship: 1, sheet: 3 } });
  assert.deepEqual(skinsToSend({ me: null, other: { skin: 7, ship: 5 } }, [ember, frost]).json, { other: { ship: 5, sheet: 7 } });
  assert.deepEqual(skinsToSend({ me: { skin: 3, ship: 0 }, other: { skin: 7, ship: 5 } }, [ember, frost]),
    { json: { me: { ship: 0, sheet: 3 }, other: { ship: 5, sheet: 7 } }, gone: [] });
  assert.deepEqual(skinsToSend({ me: null, other: null }, [ember]), { json: {}, gone: [] }, "nothing tried: {} takes every skin off");
  // A ship the skin no longer lists goes as it is: the client draws it stock, as a zone would.
  assert.deepEqual(skinsToSend({ me: { skin: 7, ship: 0 } }, [frost]).json, { me: { ship: 0, sheet: 7 } });
  // A skin removed, or no longer written (no ship), isn't sent.
  assert.deepEqual(skinsToSend({ me: { skin: 3, ship: 0 }, other: { skin: 9, ship: 0 } }, [frost, bare]), { json: {}, gone: ["me", "other"] });
});

test("what the Skins tab says is tried, and what a send said", () => {
  assert.equal(triedText({ me: null, other: null }, [ember]), "");
  assert.equal(triedText({ me: { skin: 3, ship: 1 } }, [ember]), "Your ship: Ember on the Javelin.");
  assert.equal(triedText({ other: { skin: 3, ship: 5 } }, [ember]), "The other ship: Ember on the Weasel, which it no longer lists, so the Weasel is drawn stock.");
  assert.match(triedText({ me: { skin: 3, ship: 0 } }, []), /^Your ship: sheet 3 isn't a skin the pack writes now/);
  assert.equal(sendText("sent"), "");
  assert.match(sendText("unsupported"), /can't try skins: it has no try_skin/);
  assert.match(sendText("other"), /another pack \(the client runs one a page\), so these skins aren.t on it\. Tried skins are forgotten when the page reloads or another pack opens\./);
  assert.match(sendText(null), /set the stage to Live client/);
});

function harness({ how = "sent", scene = "pair" } = {}) {
  const sent = [];
  let pack = "me.skins";
  let skins = [ember, frost];
  let answer = how;
  const t = createTrySkin({ packId: () => pack, skins: () => skins, scene: () => scene,
    send: (json) => { sent.push(JSON.stringify(json)); return answer; } });
  return { t, sent, open: (id) => { pack = id; }, setSkins: (s) => { skins = s; }, answer: (a) => { answer = a; } };
}

test("trying and taking off send the JSON; again() sends it after a reload or restart, and only once something was tried", () => {
  const { t, sent, setSkins } = harness();
  assert.equal(t.again(), undefined, "nothing tried: a reload or a new client is sent nothing");
  assert.deepEqual(sent, []);
  assert.equal(t.tryOn("me", 3, 1), "sent");
  assert.equal(t.tryOn("other", 7, 5), "sent");
  assert.deepEqual(sent, ['{"me":{"ship":1,"sheet":3}}', '{"me":{"ship":1,"sheet":3},"other":{"ship":5,"sheet":7}}']);
  assert.equal(t.again(), "sent", "a reload or a restart sends the tried skins again");
  assert.equal(sent.at(-1), '{"me":{"ship":1,"sheet":3},"other":{"ship":5,"sheet":7}}');
  // A save that drops a skin sends the rest: the client draws the ship stock.
  setSkins([frost]);
  t.again();
  assert.equal(sent.at(-1), '{"other":{"ship":5,"sheet":7}}');
  assert.match(t.text(), /^Your ship: sheet 3 isn't a skin the pack writes now/);
  assert.equal(t.takeOff(), "sent");
  assert.equal(sent.at(-1), "{}");
  assert.deepEqual(t.tried, { me: null, other: null });
  const n = sent.length;
  assert.equal(t.again(), undefined, "taken off: nothing to send again");
  assert.equal(sent.length, n);
  assert.throws(() => t.tryOn("third", 3, 0), /no part third/);
});

test("another pack starts with nothing tried; a new pack id keeps them", () => {
  const { t, sent, open } = harness();
  t.tryOn("me", 3, 0);
  t.moved("me.skins", "me.renamed");
  open("me.renamed");
  assert.deepEqual(t.tried.me, { skin: 3, ship: 0 }, "the Details panel's new id keeps the tried skins");
  open("other.pack");
  assert.deepEqual(t.tried, { me: null, other: null }, "another pack's tab shows nothing tried");
  const n = sent.length;
  assert.equal(t.again(), undefined, "and its reloads send nothing");
  assert.equal(sent.length, n);
  assert.equal(t.text(), "");
});

test("the line says what the send said, and that solo has no other ship", () => {
  const old = harness({ how: "unsupported" });
  old.t.tryOn("me", 3, 0);
  assert.equal(old.t.text(), `Your ship: Ember on the Warbird. ${sendText("unsupported")}`);
  const solo = harness({ scene: "solo" });
  solo.t.tryOn("me", 3, 0);
  assert.equal(solo.t.text(), "Your ship: Ember on the Warbird.", "your own ship is in solo too");
  solo.t.tryOn("other", 7, 5);
  assert.ok(solo.t.text().endsWith(SOLO));
  const pair = harness();
  pair.t.tryOn("other", 7, 5);
  assert.ok(!pair.t.text().includes(SOLO));
});

// The tried skins through the stage to a stand-in client (stage.js createLiveStage, as the page
// wires it): the JSON it gets, and nothing for one without the hook.
async function withStage(game, f) {
  const saved = { document: globalThis.document, HTMLCanvasElement: globalThis.HTMLCanvasElement, MutationObserver: globalThis.MutationObserver,
    ossPreviewLook: globalThis.ossPreviewLook, ossPreviewStats: globalThis.ossPreviewStats };
  const had = new Set(Object.keys(saved).filter((k) => k in globalThis));
  Object.assign(globalThis, { document: { body: { children: [] } }, HTMLCanvasElement: class {}, MutationObserver: class { observe() {} disconnect() {} } });
  try {
    await f(createLiveStage({ host: {}, game, info: {} }));
  } finally {
    Object.assign(globalThis, saved);
    for (const k of Object.keys(saved)) if (!had.has(k)) delete globalThis[k];
  }
}

test("through the stage: the client's try_skin gets the JSON, in the scene the page chose; one without it gets nothing", async () => {
  const calls = [];
  const game = { start_preview: (_, scene) => calls.push(["start", scene]), reload_pack() {}, reload_pack_quiet: () => calls.push(["reload"]),
    try_skin: (json) => calls.push(["try_skin", json]) };
  await withStage(game, async (live) => {
    const t = createTrySkin({ packId: () => "me.skins", skins: () => [ember], send: (v) => live.trySkin(v) });
    assert.equal(t.tryOn("me", 3, 1), null, "before the client runs, nothing goes");
    assert.deepEqual(calls, []);
    await live.run("v1", sceneFor("pair", live.has("try_skin")));
    t.again();
    await live.run("v2");
    t.again();
    t.takeOff();
    assert.deepEqual(calls, [["start", "pair"], ["try_skin", '{"me":{"ship":1,"sheet":3}}'], ["reload"], ["try_skin", '{"me":{"ship":1,"sheet":3}}'], ["try_skin", "{}"]]);
  });
  const oldCalls = [];
  const old = { start_preview: (_, scene) => oldCalls.push(["start", scene]), reload_pack() {} };
  await withStage(old, async (live) => {
    const t = createTrySkin({ packId: () => "me.skins", skins: () => [ember], send: (v) => live.trySkin(v) });
    await live.run("v1", sceneFor("pair", live.has("try_skin")));
    assert.equal(t.tryOn("me", 3, 1), "unsupported");
    assert.deepEqual(oldCalls, [["start", "solo"]], "started in solo, and sent no skin");
  });
});

test("blocked (a client without try_skin, or none that can run): nothing is recorded or sent, and the line says why at once", () => {
  let why = null;
  const sent = [];
  const t = createTrySkin({ packId: () => "me.skins", skins: () => [ember], blocked: () => why,
    send: (json) => { sent.push(JSON.stringify(json)); return "sent"; } });
  assert.equal(t.usable, true, "not known yet: the controls are on");
  assert.equal(t.tryOn("me", 3, 0), "sent", "tried before the client loaded");
  why = NO_HOOK;
  assert.equal(t.usable, false);
  assert.equal(t.text(), NO_HOOK, "said before any click");
  assert.deepEqual(t.tried, { me: null, other: null }, "what was tried before it loaded is dropped");
  const n = sent.length;
  assert.equal(t.tryOn("other", 3, 1), "blocked");
  assert.equal(t.takeOff(), "blocked");
  assert.equal(t.again(), undefined);
  assert.deepEqual(t.tried, { me: null, other: null }, "a click records nothing");
  assert.equal(sent.length, n, "and sends nothing");
  why = cantRun("This browser has no WebAssembly.");
  assert.equal(t.text(), "The live client can't run here, so skins can't be tried on it. This browser has no WebAssembly.");
});

test("closing a pack takes its skins off the client, while it is still the open one", () => {
  const { t, sent, open } = harness();
  assert.equal(t.closing(), undefined, "nothing tried: nothing sent");
  assert.deepEqual(sent, []);
  t.tryOn("me", 3, 0);
  assert.equal(t.closing(), "sent");
  assert.equal(sent.at(-1), "{}");
  assert.equal(t.how, undefined, "nothing tried: no last send to speak of");
  assert.deepEqual(t.tried, { me: null, other: null });
  open("other.pack");
  assert.equal(t.text(), "");
});

test("tryThenShow: sends, saves, and shows the stage only when the skin went; waits for the save", async () => {
  for (const [how, shown] of [["sent", true], ["unsupported", false], ["other", false], [null, false], ["blocked", false]]) {
    const steps = [];
    let done;
    const saving = new Promise((r) => { done = r; });
    const p = tryThenShow(() => { steps.push("send"); return how; }, { save: () => { steps.push("save"); return saving; }, show: () => steps.push("show") });
    let settled = false;
    p.then(() => { settled = true; });
    await Promise.resolve();
    assert.deepEqual(steps, shown ? ["send", "save", "show"] : ["send", "save"], String(how));
    assert.equal(settled, false, "not before the save is done");
    done();
    assert.equal(await p, how);
  }
});

// The page itself needs most of the creator to build, so this checks its source: the tried skins
// go again where a reload or a new client happens, the stage starts in the scene sceneFor gives,
// and the Skins tab hears when the client's hook is known. A guard against a call being dropped;
// the behaviour is tested above and in stage.test.mjs (createScenePicker) and skins-ui.test.mjs.
test("the page sends the tried skins after a reload and a start, picks the scene by the hook, and gives the Skins tab the stage", async () => {
  const src = await readFile(new URL("../../static/create/editor-page.js", import.meta.url), "utf8");
  const body = (head) => {
    const at = src.indexOf(`\n  ${head}`);
    assert.ok(at >= 0, `the page has ${head}`);
    return src.slice(at, src.indexOf("\n  }\n", at));
  };
  assert.match(body("async function save("), /live\.run\(bytes\)\.then\(\(how\) => \{[^]*?tryLook\.apply\(\);\n(?:\s*\/\/.*\n)*\s*trySkin\.again\(\);/,
    "a reload after a save sends the tried skins again");
  const start = body("async function startLive(");
  assert.match(start, /await live\.load\(\);[^]*?skinHook = live\.has\("try_skin"\);\n\s*skinsView\.stageChanged\(\);\n\s*if \(!session \|\| mode !== "live"\) return;/,
    "the Skins tab follows the hook as soon as the client loads");
  assert.match(start, /liveScene = sceneFor\(scenes\.chosen\(\), skinHook\);\n\s*scenes\.started\(liveScene, skinHook\);/, "the scene by the hook");
  assert.match(start, /await live\.run\(await bytesNow\(\), liveScene\);[^]*?trySkin\.again\(\);/, "a started client gets the tried skins");
  assert.match(body("function unavailable("), /skinsView\.stageChanged\(\);/, "no client here: the Skins tab says why");
  assert.match(body("async function open("), /if \(session\) trySkin\.closing\(\);\n\s*session = \{/, "the last pack's skins come off before another opens");
  assert.match(src, /blocked: \(\) => \(liveProblem \? cantRun\(liveProblem\) : skinHook === false \? NO_HOOK : null\)/);
  assert.match(src, /trySkin\.moved\(was, session\.packId\);/, "a new pack id keeps them");
  assert.match(src, /send: \(values\) => \(!live\?\.started \|\| !session \? null : livePack === session\.packId \? live\.trySkin\(values\) : "other"\)/,
    "only a client running this pack gets them");
  assert.match(src, /const tryOnStage = \(sendNow\) => tryThenShow\(sendNow, \{[^]*?show: \(\) => \{ if \(mode !== "live" && !liveProblem\) setMode\("live"\); setTab\("design"\); \$\("e-tab-design"\)\.focus\(\); \}/,
    "a try shows the live stage (from Sketch too), with the focus on its tab");
  assert.match(src, /createSkinsView\(\{[^]*?stage: \{[^]*?get usable\(\) \{ return trySkin\.usable; \}[^]*?tryOn: \(part, skin, ship\) => tryOnStage\(/, "the Skins tab tries through the stage");
});
