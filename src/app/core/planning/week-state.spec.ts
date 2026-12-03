import { fatigueWeeksAt, weekIndexOf, weekState } from './week-state';

describe('week-state', () => {
  it('weekIndexOf: la semana del inicio es la 1 y avanza cada 7 días', () => {
    const start = '2026-03-02T10:00:00Z';
    expect(weekIndexOf(start, '2026-03-02T10:00:00Z')).toBe(1);
    expect(weekIndexOf(start, '2026-03-09T09:59:00Z')).toBe(1);
    expect(weekIndexOf(start, '2026-03-09T10:00:00Z')).toBe(2);
    expect(weekIndexOf(start, '2026-02-20T10:00:00Z')).toBeLessThanOrEqual(0);
  });

  it('fatigueWeeksAt cuenta semanas seguidas con A5', () => {
    expect(fatigueWeeksAt(5, new Set([3, 4]))).toBe(2);
    expect(fatigueWeeksAt(5, new Set([3, 4, 5]))).toBe(3);
    expect(fatigueWeeksAt(5, new Set([2, 3]))).toBe(0);
    expect(fatigueWeeksAt(5, new Set())).toBe(0);
  });

  it('weekState: sin descargas previas, last_deload_week es null; tras un mesociclo, la descarga prescrita queda registrada', () => {
    const base = { level: 1, cautious: false, a5_weeks: new Set<number>(), workout_weeks: [1, 2, 3, 4, 5, 6, 7] };
    expect(weekState({ ...base, week_index: 3 }).last_deload_week).toBeNull();
    // Con mesociclo de 5 semanas la descarga cae en la semana 5; en la 7 ya hubo una.
    expect(weekState({ ...base, week_index: 7 }).last_deload_week).toBe(5);
  });

  it('weekState usa la duración del mesociclo del perfil (6 semanas: la descarga cae en la 6)', () => {
    const base = { level: 1, cautious: false, a5_weeks: new Set<number>(), workout_weeks: [1, 2, 3, 4, 5, 6, 7] };
    expect(weekState({ ...base, week_index: 6, mesocycle_weeks: 6 }).last_deload_week).toBeNull();
    expect(weekState({ ...base, week_index: 7, mesocycle_weeks: 6 }).last_deload_week).toBe(6);
    expect(weekState({ ...base, week_index: 7, mesocycle_weeks: 5 }).last_deload_week).toBe(5);
  });

  it('weekState es determinista y sin historial (workout_weeks vacío) lo indica', () => {
    const a = weekState({ week_index: 2, level: 0, cautious: false, a5_weeks: new Set(), workout_weeks: [] });
    expect(a).toEqual(weekState({ week_index: 2, level: 0, cautious: false, a5_weeks: new Set(), workout_weeks: [] }));
    expect(a.has_history).toBe(false);
    expect(a.fatigue_weeks).toBe(0);
  });
});
