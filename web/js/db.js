// التخزين في IndexedDB: الحملات، الرسائل (فهرس حسب الحملة)، القوالب، الإعدادات
const NAME = 'rasael';
const VERSION = 2;
let dbp = null;

export function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const rq = indexedDB.open(NAME, VERSION);
    rq.onupgradeneeded = () => {
      const db = rq.result;
      if (!db.objectStoreNames.contains('campaigns')) {
        const s = db.createObjectStore('campaigns', { keyPath: 'id' });
        s.createIndex('created', 'created');
      }
      if (!db.objectStoreNames.contains('messages')) {
        const s = db.createObjectStore('messages', { keyPath: 'id' });
        s.createIndex('cid', 'cid');
        s.createIndex('cid_status', ['cid', 'status']);
      }
      if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      // v2: الملف الأصلي لكل حملة (لإعادة الاستخدام)
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'cid' });
    };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  return dbp;
}

const p = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

export async function get(store, key) { const db = await open(); return p(db.transaction(store).objectStore(store).get(key)); }
export async function all(store) { const db = await open(); return p(db.transaction(store).objectStore(store).getAll()); }
export async function put(store, val) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(val); await done(tx); return val; }
export async function del(store, key) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); await done(tx); }
export async function clear(store) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).clear(); await done(tx); }

export async function putMany(store, vals) {
  const db = await open();
  const CH = 5000;
  for (let i = 0; i < vals.length; i += CH) {
    const tx = db.transaction(store, 'readwrite');
    const s = tx.objectStore(store);
    for (let k = i; k < Math.min(vals.length, i + CH); k++) s.put(vals[k]);
    await done(tx);
  }
}

/** رسائل حملة مرتبة حسب الفهرس */
export async function messagesOf(cid) {
  const db = await open();
  const list = await p(db.transaction('messages').objectStore('messages').index('cid').getAll(IDBKeyRange.only(cid)));
  return list.sort((a, b) => a.i - b.i);
}

export async function deleteCampaign(cid) {
  const db = await open();
  const tx = db.transaction(['campaigns', 'messages', 'files'], 'readwrite');
  tx.objectStore('campaigns').delete(cid);
  tx.objectStore('files').delete(cid);
  const idx = tx.objectStore('messages').index('cid');
  const rq = idx.openKeyCursor(IDBKeyRange.only(cid));
  rq.onsuccess = () => { const c = rq.result; if (c) { tx.objectStore('messages').delete(c.primaryKey); c.continue(); } };
  await done(tx);
}

/** تحديث مجموعة رسائل (patches: [{id, ...fields}]) */
export async function patchMessages(patches) {
  if (!patches.length) return;
  const db = await open();
  const tx = db.transaction('messages', 'readwrite');
  const s = tx.objectStore('messages');
  for (const pt of patches) {
    const rq = s.get(pt.id);
    rq.onsuccess = () => { if (rq.result) s.put(Object.assign(rq.result, pt)); };
  }
  await done(tx);
}

export async function exportAll() {
  const out = {};
  for (const s of ['campaigns', 'messages', 'templates', 'settings']) out[s] = await all(s);
  return { app: 'rasael', version: 1, exported: Date.now(), data: out };
}
export async function importAll(json) {
  if (!json || json.app !== 'rasael' || !json.data) throw new Error('ملف النسخة الاحتياطية غير صالح');
  for (const s of ['campaigns', 'messages', 'templates', 'settings']) {
    if (Array.isArray(json.data[s])) await putMany(s, json.data[s]);
  }
}
export async function wipe() {
  for (const s of ['campaigns', 'messages', 'templates', 'settings', 'files']) await clear(s);
}
