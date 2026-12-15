// Ajustes persistentes. Se guardan en localStorage (síncrono) para aplicar el tema
// antes del primer pintado; ver el <script> de index.html.

export const STORAGE_KEY = 'haluro.settings';
export const SAFELIGHT_DIM_MAX = 0.85;

export const defaultSettings = Object.freeze({
  theme: 'oscuro', // 'oscuro' | 'claro' | 'safelight'
  lastDayTheme: 'oscuro', // tema al que volver al salir de safelight
  safelightDim: 0.55, // opacidad de la capa negra en safelight (0 a 0.85)
  tempUnit: 'C', // 'C' | 'F'
  vibration: true,
  sound: true,
  keepAwake: true, // pantalla encendida durante temporizadores y medición
  activeRollId: null, // rollo activo, compartido por todos los módulos
});

export const clampDim = (v) => Math.min(SAFELIGHT_DIM_MAX, Math.max(0, Number(v) || 0));

/**
 * Crea el almacén de ajustes. `storage` es inyectable para las pruebas.
 * Avisa a quien se suscriba cada vez que algo cambia.
 */
export function createSettings(storage = globalThis.localStorage) {
  let state = { ...defaultSettings, ...read(storage) };
  const listeners = new Set();

  const commit = (patch) => {
    state = { ...state, ...patch };
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* almacenamiento lleno o bloqueado: seguimos en memoria */
    }
    listeners.forEach((fn) => fn(state));
  };

  return {
    get: () => state,
    set: (key, value) => commit({ [key]: value }),
    setTheme: (theme) => commit(theme === 'safelight' ? { theme } : { theme, lastDayTheme: theme }),
    toggleSafelight() {
      this.setTheme(state.theme === 'safelight' ? state.lastDayTheme : 'safelight');
    },
    reset: () => commit({ ...defaultSettings, activeRollId: state.activeRollId }),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

function read(storage) {
  try {
    const raw = JSON.parse(storage?.getItem(STORAGE_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

export const settings = createSettings();
