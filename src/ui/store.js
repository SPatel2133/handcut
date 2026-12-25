// The project and its footage, kept in this browser.
const STORE = "kept";
let opening;

const open = () => (opening ??= new Promise((done, fail) => {
  const request = indexedDB.open("handcut", 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  request.onsuccess = () => done(request.result);
  request.onerror = () => fail(request.error);
}));

async function run(mode, use) {
  const db = await open();
  return new Promise((done, fail) => {
    const tx = db.transaction(STORE, mode);
    const request = use(tx.objectStore(STORE));
    tx.oncomplete = () => done(request?.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}

export const get = (key) => run("readonly", (s) => s.get(key));
export const set = (key, value) => run("readwrite", (s) => s.put(value, key));
export const remove = (key) => run("readwrite", (s) => s.delete(key));
/** All of it or none of it: with no room, what was there before stays. */
export const swap = (puts, drops) => run("readwrite", (s) => {
  for (const [key, value] of puts) s.put(value, key);
  for (const key of drops) s.delete(key);
});
export const wipe = () => run("readwrite", (s) => s.clear());
