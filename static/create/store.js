// Packs kept in this browser, so a pack opened or made in the pack creator is there next time.
// One record per pack id: { pack_id, name, version, bytes (the zip), saved (ms), mine }. `mine`
// is false for a pack opened from somewhere else, until it gets a pack id of its own. Nothing
// leaves the browser. IndexedDB in the page; a memory backend for tests.

const DB = "foundation-pack-creator";
const STORE = "packs";

/** A backend in memory: the same four calls as IndexedDB's. */
export function memoryBackend() {
  const map = new Map();
  return {
    async all() { return [...map.values()].map((r) => ({ ...r })); },
    async get(id) { const r = map.get(id); return r ? { ...r } : null; },
    async put(r) { map.set(r.pack_id, { ...r }); },
    async remove(id) { map.delete(id); },
  };
}

/** The page's backend: IndexedDB, or null when the browser has none (a private window may not). */
export function idbBackend(indexedDB = globalThis.indexedDB) {
  if (!indexedDB) return null;
  let db = null;
  const open = () => (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "pack_id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  const run = async (mode, fn) => {
    const d = await open();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    });
  };
  return {
    all: () => run("readonly", (s) => s.getAll()),
    get: async (id) => (await run("readonly", (s) => s.get(id))) ?? null,
    put: (r) => run("readwrite", (s) => s.put(r)),
    remove: (id) => run("readwrite", (s) => s.delete(id)),
  };
}

/** The kept packs, newest first, on top of a backend. */
export function packStore(backend) {
  return {
    available: !!backend,
    async list() {
      if (!backend) return [];
      return (await backend.all()).sort((a, b) => b.saved - a.saved);
    },
    async get(packId) { return backend ? backend.get(packId) : null; },
    async keep({ pack_id, name, version, bytes, mine = false }, now = Date.now()) {
      if (!backend) return;
      await backend.put({ pack_id, name, version, bytes, mine, saved: now });
    },
    async remove(packId) { if (backend) await backend.remove(packId); },
  };
}

/** "today", "yesterday", "4 days ago" or the date, for a saved time. */
export function savedWhen(saved, now = Date.now()) {
  const day = (t) => Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / 86400000);
  const days = day(now) - day(saved);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return new Date(saved).toISOString().slice(0, 10);
}
