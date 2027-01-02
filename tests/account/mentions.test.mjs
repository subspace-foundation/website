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

test("links only what the service counts as a mention", () => {
  const linked = (t, n) => mentionParts(t, n).filter((p) => p.name).map((p) => p.text);
  assert.deepEqual(linked("Hi @nova, x@Nova @Novastar \uFF20Nova @Nova.", ["Nova"]), ["@nova", "@Nova"],
    "not after a letter, not inside a longer word, not the full-width sign");
  assert.deepEqual(linked("\u{1D400}@Nova and \u{1D400} @Nova", ["Nova"]), ["@Nova"], "a letter outside the BMP is a letter");
  assert.deepEqual(linked(`${"@a ".repeat(10)}@Nova`, ["Nova"]), [], "only the first 10 signs");
  assert.deepEqual(linked("@A @B @C @D @E @F @A", ["A", "B", "C", "D", "E", "F"]), ["@A", "@B", "@C", "@D", "@E", "@A"],
    "5 names at most; a repeat of one of them is the same mention");
  assert.deepEqual(linked("@\u212Aova", ["Kova"]), [], "ASCII case only, as the service compares names");
});

test("a closed list stays closed when a late answer comes", async () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const f = new El("textarea", doc);
  let answer;
  const fetch = () => new Promise((r) => { answer = r; });
  const pop = attachMentions(doc, f, { fetch });
  const typing = f.type_("Hi @No");
  await f.fire("keydown", { key: "Escape" }); // nothing open yet: no effect
  await f.type_("Hi ");                       // the "@" is gone: the list closes
  answer({ ok: true, status: 200, json: async () => ({ names: ["Nova"] }) });
  await typing;
  assert.equal(pop.hidden, true);
});

test("Ctrl/Cmd+Enter with the list open picks nothing and closes it", async () => {
  const { f, pop } = field(200, ["Nova"]);
  await f.type_("Hi @No");
  assert.equal(pop.hidden, false);
  let stopped = false;
  await f.fire("keydown", { key: "Enter", metaKey: true, preventDefault() { stopped = true; } });
  assert.equal(f.value, "Hi @No");
  assert.equal(pop.hidden, true);
  assert.equal(stopped, false, "left to the box's own send");
});

test("a letter outside the BMP before @ is a letter, for suggestions as for mentions", () => {
  assert.equal(typedMention("\u{1D400}@No", 5), null);
  assert.deepEqual(typedMention("\u{1D400} @No", 6), { start: 3, q: "No" });
});

test("asks only from two characters, as the service answers", async () => {
  const { f, pop, calls } = field(200, ["Nova"]);
  await f.type_("Hi @N");
  assert.equal(calls.length, 0);
  assert.equal(pop.hidden, true);
  await f.type_("Hi @No");
  assert.deepEqual(calls, ["/api/names?q=No"]);
});

test("an answer that comes after the message was sent opens nothing", async () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const f = new El("textarea", doc);
  let answer;
  const pop = attachMentions(doc, f, { fetch: () => new Promise((r) => { answer = r; }) });
  const typing = f.type_("Hi @No");
  f.value = ""; // sent: the page empties the box without an input event
  answer({ ok: true, status: 200, json: async () => ({ names: ["Nova"] }) });
  await typing;
  assert.equal(pop.hidden, true);
});

test("a one-name field suggests from what it holds and takes the name picked", async () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const f = new El("input", doc);
  const calls = [];
  const fetch = async (path) => { calls.push(path); return { ok: true, status: 200, json: async () => ({ names: ["Nova", "Novice"] }) }; };
  const pop = attachMentions(doc, f, { fetch, at: false });
  await f.type_(" no ");
  assert.deepEqual(calls, ["/api/names?q=no"], "no @ needed; trimmed");
  assert.equal(pop.hidden, false);
  await f.fire("keydown", { key: "ArrowDown" });
  await f.fire("keydown", { key: "Enter" });
  assert.equal(f.value, "Novice");
  assert.equal(calls.length, 1, "no new list for the name just put in");
});

test("an older lookup that fails late doesn't close the newer list", async () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const f = new El("textarea", doc);
  const pending = [];
  const fetch = () => new Promise((resolve, reject) => pending.push({ resolve, reject }));
  const pop = attachMentions(doc, f, { fetch });
  const first = f.type_("Hi @Ve");
  const second = f.type_("Hi @Veg");
  pending[1].resolve({ ok: true, status: 200, json: async () => ({ names: ["Vega"] }) });
  await second;
  assert.equal(pop.hidden, false);
  pending[0].reject(new Error("network"));
  await first;
  assert.equal(pop.hidden, false, "still open for @Veg");
});
