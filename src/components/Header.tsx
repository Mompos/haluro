import { Lightbulb, LightbulbOff, Settings } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { allRoutes, type RouteId } from '../app/routes';
import { hrefFor } from '../app/useHashRoute';
import { db } from '../db/db';
import { useSettings } from '../state/settings';
import { Mark } from './Nav';

/** Cabecera común: módulo, rollo activo compartido, tecla safelight y Ajustes (en móvil). */
export function Header({ route }: { route: RouteId }) {
  const def = allRoutes.find((r) => r.id === route)!;
  const theme = useSettings((s) => s.theme);
  const toggleSafelight = useSettings((s) => s.toggleSafelight);
  const activeRollId = useSettings((s) => s.activeRollId);
  const roll = useLiveQuery(
    () => (activeRollId == null ? undefined : db.rolls.get(activeRollId)),
    [activeRollId],
  );
  const safelight = theme === 'safelight';

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface-0/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="flex h-16 items-center gap-3 px-4 md:px-8">
        <span className="md:hidden">
          <Mark size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-title">{def.label}</h1>
        </div>

        <a
          href={hrefFor('archivo')}
          className="hidden max-w-[40%] items-center gap-2 rounded-sm border border-line px-3 py-1.5 sm:flex"
          title="Rollo activo"
        >
          <span className="hx-label">Rollo</span>
          <span className="hx-num truncate text-data">
            {roll ? `${roll.name} · ${roll.film} @${roll.shotIso}` : '—'}
          </span>
        </a>

        <button
          type="button"
          onClick={toggleSafelight}
          aria-pressed={safelight}
          title={safelight ? 'Salir de safelight' : 'Modo safelight'}
          className={`grid h-hit w-hit place-items-center rounded-full border-2 ${
            safelight ? 'border-safelight-red bg-safelight-red text-black' : 'border-safelight-red text-safelight-red'
          }`}
        >
          {safelight ? <LightbulbOff size={20} aria-hidden /> : <Lightbulb size={20} aria-hidden />}
          <span className="sr-only">{safelight ? 'Salir de safelight' : 'Activar safelight'}</span>
        </button>

        <a
          href={hrefFor('ajustes')}
          aria-current={route === 'ajustes' ? 'page' : undefined}
          className="grid h-hit w-hit place-items-center rounded-full text-ink-muted hover:text-ink md:hidden"
        >
          <Settings size={22} aria-hidden />
          <span className="sr-only">Ajustes</span>
        </a>
      </div>
      {/* En móvil estrecho el rollo activo va en una segunda línea. */}
      <a href={hrefFor('archivo')} className="flex items-center gap-2 border-t border-line px-4 py-1.5 sm:hidden">
        <span className="hx-label">Rollo</span>
        <span className="hx-num truncate text-data">
          {roll ? `${roll.name} · ${roll.film} @${roll.shotIso}` : 'Ninguno activo'}
        </span>
      </a>
    </header>
  );
}
