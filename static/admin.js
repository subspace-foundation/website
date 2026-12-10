/* The admin pages (/settings/running-the-site/). The page as built is the site's 404 page: its
   text is never part of the build. For a signed-in admin the site service sends the text
   (GET /api/admin/pages/<page>), and this module puts it in place. Anyone else gets a 404 from
   the service, and the page stays the 404 page. */

/**
 * Asks the service for the page `root` names (data-admin-page) and shows it. Returns "shown",
 * or "hidden" for any answer but 200 (the page then stays as built).
 */
export async function mount(doc = document, env = {}) {
  const root = doc.querySelector("[data-admin-page]");
  if (!root) return "hidden";
  const page = root.getAttribute("data-admin-page") || "";
  if (!/^[a-z0-9-]{1,64}$/.test(page)) return "hidden";
  const fetchImpl = env.fetch || globalThis.fetch.bind(globalThis);
  let res;
  try {
    res = await fetchImpl(`/api/admin/pages/${page}`, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "text/html" },
    });
  } catch {
    return "hidden";
  }
  if (!res || res.status !== 200) return "hidden";
  const text = await res.text();
  const title = root.getAttribute("data-admin-title") || "";
  const wrap = doc.createElement("div");
  wrap.className = "wrap guide";
  const h1 = doc.createElement("h1");
  h1.className = "h1";
  h1.textContent = title;
  const body = doc.createElement("div");
  body.className = "guide-body";
  // the service's own file, sent to admins only (no scripts: the CSP allows none inline)
  body.innerHTML = text;
  wrap.append(h1, body);
  root.replaceChildren(wrap);
  if (title) doc.title = `${title} · Foundation`;
  return "shown";
}
