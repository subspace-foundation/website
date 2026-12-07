// node --test tests/download/: the Download page's computer detection.
import { test } from "node:test";
import assert from "node:assert/strict";
import { detect } from "../../static/download.js";

test("desktop platforms", () => {
  assert.equal(detect("Win32", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows");
  assert.equal(detect("Windows", ""), "windows"); // userAgentData.platform
  assert.equal(detect("MacIntel", "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)"), "macos");
  assert.equal(detect("macOS", ""), "macos");
  assert.equal(detect("Linux x86_64", "Mozilla/5.0 (X11; Linux x86_64)"), "linux");
  assert.equal(detect("", "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)"), "linux");
});

test("phones and tablets are not computers", () => {
  assert.equal(detect("Linux armv8l", "Mozilla/5.0 (Linux; Android 14) Mobile"), "phone");
  assert.equal(detect("iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), "phone");
});

test("unknown shows everything", () => {
  assert.equal(detect("", ""), "");
  assert.equal(detect(undefined, undefined), "");
});
