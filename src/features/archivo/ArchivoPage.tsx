import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Plus, Trash2 } from 'lucide-react';
import { addRoll, db, type FilmFormat, type Process, type Roll, type RollStatus } from '../../db/db';
import { useSettings } from '../../state/settings';
import { Field, Segment } from '../../components/controls';

const statusLabel: Record<RollStatus, string> = {
  'en-camara': 'En cámara',
  expuesto: 'Expuesto',
  revelado: 'Revelado',
};
const processLabel: Record<Process, string> = { bn: 'B/N', c41: 'C-41', e6: 'E-6', otro: 'Otro' };

/**
 * Archivo (versión esqueleto): rollos guardados en IndexedDB y elección del rollo activo.
 * Las fichas de películas, tiempos base y diagnóstico llegarán en el PR del módulo Archivo.
 */
export function ArchivoPage() {
  const rolls = useLiveQuery(() => db.rolls.orderBy('createdAt').reverse().toArray(), []);
  const activeRollId = useSettings((s) => s.activeRollId);
  const setSetting = useSettings((s) => s.set);
  const [adding, setAdding] = useState(false);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="hx-panel">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="hx-label">Rollos</p>
            <h2 className="text-heading">Tus rollos</h2>
          </div>
          {!adding && (
            <button type="button" className="hx-key hx-key-primary" onClick={() => setAdding(true)}>
              <Plus size={18} aria-hidden /> Nuevo rollo
            </button>
          )}
        </div>

        {adding && (
          <NewRollForm
            onDone={(id) => {
              setAdding(false);
              if (id != null) setSetting('activeRollId', id);
            }}
          />
        )}

        {rolls && rolls.length === 0 && !adding && (
          <p className="mt-4 text-body text-ink-muted">
            Aún no hay rollos. Crea uno y márcalo como activo: los demás módulos lo usarán para el ISO y el
            proceso.
          </p>
        )}

        <ul className="mt-4 divide-y divide-line border-t border-line">
          {rolls?.map((r) => (
            <RollRow
              key={r.id}
              roll={r}
              active={r.id === activeRollId}
              onActivate={() => setSetting('activeRollId', r.id === activeRollId ? null : r.id)}
              onDelete={async () => {
                if (r.id === activeRollId) setSetting('activeRollId', null);
                await db.rolls.delete(r.id);
              }}
            />
          ))}
        </ul>
      </section>

      <section className="hx-panel">
        <p className="hx-label">Próximamente</p>
        <p className="mt-1 text-body text-ink-muted">
          Fichas técnicas de películas y reveladores, tiempos base y guía de diagnóstico de negativos.
        </p>
      </section>
    </div>
  );
}

function RollRow({
  roll,
  active,
  onActivate,
  onDelete,
}: {
  roll: Roll;
  active: boolean;
  onActivate: () => void;
  onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <button
        type="button"
        onClick={onActivate}
        aria-pressed={active}
        title={active ? 'Rollo activo (tocar para quitar)' : 'Marcar como activo'}
        className={`grid h-hit w-hit shrink-0 place-items-center rounded-full border-2 ${
          active ? 'border-signal bg-signal text-on-signal' : 'border-line-strong text-ink-faint'
        }`}
      >
        {active ? <Check size={20} aria-hidden /> : <span className="h-lamp w-lamp rounded-full border border-current" />}
        <span className="sr-only">{active ? 'Activo' : 'Activar'}</span>
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-heading">{roll.name}</p>
        <p className="hx-num text-data text-ink-muted">
          {roll.film} · {roll.format} · ISO {roll.boxIso}
          {roll.shotIso !== roll.boxIso && ` → ${roll.shotIso}`} · {processLabel[roll.process]} ·{' '}
          {statusLabel[roll.status]}
        </p>
      </div>
      {confirm ? (
        <span className="flex gap-2">
          <button type="button" className="hx-key border-danger text-danger" onClick={onDelete}>
            Borrar
          </button>
          <button type="button" className="hx-key" onClick={() => setConfirm(false)}>
            No
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="grid h-hit w-hit place-items-center text-ink-muted hover:text-danger"
          onClick={() => setConfirm(true)}
        >
          <Trash2 size={18} aria-hidden />
          <span className="sr-only">Borrar {roll.name}</span>
        </button>
      )}
    </li>
  );
}

function NewRollForm({ onDone }: { onDone: (id: number | null) => void }) {
  const [name, setName] = useState('');
  const [film, setFilm] = useState('Ilford HP5 Plus');
  const [boxIso, setBoxIso] = useState(400);
  const [shotIso, setShotIso] = useState(400);
  const [format, setFormat] = useState<FilmFormat>('135');
  const [process, setProcess] = useState<Process>('bn');

  return (
    <form
      className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const id = await addRoll({
          name: name.trim() || `Rollo ${new Date().toLocaleDateString('es')}`,
          film: film.trim(),
          boxIso,
          shotIso,
          format,
          process,
          status: 'en-camara',
        });
        onDone(id);
      }}
    >
      <Field label="Nombre">
        <input className="hx-field w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Viaje, encargo…" />
      </Field>
      <Field label="Película">
        <input className="hx-field w-full" value={film} onChange={(e) => setFilm(e.target.value)} required />
      </Field>
      <Field label="ISO nominal">
        <input
          className="hx-field hx-num w-full"
          type="number"
          inputMode="numeric"
          min={1}
          max={25600}
          value={boxIso}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (shotIso === boxIso) setShotIso(v);
            setBoxIso(v);
          }}
          required
        />
      </Field>
      <Field label="ISO de disparo (push/pull)">
        <input
          className="hx-field hx-num w-full"
          type="number"
          inputMode="numeric"
          min={1}
          max={25600}
          value={shotIso}
          onChange={(e) => setShotIso(Number(e.target.value))}
          required
        />
      </Field>
      <Field label="Formato">
        <Segment<FilmFormat> value={format} onChange={setFormat} options={['135', '120', '4x5', '8x10']} />
      </Field>
      <Field label="Proceso">
        <Segment<Process>
          value={process}
          onChange={setProcess}
          options={['bn', 'c41', 'e6']}
          labels={processLabel}
        />
      </Field>
      <div className="flex gap-3 sm:col-span-2">
        <button type="submit" className="hx-key hx-key-primary">
          Guardar y activar
        </button>
        <button type="button" className="hx-key" onClick={() => onDone(null)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
