import Dexie, { type EntityTable } from 'dexie';

/**
 * Base de datos local (IndexedDB vía Dexie). Todo vive en el dispositivo; nada sale a la red.
 * Cada módulo añadirá sus tablas en una nueva versión del esquema (db.version(n+1)).
 */

export type FilmFormat = '135' | '120' | '4x5' | '8x10' | 'otro';
export type Process = 'bn' | 'c41' | 'e6' | 'otro';
export type RollStatus = 'en-camara' | 'expuesto' | 'revelado';

export interface Roll {
  id: number;
  /** Nombre libre: "Viaje Cocuy", "Rollo 23". */
  name: string;
  film: string;
  /** ISO nominal de la película. */
  boxIso: number;
  /** ISO al que se expone (push/pull). */
  shotIso: number;
  format: FilmFormat;
  process: Process;
  camera?: string;
  status: RollStatus;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

/** Clave–valor para datos pequeños que no merecen tabla propia. */
export interface KV {
  key: string;
  value: unknown;
}

export class HaluroDB extends Dexie {
  rolls!: EntityTable<Roll, 'id'>;
  kv!: EntityTable<KV, 'key'>;

  constructor(name = 'haluro') {
    super(name);
    this.version(1).stores({
      rolls: '++id, status, film, createdAt, updatedAt',
      kv: 'key',
    });
  }
}

export const db = new HaluroDB();

export type NewRoll = Omit<Roll, 'id' | 'createdAt' | 'updatedAt'>;

export async function addRoll(input: NewRoll, database: HaluroDB = db): Promise<number> {
  const now = Date.now();
  return (await database.rolls.add({ ...input, createdAt: now, updatedAt: now } as Roll)) as number;
}

export async function updateRoll(id: number, patch: Partial<NewRoll>, database: HaluroDB = db) {
  await database.rolls.update(id, { ...patch, updatedAt: Date.now() });
}

/** Copia de seguridad completa como JSON plano (para exportar a archivo). */
export async function exportAll(database: HaluroDB = db) {
  return {
    app: 'haluro',
    schema: database.verno,
    exportedAt: new Date().toISOString(),
    tables: Object.fromEntries(
      await Promise.all(database.tables.map(async (t) => [t.name, await t.toArray()] as const)),
    ),
  };
}

export type Backup = Awaited<ReturnType<typeof exportAll>>;

/** Restaura una copia: reemplaza el contenido de cada tabla presente en el archivo. */
export async function importAll(backup: Backup, database: HaluroDB = db) {
  if (backup?.app !== 'haluro' || typeof backup.tables !== 'object') {
    throw new Error('El archivo no es una copia de seguridad de Haluro.');
  }
  const known = new Set(database.tables.map((t) => t.name));
  await database.transaction('rw', database.tables, async () => {
    for (const [name, rows] of Object.entries(backup.tables)) {
      if (!known.has(name) || !Array.isArray(rows)) continue;
      const table = database.table(name);
      await table.clear();
      await table.bulkAdd(rows);
    }
  });
}

/** Pide al navegador que no borre IndexedDB al liberar espacio. */
export async function requestPersistence(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
