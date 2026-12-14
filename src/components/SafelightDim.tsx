import { useSettings } from '../state/settings';

/**
 * Capa negra sobre toda la interfaz en modo safelight. Atenúa el brillo por debajo de lo que
 * permite el control de brillo del sistema. No intercepta toques (pointer-events: none).
 */
export function SafelightDim() {
  const theme = useSettings((s) => s.theme);
  const dim = useSettings((s) => s.safelightDim);
  if (theme !== 'safelight' || dim <= 0) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[100] bg-black"
      style={{ opacity: dim }}
    />
  );
}
