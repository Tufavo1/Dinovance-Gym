import type { WeekPlan } from '../planning/mesocycle';
import type { SetSpec } from '../prescription/set-plan';
import {
  lastWorkingLoad,
  planSessionExercise,
  toExerciseHistory,
  type DbSetRow,
  type DbWorkoutRow,
  type RoutineItemRow,
} from './session-plan';

/**
 * QA fase 10 (regresión, defecto D1): con top set + back-off, la carga base de la próxima sesión debe ser la del
 * top set (la carga de trabajo), no la del back-off (90 %). Datos 100 % sintéticos.
 */
const EX = 'press-banca';
const spec = (kind: SetSpec['kind'], reps: [number, number], rir: number | null, pct?: number): SetSpec => ({
  kind,
  reps,
  rir,
  rest_sec: 120,
  counts_as_volume: kind !== 'aproximacion',
  ...(pct ? { load_pct: pct } : {}),
});
const ITEM: RoutineItemRow = {
  exercise_id: EX,
  sets: 2,
  reps_min: 6,
  reps_max: 8,
  rest_seconds: 120,
  rir_min: 1,
  rir_max: 2,
  prescription: {
    role: 'compuesto_principal',
    rir_target: [1, 2],
    rule_ids: ['R-04'],
    engine_version: '2.0.0',
    set_plan: [spec('aproximacion', [5, 5], null, 0.5), spec('top', [6, 8], 1), spec('backoff', [8, 10], 2, 0.9)],
  },
};
const WEEK: WeekPlan = {
  week: 2,
  phase: 'acumulacion',
  volume_delta_sets: 0,
  rir_offset: 0,
  volume_factor: 1,
  rule: 'M2',
  justification: 'semana 2',
  evidence: ['R-01'],
};
const wk = (id: string, day: number): DbWorkoutRow => ({
  id,
  started_at: `2026-03-${String(day).padStart(2, '0')}T10:00:00Z`,
  readiness: null,
  fatigue: null,
  session_rpe: null,
  discomfort_areas: [],
  discomfort_score: null,
});
const row = (
  w: string,
  n: number,
  reps: number,
  rir: number | null,
  load: number,
  kind: DbSetRow['set_kind'],
): DbSetRow => ({
  workout_id: w,
  exercise_id: EX,
  set_number: n,
  reps,
  rir,
  load_value: load,
  set_kind: kind,
  shortfall_reason: null,
});

describe('planSessionExercise: carga base con top set + back-off', () => {
  it('mantener: la próxima carga es la del top set (62,5), no la del back-off (56,25)', () => {
    const workouts = [wk('w1', 2), wk('w2', 9)];
    const sets = [
      row('w1', 1, 5, null, 30, 'aproximacion'),
      row('w1', 2, 7, 1, 62.5, 'top'),
      row('w1', 3, 9, 2, 56.25, 'backoff'),
      row('w2', 1, 5, null, 30, 'aproximacion'),
      row('w2', 2, 7, 1, 62.5, 'top'),
      row('w2', 3, 9, 2, 56.25, 'backoff'),
    ];
    const { history, sessions } = toExerciseHistory(ITEM, workouts, sets, [], []);
    const plan = planSessionExercise({
      item: ITEM,
      history,
      sessions,
      week: WEEK,
      ctx: { level: 1, cautious: false, increment: 2.5, exercise_areas: [] },
      today: '2026-03-16T10:00:00Z',
      last_session_date: '2026-03-09T10:00:00Z',
    });
    // Si el motor decidió mantener, la carga debe seguir siendo la de trabajo (top set).
    expect(plan.decisions.some((d) => d.kind === 'subir_carga' || d.kind === 'bajar_carga')).toBe(false);
    expect(plan.load).toBe(62.5);
  });
});

describe('carga de trabajo con top set + back-off (regresión D1)', () => {
  const sess = (w: string) => [
    row(w, 1, 5, null, 30, 'aproximacion'),
    row(w, 2, 7, 1, 62.5, 'top'),
    row(w, 3, 9, 2, 56.25, 'backoff'),
  ];
  const run = (workouts: DbWorkoutRow[], areas: string[] = []) => {
    const { history, sessions } = toExerciseHistory(ITEM, workouts, [...sess('w1'), ...sess('w2')], [], areas);
    return planSessionExercise({
      item: ITEM,
      history,
      sessions,
      week: WEEK,
      ctx: { level: 1, cautious: false, increment: 2.5, exercise_areas: areas },
      today: '2026-03-16T10:00:00Z',
      last_session_date: '2026-03-09T10:00:00Z',
    });
  };

  it('bloqueo por dolor: la carga es la del top set (no baja a la del back-off)', () => {
    const w = (id: string, d: number): DbWorkoutRow => ({
      ...wk(id, d),
      discomfort_areas: ['hombro'],
      discomfort_score: 8,
    });
    const plan = run([w('w1', 2), w('w2', 9)], ['hombro']);
    expect(plan.progression_blocked).toBe(true);
    expect(plan.load).toBe(62.5);
  });

  it('sin top, la carga es la de la primera efectiva y nunca la de un back-off o drop', () => {
    const rows = [
      row('w1', 1, 8, 2, 40, 'efectiva'),
      row('w1', 2, 8, 2, 40, 'efectiva'),
      row('w1', 3, 8, 1, 30, 'drop'),
    ];
    const { history } = toExerciseHistory(ITEM, [wk('w1', 2)], rows, [], []);
    expect(lastWorkingLoad(history)).toBe(40);
    const only = toExerciseHistory(ITEM, [wk('w1', 2)], [row('w1', 1, 8, 2, 30, 'backoff')], [], []).history;
    expect(lastWorkingLoad(only)).toBeNull();
  });
});
