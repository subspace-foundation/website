// Unit tests for @mentions (static/mentions.js). Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mentionParts, mentionText, typedMention, pilotHref } from "../../static/mentions.js";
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
