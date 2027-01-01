// Unit tests for @mentions (static/mentions.js). Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mentionParts, mentionText, typedMention, pilotHref, attachMentions } from "../../static/mentions.js";
import { El } from "../zones/dom.mjs";

test("finds the names a message mentions, in any case, the longest first", () => {
  assert.deepEqual(mentionParts("Hi @nova and @Nova Prime!", ["Nova", "Nova Prime"]), [
    { text: "Hi " }, { text: "@nova", name: "Nova" }, { text: " and " },
    { text: "@Nova Prime", name: "Nova Prime" }, { text: "!" },
  ]);
  assert.deepEqual(mentionParts("@Vega", []), [{ text: "@Vega" }], "only the names the service gave");
  assert.deepEqual(mentionParts("", ["Vega"]), []);
});

test("links mentions as text, never markup", () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const p = new El("p", doc);
  mentionText(doc, p, "<b>@Vega</b>", ["Vega"]);
  assert.equal(p.textContent, "<b>@Vega</b>");
  const a = p.querySelector("a");
  assert.equal(a.href, "/pilot/?name=Vega");
  assert.equal(a.className, "mention");
  assert.equal(p.querySelectorAll("b").length, 0);
});

test("a profile link encodes the name", () => {
  assert.equal(pilotHref("Nova Prime"), "/pilot/?name=Nova%20Prime");
  assert.equal(pilotHref("a&b"), "/pilot/?name=a%26b");
});

test("knows when a name is being typed after @", () => {
  assert.deepEqual(typedMention("Hi @No", 6), { start: 3, q: "No" });
  assert.equal(typedMention("mail a@b", 8), null, "an address, not a mention");
  assert.equal(typedMention("Hi @", 4), null);
  assert.equal(typedMention("@a\nb", 4), null);
  assert.deepEqual(typedMention("@Vega and", 5), { start: 0, q: "Vega" });
});

test("cuts at the text's own places, even where lowercasing changes a length", () => {
  assert.deepEqual(mentionParts("\u0130 @Bob hi", ["Bob"]), [{ text: "\u0130 " }, { text: "@Bob", name: "Bob" }, { text: " hi" }]);
});

/** A text field whose "@" list reads `names` from a stubbed /api/names answering `status`. */
function field(status, names) {
  const doc = { createElement: (t) => new El(t, doc) };
  const f = new El("textarea", doc);
  const calls = [];
  const fetch = async (path) => { calls.push(path); return { ok: status === 200, status, json: async () => ({ names }) }; };
  const pop = attachMentions(doc, f, { fetch });
  return { f, pop, calls };
}

test("suggests names after @ and puts the one picked in", async () => {
  const { f, pop, calls } = field(200, ["Nova", "NovaAlt"]);
  await f.type_("Hi @No");
  assert.equal(calls[0], "/api/names?q=No");
  assert.equal(pop.hidden, false);
  assert.deepEqual(pop.children.map((li) => li.textContent), ["Nova", "NovaAlt"]);
  await f.fire("keydown", { key: "ArrowDown" });
  await f.fire("keydown", { key: "Enter" });
  assert.equal(f.value, "Hi @NovaAlt ");
  assert.equal(pop.hidden, true);
  assert.equal(calls.length, 1, "no new list for the name just put in");
});

test("without the name lookup, no list opens and typing goes on", async () => {
  const { f, pop } = field(404, null);
  await f.type_("Hi @No");
  assert.equal(pop.hidden, true);
  let stopped = false;
  await f.fire("keydown", { key: "Enter", preventDefault() { stopped = true; } });
  assert.equal(stopped, false, "Enter is left alone");
});
