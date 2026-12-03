import { ENGINE_VERSION } from '../prescription/set-plan';
import type { Decision } from '../adaptation/analyze';
import type { WeekPlan } from '../planning/mesocycle';
import { applyDecisions, type ExerciseState } from './next-session';

/** applyDecisions con ajustar_reps (peso corporal). Datos sintéticos. */
const STATE: ExerciseState = {
  exercise_id: 'flexiones',
  load: null,
  sets: 3,
  base_sets: 3,
  reps: [8, 12],
  rir: [2, 3],
  rest_sec: 60,
  increment: 0,
};
const ACC: WeekPlan = {
  week: 2,
  phase: 'acumulacion',
  volume_delta_sets: 0,
  rir_offset: 0,
  volume_factor: 1,
  rule: 'M2',
  justification: 'sintética',
  evidence: ['R-01'],
};
const CTX = { cautious: false, level: 1 as const };
const mk = (kind: string, change: Record<string, unknown>): Decision => ({
  kind: kind as Decision['kind'],
  rule: 'A2',
  scope: 'proxima',
  engine_version: ENGINE_VERSION,
  data_used: {},
  previous: {},
  change,
  justification: 'sintética',
});
const reps = (r: [number, number]) => mk('ajustar_reps', { reps: r });

describe('ajustar_reps en applyDecisions', () => {
  it('actualiza reps del estado y la carga sigue null', () => {
    const r = applyDecisions(STATE, [reps([10, 14])], ACC, CTX);
    expect(r.next.reps).toEqual([10, 14]);
    expect(r.next.load).toBeNull();
    expect(r.applied.map((d) => d.kind as string)).toContain('ajustar_reps');
  });
  it('no muta el estado de entrada', () => {
    const copy = structuredClone(STATE);
    applyDecisions(STATE, [reps([10, 14])], ACC, CTX);
    expect(STATE).toEqual(copy);
  });
  it('un change.reps inválido se ignora', () => {
    expect(applyDecisions(STATE, [mk('ajustar_reps', { reps: 'x' })], ACC, CTX).next.reps).toEqual([8, 12]);
    expect(applyDecisions(STATE, [mk('ajustar_reps', {})], ACC, CTX).next.reps).toEqual([8, 12]);
  });
  it('bloquear_progresion impide aplicar ajustar_reps', () => {
    const r = applyDecisions(STATE, [mk('bloquear_progresion', {}), reps([10, 14])], ACC, CTX);
    expect(r.next.reps).toEqual([8, 12]);
  });
  it('en semana de descarga no se progresan las reps', () => {
    const deload: WeekPlan = { ...ACC, phase: 'descarga', volume_factor: 0.5, rir_offset: 2 };
    expect(applyDecisions(STATE, [reps([10, 14])], deload, CTX).next.reps).toEqual([8, 12]);
  });
  it('regreso tras 14 días no progresa las reps', () => {
    const r = applyDecisions(STATE, [reps([10, 14])], ACC, { ...CTX, days_since_last_session: 20 });
    expect(r.next.reps).toEqual([8, 12]);
  });
  it('no regresión: sin ajustar_reps las reps no cambian', () => {
    expect(applyDecisions(STATE, [], ACC, CTX).next.reps).toEqual([8, 12]);
  });
  it('asistido: bajar_carga/subir_carga aplican change.load tal cual', () => {
    const st = { ...STATE, load: 40, increment: 2.5 };
    expect(applyDecisions(st, [mk('subir_carga', { load: 37.5 })], ACC, CTX).next.load).toBe(37.5);
    expect(applyDecisions(st, [mk('bajar_carga', { load: 42.5 })], ACC, CTX).next.load).toBe(42.5);
  });
});
