// Wardrobe items live in IndexedDB on the phone (photos included).
const DB_NAME = "outfit-heute";
const STORE = "items";

let dbPromise;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function run(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function loadItems() {
  const list = (await run("readonly", s => s.getAll())) || [];
  return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
export const saveItem = item => run("readwrite", s => s.put(item));
export const deleteItem = id => run("readwrite", s => s.delete(id));

// Ask Android not to clear our data when space runs low.
try { navigator.storage?.persist?.(); } catch { /* ignore */ }
