import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'oscuro' | 'claro' | 'safelight';
export type TempUnit = 'C' | 'F';

export interface Settings {
  theme: Theme;
  /** Tema al que volver al salir de safelight. */
  lastDayTheme: Exclude<Theme, 'safelight'>;
  /** Opacidad de la capa negra en safelight (0 = sin atenuar, 0.85 = máximo). */
  safelightDim: number;
  tempUnit: TempUnit;
  vibration: boolean;
  sound: boolean;
  /** Pedir al navegador que no apague la pantalla durante temporizadores y medición. */
  keepAwake: boolean;
  /** Rollo activo, compartido por todos los módulos (id en IndexedDB). */
  activeRollId: number | null;
}

interface Actions {
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  setTheme: (theme: Theme) => void;
  toggleSafelight: () => void;
  reset: () => void;
}

export const SAFELIGHT_DIM_MAX = 0.85;

export const defaultSettings: Settings = {
  theme: 'oscuro',
  lastDayTheme: 'oscuro',
  safelightDim: 0.55,
  tempUnit: 'C',
  vibration: true,
  sound: true,
  keepAwake: true,
  activeRollId: null,
};

export const useSettings = create<Settings & Actions>()(
  persist(
    (set, get) => ({
      ...defaultSettings,
      set: (key, value) => set({ [key]: value } as Partial<Settings>),
      setTheme: (theme) =>
        set(theme === 'safelight' ? { theme } : { theme, lastDayTheme: theme }),
      toggleSafelight: () => {
        const { theme, lastDayTheme } = get();
        get().setTheme(theme === 'safelight' ? lastDayTheme : 'safelight');
      },
      reset: () => set({ ...defaultSettings }),
    }),
    // localStorage (síncrono) para que el tema se aplique antes del primer pintado; ver index.html.
    { name: 'haluro.settings', version: 1 },
  ),
);

export const clampDim = (v: number) => Math.min(SAFELIGHT_DIM_MAX, Math.max(0, v));
