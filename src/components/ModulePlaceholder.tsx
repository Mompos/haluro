import type { RouteDef } from '../app/routes';

/** Pantalla de espera para un módulo que llegará en su propio PR. */
export function ModulePlaceholder({ route, items }: { route: RouteDef; items: string[] }) {
  const Icon = route.icon;
  return (
    <section className="hx-panel mx-auto max-w-2xl">
      <div className="flex items-center gap-3">
        <Icon size={28} className="text-signal" aria-hidden />
        <div>
          <p className="hx-label">Módulo en construcción</p>
          <h2 className="text-heading">{route.hint}</h2>
        </div>
      </div>
      <ul className="mt-4 space-y-2 border-t border-line pt-4">
        {items.map((it) => (
          <li key={it} className="flex gap-3 text-body text-ink-muted">
            <span aria-hidden className="mt-[7px] h-lamp w-lamp shrink-0 rounded-full border border-line-strong" />
            {it}
          </li>
        ))}
      </ul>
    </section>
  );
}
