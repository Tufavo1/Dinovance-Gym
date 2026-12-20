import { plain } from './plain-symbols';

describe('plain', () => {
  it('cambia los símbolos por palabras simples', () => {
    expect(plain('≈ 90 min')).toBe('unos 90 min');
    expect(plain('Necesita ~48 h')).toBe('Necesita unos 48 h');
    expect(plain('Sube; baja')).toBe('Sube, baja');
    expect(plain('74,5 → 77,6 kg')).toBe('74,5 a 77,6 kg');
    expect(plain('0 = al límite')).toBe('0 es al límite');
    expect(plain('≥ 3 y ≤ 5')).toBe('al menos 3 y como máximo 5');
    expect(plain('peso × repeticiones')).toBe('peso por repeticiones');
  });
  it('deja igual el texto sin símbolos y tolera vacíos', () => {
    expect(plain('Press de banca 4 series de 8 a 10')).toBe('Press de banca 4 series de 8 a 10');
    expect(plain(null)).toBe('');
  });
});
