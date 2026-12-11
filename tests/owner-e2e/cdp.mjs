// A small driver for headless Chrome over the DevTools protocol, with no npm dependencies (node 22+:
// fetch and WebSocket are built in). Only what the owner walkthrough uses: open a page, wait for
// something on it, click, type, pick, and read text. Every action runs in the page as a user's
// would (a click is el.click(), typing sets the value and fires input and change), so the page's own
// code does the work.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Starts Chrome headless on a fresh profile; returns a Browser. */
export async function launch(chrome, { port = 9333, log = () => {} } = {}) {
  const profile = mkdtempSync(join(tmpdir(), "owner-e2e-chrome-"));
  const proc = spawn(chrome, [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--window-size=1280,900",
    "about:blank",
  ], { stdio: "ignore" });
  let ws = "";
  for (let i = 0; i < 100 && !ws; i++) {
    await sleep(100);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) ws = page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
  }
  if (!ws) { proc.kill(); rmSync(profile, { recursive: true, force: true }); throw new Error("Chrome did not start in 10 s"); }
  const b = new Browser(ws, log);
  await b.open();
  b.close = async () => {
    try { b.sock.close(); } catch { /* gone */ }
    proc.kill();
    await sleep(200);
    rmSync(profile, { recursive: true, force: true });
  };
  return b;
}

class Browser {
  constructor(url, log) { this.url = url; this.log = log; this.id = 0; this.waiting = new Map(); this.console = []; }

  open() {
    return new Promise((resolve, reject) => {
      this.sock = new WebSocket(this.url);
      this.sock.onopen = async () => {
        await this.send("Page.enable");
        await this.send("Runtime.enable");
        resolve();
      };
      this.sock.onerror = (e) => reject(new Error(`DevTools socket: ${e.message || e}`));
      this.sock.onmessage = (m) => {
        const msg = JSON.parse(m.data);
        if (msg.id && this.waiting.has(msg.id)) {
          const { ok, no } = this.waiting.get(msg.id);
          this.waiting.delete(msg.id);
          if (msg.error) no(new Error(msg.error.message)); else ok(msg.result);
        } else if (msg.method === "Runtime.consoleAPICalled") {
          const text = msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
          this.console.push(`${msg.params.type}: ${text}`);
        } else if (msg.method === "Runtime.exceptionThrown") {
          const d = msg.params.exceptionDetails;
          this.console.push(`exception: ${d.exception?.description || d.text}`);
        }
      };
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.sock.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, no) => this.waiting.set(id, { ok, no }));
  }

  /** Runs `fn` (a function, or its source) in the page with `args`; returns its JSON value. */
  async eval(fn, ...args) {
    const src = `(${fn.toString()})(...${JSON.stringify(args)})`;
    const r = await this.send("Runtime.evaluate", { expression: src, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }

  async goto(url) {
    await this.send("Page.navigate", { url });
    await this.until(() => document.readyState === "complete", [], `${url} to load`);
  }

  /** Waits until `fn(...args)` in the page is truthy; returns its value. */
  async until(fn, args = [], what = "the page", ms = 20000) {
    const end = Date.now() + ms;
    let last;
    while (Date.now() < end) {
      try { last = await this.eval(fn, ...args); } catch { last = undefined; }
      if (last) return last;
      await sleep(150);
    }
    throw new Error(`waited ${ms / 1000} s for ${what}`);
  }

  /** Waits for a visible element matching `sel` whose text includes `text` (if given). */
  waitFor(sel, text = "", ms) {
    return this.until((s, t) => {
      const vis = (e) => e && !e.closest("[hidden]") && e.getClientRects().length > 0;
      return [...document.querySelectorAll(s)].some((e) => vis(e) && (!t || e.textContent.includes(t)));
    }, [sel, text], `${sel}${text ? ` "${text}"` : ""}`, ms);
  }

  /** Clicks the first visible element matching `sel` whose text includes `text`. */
  async click(sel, text = "", ms) {
    await this.waitFor(sel, text, ms);
    await this.until((s, t) => {
      const vis = (e) => e && !e.closest("[hidden]") && e.getClientRects().length > 0;
      const e = [...document.querySelectorAll(s)].find((x) => vis(x) && (!t || x.textContent.includes(t)) && !x.disabled);
      if (!e) return false;
      e.scrollIntoView({ block: "center" });
      e.click();
      return true;
    }, [sel, text], `${sel}${text ? ` "${text}"` : ""} to be enabled`, ms);
  }

  /** Types into the first visible input matching `sel`, as a user would. */
  async type(sel, value) {
    await this.waitFor(sel);
    await this.eval((s, v) => {
      const e = [...document.querySelectorAll(s)].find((x) => !x.closest("[hidden]") && x.getClientRects().length > 0);
      e.focus();
      const proto = e.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : e.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(e, v);
      e.dispatchEvent(new Event("input", { bubbles: true }));
      e.dispatchEvent(new Event("change", { bubbles: true }));
    }, sel, value);
  }

  /** The text of every visible element matching `sel`. */
  texts(sel) {
    return this.eval((s) => [...document.querySelectorAll(s)]
      .filter((e) => !e.closest("[hidden]") && e.getClientRects().length > 0)
      .map((e) => e.textContent.replace(/\s+/g, " ").trim()), sel);
  }

  /** Drags the mouse on the first visible `sel` from (fx, fy) to (tx, ty), each a fraction of its
   * width and height, as a pointer would: press, moves, release. */
  async drag(sel, [fx, fy], [tx, ty]) {
    await this.waitFor(sel);
    const r = await this.eval((s) => {
      const e = [...document.querySelectorAll(s)].find((x) => !x.closest("[hidden]") && x.getClientRects().length > 0);
      e.scrollIntoView({ block: "center" });
      const b = e.getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width, h: b.height };
    }, sel);
    const at = (f, g) => ({ x: r.x + f * r.w, y: r.y + g * r.h });
    const p0 = at(fx, fy);
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p0 });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", ...p0, button: "left", buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 8; i++) {
      const p = at(fx + ((tx - fx) * i) / 8, fy + ((ty - fy) * i) / 8);
      await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p, button: "left", buttons: 1 });
      await sleep(20);
    }
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at(tx, ty), button: "left", buttons: 0, clickCount: 1 });
  }

  /** The value of the first input matching `sel`. */
  value(sel) { return this.eval((s) => document.querySelector(s)?.value ?? null, sel); }

  async screenshot(path, writeFile) {
    const r = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    writeFile(path, Buffer.from(r.data, "base64"));
  }
}
