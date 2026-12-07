import { adaptNextSession } from '../adaptation/analyze';
import type { WeekPlan } from '../planning/mesocycle';
import type { SetSpec } from '../prescription/set-plan';
import {
  planSessionExercise,
  toExerciseHistory,
  type DbRatingRow,
  type DbSetRow,
  type DbWorkoutRow,
  type RoutineItemRow,
  type StoredPrescription,
} from './session-plan';

/**
 * Fase 6b (RED): puente entre filas de base de datos y el motor adaptativo. Datos 100 % sintéticos.
 * Ejercicio base: 3 series de 8-12, RIR 2-3, descanso 90 s, carga 30 kg, salto 2,5.
 */
const EX = 'press-banca';
const ITEM: RoutineItemRow = {
  exercise_id: EX,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  rir_min: 2,
  rir_max: 3,
  prescription: null,
};
const eff = (): SetSpec => ({ kind: 'efectiva', reps: [8, 12], rir: 2, rest_sec: 90, counts_as_volume: true });
const warm = (): SetSpec => ({
  kind: 'aproximacion',
  reps: [8, 8],
  rir: null,
  load_pct: 0.5,
  rest_sec: 60,
  counts_as_volume: false,
});
const drop = (): SetSpec => ({
  kind: 'drop',
  reps: [8, 12],
  rir: 0,
  load_pct: 0.8,
  rest_sec: 30,
  counts_as_volume: true,
});
const PRESC: StoredPrescription = {
  role: 'compuesto_principal',
  set_plan: [warm(), eff(), eff(), eff()],
  rir_target: [1, 2],
  rule_ids: ['P1'],
  engine_version: '2.0.0',
};
const ITEM_P: RoutineItemRow = { ...ITEM, prescription: PRESC };

const ACC: WeekPlan = {
  week: 3,
  phase: 'acumulacion',
  volume_delta_sets: 0,
  rir_offset: 0,
  volume_factor: 1,
  rule: 'M2',
  justification: 'semana 3 de acumulación',
  evidence: ['R-01'],
};
const DELOAD: WeekPlan = { ...ACC, week: 5, phase: 'descarga', volume_factor: 0.5, rir_offset: 2, rule: 'M3' };
const CTX = { level: 1 as const, cautious: false, increment: 2.5, exercise_areas: ['hombro'] };

const wk = (id: string, day: number, o: Partial<DbWorkoutRow> = {}): DbWorkoutRow => ({
  id,
  started_at: `2026-03-${String(day).padStart(2, '0')}T10:00:00Z`,
  readiness: null,
  fatigue: null,
  session_rpe: null,
  discomfort_areas: [],
  discomfort_score: null,
  ...o,
});
const st = (w: string, n: number, reps: number, o: Partial<DbSetRow> = {}): DbSetRow => ({
  workout_id: w,
  exercise_id: EX,
  set_number: n,
  reps,
  rir: 2,
  load_value: 30,
  set_kind: null,
  shortfall_reason: null,
  ...o,
});
const three = (w: string, reps = 12, o: Partial<DbSetRow> = {}) => [1, 2, 3].map((n) => st(w, n, reps, o));

/** Dos sesiones perfectas (12,12,12 a 30 kg, RIR 2): el motor propone subir carga. */
const PERFECT_W = [wk('w1', 1), wk('w2', 8)];
const PERFECT_S = [...three('w1'), ...three('w2')];

const plan = (
  o: Partial<Parameters<typeof planSessionExercise>[0]> & { workouts?: DbWorkoutRow[]; sets?: DbSetRow[] } = {},
) => {
  const { workouts = PERFECT_W, sets = PERFECT_S, ...rest } = o;
  const { history, sessions } = toExerciseHistory(rest.item ?? ITEM, workouts, sets, [], CTX.exercise_areas);
  return planSessionExercise({
    item: ITEM,
    history,
    sessions,
    week: ACC,
    ctx: CTX,
    today: '2026-03-15',
    last_session_date: '2026-03-08',
    ...rest,
  });
};

describe('toExerciseHistory', () => {
  it('agrupa por workout en orden cronológico ascendente aunque lleguen desordenados', () => {
    const { history, sessions } = toExerciseHistory(
      ITEM,
      [wk('w2', 8), wk('w1', 1)],
      [...three('w2'), ...three('w1')],
      [],
      CTX.exercise_areas,
    );
    expect(history.map((h) => h.session_id)).toEqual(['w1', 'w2']);
    expect(history[0]!.date.startsWith('2026-03-01')).toBe(true);
    expect(history[0]!.exercise_id).toBe(EX);
    expect(history[0]!.sets.length).toBe(3);
    expect(sessions.length).toBe(history.length);
  });

  it('el target sale de la prescripción guardada', () => {
    const { history } = toExerciseHistory(ITEM_P, [wk('w1', 1)], three('w1'), [], []);
    expect(history[0]!.target.rir).toEqual([1, 2]);
    expect(history[0]!.target.sets).toBe(3); // efectivas del set_plan
  });

  it('sin prescripción (legado) el target sale de sets/reps/rir del item', () => {
    const { history } = toExerciseHistory(ITEM, [wk('w1', 1)], three('w1'), [], []);
    expect(history[0]!.target).toEqual({ reps: [8, 12], rir: [2, 3], sets: 3, rest_sec: 90 });
  });

  it('set_kind null se trata como efectiva y se conservan los demás tipos', () => {
    const sets = [
      st('w1', 1, 8, { set_kind: 'aproximacion', load_value: 15 }),
      st('w1', 2, 10),
      st('w1', 3, 10, { set_kind: 'drop' }),
    ];
    const { history } = toExerciseHistory(ITEM, [wk('w1', 1)], sets, [], []);
    expect(history[0]!.sets.map((s) => s.kind)).toEqual(['aproximacion', 'efectiva', 'drop']);
    expect(history[0]!.sets[1]).toMatchObject({ load: 30, reps: 10, rir: 2 });
  });

  it('ordena las series por set_number', () => {
    const sets = [st('w1', 3, 9), st('w1', 1, 11), st('w1', 2, 10)];
    const { history } = toExerciseHistory(ITEM, [wk('w1', 1)], sets, [], []);
    expect(history[0]!.sets.map((s) => s.reps)).toEqual([11, 10, 9]);
  });

  it('incomplete_reason es el shortfall_reason de la PRIMERA serie corta del workout', () => {
    const sets = [
      st('w1', 1, 10),
      st('w1', 2, 7, { shortfall_reason: 'fatiga' }),
      st('w1', 3, 6, { shortfall_reason: 'tecnica' }),
    ];
    const { history } = toExerciseHistory(ITEM, [wk('w1', 1)], sets, [], []);
    expect(history[0]!.incomplete_reason).toBe('fatiga');
  });

  it('sin series cortas no hay incomplete_reason', () => {
    const { history } = toExerciseHistory(ITEM, [wk('w1', 1)], three('w1'), [], []);
    expect(history[0]!.incomplete_reason).toBeUndefined();
  });

  it('el rating es por workout y ejercicio', () => {
    const ratings: DbRatingRow[] = [
      { workout_id: 'w1', exercise_id: EX, rating: 8 },
      { workout_id: 'w2', exercise_id: 'otro', rating: 2 },
    ];
    const { history } = toExerciseHistory(ITEM, PERFECT_W, PERFECT_S, ratings, []);
    expect(history[0]!.rating).toBe(8);
    expect(history[1]!.rating).toBeUndefined();
  });

  it('SessionContext.pain = discomfort_areas ∩ exercise_areas con el score; incluye readiness y fatigue', () => {
    const w = wk('w1', 1, { discomfort_areas: ['hombro', 'rodilla'], discomfort_score: 6, readiness: 4, fatigue: 7 });
    const { sessions } = toExerciseHistory(ITEM, [w], three('w1'), [], ['hombro', 'codo']);
    expect(sessions[0]!.pain).toEqual([{ area: 'hombro', score: 6 }]);
    expect(sessions[0]!.readiness).toBe(4);
    expect(sessions[0]!.fatigue).toBe(7);
  });

  it('sin áreas en común no hay dolor para ese ejercicio', () => {
    const w = wk('w1', 1, { discomfort_areas: ['rodilla'], discomfort_score: 9 });
    const { sessions } = toExerciseHistory(ITEM, [w], three('w1'), [], ['hombro']);
    expect(sessions[0]!.pain ?? []).toEqual([]);
  });

  it('ignora workouts sin series de este ejercicio y series de otros ejercicios', () => {
    const sets = [...three('w1'), st('w2', 1, 10, { exercise_id: 'otro' })];
    const { history, sessions } = toExerciseHistory(ITEM, PERFECT_W, sets, [], []);
    expect(history.map((h) => h.session_id)).toEqual(['w1']);
    expect(sessions.length).toBe(1);
  });

  it('sin datos devuelve listas vacías y no muta las entradas', () => {
    expect(toExerciseHistory(ITEM, [], [], [], [])).toEqual({ history: [], sessions: [] });
    const w = structuredClone(PERFECT_W);
    const s = structuredClone(PERFECT_S);
    toExerciseHistory(ITEM, w, s, [], []);
    expect(w).toEqual(PERFECT_W);
    expect(s).toEqual(PERFECT_S);
  });
});

describe('planSessionExercise', () => {
  it('frena la progresión tras una semana de fatiga hasta registrar recuperación reciente', () => {
    const weekly_recovery = { highFatigue: true, discomfort: false, current_week_start: '2026-03-09T00:00:00Z' };
    const item = { ...ITEM_P, prescription: { ...PRESC, set_plan: [...PRESC.set_plan, drop()] } };
    const blocked = plan({ item, weekly_recovery, week: { ...ACC, rir_offset: -1 } });
    expect(blocked).toMatchObject({
      load: 30,
      rir: [1, 2],
      progression_blocked: true,
      decisions: expect.arrayContaining([expect.objectContaining({ rule: 'E4' })]),
    });
    expect(blocked.set_plan.some((set) => set.kind === 'drop')).toBe(false);

    const resumed = plan({
      weekly_recovery,
      workouts: [PERFECT_W[0], wk('w2', 10, { readiness: 4, fatigue: 2 })],
      last_session_date: '2026-03-10',
    });
    expect(resumed.load).toBe(32.5);
    expect(resumed.decisions.some((d) => d.rule === 'E4')).toBe(false);
  });

  it('semana de acumulación con dos sesiones perfectas: sube la carga y explica con la justificación real', () => {
    const r = plan();
    expect(r.decisions.some((d) => d.kind === 'subir_carga')).toBe(true);
    expect(r.load).toBeGreaterThan(30);
    expect(r.exercise_id).toBe(EX);
    expect(r.explanation.length).toBeGreaterThan(0);
  });

  it('en descarga NO sube la carga aunque el motor proponga subir_carga, y reduce las series', () => {
    const { history, sessions } = toExerciseHistory(ITEM, PERFECT_W, PERFECT_S, [], CTX.exercise_areas);
    const proposed = adaptNextSession(history, sessions, { ...CTX });
    expect(proposed.some((d) => d.kind === 'subir_carga')).toBe(true); // premisa
    const r = plan({ week: DELOAD });
    expect(r.load).toBe(30);
    expect(r.set_plan.filter((s) => s.kind === 'efectiva').length).toBe(2); // round(3 x 0,5)=2
    expect(r.rir[0]).toBeGreaterThanOrEqual(4); // rir 2-3 + offset 2
  });

  it('el número de efectivas del set_plan es el sets resultante; las aproximaciones se mantienen', () => {
    const r = plan({ item: ITEM_P });
    expect(r.set_plan.filter((s) => s.kind === 'efectiva').length).toBe(3);
    expect(r.set_plan.filter((s) => s.kind === 'aproximacion').length).toBe(1);
    const d = plan({ item: ITEM_P, week: DELOAD });
    expect(d.set_plan.filter((s) => s.kind === 'aproximacion').length).toBe(1);
    expect(d.set_plan.filter((s) => s.kind === 'efectiva').length).toBe(2);
  });

  it('los drop sets se eliminan en descarga y se conservan en acumulación', () => {
    const item: RoutineItemRow = { ...ITEM, prescription: { ...PRESC, set_plan: [eff(), eff(), eff(), drop()] } };
    expect(plan({ item }).set_plan.some((s) => s.kind === 'drop')).toBe(true);
    expect(plan({ item, week: DELOAD }).set_plan.some((s) => s.kind === 'drop')).toBe(false);
  });

  it('E1: tras 14 días o más sin entrenar el ejercicio no sube la carga', () => {
    const r = plan({ today: '2026-03-30', last_session_date: '2026-03-08' });
    expect(r.load).toBe(30);
    expect(r.decisions.some((d) => d.rule === 'E1')).toBe(true);
    // 13 días: aún sube
    expect(plan({ today: '2026-03-21', last_session_date: '2026-03-08' }).load).toBeGreaterThan(30);
  });

  it('la carga es la última efectiva registrada (null si nunca registró)', () => {
    const w = [wk('w1', 1)];
    const s = [
      st('w1', 1, 10, { set_kind: 'aproximacion', load_value: 15 }),
      st('w1', 2, 9, { load_value: 40 }),
      st('w1', 3, 9, { load_value: 40 }),
    ];
    expect(plan({ workouts: w, sets: s }).load).toBe(40);
    expect(plan({ workouts: [], sets: [], last_session_date: null }).load).toBeNull();
  });

  it('item legado sin prescripción genera un set_plan de efectivas equivalente a sets/reps/rir/descanso', () => {
    const r = plan({ workouts: [], sets: [], last_session_date: null });
    expect(r.set_plan.length).toBe(3);
    for (const s of r.set_plan) expect(s).toMatchObject({ kind: 'efectiva', reps: [8, 12], counts_as_volume: true });
    expect(r.rest_sec).toBe(90);
    expect(r.rir).toEqual([2, 3]);
  });

  it('explanation: cada frase está contenida en la justificación de alguna decisión aplicada', () => {
    const r = plan();
    expect(r.decisions.length).toBeGreaterThan(0);
    for (const e of r.explanation) {
      expect(
        r.decisions.some((d) => d.justification.includes(e)),
        `texto no respaldado: ${e}`,
      ).toBe(true);
    }
  });

  it('sin historial: una única frase de calibración / primera sesión y sin decisiones', () => {
    const r = plan({ workouts: [], sets: [], last_session_date: null });
    expect(r.decisions).toEqual([]);
    expect(r.explanation.length).toBe(1);
    expect(r.explanation[0]).toMatch(/primera vez/i);
  });

  it('dolor en el área del ejercicio: bloquea la progresión, sugiere cambio y no sube la carga', () => {
    const w = [
      wk('w1', 1, { discomfort_areas: ['hombro'], discomfort_score: 8 }),
      wk('w2', 8, { discomfort_areas: ['hombro'], discomfort_score: 8 }),
    ];
    const r = plan({ workouts: w });
    expect(r.progression_blocked).toBe(true);
    expect(r.swap_suggested).toBe(true);
    expect(r.load).toBe(30);
  });

  it('es determinista y no muta las entradas', () => {
    const { history, sessions } = toExerciseHistory(ITEM_P, PERFECT_W, PERFECT_S, [], CTX.exercise_areas);
    const input = {
      item: ITEM_P,
      history,
      sessions,
      week: ACC,
      ctx: CTX,
      today: '2026-03-15',
      last_session_date: '2026-03-08',
    };
    const snapshot = structuredClone(input);
    const a = planSessionExercise(input);
    const b = planSessionExercise(input);
    expect(a).toEqual(b);
    expect(input).toEqual(snapshot);
  });
});
