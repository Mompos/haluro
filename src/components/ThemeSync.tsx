import { useEffect } from 'react';
import { useSettings } from '../state/settings';

const themeColor = { oscuro: '#0b0b0a', claro: '#f7f6f2', safelight: '#000000' } as const;

/** Refleja el tema en <html data-theme> y en la barra del sistema (meta theme-color). */
export function ThemeSync() {
  const theme = useSettings((s) => s.theme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor[theme]);
  }, [theme]);
  return null;
}
