// Base de datos local con IndexedDB nativo (sin librerías). Todo vive en el dispositivo.
// Para añadir un almacén nuevo: sube DB_VERSION y créalo en `upgrade`.

export const DB_NAME = 'haluro';
export const DB_VERSION = 1;

function upgrade(db, oldVersion) {
  if (oldVersion < 1) {
    const rolls = db.createObjectStore('rolls', { keyPath: 'id', autoIncrement: true });
    rolls.createIndex('createdAt', 'createdAt');
    rolls.createIndex('status', 'status');
    db.createObjectStore('kv', { keyPath: 'key' });
  }
}

/** Convierte una petición de IndexedDB en promesa. */
const done = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const txDone = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

/** Avisa a la interfaz cuando cambian los datos (p. ej. la cabecera con el rollo activo). */
export const changes = new EventTarget();
const notify = (store) => changes.dispatchEvent(new CustomEvent('change', { detail: { store } }));

export function openDB(name = DB_NAME, factory = globalThis.indexedDB) {
  return new Promise((resolve, reject) => {
    const req = factory.open(name, DB_VERSION);
    req.onupgradeneeded = (e) => upgrade(req.result, e.oldVersion);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbPromise = null;
const db = () => (dbPromise ??= openDB());

async function store(name, mode = 'readonly') {
  return (await db()).transaction(name, mode).objectStore(name);
}

// ---------- Rollos ----------
// { id, name, film, boxIso, shotIso, format: '135'|'120'|'4x5'|'8x10',
//   process: 'bn'|'c41'|'e6', status: 'en-camara'|'expuesto'|'revelado', notes, createdAt, updatedAt,
//   dev?: { process, developer, secs, temp, rollsBefore, at } (lo escribe Revelar al terminar) }

export async function addRoll(roll) {
  const now = Date.now();
  const id = await done((await store('rolls', 'readwrite')).add({ ...roll, createdAt: now, updatedAt: now }));
  notify('rolls');
  return id;
}

export async function getRoll(id) {
  if (id == null) return undefined;
  return done((await store('rolls')).get(id));
}

/** Rollos del más nuevo al más viejo. */
export async function listRolls() {
  const all = await done((await store('rolls')).index('createdAt').getAll());
  return all.reverse();
}

export async function updateRoll(id, patch) {
  const s = await store('rolls', 'readwrite');
  const current = await done(s.get(id));
  if (!current) return;
  await done(s.put({ ...current, ...patch, id, updatedAt: Date.now() }));
  notify('rolls');
}

export async function deleteRoll(id) {
  await done((await store('rolls', 'readwrite')).delete(id));
  notify('rolls');
}

// ---------- Clave/valor ----------
// Datos pequeños de cada módulo (p. ej. 'revelar.procesos', 'revelar.banos').

export async function kvGet(key, fallback = undefined) {
  const row = await done((await store('kv')).get(key));
  return row ? row.value : fallback;
}

export async function kvSet(key, value) {
  await done((await store('kv', 'readwrite')).put({ key, value }));
  notify('kv');
}

// ---------- Copia de seguridad ----------

export async function exportAll() {
  const database = await db();
  const tables = {};
  for (const name of database.objectStoreNames) {
    tables[name] = await done(database.transaction(name).objectStore(name).getAll());
  }
  return { app: 'haluro', schema: DB_VERSION, exportedAt: new Date().toISOString(), tables };
}

/** Reemplaza el contenido de cada almacén presente en la copia. */
export async function importAll(backup) {
  if (backup?.app !== 'haluro' || typeof backup.tables !== 'object' || backup.tables === null) {
    throw new Error('El archivo no es una copia de seguridad de Haluro.');
  }
  const database = await db();
  const names = [...database.objectStoreNames].filter((n) => Array.isArray(backup.tables[n]));
  if (!names.length) return;
  const tx = database.transaction(names, 'readwrite');
  for (const n of names) {
    const s = tx.objectStore(n);
    s.clear();
    backup.tables[n].forEach((row) => s.put(row));
  }
  await txDone(tx);
  names.forEach(notify);
}

/** Pide al navegador que no borre los datos al liberar espacio. */
export async function requestPersistence() {
  if (!navigator.storage?.persist) return null;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
