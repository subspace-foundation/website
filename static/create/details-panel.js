// The designer's Details panel: the manifest's name, id, version, description, authors, licence
// and homepage, checked as they are typed with the spec's rules (manifest.js). Valid details go
// into the session at once and the editor saves them; a problem holds saving and Download until
// it's fixed. Pack text only ever goes into textContent and input values.

import { DETAILS, fieldProblems, authorsFrom, detailsSet } from "./manifest.js";

const FIX_FIRST = "Not saved: fix the details first.";

/**
 * Keeps the design's zip in `store` under the session's pack id. A new pack id moves the design:
 * the copy kept under the old id (`session.keptAs`) is removed, but only once the new one is kept,
 * so a failed save never loses the last good copy.
 */
export async function keepDesign(store, session, bytes) {
  await store.keep({ pack_id: session.packId, name: session.name, version: session.version, bytes, mine: true });
  if (session.keptAs !== session.packId) await store.remove(session.keptAs).catch(() => {});
  session.keptAs = session.packId;
}

/**
 * The panel. `$` finds page elements, `el` builds them (textContent only), `store` keeps packs.
 * `onValid(was)` is called after valid details went into the session (`was` is the pack id
 * before), `onInvalid()` when a problem holds saving.
 */
export function createDetailsPanel({ $, el, store, onValid, onInvalid }) {
  let session = null; // { report, packId, name, version, meta, set, keptAs }
  let bad = false;
  let seq = 0;

  function show(on) {
    $("e-details").hidden = !on;
    $("e-details-btn").setAttribute("aria-expanded", String(on));
  }

  function render() {
    const m = session.meta;
    $("e-dfields").replaceChildren(...DETAILS.map((f) => {
      const value = f.key === "authors" ? (m.authors || []).join(", ") : m[f.key] || "";
      const attrs = { id: `e-d-${f.key}`, class: `c2-in${f.mono ? " c2-mono" : ""}`, autocomplete: "off", value,
        placeholder: f.placeholder || "", oninput: check };
      if (f.max) attrs.maxLength = f.max;
      if (f.mono) attrs.spellcheck = false;
      const input = f.lines ? el("textarea", { ...attrs, rows: f.lines }) : el("input", attrs);
      const help = f.hint ? el("p", { class: "c2-note", id: `e-dh-${f.key}`, textContent: f.hint }) : null;
      if (help) input.setAttribute("aria-describedby", help.id);
      return el("div", { class: `c2-dfield${f.lines ? " c2-dwide" : ""}` },
        el("label", { htmlFor: attrs.id }, f.label, f.required ? el("span", { class: "c2-req", textContent: " required" }) : ""),
        input, ...(help ? [help] : []), el("p", { class: "c2-msg err", id: `e-dm-${f.key}`, role: "status" }));
    }));
  }

  function read() {
    const v = (key) => $(`e-d-${key}`).value.trim();
    return { pack_id: v("pack_id"), version: v("version"), name: v("name"), description: v("description"),
      authors: authorsFrom(v("authors")), license: v("license"), homepage: v("homepage") };
  }

  async function check() {
    const mine = ++seq;
    const at = session;
    const next = read();
    const probs = fieldProblems(next);
    if (!probs.some((p) => p.where === "pack_id") && next.pack_id !== session.keptAs && store.available) {
      const other = await store.get(next.pack_id).catch(() => null);
      if (mine !== seq || at !== session) return; // a later check, or another pack, came first
      if (other) probs.push({ where: "pack_id",
        message: `Another pack in this browser is ${next.pack_id}: pick another id, or open that one from the start.` });
    }
    for (const f of DETAILS) $(`e-dm-${f.key}`).textContent = probs.find((p) => p.where === f.key)?.message ?? "";
    bad = probs.length > 0;
    $("e-download").disabled = bad;
    if (bad) {
      $("e-saved").textContent = FIX_FIRST;
      onInvalid?.();
      return;
    }
    const was = session.packId;
    session.meta = { ...session.meta, ...next };
    session.packId = next.pack_id;
    session.name = next.name;
    session.version = next.version;
    const { api_version } = session.set;
    session.set = { pack_id: next.pack_id, ...(api_version ? { api_version } : {}), ...detailsSet(session.report.meta, next) };
    onValid?.(was);
  }

  $("e-details-btn").addEventListener("click", () => show($("e-details").hidden));
  $("e-details-close").addEventListener("click", () => { show(false); $("e-details-btn").focus(); });
  $("e-details").addEventListener("submit", (ev) => ev.preventDefault());

  return {
    /** Shows `s`'s details, closed, with nothing held. */
    open(s) {
      session = s;
      bad = false;
      seq++; // a check still waiting on the store belongs to the pack before
      $("e-download").disabled = false;
      render();
      show(false);
    },
    show,
    check,
    /** True while a problem holds saving and Download. */
    get bad() { return bad; },
    FIX_FIRST,
  };
}
