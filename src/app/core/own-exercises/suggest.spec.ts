import { PATTERN_BY_CODE } from '../anatomy/muscles';
import { OWN_EXERCISE_EQUIPMENT, OWN_EXERCISE_MUSCLES } from './own-exercise.model';
import { suggestPattern } from './suggest';

describe('suggestPattern', () => {
  it.each([
    ['chest', 'empuje_horizontal'],
    ['lats', 'traccion_vertical'],
    ['quadriceps', 'dominante_rodilla'],
    ['hamstrings', 'flexion_rodilla'],
    ['glutes', 'extension_cadera'],
    ['shoulders', 'empuje_vertical'],
    ['biceps', 'flexion_codo'],
    ['triceps', 'extension_codo'],
    ['abdominals', 'core_estabilidad'],
    ['calves', 'flexion_plantar'],
  ])('%s -> %s', (muscle, pattern) => {
    expect(suggestPattern(muscle)).toBe(pattern);
  });

  it('el equipo ajusta el patrón donde cambia el movimiento típico', () => {
    expect(suggestPattern('quadriceps', 'machine')).toBe('extension_rodilla');
    expect(suggestPattern('quadriceps', 'barbell')).toBe('dominante_rodilla');
    expect(suggestPattern('hamstrings', 'barbell')).toBe('dominante_cadera');
    expect(suggestPattern('hamstrings', 'machine')).toBe('flexion_rodilla');
  });

  it('no propone nada para un músculo desconocido o sin patrón claro', () => {
    expect(suggestPattern('')).toBeNull();
    expect(suggestPattern('neck')).toBeNull();
    expect(suggestPattern('inventado')).toBeNull();
  });

  it('todo lo propuesto es un código válido de MOVEMENT_PATTERNS', () => {
    for (const m of OWN_EXERCISE_MUSCLES) {
      for (const e of [undefined, ...OWN_EXERCISE_EQUIPMENT]) {
        const p = suggestPattern(m, e);
        if (p) expect(PATTERN_BY_CODE.has(p), `${m}/${e}`).toBe(true);
      }
    }
  });
});
