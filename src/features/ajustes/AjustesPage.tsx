import { useEffect, useRef, useState } from 'react';
import { Download, Upload, RotateCcw } from 'lucide-react';
import { Field, Segment, Toggle } from '../../components/controls';
import { exportAll, importAll, requestPersistence } from '../../db/db';
import { beep, canVibrate, vibrate } from '../../lib/feedback';
import { clampDim, SAFELIGHT_DIM_MAX, useSettings, type Theme } from '../../state/settings';

const themeLabels: Record<Theme, string> = { oscuro: 'Oscuro', claro: 'Claro', safelight: 'Safelight' };

export function AjustesPage() {
  const s = useSettings();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Panel title="Pantalla" label="Tema">
        <Field label="Tema" hint="Safelight: solo rojo puro, para cuarto oscuro con papel ortocromático.">
          <Segment<Theme>
            ariaLabel="Tema"
            value={s.theme}
            onChange={s.setTheme}
            options={['oscuro', 'claro', 'safelight']}
            labels={themeLabels}
          />
        </Field>

        <Field
          label={`Atenuación safelight · ${Math.round(s.safelightDim * 100)} %`}
          hint="Capa negra encima de todo en safelight. Prueba siempre con una tira de papel antes de confiar en ella."
        >
          <input
            type="range"
            min={0}
            max={SAFELIGHT_DIM_MAX}
            step={0.05}
            value={s.safelightDim}
            onChange={(e) => s.set('safelightDim', clampDim(Number(e.target.value)))}
            className="hx-range"
          />
        </Field>
      </Panel>

      <Panel title="Avisos" label="Temporizador y medición">
        <div className="divide-y divide-line">
          <Toggle
            label="Vibración"
            hint={canVibrate() ? 'Agitación y fin de etapa.' : 'Este navegador no permite vibrar (iPhone, escritorio).'}
            checked={s.vibration}
            onChange={(v) => s.set('vibration', v)}
          />
          <Toggle label="Sonido" hint="Pitidos generados, sin archivos." checked={s.sound} onChange={(v) => s.set('sound', v)} />
          <Toggle
            label="Mantener pantalla encendida"
            hint="Mientras corre un temporizador o se mide."
            checked={s.keepAwake}
            onChange={(v) => s.set('keepAwake', v)}
          />
        </div>
        <button
          type="button"
          className="hx-key mt-3"
          onClick={() => {
            beep();
            vibrate([120, 80, 120]);
          }}
        >
          Probar aviso
        </button>
      </Panel>

      <Panel title="Unidades" label="Química y revelado">
        <Field label="Temperatura">
          <Segment value={s.tempUnit} onChange={(v) => s.set('tempUnit', v)} options={['C', 'F'] as const} labels={{ C: '°C', F: '°F' }} />
        </Field>
      </Panel>

      <DataPanel />

      <Panel title="Restablecer" label="Ajustes">
        <p className="text-body text-ink-muted">Vuelve a los valores de fábrica. No borra rollos ni datos.</p>
        <button type="button" className="hx-key mt-3" onClick={s.reset}>
          <RotateCcw size={18} aria-hidden /> Restablecer ajustes
        </button>
      </Panel>

      <p className="hx-num text-center text-caption text-ink-faint">
        Haluro {__APP_VERSION__} · todo se guarda en este dispositivo
      </p>
    </div>
  );
}

function DataPanel() {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<string>('—');
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted);
    void navigator.storage?.estimate?.().then((e) => {
      if (e.usage != null) setUsage(`${(e.usage / 1024 / 1024).toFixed(1)} MB`);
    });
  }, []);

  return (
    <Panel title="Datos" label="Copia de seguridad">
      <dl className="grid grid-cols-2 gap-y-2 text-data">
        <dt className="hx-label self-center">Uso local</dt>
        <dd className="hx-num text-right">{usage}</dd>
        <dt className="hx-label self-center">Almacenamiento persistente</dt>
        <dd className="hx-num text-right">{persisted == null ? '—' : persisted ? 'SÍ' : 'NO'}</dd>
      </dl>
      {persisted === false && (
        <button
          type="button"
          className="hx-key mt-3 w-full"
          onClick={async () => setPersisted(await requestPersistence())}
        >
          Pedir que el navegador no borre los datos
        </button>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          className="hx-key"
          onClick={async () => {
            const data = await exportAll();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `haluro-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(a.href);
            setMsg('Copia exportada.');
          }}
        >
          <Download size={18} aria-hidden /> Exportar
        </button>
        <button type="button" className="hx-key" onClick={() => fileRef.current?.click()}>
          <Upload size={18} aria-hidden /> Importar
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              await importAll(JSON.parse(await f.text()));
              setMsg('Copia importada.');
            } catch (err) {
              setMsg(err instanceof Error ? err.message : 'No se pudo importar.');
            }
          }}
        />
      </div>
      {msg && (
        <p role="status" className="mt-2 text-caption text-ink-muted">
          {msg}
        </p>
      )}
    </Panel>
  );
}

function Panel({ title, label, children }: { title: string; label: string; children: React.ReactNode }) {
  return (
    <section className="hx-panel space-y-4">
      <div>
        <p className="hx-label">{label}</p>
        <h2 className="text-heading">{title}</h2>
      </div>
      {children}
    </section>
  );
}
