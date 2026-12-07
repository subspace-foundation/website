// Every page module must parse as a module. Most page modules (start.js and
// editor-page.js) need a browser, so no other test imports them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const dir = new URL("../../static/create/", import.meta.url);

for (const name of readdirSync(dir).filter((f) => f.endsWith(".js"))) {
  test(`${name} parses as a module`, () => {
    const r = spawnSync(process.execPath, ["--input-type=module", "--check"],
      { input: readFileSync(new URL(name, dir)), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  });
}
