import { beforeEach, describe, expect, it } from 'vitest';
import { clampDim, useSettings } from './settings';

describe('settings', () => {
  beforeEach(() => useSettings.getState().reset());

  it('safelight recuerda el tema de día al salir', () => {
    const s = useSettings.getState();
    s.setTheme('claro');
    s.toggleSafelight();
    expect(useSettings.getState().theme).toBe('safelight');
    useSettings.getState().toggleSafelight();
    expect(useSettings.getState().theme).toBe('claro');
  });

  it('limita la atenuación a 0–0.85', () => {
    expect(clampDim(-1)).toBe(0);
    expect(clampDim(2)).toBe(0.85);
    expect(clampDim(0.4)).toBe(0.4);
  });
});
