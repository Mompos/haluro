import { destinations, settingsRoute, type RouteId } from '../app/routes';
import { hrefFor } from '../app/useHashRoute';

interface Props {
  current: RouteId;
}

/** Barra inferior en móvil: 5 destinos, objetivos de 64 px de alto. */
export function TabBar({ current }: Props) {
  return (
    <nav
      aria-label="Módulos"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface-100 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid h-tabbar grid-cols-5">
        {destinations.map((d) => (
          <li key={d.id}>
            <NavItem id={d.id} label={d.label} Icon={d.icon} active={current === d.id} />
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Riel vertical en escritorio/tableta: 5 destinos y Ajustes abajo. */
export function Rail({ current }: Props) {
  return (
    <nav
      aria-label="Módulos"
      className="fixed inset-y-0 left-0 z-40 hidden w-rail flex-col border-r border-line bg-surface-100 md:flex"
    >
      <div className="grid h-16 place-items-center border-b border-line" aria-hidden>
        <Mark />
      </div>
      <ul className="flex flex-1 flex-col gap-1 py-2">
        {destinations.map((d) => (
          <li key={d.id} className="h-[72px]">
            <NavItem id={d.id} label={d.label} Icon={d.icon} active={current === d.id} />
          </li>
        ))}
      </ul>
      <div className="h-[72px] border-t border-line">
        <NavItem
          id={settingsRoute.id}
          label={settingsRoute.label}
          Icon={settingsRoute.icon}
          active={current === settingsRoute.id}
        />
      </div>
    </nav>
  );
}

function NavItem({
  id,
  label,
  Icon,
  active,
}: {
  id: RouteId;
  label: string;
  Icon: (typeof destinations)[number]['icon'];
  active: boolean;
}) {
  return (
    <a
      href={hrefFor(id)}
      aria-current={active ? 'page' : undefined}
      className={`relative flex h-full flex-col items-center justify-center gap-1 ${
        active ? 'text-signal' : 'text-ink-muted hover:text-ink'
      }`}
    >
      {/* Indicador por forma (barra) además del color, legible en safelight. */}
      {active && (
        <span
          aria-hidden
          className="absolute left-1/2 top-0 h-[3px] w-8 -translate-x-1/2 bg-signal md:left-0 md:top-1/2 md:h-8 md:w-[3px] md:-translate-y-1/2 md:translate-x-0"
        />
      )}
      <Icon size={22} strokeWidth={active ? 2.25 : 1.75} aria-hidden />
      <span className={`text-label uppercase ${active ? 'text-signal' : ''}`}>{label}</span>
    </a>
  );
}

/** Marca de Haluro: diafragma circular con punto signal. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="10.5" fill="none" stroke="currentColor" strokeWidth="1.75" className="text-ink" />
      <circle cx="16" cy="16" r="3.75" className="fill-signal" />
      <path d="M16 3.5v4M16 24.5v4M3.5 16h4M24.5 16h4" stroke="currentColor" strokeWidth="1.5" className="text-ink" />
    </svg>
  );
}
