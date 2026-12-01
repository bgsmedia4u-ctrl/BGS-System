const DB_NAME = 'bgs_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'attendance_queue';

function openQueueDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'queueKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline queue DB'));
  });
}

export function buildAttendanceQueueKey({ stream, year, cls, date }) {
  return `${stream}::${year}::${cls}::${date}`;
}

export async function enqueueAttendance(entry) {
  const queueKey = buildAttendanceQueueKey(entry);
  const record = {
    ...entry,
    queueKey,
    queuedAt: new Date().toISOString()
  };

  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    tx.oncomplete = () => {
      db.close();
      resolve(record);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to enqueue attendance'));
    };
  });
}

export async function getQueuedAttendance() {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      db.close();
      resolve(req.result || []);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Failed to read offline queue'));
    };
  });
}

export async function removeQueuedAttendance(queueKey) {
  if (typeof indexedDB === 'undefined') return;
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(queueKey);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to remove item from offline queue'));
    };
  });
}

export async function flushAttendanceQueue(saveFn) {
  const pending = await getQueuedAttendance();
  if (!pending.length) return { synced: 0, remaining: 0 };

  let synced = 0;
  for (const item of pending) {
    try {
      await saveFn(item.stream, item.year, item.cls, item.date, item.records, item.userId);
      await removeQueuedAttendance(item.queueKey);
      synced++;
    } catch (err) {
      console.warn('Offline queue sync failed for', item.queueKey, err);
    }
  }
  const remainingList = await getQueuedAttendance();
  return { synced, remaining: remainingList.length };
}
