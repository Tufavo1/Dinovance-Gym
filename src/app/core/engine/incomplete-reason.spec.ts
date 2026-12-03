import {
  toExerciseHistory,
  toIncompleteReason,
  type DbSetRow,
  type DbWorkoutRow,
  type RoutineItemRow,
} from './session-plan';

const ITEM: RoutineItemRow = {
  exercise_id: 'x',
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  rir_min: 2,
  rir_max: 3,
  prescription: null,
};
const W: DbWorkoutRow = {
  id: 'w1',
  started_at: '2026-03-01T10:00:00Z',
  readiness: null,
  fatigue: null,
  session_rpe: null,
  discomfort_areas: [],
  discomfort_score: null,
};
const set = (n: number, reps: number, reason: string | null): DbSetRow => ({
  workout_id: 'w1',
  exercise_id: 'x',
  set_number: n,
  reps,
  rir: 2,
  load_value: 30,
  set_kind: null,
  shortfall_reason: reason,
});

describe('mapeo DB -> incomplete_reason', () => {
  it.each(['fuerza', 'dolor', 'fatiga', 'tecnica', 'descanso', 'tiempo'])('%s pasa al historial', (r) => {
    expect(toIncompleteReason(r)).toBe(r);
    const { history } = toExerciseHistory(ITEM, [W], [set(1, 10, null), set(2, 5, r)], [], []);
    expect(history[0]!.incomplete_reason).toBe(r);
  });

  it('valores desconocidos o nulos no generan motivo', () => {
    expect(toIncompleteReason('cansancio')).toBeUndefined();
    expect(toIncompleteReason(null)).toBeUndefined();
  });
});
