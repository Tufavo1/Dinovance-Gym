import { ENGINE_VERSION } from '../prescription/set-plan';
import type { Decision, DecisionKind } from '../adaptation/analyze';
import type { WeekPlan } from '../planning/mesocycle';
import type { ExerciseRole } from '../prescription/set-plan';
import { applyDecisions, applyWeeklyVolume, type ExerciseState } from './next-session';

/**
 * Orquestador (fase 7b). Interpretaciones a confirmar:
 *  - `state` es la prescripción BASE; `next` es lo que se hace en la semana dada. rir_offset NO es acumulativo:
 *    se aplica una vez sobre el state recibido.
 *  - reducir_volumen baja sets Y base_sets (mín. 2); fuera de descarga sets = base_sets.
 *  - volume_delta_sets de la semana no se aplica aquí (lo aplica quien arma la rutina).
 */
const STATE: ExerciseState = {
  exercise_id: 'press-banca',
  load: 30,
  sets: 4,
  base_sets: 4,
  reps: [8, 12],
  rir: [2, 3],
  rest_sec: 90,
  increment: 2.5,
};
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
const DELOAD: WeekPlan = {
  ...ACC,
  week: 5,
  phase: 'descarga',
  volume_factor: 0.5,
  rir_offset: 2,
  rule: 'M3',
  evidence: ['R-10'],
};
type Ctx = { cautious: boolean; level: 0 | 1 | 2; days_since_last_session?: number };
const CTX: Ctx = { cautious: false, level: 1 };

const dec = (kind: DecisionKind, change: Record<string, unknown> = {}, rule = 'A2'): Decision => ({
  kind,
  rule,
  scope: 'proxima',
  engine_version: ENGINE_VERSION,
  data_used: { reps: [12, 12, 12] },
  previous: { load: 30 },
  change,
  justification: 'sintética',
});
const run = (decisions: Decision[], week = ACC, st = STATE, ctx: Ctx = CTX) => applyDecisions(st, decisions, week, ctx);

describe('aplicación de decisiones', () => {
  it('sin decisiones y semana normal: el estado no cambia y no hay banderas', () => {
    const r = run([]);
    expect(r.next).toEqual(STATE);
    expect(r.applied).toEqual([]);
    expect(r.swap_suggested).toBe(false);
    expect(r.progression_blocked).toBe(false);
    expect(r.recovery_recommended).toBe(false);
  });

  it('subir_carga: load = change.load y queda en applied', () => {
    const d = dec('subir_carga', { load: 32.5 });
    const r = run([d]);
    expect(r.next.load).toBe(32.5);
    expect(r.applied).toContainEqual(d);
  });

  it('bajar_carga: load = change.load', () => {
    expect(run([dec('bajar_carga', { load: 27.5 }, 'A4')]).next.load).toBe(27.5);
  });

  it('reducir_volumen: -1 serie (sets y base_sets)', () => {
    const r = run([dec('reducir_volumen', { sets: 3 }, 'A5')]);
    expect(r.next.sets).toBe(3);
    expect(r.next.base_sets).toBe(3);
  });

  it('reducir_volumen nunca baja de 2 series', () => {
    const st = { ...STATE, sets: 2, base_sets: 2 };
    const r = run([dec('reducir_volumen', { sets: 1 }, 'A5')], ACC, st);
    expect(r.next.sets).toBe(2);
    expect(r.next.base_sets).toBe(2);
  });

  it('ajustar_descanso: rest_sec = change.rest_sec', () => {
    expect(run([dec('ajustar_descanso', { rest_sec: 120 }, 'A4')]).next.rest_sec).toBe(120);
  });

  it('cambiar_ejercicio solo sugiere el cambio: no toca la prescripción', () => {
    const r = run([dec('cambiar_ejercicio', { exercise: 'alternativa' }, 'A6')]);
    expect(r.swap_suggested).toBe(true);
    expect(r.next).toEqual(STATE);
    expect(r.progression_blocked).toBe(false);
  });

  it('recuperacion: recovery_recommended', () => {
    const r = run([dec('recuperacion', { recovery: true }, 'A5')]);
    expect(r.recovery_recommended).toBe(true);
    expect(r.swap_suggested).toBe(false);
  });

  it('bloquear_progresion: progression_blocked y la carga no sube aunque haya subir_carga', () => {
    const r = run([dec('subir_carga', { load: 32.5 }), dec('bloquear_progresion', { load: 30 }, 'A1')]);
    expect(r.progression_blocked).toBe(true);
    expect(r.next.load).toBe(30);
  });

  it('el orden de las decisiones no cambia el resultado (bloqueo antes o después)', () => {
    const a = run([dec('bloquear_progresion', { load: 30 }, 'A1'), dec('subir_carga', { load: 32.5 })]);
    expect(a.next.load).toBe(30);
  });

  it('bajar_carga se aplica también con bloquear_progresion (solo se impide subir)', () => {
    const r = run([dec('bajar_carga', { load: 27.5 }, 'A4'), dec('bloquear_progresion', { load: 30 }, 'A1')]);
    expect(r.next.load).toBe(27.5);
    expect(r.progression_blocked).toBe(true);
  });

  it('pedir_info y mantener no cambian nada', () => {
    expect(run([dec('pedir_info', { ask: 'rir' }, 'A7'), dec('mantener', { load: 30 }, 'A3')]).next).toEqual(STATE);
  });
});

describe('semana de descarga', () => {
  it('sets = max(1, round(base_sets x factor)), RIR + offset y carga sin cambios', () => {
    const r = run([], DELOAD);
    expect(r.next.sets).toBe(2);
    expect(r.next.rir).toEqual([4, 5]);
    expect(r.next.load).toBe(30);
    expect(r.next.base_sets).toBe(4);
  });

  it.each([
    [3, 0.55, 2],
    [2, 0.5, 1],
    [1, 0.5, 1],
    [1, 0.6, 1],
  ])('base_sets %i con factor %d da %i series', (base, factor, expected) => {
    const r = run([], { ...DELOAD, volume_factor: factor }, { ...STATE, sets: base, base_sets: base });
    expect(r.next.sets).toBe(expected);
  });

  it('en descarga la carga no cambia aunque llegue subir_carga', () => {
    expect(run([dec('subir_carga', { load: 32.5 })], DELOAD).next.load).toBe(30);
  });

  it('bajar_carga se aplica siempre, también en descarga', () => {
    expect(run([dec('bajar_carga', { load: 27.5 }, 'A4')], DELOAD).next.load).toBe(27.5);
  });

  it('al salir de la descarga las series vuelven a base_sets', () => {
    const inDeload = { ...STATE, sets: 2, base_sets: 4 };
    expect(run([], ACC, inDeload).next.sets).toBe(4);
  });
});

describe('rir_offset negativo: pisos de rir_min', () => {
  const week = (offset: number): WeekPlan => ({ ...ACC, rir_offset: offset });

  it('resto de niveles (1, 2): piso 0', () => {
    const r = run([], week(-2), { ...STATE, rir: [1, 2] });
    expect(r.next.rir[0]).toBe(0);
    expect(r.next.rir[1]).toBeGreaterThanOrEqual(r.next.rir[0]);
  });

  it('principiante (nivel 0): piso 1', () => {
    const r = run([], week(-2), { ...STATE, rir: [3, 4] }, { cautious: false, level: 0 });
    expect(r.next.rir[0]).toBe(1);
    expect(r.next.rir[1]).toBeGreaterThanOrEqual(1);
  });

  it('principiante con RIR ya en el piso no baja de 1', () => {
    expect(run([], week(-1), { ...STATE, rir: [1, 2] }, { cautious: false, level: 0 }).next.rir[0]).toBe(1);
  });

  it('cautela: piso 2, también para principiantes', () => {
    expect(run([], week(-1), STATE, { cautious: true, level: 1 }).next.rir[0]).toBe(2);
    expect(run([], week(-2), { ...STATE, rir: [3, 4] }, { cautious: true, level: 0 }).next.rir[0]).toBe(2);
  });

  it('un offset negativo que no llega al piso se aplica completo', () => {
    expect(run([], week(-1), { ...STATE, rir: [3, 4] }, { cautious: false, level: 0 }).next.rir).toEqual([2, 3]);
  });

  it('rir_min nunca supera rir_max', () => {
    const r = run([], week(-1), STATE, { cautious: true, level: 1 });
    expect(r.next.rir[1]).toBeGreaterThanOrEqual(r.next.rir[0]);
  });
});

describe('regreso tras una pausa (E1)', () => {
  const up = dec('subir_carga', { load: 32.5 });
  it.each([14, 21, 60])('con %i días sin entrenar se ignora subir_carga y se explica', (days) => {
    const r = run([up], ACC, STATE, { ...CTX, days_since_last_session: days });
    expect(r.next.load).toBe(30);
    const e1 = r.applied.find((d) => d.rule === 'E1');
    expect(e1, 'decisión E1 ausente en applied').toBeTruthy();
    expect(e1!.justification).toMatch(/regres|vuelta|retorno|pausa/i);
    expect(e1!.engine_version).toBe(ENGINE_VERSION);
    expect(r.applied).not.toContainEqual(up);
  });

  it('con 13 días o sin dato, subir_carga se aplica con normalidad', () => {
    expect(run([up], ACC, STATE, { ...CTX, days_since_last_session: 13 }).next.load).toBe(32.5);
    expect(run([up]).next.load).toBe(32.5);
    expect(run([up]).applied.some((d) => d.rule === 'E1')).toBe(false);
  });

  it('tras una pausa bajar_carga sí se aplica', () => {
    const r = run([dec('bajar_carga', { load: 27.5 }, 'A4')], ACC, STATE, { ...CTX, days_since_last_session: 20 });
    expect(r.next.load).toBe(27.5);
  });
});

type Item = ExerciseState & { group: string | null; role: ExerciseRole };
const item = (id: string, group: string | null, role: ExerciseRole, base_sets: number): Item => ({
  ...STATE,
  exercise_id: id,
  sets: base_sets,
  base_sets,
  group,
  role,
});
const WEEK = (delta: number): WeekPlan => ({ ...ACC, volume_delta_sets: delta });
const baseSetsOf = (xs: Item[]) => xs.map((x) => x.base_sets);

describe('applyWeeklyVolume', () => {
  const routine = (): Item[] => [
    item('a1', 'pecho', 'compuesto_principal', 3),
    item('a2', 'pecho', 'compuesto_secundario', 3),
    item('a3', 'pecho', 'aislamiento', 3),
    item('b1', 'espalda', 'compuesto_secundario', 3),
    item('b2', 'espalda', 'compuesto_secundario', 3),
    item('c1', null, 'compuesto_principal', 3),
  ];

  it('delta +1: suma al PRIMER ejercicio compuesto de cada grupo; group null no cambia', () => {
    expect(baseSetsOf(applyWeeklyVolume(routine(), WEEK(1), 8))).toEqual([4, 3, 3, 4, 3, 3]);
  });

  it('delta +2 suma esa cantidad', () => {
    expect(baseSetsOf(applyWeeklyVolume(routine(), WEEK(2), 8))).toEqual([5, 3, 3, 5, 3, 3]);
  });

  it('no supera maxSetsPerExercise', () => {
    const r = routine();
    r[0].base_sets = 8;
    r[3].base_sets = 7;
    expect(baseSetsOf(applyWeeklyVolume(r, WEEK(2), 8))).toEqual([8, 3, 3, 8, 3, 3]);
  });

  it('delta -1: resta al ÚLTIMO ejercicio del grupo, con mínimo 2; group null no cambia', () => {
    expect(baseSetsOf(applyWeeklyVolume(routine(), WEEK(-1), 8))).toEqual([3, 2, 3, 3, 2, 3]);
    const r = routine();
    r[4].base_sets = 2;
    expect(applyWeeklyVolume(r, WEEK(-1), 8)[4].base_sets).toBe(2);
  });

  it('delta 0 no cambia nada', () => {
    expect(applyWeeklyVolume(routine(), WEEK(0), 8)).toEqual(routine());
  });

  it('los aislamientos nunca reciben el incremento semanal', () => {
    const r = [item('x1', 'brazos', 'aislamiento', 3), item('x2', 'brazos', 'aislamiento', 3)];
    expect(baseSetsOf(applyWeeklyVolume(r, WEEK(1), 8))).toEqual([3, 3]);
  });

  it('conserva orden, longitud, ids y el resto de campos; es pura', () => {
    const r = Object.freeze(routine().map((x) => Object.freeze(x))) as unknown as Item[];
    const a = applyWeeklyVolume(r, WEEK(1), 8);
    expect(a.map((x) => x.exercise_id)).toEqual(r.map((x) => x.exercise_id));
    expect(a[0].load).toBe(30);
    expect(a[0].role).toBe('compuesto_principal');
    expect(applyWeeklyVolume(r, WEEK(1), 8)).toEqual(a);
    expect(r[0].base_sets).toBe(3);
  });
});

describe('pureza', () => {
  it('no muta las entradas y es determinista', () => {
    const st = Object.freeze({
      ...STATE,
      reps: Object.freeze([8, 12]),
      rir: Object.freeze([2, 3]),
    }) as unknown as ExerciseState;
    const ds = Object.freeze([Object.freeze(dec('subir_carga', { load: 32.5 }))]) as unknown as Decision[];
    const snapshot = JSON.stringify([st, ds, DELOAD]);
    const a = applyDecisions(st, ds, DELOAD, CTX);
    const b = applyDecisions(st, ds, DELOAD, CTX);
    expect(a).toEqual(b);
    expect(JSON.stringify([st, ds, DELOAD])).toBe(snapshot);
    expect(a.next).not.toBe(st);
  });
});
