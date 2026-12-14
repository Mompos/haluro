import type { ReactNode } from 'react';

/** Rótulo serigrafiado + control. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="hx-label">{label}</span>
      {children}
      {hint && <span className="text-caption text-ink-muted">{hint}</span>}
    </label>
  );
}

/** Selector segmentado: el seleccionado se marca con relleno y subrayado (forma, no solo color). */
export function Segment<T extends string>({
  value,
  onChange,
  options,
  labels,
  ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly T[];
  labels?: Partial<Record<T, string>>;
  ariaLabel?: string;
}) {
  return (
    <div className="hx-segment w-full" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)}>
          {labels?.[o] ?? o}
        </button>
      ))}
    </div>
  );
}

/** Interruptor con texto de estado ("SÍ"/"NO") además de la posición, legible en safelight. */
export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-hit w-full items-center gap-4 py-2 text-left"
    >
      <span className="flex-1">
        <span className="block text-body">{label}</span>
        {hint && <span className="block text-caption text-ink-muted">{hint}</span>}
      </span>
      <span className="hx-num w-8 text-right text-data text-ink-muted">{checked ? 'SÍ' : 'NO'}</span>
      <span
        aria-hidden
        className={`relative h-7 w-12 shrink-0 rounded-full border-2 ${
          checked ? 'border-signal bg-signal' : 'border-line-strong bg-surface-200'
        }`}
      >
        <span
          className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full ${
            checked ? 'left-[22px] bg-on-signal' : 'left-[4px] bg-line-strong'
          }`}
        />
      </span>
    </button>
  );
}
