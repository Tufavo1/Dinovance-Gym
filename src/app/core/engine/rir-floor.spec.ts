import type { WeekPlan } from '../planning/mesocycle';
import type { SetSpec } from '../prescription/set-plan';
import { planSessionExercise, toExerciseHistory, type PlanCtx, type RoutineItemRow } from './session-plan';

const eff = (rir: number): SetSpec => ({ kind: 'efectiva', reps: [8, 12], rir, rest_sec: 90, counts_as_volume: true });
const warm: SetSpec = {
  kind: 'aproximacion',
  reps: [8, 8],
  rir: null,
  load_pct: 0.5,
  rest_sec: 60,
  counts_as_volume: false,
};
const WEEK: WeekPlan = {
  week: 4,
  phase: 'acumulacion',
  volume_delta_sets: 0,
  rir_offset: -1,
  volume_factor: 1,
  rule: 'M2',
  justification: 'pre-descarga',
  evidence: [],
};
const item = (rirs: number[]): RoutineItemRow => ({
  exercise_id: 'x',
  sets: rirs.length,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  rir_min: rirs[0]!,
  rir_max: rirs[0]! + 1,
  prescription: {
    role: 'aislamiento',
    set_plan: [warm, ...rirs.map(eff)],
    rir_target: [rirs[0]!, rirs[0]! + 1],
    rule_ids: [],
    engine_version: '2.0.0',
  },
});
const run = (it: RoutineItemRow, ctx: Partial<PlanCtx>) =>
  planSessionExercise({
    item: it,
    history: [],
    sessions: [],
    week: WEEK,
    today: '2026-03-15',
    last_session_date: null,
    ctx: { level: 1, cautious: false, increment: 2.5, exercise_areas: [], ...ctx },
  }).set_plan;
const effRirs = (p: SetSpec[]) => p.filter((s) => s.kind === 'efectiva').map((s) => s.rir);

describe('pisos de RIR por serie con rir_offset negativo', () => {
  it('cautela: piso 2', () => expect(effRirs(run(item([3, 2, 2]), { cautious: true }))).toEqual([2, 2, 2]));
  it('principiante: piso 1', () => expect(effRirs(run(item([2, 1, 1]), { level: 0 }))).toEqual([1, 1, 1]));
  it('resto: baja 1 sin pasar de 0', () => expect(effRirs(run(item([2, 0]), {}))).toEqual([1, 0]));
  it('legado sin prescripción respeta el piso', () => {
    const legacy: RoutineItemRow = { ...item([3]), prescription: null, sets: 2, rir_min: 3, rir_max: 4 };
    expect(effRirs(run(legacy, { cautious: true }))).toEqual([2, 2]);
  });
  it('las aproximaciones conservan rir null', () => {
    expect(run(item([3]), { cautious: true }).find((s) => s.kind === 'aproximacion')!.rir).toBeNull();
  });
});

describe('load_explanation', () => {
  const base = { today: '2026-03-15', last_session_date: '2026-03-08' };
  it('sin historial es null', () => {
    const r = planSessionExercise({
      item: item([2]),
      history: [],
      sessions: [],
      week: WEEK,
      ctx: { level: 1, cautious: false, increment: 2.5, exercise_areas: [] },
      ...base,
      last_session_date: null,
    });
    expect(r.load_explanation).toBeNull();
  });
  it('con subida de carga es la justificación de subir_carga y está en explanation', () => {
    const sets = (id: string) =>
      [1, 2, 3].map((n) => ({
        workout_id: id,
        exercise_id: 'x',
        set_number: n,
        reps: 12,
        rir: 2,
        load_value: 30,
        set_kind: null,
        shortfall_reason: null,
      }));
    const w = (id: string, d: string) => ({
      id,
      started_at: `2026-03-${d}T10:00:00Z`,
      readiness: null,
      fatigue: null,
      session_rpe: null,
      discomfort_areas: [],
      discomfort_score: null,
    });
    const it0 = item([2, 2, 2]);
    const { history, sessions } = toExerciseHistory(
      it0,
      [w('a', '01'), w('b', '08')],
      [...sets('a'), ...sets('b')],
      [],
      [],
    );
    const r = planSessionExercise({
      item: it0,
      history,
      sessions,
      week: { ...WEEK, rir_offset: 0 },
      ctx: { level: 1, cautious: false, increment: 2.5, exercise_areas: [] },
      ...base,
    });
    const up = r.decisions.find((d) => d.kind === 'subir_carga')!;
    expect(r.load_explanation).toBe(up.justification);
    expect(r.explanation).toContain(r.load_explanation!);
  });
});
