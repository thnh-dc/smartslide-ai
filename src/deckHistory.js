// Per-user Presentation History storage using IndexedDB (supports large PPTX decks with images).

const DB_NAME = 'smartslide_history_db';
const DB_VERSION = 1;
const STORE = 'decks';
const MAX_ITEMS_PER_USER = 20;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('userId', 'userId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDeckToHistory(userId, deck) {
  if (!userId || !deck || !deck.slides?.length) return;
  const db = await openDb();
  const existing = await listDeckHistory(userId);

  // Replace existing entry with the same deck name so history stays clean
  const same = existing.find((item) => item.name === deck.name);
  const record = {
    id: same ? same.id : `${userId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    userId,
    name: deck.name,
    slideCount: deck.slides.length,
    importedAt: new Date().toISOString(),
    deck,
  };

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  // Trim oldest items beyond MAX_ITEMS_PER_USER
  const updated = await listDeckHistory(userId);
  if (updated.length > MAX_ITEMS_PER_USER) {
    const toDelete = updated.slice(MAX_ITEMS_PER_USER);
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const st = tx.objectStore(STORE);
      for (const item of toDelete) st.delete(item.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export async function listDeckHistory(userId) {
  if (!userId) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const idx = tx.objectStore(STORE).index('userId');
    const req = idx.getAll(userId);
    req.onsuccess = () => {
      const rows = (req.result || []).sort((a, b) => (b.importedAt || '').localeCompare(a.importedAt || ''));
      resolve(rows);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteDeckHistory(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearUserDeckHistory(userId) {
  if (!userId) return;
  try {
    const items = await listDeckHistory(userId);
    if (!items.length) return;
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const st = tx.objectStore(STORE);
      for (const item of items) st.delete(item.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch { /* non-fatal */ }
}
