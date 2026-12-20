/**
 * Pruebas dirigidas por mutación (Stryker) de la aplicación de decisiones y del volumen semanal:
 * piso de RIR en descarga, bloqueos de subida, regreso tras pausa y reparto de series por grupo.
 */
import type { Decision } from '../adaptation/analyze';
import type { WeekPlan } from '../planning/mesocycle';
import { applyDecisions, applyWeeklyVolume, shiftRir, type ApplyCtx, type ExerciseState } from './next-session';

const STATE: ExerciseState = {
  exercise_id: 'e1',
  load: 40,
  sets: 3,
  base_sets: 3,
  reps: [8, 12],
  rir: [2, 3],
  rest_sec: 90,
  increment: 2.5,
};
const WEEK = (o: Partial<WeekPlan> = {}): WeekPlan => ({
  week: 3,
  phase: 'acumulacion',
  rule: 'M2',
  volume_delta_sets: 0,
  rir_offset: 0,
  volume_factor: 1,
  justification: 'x',
  evidence: [],
  ...o,
});
const CTX: ApplyCtx = { cautious: false, level: 1 };
const D = (kind: Decision['kind'], change: Record<string, unknown> = {}): Decision => ({
  kind,
  rule: 'T',
  scope: 'proxima',
  engine_version: '2.0.0',
  data_used: {},
  previous: {},
  change,
  justification: 'j',
});
const apply = (ds: Decision[], w: Partial<WeekPlan> = {}, c: Partial<ApplyCtx> = {}, s: Partial<ExerciseState> = {}) =>
  applyDecisions({ ...STATE, ...s }, ds, WEEK(w), { ...CTX, ...c });

describe('shiftRir: piso con RIR a la baja', () => {
  it('offset >= 0 suma sin piso (también 0)', () => {
    expect(shiftRir(2, 2, CTX)).toBe(4);
    expect(shiftRir(2, 0, CTX)).toBe(2);
    expect(shiftRir(0, 0, { cautious: true, level: 0 })).toBe(0);
  });
  it('con offset negativo: cautela piso 2, principiante piso 1, resto piso 0', () => {
    expect(shiftRir(3, -2, { cautious: true, level: 1 })).toBe(2);
    expect(shiftRir(3, -2, { cautious: false, level: 0 })).toBe(1);
    expect(shiftRir(3, -2, { cautious: false, level: 1 })).toBe(1);
    expect(shiftRir(1, -2, { cautious: false, level: 1 })).toBe(0);
    expect(shiftRir(1, -2, { cautious: false, level: 0 })).toBe(1);
    expect(shiftRir(1, -2, { cautious: true, level: 2 })).toBe(1); // ya por debajo del piso: no sube
  });
  it('cautela gana a principiante', () => {
    expect(shiftRir(4, -3, { cautious: true, level: 0 })).toBe(2);
  });
});

describe('applyDecisions', () => {
  it('RIR de la semana: offset 0 no cambia; positivo suma a ambos; negativo respeta el piso y no cruza', () => {
    expect(apply([], { rir_offset: 0 }).next.rir).toEqual([2, 3]);
    expect(apply([], { rir_offset: 2 }).next.rir).toEqual([4, 5]);
    expect(apply([], { rir_offset: -1 }).next.rir).toEqual([1, 2]);
    expect(apply([], { rir_offset: -3 }).next.rir).toEqual([0, 0]); // lo = max(min(2,0), -1) = 0; hi = max(0, 0) = 0
    expect(apply([], { rir_offset: -1 }, { cautious: true }).next.rir).toEqual([2, 2]);
  });
  it('subir carga se aplica; se bloquea con dolor, en descarga, tras 14 días de pausa o si hay bajada', () => {
    const up = D('subir_carga', { load: 42.5 });
    expect(apply([up]).next.load).toBe(42.5);
    expect(apply([up, D('bloquear_progresion')]).next.load).toBe(40);
    expect(apply([up], { phase: 'descarga' }).next.load).toBe(40);
    expect(apply([up], {}, { days_since_last_session: 13 }).next.load).toBe(42.5);
    expect(apply([up], {}, { days_since_last_session: 14 }).next.load).toBe(40);
    expect(apply([up], {}, { days_since_last_session: 0 }).next.load).toBe(42.5);
    expect(apply([up, D('bajar_carga', { load: 36 })]).next.load).toBe(36);
  });
  it('una carga no numérica no cambia la carga', () => {
    expect(apply([D('subir_carga', { load: '50' })]).next.load).toBe(40);
    expect(apply([D('subir_carga', { load: Number.NaN })]).next.load).toBe(40);
    expect(apply([D('subir_carga', { load: Infinity })]).next.load).toBe(40);
    expect(apply([D('subir_carga', {})]).next.load).toBe(40);
    expect(apply([D('bajar_carga', { load: null })]).next.load).toBe(40);
  });
  it('bajar carga se aplica incluso en descarga o tras pausa', () => {
    const down = D('bajar_carga', { load: 37.5 });
    expect(apply([down], { phase: 'descarga' }).next.load).toBe(37.5);
    expect(apply([down], {}, { days_since_last_session: 30 }).next.load).toBe(37.5);
  });
  it('ajustar reps: solo un par de números, y solo si se permite subir', () => {
    expect(apply([D('ajustar_reps', { reps: [10, 14] })]).next.reps).toEqual([10, 14]);
    expect(apply([D('ajustar_reps', { reps: [10, '14'] })]).next.reps).toEqual([8, 12]);
    expect(apply([D('ajustar_reps', { reps: ['10', 14] })]).next.reps).toEqual([8, 12]);
    expect(apply([D('ajustar_reps', { reps: [10] })]).next.reps).toEqual([8, 12]);
    expect(apply([D('ajustar_reps', { reps: [10, 14, 16] })]).next.reps).toEqual([8, 12]);
    expect(apply([D('ajustar_reps', { reps: 'x' })]).next.reps).toEqual([8, 12]);
    expect(apply([D('ajustar_reps', { reps: [10, 14] }), D('bloquear_progresion')]).next.reps).toEqual([8, 12]);
  });
  it('un subir_carga o ajustar_reps no permitido no figura en las decisiones aplicadas', () => {
    const r = apply([D('subir_carga', { load: 42.5 }), D('mantener')], { phase: 'descarga' });
    expect(r.applied.map((d) => d.kind)).toEqual(['mantener']);
  });
  it('reducir volumen quita 1 serie con mínimo 2; ajustar descanso aplica el valor numérico', () => {
    expect(apply([D('reducir_volumen')]).next.base_sets).toBe(2);
    expect(apply([D('reducir_volumen')], {}, {}, { base_sets: 2, sets: 2 }).next.base_sets).toBe(2);
    expect(apply([D('reducir_volumen')], {}, {}, { base_sets: 1, sets: 1 }).next.base_sets).toBe(2); // el mínimo sube a 2
    expect(apply([D('ajustar_descanso', { rest_sec: 120 })]).next.rest_sec).toBe(120);
    expect(apply([D('ajustar_descanso', { rest_sec: '120' })]).next.rest_sec).toBe(90);
    expect(apply([D('ajustar_descanso', {})]).next.rest_sec).toBe(90);
  });
  it('cambiar ejercicio, recuperación y bloqueo se señalan; nada más', () => {
    expect(apply([D('cambiar_ejercicio')])).toMatchObject({
      swap_suggested: true,
      recovery_recommended: false,
      progression_blocked: false,
    });
    expect(apply([D('recuperacion')])).toMatchObject({
      swap_suggested: false,
      recovery_recommended: true,
      progression_blocked: false,
    });
    expect(apply([D('bloquear_progresion')])).toMatchObject({
      swap_suggested: false,
      recovery_recommended: false,
      progression_blocked: true,
    });
    expect(apply([D('mantener'), D('pedir_info')])).toMatchObject({
      swap_suggested: false,
      recovery_recommended: false,
      progression_blocked: false,
    });
  });
  it('descarga: series = max(1, round(base x factor))', () => {
    expect(apply([], { phase: 'descarga', volume_factor: 0.55 }).next.sets).toBe(2); // 1,65 -> 2
    expect(apply([], { phase: 'descarga', volume_factor: 0.1 }).next.sets).toBe(1);
    expect(apply([], { phase: 'descarga', volume_factor: 0.55 }).next.base_sets).toBe(3);
    expect(apply([], { phase: 'acumulacion', volume_factor: 0.55 }).next.sets).toBe(3);
  });
  it('regreso tras pausa: añade E1 con los días y la carga; sin carga dice "la carga anterior"', () => {
    const r = apply([], {}, { days_since_last_session: 20 });
    const e1 = r.applied.at(-1)!;
    expect(e1.rule).toBe('E1');
    expect(e1.data_used).toMatchObject({ days_since_last_session: 20, threshold_days: 14 });
    expect(e1.change).toEqual({ load: 40 });
    expect(e1.justification).toContain('Pausa de 20 días');
    expect(e1.justification).toContain('retoma con 40');
    expect(apply([], {}, { days_since_last_session: 20 }, { load: null }).applied.at(-1)!.justification).toContain(
      'retoma con la carga anterior',
    );
    expect(apply([], {}, { days_since_last_session: 13 }).applied).toHaveLength(0);
  });
  it('no muta el estado de entrada', () => {
    const s = { ...STATE, reps: [8, 12] as [number, number], rir: [2, 3] as [number, number] };
    const copy = JSON.parse(JSON.stringify(s));
    applyDecisions(s, [D('subir_carga', { load: 50 }), D('reducir_volumen')], WEEK({ rir_offset: 2 }), CTX);
    expect(s).toEqual(copy);
  });
});

describe('applyWeeklyVolume (E3)', () => {
  type Item = ExerciseState & {
    group: string | null;
    role: 'compuesto_principal' | 'compuesto_secundario' | 'aislamiento' | 'core';
  };
  const it_ = (id: string, group: string | null, role: Item['role'], base = 3, sets = base): Item => ({
    ...STATE,
    exercise_id: id,
    group,
    role,
    base_sets: base,
    sets,
  });
  const run = (items: Item[], delta: number, max = 5) =>
    applyWeeklyVolume(items, WEEK({ volume_delta_sets: delta }), max);

  it('delta 0 no cambia nada (y devuelve copias)', () => {
    const items = [it_('a', 'chest', 'compuesto_principal')];
    const out = run(items, 0);
    expect(out).toEqual(items);
    expect(out[0]).not.toBe(items[0]);
    expect(out[0].reps).not.toBe(items[0].reps);
  });
  it('delta > 0 suma al PRIMER compuesto del grupo, con tope', () => {
    const items = [
      it_('a', 'chest', 'compuesto_principal'),
      it_('b', 'chest', 'compuesto_secundario'),
      it_('c', 'chest', 'aislamiento'),
    ];
    const out = run(items, 1);
    expect(out.map((i) => [i.base_sets, i.sets])).toEqual([
      [4, 4],
      [3, 3],
      [3, 3],
    ]);
    expect(run(items, 5, 5)[0].base_sets).toBe(5);
    expect(run([it_('a', 'chest', 'compuesto_principal', 5)], 1, 5)[0].base_sets).toBe(5);
    expect(run([it_('a', 'chest', 'compuesto_principal', 6)], 1, 5)[0].base_sets).toBe(6); // nunca baja con delta positivo
  });
  it('delta < 0 resta al ÚLTIMO compuesto, con mínimo 2', () => {
    const items = [it_('a', 'chest', 'compuesto_principal'), it_('b', 'chest', 'compuesto_secundario')];
    expect(run(items, -1).map((i) => i.base_sets)).toEqual([3, 2]);
    expect(run([it_('a', 'chest', 'compuesto_principal', 2)], -1)[0].base_sets).toBe(2);
    expect(run([it_('a', 'chest', 'compuesto_principal', 1)], -1)[0].base_sets).toBe(1); // ya por debajo del mínimo: no sube
    expect(run([it_('a', 'chest', 'compuesto_principal', 3)], -5)[0].base_sets).toBe(2);
  });
  it('las series de la semana (sets) acompañan el cambio de base, también en descarga', () => {
    const out = run([it_('a', 'chest', 'compuesto_principal', 4, 2)], 1);
    expect([out[0].base_sets, out[0].sets]).toEqual([5, 3]);
    const out2 = run([it_('a', 'chest', 'compuesto_principal', 4, 2)], -1);
    expect([out2[0].base_sets, out2[0].sets]).toEqual([3, 1]);
  });
  it('grupo null, grupos pequeños y aislamientos no cambian; cada grupo grande recibe lo suyo', () => {
    const items = [
      it_('n', null, 'compuesto_principal'),
      it_('s', 'biceps', 'compuesto_principal'),
      it_('i', 'chest', 'aislamiento'),
      it_('c', 'chest', 'compuesto_principal'),
      it_('q', 'quadriceps', 'compuesto_principal'),
    ];
    expect(run(items, 1).map((i) => i.base_sets)).toEqual([3, 3, 3, 4, 4]);
  });
  it('acepta el nombre del grupo o el de sus músculos', () => {
    expect(run([it_('a', 'lats', 'compuesto_principal')], 1)[0].base_sets).toBe(4);
    expect(run([it_('a', 'pecho', 'compuesto_principal')], 1)[0].base_sets).toBe(4);
    expect(run([it_('a', 'back', 'compuesto_principal')], 1)[0].base_sets).toBe(4);
  });
  it('grupos distintos con el mismo orden: conserva el orden y la longitud', () => {
    const items = [it_('z', 'quadriceps', 'compuesto_principal'), it_('a', 'chest', 'compuesto_principal')];
    const out = run(items, 1);
    expect(out.map((i) => i.exercise_id)).toEqual(['z', 'a']);
  });
});

describe('regreso tras pausa (E1): decisión y borde de 14 días', () => {
  const up = D('subir_carga', { load: 42.5 });
  const e1 = (days: number, c: Partial<ApplyCtx> = {}, s: Partial<ExerciseState> = {}) =>
    apply([up], {}, { days_since_last_session: days, ...c }, s).applied.find((d) => d.rule === 'E1');

  it('13 días no es pausa; 14 sí (frontera inclusive)', () => {
    expect(e1(13)).toBeUndefined();
    expect(e1(14)).toBeDefined();
    expect(apply([up], {}, { days_since_last_session: 13 }).next.load).toBe(42.5);
    expect(apply([up], {}, { days_since_last_session: 14 }).next.load).toBe(40);
  });
  it('la decisión E1 lleva todos sus campos', () => {
    expect(e1(20)).toMatchObject({
      kind: 'mantener',
      rule: 'E1',
      scope: 'proxima',
      engine_version: expect.any(String),
      data_used: { days_since_last_session: 20, threshold_days: 14 },
      previous: { load: 40 },
      change: { load: 40 },
    });
    expect(e1(20)!.data_used['evidence']).toEqual(['R-06']);
  });
  it('la justificación nombra los días y la carga con su unidad', () => {
    expect(e1(20)!.justification).toBe('Pausa de 20 días: no subas la carga y retoma con 40 kg.');
    expect(e1(20, { unit_label: 'lb' })!.justification).toContain('retoma con 40 lb.');
    expect(e1(20, { unit_label: '' })!.justification).toContain('retoma con 40.');
  });
  it('sin carga previa dice "la carga anterior"', () => {
    expect(e1(20, {}, { load: null })!.justification).toContain('retoma con la carga anterior.');
  });
  it('E1 se añade al final, tras las decisiones aplicadas', () => {
    const r = apply([D('ajustar_descanso', { rest_sec: 120 })], {}, { days_since_last_session: 30 });
    expect(r.applied.map((d) => d.rule)).toEqual(['T', 'E1']);
  });
});

describe('offset de RIR: bordes de offsetRir', () => {
  it('offset 0 devuelve una copia igual (no la misma referencia)', () => {
    const r = apply([], { rir_offset: 0 }, {}, { rir: [2, 3] });
    expect(r.next.rir).toEqual([2, 3]);
    expect(r.next.rir).not.toBe(STATE.rir);
  });
  it('offset positivo suma a ambos extremos', () => {
    expect(apply([], { rir_offset: 2 }, {}, { rir: [1, 2] }).next.rir).toEqual([3, 4]);
    expect(apply([], { rir_offset: 1 }, {}, { rir: [0, 0] }).next.rir).toEqual([1, 1]);
  });
  it('offset negativo: el máximo baja pero nunca queda bajo el mínimo', () => {
    expect(apply([], { rir_offset: -1 }, {}, { rir: [3, 4] }).next.rir).toEqual([2, 3]);
    expect(apply([], { rir_offset: -3 }, {}, { rir: [3, 4] }).next.rir).toEqual([0, 1]);
    // cautela: el mínimo no baja de 2 y el máximo lo acompaña
    expect(apply([], { rir_offset: -3 }, { cautious: true }, { rir: [3, 3] }).next.rir).toEqual([2, 2]);
  });
  it('offset -1 es el borde: ya se considera negativo (aplica piso)', () => {
    expect(apply([], { rir_offset: -1 }, { cautious: true }, { rir: [2, 2] }).next.rir).toEqual([2, 2]);
  });
});
