// A TOML reader for pack manifests: the parts of TOML 1.0 a manifest uses. These are tables,
// arrays of tables, bare, quoted and dotted keys, basic and literal strings (one line or three
// quotes), integers, floats, booleans, arrays and inline tables. Dates are refused. Returns
// { ok: true, value } or { ok: false, line, message }.

class TomlError extends Error {
  constructor(line, message) { super(message); this.line = line; }
}

const ESC = { b: "\b", t: "\t", n: "\n", f: "\f", r: "\r", '"': '"', "\\": "\\" };

/**
 * A TOML float, kept apart from an integer of the same value (`1.0` from `1`): readToml returns
 * one for every float when asked ({ floats: true }), for a reader whose rules tell them apart (a
 * pack's look). It is a Number, so arithmetic and comparisons work on it as on any number.
 */
export class TomlFloat extends Number {}

/** `floats`: return each float as a TomlFloat rather than a plain number. */
export function readToml(text, { floats = false } = {}) {
  const float = (n) => (floats ? new TomlFloat(n) : n);
  let i = 0;
  let line = 1;
  const fail = (message) => { throw new TomlError(line, message); };
  const peek = (n = 0) => text[i + n];
  const at = (s) => text.startsWith(s, i);
  const step = (n = 1) => { for (let k = 0; k < n; k++) { if (text[i] === "\n") line++; i++; } };

  const skipSpace = () => { while (peek() === " " || peek() === "\t") step(); };
  const skipComment = () => { if (peek() === "#") while (i < text.length && peek() !== "\n") step(); };
  // Blank lines, comments and newlines (between array items and between statements).
  const skipAll = () => {
    for (;;) {
      skipSpace(); skipComment();
      if (peek() === "\n" || (peek() === "\r" && peek(1) === "\n")) { step(peek() === "\r" ? 2 : 1); continue; }
      return;
    }
  };
  const endOfLine = () => {
    skipSpace(); skipComment();
    if (i >= text.length) return;
    if (peek() === "\r" && peek(1) === "\n") return step(2);
    if (peek() === "\n") return step();
    fail(`unexpected "${peek()}" after a value`);
  };

  function basicString() {
    if (at('"""')) {
      step(3);
      if (peek() === "\n") step(); else if (at("\r\n")) step(2);
      let out = "";
      for (;;) {
        if (i >= text.length) fail("a string started with \"\"\" is not closed");
        if (at('"""')) {
          // Up to two quotes may sit just before the closing three.
          let extra = 0;
          while (extra < 2 && text[i + 3 + extra] === '"') extra++;
          out += '"'.repeat(extra);
          step(3 + extra);
          return out;
        }
        if (peek() === "\\") {
          step();
          if (peek() === "\n" || peek() === " " || peek() === "\r") { while (/[\s]/.test(peek() ?? "")) step(); continue; }
          out += escape();
          continue;
        }
        out += peek(); step();
      }
    }
    step();
    let out = "";
    for (;;) {
      const c = peek();
      if (c === undefined || c === "\n") fail("a string is not closed on its line");
      if (c === '"') { step(); return out; }
      if (c === "\\") { step(); out += escape(); continue; }
      out += c; step();
    }
  }
  function escape() {
    const c = peek();
    if (c in ESC) { step(); return ESC[c]; }
    if (c === "u" || c === "U") {
      const n = c === "u" ? 4 : 8;
      const hex = text.slice(i + 1, i + 1 + n);
      if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== n) fail(`"\\${c}" needs ${n} hex digits`);
      step(1 + n);
      return String.fromCodePoint(parseInt(hex, 16));
    }
    fail(`"\\${c ?? ""}" is not an escape TOML knows`);
  }
  function literalString() {
    if (at("'''")) {
      step(3);
      if (peek() === "\n") step(); else if (at("\r\n")) step(2);
      const end = text.indexOf("'''", i);
      if (end < 0) fail("a string started with ''' is not closed");
      const out = text.slice(i, end);
      step(end - i + 3);
      return out;
    }
    step();
    const end = text.indexOf("'", i);
    const nl = text.indexOf("\n", i);
    if (end < 0 || (nl >= 0 && nl < end)) fail("a string is not closed on its line");
    const out = text.slice(i, end);
    step(end - i + 1);
    return out;
  }

  function key() {
    const parts = [];
    for (;;) {
      skipSpace();
      if (peek() === '"') parts.push(basicString());
      else if (peek() === "'") parts.push(literalString());
      else {
        const m = /^[A-Za-z0-9_-]+/.exec(text.slice(i));
        if (!m) fail(`expected a key, found "${peek() ?? "the end"}"`);
        parts.push(m[0]);
        step(m[0].length);
      }
      skipSpace();
      if (peek() !== ".") return parts;
      step();
    }
  }

  function value() {
    const c = peek();
    if (c === '"') return basicString();
    if (c === "'") return literalString();
    if (c === "[") {
      step();
      const out = [];
      for (;;) {
        skipAll();
        if (peek() === "]") { step(); return out; }
        out.push(value());
        skipAll();
        if (peek() === ",") { step(); continue; }
        if (peek() === "]") { step(); return out; }
        fail("expected \",\" or \"]\" in an array");
      }
    }
    if (c === "{") {
      step();
      const out = {};
      skipSpace();
      if (peek() === "}") { step(); return out; }
      for (;;) {
        const k = key();
        if (peek() !== "=") fail('expected "=" after a key');
        step(); skipSpace();
        put(out, k, value());
        skipSpace();
        if (peek() === ",") { step(); continue; }
        if (peek() === "}") { step(); return out; }
        fail("expected \",\" or \"}\" in an inline table");
      }
    }
    const m = /^[^\s,\]}#]+/.exec(text.slice(i));
    if (!m) fail(`expected a value, found "${c ?? "the end"}"`);
    const word = m[0];
    step(word.length);
    if (word === "true") return true;
    if (word === "false") return false;
    if (/^[+-]?(0|[1-9](_?[0-9])*)$/.test(word)) return Number(word.replace(/_/g, ""));
    if (/^0x[0-9a-fA-F](_?[0-9a-fA-F])*$/.test(word)) return parseInt(word.slice(2).replace(/_/g, ""), 16);
    if (/^[+-]?(0|[1-9](_?[0-9])*)(\.[0-9](_?[0-9])*)?([eE][+-]?[0-9](_?[0-9])*)?$/.test(word)) return float(Number(word.replace(/_/g, "")));
    if (/^[+-]?(inf|nan)$/.test(word)) return float(Number(word.replace("inf", "Infinity").replace("nan", "NaN")));
    if (/^\d{4}-\d{2}-\d{2}/.test(word)) fail("dates are not used in pack manifests");
    fail(`"${word}" is not a TOML value`);
  }

  const defined = new WeakSet(); // tables opened with [header] or given values, so a second [same] is refused
  function put(table, parts, v) {
    let t = table;
    for (const p of parts.slice(0, -1)) {
      if (!(p in t)) t[p] = {};
      else if (typeof t[p] !== "object" || Array.isArray(t[p])) fail(`"${parts.join(".")}" is set twice`);
      t = t[p];
    }
    const last = parts[parts.length - 1];
    if (Object.prototype.hasOwnProperty.call(t, last)) fail(`"${parts.join(".")}" is set twice`);
    t[last] = v;
  }

  const root = {};
  let current = root;
  try {
    for (;;) {
      skipAll();
      if (i >= text.length) break;
      if (peek() === "[") {
        const many = at("[[");
        step(many ? 2 : 1);
        const parts = key();
        if (!at(many ? "]]" : "]")) fail(`expected "${many ? "]]" : "]"}" to close a table header`);
        step(many ? 2 : 1);
        let t = root;
        for (const p of parts.slice(0, -1)) {
          if (!(p in t)) t[p] = {};
          t = Array.isArray(t[p]) ? t[p][t[p].length - 1] : t[p];
          if (typeof t !== "object") fail(`"${parts.join(".")}" is not a table`);
        }
        const last = parts[parts.length - 1];
        if (many) {
          if (!(last in t)) t[last] = [];
          if (!Array.isArray(t[last])) fail(`"${parts.join(".")}" is already a table, not an array of tables`);
          t[last].push({});
          current = t[last][t[last].length - 1];
        } else {
          if (last in t && (typeof t[last] !== "object" || Array.isArray(t[last]) || defined.has(t[last])))
            fail(`[${parts.join(".")}] is defined twice`);
          if (!(last in t)) t[last] = {};
          current = t[last];
          defined.add(current);
        }
        endOfLine();
        continue;
      }
      const k = key();
      if (peek() !== "=") fail('expected "=" after a key');
      step(); skipSpace();
      put(current, k, value());
      endOfLine();
    }
  } catch (e) {
    if (e instanceof TomlError) return { ok: false, line: e.line, message: e.message };
    throw e;
  }
  return { ok: true, value: root };
}
