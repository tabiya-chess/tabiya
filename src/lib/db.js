// Long-term storage for games: IndexedDB in the browser, with a memory fallback when it is unavailable.
//
// Stores
//   games : analysed games, one record each, key "<user>/<id>"        (never deleted automatically)
//   raw   : downloaded or imported games waiting for analysis, same key (kept after analysis so you can re-analyse deeper)
//   meta  : small values (last user, backup state, mirrored settings, folder handle)
// Every game is written the moment it is finished, in its own transaction, so a closed tab loses at most the game in progress.
import { safe } from './record.js';

const NAME = 'tabiya', VERSION = 1, STORES = ['games', 'raw', 'meta'];
export const keyOf = (user, id) => `${safe(user)}/${id}`;

let impl = null;          // the active adapter
export const state = { mode: 'none', error: null, persisted: false, wasEmptied: false };

const wrap = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('aborted')); });

function idbAdapter(db) {
  const tx = (stores, mode) => { try { return db.transaction(stores, mode, { durability: 'strict' }); } catch { return db.transaction(stores, mode); } };
  return {
    kind: 'indexeddb',
    async get(store, key) { return wrap(tx(store, 'readonly').objectStore(store).get(key)); },
    async put(store, value) { const t = tx(store, 'readwrite'); t.objectStore(store).put(value); await done(t); },
    async putMany(store, values) { if (!values.length) return; const t = tx(store, 'readwrite'); const s = t.objectStore(store); values.forEach((v) => s.put(v)); await done(t); },
    async del(store, key) { const t = tx(store, 'readwrite'); t.objectStore(store).delete(key); await done(t); },
    async all(store) { return wrap(tx(store, 'readonly').objectStore(store).getAll()); },
    async count(store) { return wrap(tx(store, 'readonly').objectStore(store).count()); },
    async clear(store) { const t = tx(store, 'readwrite'); t.objectStore(store).clear(); await done(t); },
  };
}

function memoryAdapter() {
  const m = Object.fromEntries(STORES.map((s) => [s, new Map()]));
  const pk = (s) => (s === 'meta' ? 'k' : 'key');
  return {
    kind: 'memory',
    async get(s, k) { return m[s].get(k); },
    async put(s, v) { m[s].set(v[pk(s)], v); },
    async putMany(s, vs) { vs.forEach((v) => m[s].set(v[pk(s)], v)); },
    async del(s, k) { m[s].delete(k); },
    async all(s) { return [...m[s].values()]; },
    async count(s) { return m[s].size; },
    async clear(s) { m[s].clear(); },
  };
}

export function useMemoryStore() { impl = memoryAdapter(); state.mode = 'memory'; return impl; }

// Opens the database, asks the browser to keep it, and notices if saved games have vanished since last time.
export async function initStorage() {
  if (impl) return state;
  try {
    if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available in this browser.');
    const db = await new Promise((res, rej) => {
      const open = indexedDB.open(NAME, VERSION);
      open.onupgradeneeded = () => {
        const d = open.result;
        if (!d.objectStoreNames.contains('games')) d.createObjectStore('games', { keyPath: 'key' }).createIndex('ukey', 'ukey');
        if (!d.objectStoreNames.contains('raw')) d.createObjectStore('raw', { keyPath: 'key' }).createIndex('ukey', 'ukey');
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' });
      };
      open.onsuccess = () => res(open.result);
      open.onerror = () => rej(open.error);
      open.onblocked = () => rej(new Error('Another Tabiya tab is blocking the database. Close it and reload.'));
    });
    db.onversionchange = () => db.close();
    impl = idbAdapter(db);
    state.mode = 'indexeddb';
    await impl.put('meta', { k: 'probe', at: Date.now() });    // fails early in private windows that refuse writes
  } catch (e) {
    state.error = e.message || String(e);
    useMemoryStore();
    return state;
  }
  await requestPersistence();
  const known = (await metaGet('knownCount')) || 0;
  const have = await impl.count('games');
  state.wasEmptied = known > 0 && have === 0;
  return state;
}

export async function requestPersistence() {
  try {
    if (navigator.storage?.persisted) state.persisted = await navigator.storage.persisted();
    if (!state.persisted && navigator.storage?.persist) state.persisted = await navigator.storage.persist();
  } catch { /* not supported */ }
  return state.persisted;
}
export async function storageEstimate() {
  try { const e = await navigator.storage.estimate(); return { usage: e.usage || 0, quota: e.quota || 0 }; } catch { return null; }
}

const need = () => { if (!impl) throw new Error('Storage is not open yet.'); return impl; };

// ---- meta
export async function metaGet(k) { const r = await need().get('meta', k); return r ? r.v : undefined; }
export async function metaSet(k, v) { await need().put('meta', { k, v }); }

// ---- games
const stamp = (user, rec) => ({ ...rec, user, ukey: safe(user), key: keyOf(user, rec.id) });
const strip = ({ key, ukey, user, ...rest }) => rest;       // eslint-disable-line no-unused-vars

export async function getAnalysed(user, id) { const r = await need().get('games', keyOf(user, id)); return r ? strip(r) : undefined; }
export async function getRaw(user, id) { const r = await need().get('raw', keyOf(user, id)); return r ? strip(r) : undefined; }

async function bumpKnown() { await metaSet('knownCount', await need().count('games')); }

// Saves one analysed game. Never replaces a deeper analysis with a shallower one unless `force` is set.
export async function putAnalysed(user, rec, { force = false } = {}) {
  const old = await need().get('games', keyOf(user, rec.id));
  if (old && !force && (old.depth || 0) > (rec.depth || 0)) return false;
  await need().put('games', stamp(user, rec));
  await bumpKnown();
  return true;
}
export async function putRaw(user, rec, { overwrite = false } = {}) {
  if (!overwrite && await need().get('raw', keyOf(user, rec.id))) return false;
  await need().put('raw', stamp(user, rec));
  return true;
}
export async function putRawMany(user, recs) {
  const fresh = [];
  for (const r of recs) if (!(await need().get('raw', keyOf(user, r.id)))) fresh.push(stamp(user, r));
  await need().putMany('raw', fresh);
  return fresh.length;
}

export async function listAnalysed(user) { const all = await need().all('games'); return all.filter((g) => !user || g.ukey === safe(user)).map(strip); }
export async function listRaw(user) { const all = await need().all('raw'); return all.filter((g) => !user || g.ukey === safe(user)).map(strip); }
export async function listAnalysedWithUser() { return (await need().all('games')).map((r) => ({ user: r.user, rec: strip(r) })); }
export async function listRawWithUser() { return (await need().all('raw')).map((r) => ({ user: r.user, rec: strip(r) })); }

export async function accounts() {
  const seen = new Map();
  for (const r of await need().all('games')) { const a = seen.get(r.ukey) || { user: r.user, analysed: 0, raw: 0 }; a.analysed++; seen.set(r.ukey, a); }
  for (const r of await need().all('raw')) { const a = seen.get(r.ukey) || { user: r.user, analysed: 0, raw: 0 }; a.raw++; seen.set(r.ukey, a); }
  return [...seen.values()].sort((a, b) => b.analysed - a.analysed);
}
export async function counts(user) {
  const [a, r] = await Promise.all([listAnalysed(user), listRaw(user)]);
  return { analysed: a.length, raw: r.length };
}

// Deletes only on explicit request from the Data page.
export async function deleteAll() { for (const s of ['games', 'raw']) await need().clear(s); await metaSet('knownCount', 0); }
export const adapterKind = () => (impl ? impl.kind : 'none');
