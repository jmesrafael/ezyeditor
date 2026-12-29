// Photos, edits and presets, kept on this device (IndexedDB). Nothing is uploaded.
let open;
function db() {
  return open ??= new Promise((ok, no) => {
    const r = indexedDB.open('ezyeditor', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('photos', { keyPath: 'id' }); r.result.createObjectStore('files'); r.result.createObjectStore('presets', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function run(store, mode, fn) {
  const d = await db();
  return new Promise((ok, no) => { const t = d.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error || new Error('Storage is full')); });
}
export const all = (s) => run(s, 'readonly', (o) => o.getAll());
export const get = (s, k) => run(s, 'readonly', (o) => o.get(k));
export const put = (s, v, k) => run(s, 'readwrite', (o) => (k === undefined ? o.put(v) : o.put(v, k)));
export const del = (s, k) => run(s, 'readwrite', (o) => o.delete(k));
/** Deletes every entry whose key starts with the text. */
export const delAll = (s, start) => run(s, 'readwrite', (o) => o.delete(IDBKeyRange.bound(start, start + '\uffff')));
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const keep = () => navigator.storage?.persist?.().catch(() => false);
