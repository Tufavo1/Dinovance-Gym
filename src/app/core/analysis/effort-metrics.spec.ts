import { describe, expect, it } from 'vitest';

import type { ExerciseSession, RecordedSet } from '../progression/progression';
import { exerciseEffortMetrics } from './effort-metrics';

const series = (changes: Partial<RecordedSet> = {}): RecordedSet => ({
  reps: 5,
  load: 80,
  rir: 2,
  ...changes,
});

const session = (
  day: number,
  sets: RecordedSet[] = [series()],
  unit: ExerciseSession['unit'] = 'kg',
): ExerciseSession => ({
  workoutId: String(day),
  date: `2026-11-${String(day).padStart(2, '0')}T12:00:00Z`,
  unit,
  sets,
});

describe('Esfuerzo de fuerza semanal', () => {
  it('promedia RPE solo con reserva exacta y distingue estimaciones al límite', () => {
    const current = session(20, [
      series({ rir: 0 }),
      series({ rir: 2 }),
      series({ rir: 4 }),
      series({ rir: null }),
      series({ rir: 0, kind: 'aproximacion' }),
      series({ rir: 0, kind: 'drop' }),
    ]);
    expect(exerciseEffortMetrics([current], [], 'total')).toMatchObject({
      ratedSets: 3,
      reserveFourOrMore: 1,
      atLimit: 1,
      averageRpe: 9,
      strength: { unit: 'kg', estimateSessions: 1, reference: null },
    });
  });

  it('calcula porcentajes con una referencia previa de dos sesiones y pesos RM orientativos', () => {
    const previous = [session(6), session(12, [series({ load: 80 })]), session(13, [series({ load: 200 })], 'lb')];
    const current = session(20, [series({ load: 84 })]);
    const { strength } = exerciseEffortMetrics([current], previous, 'total');
    expect(strength?.estimatedMax).toBeCloseTo(100.8, 1);
    expect(strength?.reference).toEqual({
      sessions: 2,
      recentLoad: 84,
      percent: 87,
      estimated8Rm: 74.9,
      estimated10Rm: 71.1,
    });
    const { strength: limited } = exerciseEffortMetrics([current], previous, 'total', new Set(['12']));
    expect(limited?.reference).toBeNull();
  });

  it('descarta estimaciones sin carga total comparable, con esfuerzo incierto o series interrumpidas', () => {
    const invalid = session(20, [
      series({ reps: 10 }),
      series({ rir: null }),
      series({ rir: 4 }),
      series({ shortfall: 'tecnica' }),
      series({ shortfall: 'dolor' }),
      series({ load: Number.NaN }),
    ]);
    expect(exerciseEffortMetrics([invalid], [], 'total').strength).toBeNull();
    expect(exerciseEffortMetrics([session(20, [series()], 'placas')], [], 'total').strength).toBeNull();
    for (const kind of ['asistido', 'corporal', 'lastre', 'por_lado'] as const) {
      expect(exerciseEffortMetrics([session(20)], [], kind).strength).toBeNull();
    }
    expect(exerciseEffortMetrics([session(20)], [], 'total', new Set(['20'])).strength).toBeNull();
  });
});
