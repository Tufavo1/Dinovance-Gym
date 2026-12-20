import { effortRangeLabel, effortScaleLabel, effortScaleOptions, rirToRpe, rpeToRir } from './effort-scale';
import { rpeFromRir } from './strength-math';

describe('escala de esfuerzo RIR / RPE', () => {
  it('RIR <-> RPE son inversas en 0-4 y coinciden con rpeFromRir', () => {
    for (const rir of [0, 1, 2, 3, 4]) {
      expect(rpeToRir(rirToRpe(rir))).toBe(rir);
      expect(rirToRpe(rir)).toBe(rpeFromRir(rir));
    }
  });

  it('acota fuera de rango y redondea los medios puntos hacia más reserva', () => {
    expect(rpeToRir(10)).toBe(0);
    expect(rpeToRir(11)).toBe(0);
    expect(rpeToRir(5)).toBe(4);
    expect(rpeToRir(9.5)).toBe(1);
    expect(rpeToRir(8.5)).toBe(2);
    expect(rirToRpe(7)).toBe(6);
    expect(rirToRpe(-1)).toBe(10);
  });

  it('etiquetas en cada escala', () => {
    expect(effortScaleLabel('rir', 2)).toBe('RIR 2');
    expect(effortScaleLabel('rpe', 2)).toBe('RPE 8');
    expect(effortScaleLabel('rir', 4)).toBe('RIR 4 o más');
    expect(effortScaleLabel('rpe', 4)).toBe('RPE 6 o menos');
    expect(effortRangeLabel('rir', [1, 2])).toBe('RIR 1-2');
    expect(effortRangeLabel('rpe', [1, 2])).toBe('RPE 8-9');
    expect(effortRangeLabel('rpe', [2, 2])).toBe('RPE 8');
  });

  it('opciones avanzadas: 5 niveles que guardan el mismo RIR en cualquier escala', () => {
    const rir = effortScaleOptions('rir', 'avanzado');
    const rpe = effortScaleOptions('rpe', 'avanzado');
    expect(rir.map((o) => o.rir)).toEqual([0, 1, 2, 3, 4]);
    expect(rpe.map((o) => o.rir)).toEqual([0, 1, 2, 3, 4]);
    expect(rpe.map((o) => o.label)).toEqual(['RPE 10', 'RPE 9', 'RPE 8', 'RPE 7', 'RPE 6 o menos']);
    expect(rir[2].label).toBe('RIR 2');
  });

  it('modo básico: Fácil, Justo y Al límite guardan RIR 4, 2 y 0', () => {
    expect(effortScaleOptions('rpe', 'basico').map((o) => [o.text, o.rir])).toEqual([
      ['Fácil', 4],
      ['Justo', 2],
      ['Al límite', 0],
    ]);
  });
});
