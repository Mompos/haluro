import { Aperture, FlaskConical, Archive, Sun, Timer, Settings, type LucideIcon } from 'lucide-react';

export type RouteId = 'medir' | 'sol' | 'revelar' | 'quimica' | 'archivo' | 'ajustes';

export interface RouteDef {
  id: RouteId;
  label: string;
  /** Qué hace el destino, en una línea (cabecera y lector de pantalla). */
  hint: string;
  icon: LucideIcon;
}

/** Los cinco destinos de la barra / riel, en orden de uso en campo → cuarto oscuro → archivo. */
export const destinations: RouteDef[] = [
  { id: 'medir', label: 'Medir', hint: 'Exposímetro por cámara', icon: Aperture },
  { id: 'sol', label: 'Sol', hint: 'Brújula solar y sombras', icon: Sun },
  { id: 'revelar', label: 'Revelar', hint: 'Temporizador de revelado', icon: Timer },
  { id: 'quimica', label: 'Química', hint: 'Diluciones y recetas', icon: FlaskConical },
  { id: 'archivo', label: 'Archivo', hint: 'Rollos, películas y diagnóstico', icon: Archive },
];

export const settingsRoute: RouteDef = {
  id: 'ajustes',
  label: 'Ajustes',
  hint: 'Tema, safelight, avisos y datos',
  icon: Settings,
};

export const allRoutes = [...destinations, settingsRoute];
export const defaultRoute: RouteId = 'medir';

export function parseHash(hash: string): RouteId {
  const id = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  return (allRoutes.find((r) => r.id === id)?.id ?? defaultRoute) as RouteId;
}
