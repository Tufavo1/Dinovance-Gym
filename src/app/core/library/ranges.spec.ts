import { bandMidpoint, bandOf } from './ranges';

describe('rangos de 5 (edad, peso y estatura publicados)', () => {
  it.each([
    [30, '30-34'],
    [34, '30-34'],
    [35, '35-39'],
    [62.5, '60-64'],
    [84.9, '80-84'],
    [85, '85-89'],
    [169.9, '165-169'],
    [170, '170-174'],
    [0, '0-4'],
  ])('bandOf(%s) = %s', (value, expected) => {
    expect(bandOf(value)).toBe(expected);
  });

  it('valores inválidos no producen rango', () => {
    expect(bandOf(null)).toBeNull();
    expect(bandOf(undefined)).toBeNull();
    expect(bandOf(Number.NaN)).toBeNull();
    expect(bandOf(-1)).toBeNull();
    expect(bandOf(10, 0)).toBeNull();
  });

  it('el punto medio es el centro del rango', () => {
    expect(bandMidpoint('80-84')).toBe(82);
    expect(bandMidpoint('30-34')).toBe(32);
    expect(bandMidpoint(' 165-169 ')).toBe(167);
  });

  it('un número suelto se conserva y lo ilegible no inventa un valor', () => {
    expect(bandMidpoint(70)).toBe(70);
    expect(bandMidpoint('abc')).toBeUndefined();
    expect(bandMidpoint('84-80')).toBeUndefined();
    expect(bandMidpoint(undefined)).toBeUndefined();
    expect(bandMidpoint(Number.NaN)).toBeUndefined();
  });

  it('el punto medio cae dentro del rango que lo originó', () => {
    for (let v = 0; v < 250; v += 0.7) {
      const mid = bandMidpoint(bandOf(v))!;
      expect(Math.abs(mid - v)).toBeLessThanOrEqual(3);
    }
  });
});
