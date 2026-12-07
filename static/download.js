// /download/: show the visitor's computer first, with the others one click away.
// With no script the page shows every computer's buttons and steps; this only narrows it.
// It reads the browser's own idea of the platform and sends nothing anywhere.

const KNOWN = ["windows", "macos", "linux"];

export function detect(platform, userAgent) {
  const s = `${platform || ""} ${userAgent || ""}`.toLowerCase();
  if (/android|iphone|ipad|ipod|mobile/.test(s)) return "phone";
  if (/win/.test(s)) return "windows";
  if (/mac/.test(s)) return "macos";
  if (/linux|x11|cros/.test(s)) return "linux";
  return "";
}

function show(page, os) {
  page.setAttribute("data-show", os);
  for (const b of page.querySelectorAll("[data-pick]")) {
    b.setAttribute("aria-pressed", String(b.getAttribute("data-pick") === os));
  }
}

function start() {
  const page = document.getElementById("dl-page");
  const pick = document.getElementById("os-switch");
  if (!page || !pick) return;
  const nav = globalThis.navigator || {};
  const found = detect((nav.userAgentData && nav.userAgentData.platform) || nav.platform, nav.userAgent);
  pick.hidden = false;
  pick.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pick]");
    if (b) show(page, b.getAttribute("data-pick"));
  });
  if (found === "phone") {
    document.getElementById("os-phone").hidden = false;
    return; // every computer's downloads stay listed
  }
  if (KNOWN.includes(found)) show(page, found);
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}
