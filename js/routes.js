// Destinos de la app. El orden sigue el flujo: campo → cuarto oscuro → archivo.

export const destinations = [
  { id: 'medir', label: 'Medir', hint: 'Exposímetro por cámara', icon: 'aperture' },
  { id: 'sol', label: 'Sol', hint: 'Brújula solar y sombras', icon: 'sun' },
  { id: 'revelar', label: 'Revelar', hint: 'Temporizador de revelado', icon: 'timer' },
  { id: 'quimica', label: 'Química', hint: 'Diluciones y recetas', icon: 'flask-conical' },
  { id: 'archivo', label: 'Archivo', hint: 'Rollos, películas y diagnóstico', icon: 'archive' },
];

export const settingsRoute = {
  id: 'ajustes',
  label: 'Ajustes',
  hint: 'Tema, safelight, avisos y datos',
  icon: 'settings',
};

export const allRoutes = [...destinations, settingsRoute];
export const defaultRoute = 'medir';

/** "#/revelar/algo" → "revelar". Un hash desconocido lleva a Medir. */
export function parseHash(hash) {
  const id = String(hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
  return allRoutes.some((r) => r.id === id) ? id : defaultRoute;
}

export const hrefFor = (id) => `#/${id}`;
export const routeById = (id) => allRoutes.find((r) => r.id === id);
