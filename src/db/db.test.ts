import { describe, expect, it } from 'vitest';
import { addRoll, exportAll, HaluroDB, importAll, updateRoll } from './db';

const sample = {
  name: 'Prueba',
  film: 'Ilford HP5 Plus',
  boxIso: 400,
  shotIso: 1600,
  format: '135' as const,
  process: 'bn' as const,
  status: 'en-camara' as const,
};

describe('db', () => {
  it('guarda y actualiza un rollo con marcas de tiempo', async () => {
    const db = new HaluroDB('t1');
    const id = await addRoll(sample, db);
    const r = await db.rolls.get(id);
    expect(r?.shotIso).toBe(1600);
    expect(r?.createdAt).toBe(r?.updatedAt);
    await new Promise((res) => setTimeout(res, 2));
    await updateRoll(id, { status: 'expuesto' }, db);
    const r2 = await db.rolls.get(id);
    expect(r2?.status).toBe('expuesto');
    expect(r2!.updatedAt).toBeGreaterThan(r2!.createdAt);
  });

  it('exporta e importa una copia completa', async () => {
    const a = new HaluroDB('t2');
    await addRoll(sample, a);
    await addRoll({ ...sample, name: 'Otro' }, a);
    const backup = await exportAll(a);
    expect(backup.tables.rolls).toHaveLength(2);

    const b = new HaluroDB('t3');
    await addRoll({ ...sample, name: 'Se reemplaza' }, b);
    await importAll(JSON.parse(JSON.stringify(backup)), b);
    const names = (await b.rolls.toArray()).map((r) => r.name).sort();
    expect(names).toEqual(['Otro', 'Prueba']);
  });

  it('rechaza archivos que no son de Haluro', async () => {
    const db = new HaluroDB('t4');
    await expect(importAll({ app: 'otra' } as never, db)).rejects.toThrow(/Haluro/);
  });
});
