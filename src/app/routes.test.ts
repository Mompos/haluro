import { describe, expect, it } from 'vitest';
import { destinations, parseHash } from './routes';

describe('routes', () => {
  it('tiene exactamente los cinco destinos en orden', () => {
    expect(destinations.map((d) => d.id)).toEqual(['medir', 'sol', 'revelar', 'quimica', 'archivo']);
  });
  it('interpreta el hash y cae en Medir si no lo conoce', () => {
    expect(parseHash('#/revelar')).toBe('revelar');
    expect(parseHash('#/ajustes')).toBe('ajustes');
    expect(parseHash('#/quimica/rodinal')).toBe('quimica');
    expect(parseHash('')).toBe('medir');
    expect(parseHash('#/nada')).toBe('medir');
  });
});
