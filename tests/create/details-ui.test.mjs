// The Details panel's and the blank-design form's wiring, on a small DOM stand-in (dom.mjs).
// Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { page } from "./dom.mjs";
import { createDetailsPanel, keepDesign } from "../../static/create/details-panel.js";
import { createNewDesignForm, newDesignFields } from "../../static/create/new-design.js";
import { packStore, memoryBackend } from "../../static/create/store.js";

const PANEL_IDS = ["e-details", "e-details-btn", "e-details-close", "e-dfields", "e-download", "e-saved"];
const FORM_IDS = ["new-design", "nd-form", "nd-name", "nd-id", "nd-msg", "nd-create", "nd-cancel"];

function session(extra = {}) {
  const meta = { pack_id: "kill-counter", version: "0.1.0", name: "Kill Counter", description: "Counts kills.",
    authors: [], license: "", homepage: "", api_version: 2 };
  return { report: { meta }, packId: meta.pack_id, name: meta.name, version: meta.version, meta: { ...meta },
    set: { pack_id: meta.pack_id }, keptAs: meta.pack_id, ...extra };
}

async function panel(store = packStore(memoryBackend())) {
  const { $, el } = page(PANEL_IDS);
  const calls = { valid: [], invalid: 0 };
  const p = createDetailsPanel({ $, el, store, onValid: (was) => calls.valid.push(was), onInvalid: () => { calls.invalid++; } });
  const s = session();
  p.open(s);
  return { $, p, s, calls, store };
}

test("the panel shows the pack's details, closed, and the Details button opens and closes it", async () => {
  const { $ } = await panel();
  assert.equal($("e-d-name").value, "Kill Counter");
  assert.equal($("e-d-pack_id").value, "kill-counter");
  assert.equal($("e-d-description").tagName, "TEXTAREA");
  assert.match($("e-dh-version").textContent, /Raise it for every change you publish/);
  assert.equal($("e-details").hidden, true);
  await $("e-details-btn").fire("click");
  assert.equal($("e-details").hidden, false);
  assert.equal($("e-details-btn").getAttribute("aria-expanded"), "true");
  await $("e-details-close").fire("click");
  assert.equal($("e-details").hidden, true);
});

test("a bad value shows the spec's message and holds Download; fixing it saves", async () => {
  const { $, p, s, calls } = await panel();
  await $("e-d-version").type("1.0");
  assert.match($("e-dm-version").textContent, /is not a version like "1.0.0"/);
  assert.equal($("e-download").disabled, true);
  assert.equal(p.bad, true);
  assert.equal($("e-saved").textContent, p.FIX_FIRST);
  assert.equal(calls.invalid, 1);
  assert.equal(s.version, "0.1.0", "a bad value doesn't reach the session");

  await $("e-d-version").type("1.0.0");
  await $("e-d-authors").type("One, Two");
  assert.equal($("e-dm-version").textContent, "");
  assert.equal($("e-download").disabled, false);
  assert.equal(p.bad, false);
  assert.equal(s.version, "1.0.0");
  assert.deepEqual(s.set, { pack_id: "kill-counter", version: "1.0.0", authors: ["One", "Two"] });
  assert.deepEqual(calls.valid, ["kill-counter", "kill-counter"]);
});

test("an id another kept pack has is refused; a free one moves the kept design", async () => {
  const store = packStore(memoryBackend());
  const bytes = new Uint8Array([1]);
  await store.keep({ pack_id: "kill-counter", name: "Kill Counter", version: "0.1.0", bytes, mine: true });
  await store.keep({ pack_id: "someone.other", name: "Other", version: "1.0.0", bytes, mine: true });
  const { $, s, calls } = await panel(store);

  await $("e-d-pack_id").type("someone.other");
  assert.match($("e-dm-pack_id").textContent, /Another pack in this browser is someone.other/);
  assert.equal(s.packId, "kill-counter");

  await $("e-d-pack_id").type("me.kill-counter");
  assert.equal($("e-dm-pack_id").textContent, "");
  assert.equal(s.packId, "me.kill-counter");
  assert.equal(calls.valid.at(-1), "kill-counter");
  await keepDesign(store, s, new Uint8Array([2]));
  assert.deepEqual((await store.list()).map((r) => r.pack_id).sort(), ["me.kill-counter", "someone.other"]);
  assert.equal(s.keptAs, "me.kill-counter");
  assert.deepEqual((await store.get("someone.other")).bytes, bytes, "the other pack is untouched");
});

test("a failed save keeps the old copy", async () => {
  const store = packStore(memoryBackend());
  await store.keep({ pack_id: "a", name: "A", version: "0.1.0", bytes: new Uint8Array([1]), mine: true });
  const failing = { ...store, keep: async () => { throw new Error("full"); }, remove: store.remove };
  const s = session({ packId: "b", keptAs: "a" });
  await assert.rejects(keepDesign(failing, s, new Uint8Array([2])), /full/);
  assert.ok(await store.get("a"));
  assert.equal(s.keptAs, "a");
});

test("a check still waiting on the store doesn't reach the next pack", async () => {
  let release;
  const slow = { available: true, get: () => new Promise((r) => { release = () => r(null); }) };
  const { $, el } = page(PANEL_IDS);
  const p = createDetailsPanel({ $, el, store: slow });
  const first = session();
  p.open(first);
  const pending = (async () => { $("e-d-pack_id").value = "me.first"; await p.check(); })();
  const second = session();
  p.open(second);
  release();
  await pending;
  assert.equal(first.packId, "kill-counter");
  assert.equal(second.packId, "kill-counter");
});

test("the blank-design form makes the id from the name until the user types one", async () => {
  const { $ } = page(FORM_IDS);
  const store = packStore(memoryBackend());
  await store.keep({ pack_id: "kill-counter", name: "x", version: "0.1.0", bytes: new Uint8Array([1]) });
  const made = [];
  const form = createNewDesignForm({ $, store, make: async (m) => { made.push(m); } });
  $("nd-form").hidden = true;

  await $("new-design").fire("click");
  assert.equal($("nd-form").hidden, false);
  assert.equal($("new-design").getAttribute("aria-expanded"), "true");
  await $("nd-name").type("Kill Counter");
  assert.equal($("nd-id").value, "kill-counter-2", "kept free of the ids in this browser");
  await $("nd-id").type("me.kills");
  await $("nd-name").type("Kill Counter Deluxe");
  assert.equal($("nd-id").value, "me.kills", "a typed id stays");

  await form.submit();
  assert.deepEqual(made.map((m) => [m.name, m.pack_id]), [["Kill Counter Deluxe", "me.kills"]]);
  assert.equal($("nd-form").hidden, true);
});

test("the blank-design form refuses a taken id, shows a failed make, and cancels", async () => {
  const { $ } = page(FORM_IDS);
  const store = packStore(memoryBackend());
  await store.keep({ pack_id: "taken", name: "x", version: "0.1.0", bytes: new Uint8Array([1]) });
  let fail = true;
  const form = createNewDesignForm({ $, store, make: async () => { if (fail) throw new Error("no runtime"); } });
  await form.ask();

  await $("nd-name").type("Taken");
  await $("nd-id").type("taken");
  await form.submit();
  assert.match($("nd-msg").textContent, /Another pack in this browser is taken/);

  await $("nd-id").type("free");
  await form.submit();
  assert.equal($("nd-msg").textContent, "The design couldn't be made: no runtime");
  assert.equal($("nd-form").hidden, false);
  assert.equal($("nd-create").disabled, false);

  await $("nd-cancel").fire("click");
  assert.equal($("nd-form").hidden, true);
  assert.equal($("new-design").getAttribute("aria-expanded"), "false");
});

test("the blank start switches a form the cosmetic start opened, and Cancel returns focus to the button that opened it", async () => {
  const { $ } = page([...FORM_IDS, "new-cosmetic"]);
  createNewDesignForm({ $, store: packStore(memoryBackend()), make: async () => {} });
  $("nd-form").hidden = true;
  // As start.js's cosmetic button does: the form opened for it.
  await $("new-design").fire("click");
  $("new-design").setAttribute("aria-expanded", "false");
  $("new-cosmetic").setAttribute("aria-expanded", "true");
  await $("new-design").fire("click");
  assert.equal($("nd-form").hidden, false, "switched, not closed");
  assert.equal($("new-design").getAttribute("aria-expanded"), "true");
  await $("new-design").fire("click");
  assert.equal($("nd-form").hidden, true, "then closed");
  // Opened for the cosmetic start and cancelled: focus goes back to it.
  await $("new-design").fire("click");
  $("new-design").setAttribute("aria-expanded", "false");
  $("new-cosmetic").setAttribute("aria-expanded", "true");
  let focused = null;
  $("new-cosmetic").focus = () => { focused = "new-cosmetic"; };
  $("new-design").focus = () => { focused = "new-design"; };
  await $("nd-cancel").fire("click");
  assert.equal(focused, "new-cosmetic");
  assert.equal($("nd-form").hidden, true);
});

test("newDesignFields gives the first problem in reading order", () => {
  const taken = new Set(["kill-counter"]);
  assert.equal(newDesignFields("", "Bad Id", taken).problem, "Give the design a name.");
  assert.match(newDesignFields("x".repeat(65), "kill-counter", taken).problem, /name must be 1 to 64/);
  assert.match(newDesignFields("Kill Counter", "Bad Id", taken).problem, /is not a valid pack id/);
  assert.match(newDesignFields("Kill Counter", "", taken).problem, /missing the required field "pack_id"/);
  assert.match(newDesignFields("Kill Counter", "kill-counter", taken).problem, /Another pack in this browser/);
  assert.equal(newDesignFields("Kill Counter", "kill-counter-2", taken).problem, null);
});
