/**
 * Pruebas dirigidas por mutación (Stryker, segunda ronda) del plan de sesión: filas de la base ->
 * historial, carga de trabajo, qué decisiones fijan la carga, pausa de 14 días y set_plan resultante.
 */
import type { ExerciseSessionLog } from '../adaptation/analyze';
import type { WeekPlan } from '../planning/mesocycle';
import type { SetSpec } from '../prescription/set-plan';
import {
  lastWorkingLoad,
  planSessionExercise,
  toExerciseHistory,
  toIncompleteReason,
  type DbRatingRow,
  type DbSetRow,
  type DbWorkoutRow,
  type PlanCtx,
  type RoutineItemRow,
} from './session-plan';

const ITEM: RoutineItemRow = {
  exercise_id: 'e1',
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  rir_min: 2,
  rir_max: 3,
  prescription: null,
};
const wo = (id: string, started_at: string, o: Partial<DbWorkoutRow> = {}): DbWorkoutRow => ({
  id,
  started_at,
  readiness: null,
  fatigue: null,
  session_rpe: null,
  discomfort_areas: [],
  discomfort_score: null,
  ...o,
});
const st = (workout_id: string, set_number: number, reps: number, o: Partial<DbSetRow> = {}): DbSetRow => ({
  workout_id,
  exercise_id: 'e1',
  set_number,
  reps,
  rir: 2,
  load_value: 30,
  set_kind: null,
  shortfall_reason: null,
  ...o,
});

describe('toIncompleteReason', () => {
  it.each(['fuerza', 'fatiga', 'tecnica', 'dolor', 'descanso', 'tiempo'])('acepta %s', (r) => {
    expect(toIncompleteReason(r)).toBe(r);
  });
  it.each([null, undefined, '', 'otro', 'Fatiga'])('%j -> sin motivo', (r) => {
    expect(toIncompleteReason(r)).toBeUndefined();
  });
});

describe('toExerciseHistory', () => {
  it('ordena por fecha y, a igual fecha, por id; omite entrenos sin series de este ejercicio', () => {
    const ws = [
      wo('c', '2026-03-02'),
      wo('b', '2026-03-02'),
      wo('z', '2026-03-03'),
      wo('a', '2026-03-01'),
      wo('vacio', '2026-03-04'),
    ];
    const sets = ['a', 'b', 'c', 'z'].map((w) => st(w, 1, 10));
    sets.push(st('vacio', 1, 10, { exercise_id: 'otro' }));
    const { history, sessions } = toExerciseHistory(ITEM, ws, sets, [], []);
    expect(history.map((h) => h.session_id)).toEqual(['a', 'b', 'c', 'z']);
    expect(sessions).toHaveLength(4);
    // mismo orden con la entrada invertida
    expect(toExerciseHistory(ITEM, [...ws].reverse(), sets, [], []).history.map((h) => h.session_id)).toEqual([
      'a',
      'b',
      'c',
      'z',
    ]);
  });
  it('la fecha manda sobre el id, y el id solo desempata fechas iguales', () => {
    const ws = [wo('a', '2026-03-02'), wo('z', '2026-03-01'), wo('m', '2026-03-02'), wo('b', '2026-03-02')];
    const sets = ws.map((w) => st(w.id, 1, 10));
    const ids = (list: DbWorkoutRow[]) => toExerciseHistory(ITEM, list, sets, [], []).history.map((h) => h.session_id);
    expect(ids(ws)).toEqual(['z', 'a', 'b', 'm']);
    expect(ids([...ws].reverse())).toEqual(['z', 'a', 'b', 'm']);
    expect(ids([ws[2]!, ws[3]!, ws[0]!, ws[1]!])).toEqual(['z', 'a', 'b', 'm']);
  });
  it('series ordenadas por número, solo las de ese entreno y ese ejercicio; el tipo por defecto es efectiva', () => {
    const sets = [
      st('w', 3, 12, { set_kind: 'backoff' }),
      st('w', 1, 10),
      st('w', 2, 11, { set_kind: 'top', load_value: null, rir: null }),
      st('w2', 1, 99),
      st('w', 1, 98, { exercise_id: 'x' }),
    ];
    const { history } = toExerciseHistory(ITEM, [wo('w', '2026-03-01'), wo('w2', '2026-03-02')], sets, [], []);
    expect(history[0].sets).toEqual([
      { load: 30, reps: 10, rir: 2, kind: 'efectiva' },
      { load: null, reps: 11, rir: null, kind: 'top' },
      { load: 30, reps: 12, rir: 2, kind: 'backoff' },
    ]);
    expect(history[0]).toMatchObject({ session_id: 'w', date: '2026-03-01', exercise_id: 'e1' });
  });
  it('el objetivo sale de la fila o, si hay prescripción, de su RIR y de las series efectivas', () => {
    const w = [wo('w', '2026-03-01')];
    const s = [st('w', 1, 10)];
    expect(toExerciseHistory(ITEM, w, s, [], []).history[0].target).toEqual({
      reps: [8, 12],
      rir: [2, 3],
      sets: 3,
      rest_sec: 90,
    });
    const plan: SetSpec[] = [
      { kind: 'aproximacion', reps: [5, 5], rir: null, rest_sec: 60, counts_as_volume: false },
      { kind: 'top', reps: [3, 5], rir: 2, rest_sec: 240, counts_as_volume: true },
      { kind: 'backoff', reps: [4, 6], rir: 3, rest_sec: 180, counts_as_volume: true },
      { kind: 'drop', reps: [6, 12], rir: 1, rest_sec: 0, counts_as_volume: false },
    ];
    const item = {
      ...ITEM,
      prescription: {
        role: 'compuesto_principal',
        set_plan: plan,
        rir_target: [4, 5] as [number, number],
        rule_ids: [],
        engine_version: '2.0.0',
      },
    };
    expect(toExerciseHistory(item, w, s, [], []).history[0].target).toEqual({
      reps: [8, 12],
      rir: [4, 5],
      sets: 2,
      rest_sec: 90,
    });
  });
  it('motivo de serie corta: primera efectiva bajo el mínimo (el mínimo exacto no cuenta); ignora aproximaciones, drops y motivos desconocidos', () => {
    const run = (sets: DbSetRow[]) => toExerciseHistory(ITEM, [wo('w', '2026-03-01')], sets, [], []).history[0];
    expect(run([st('w', 1, 7, { shortfall_reason: 'fatiga' })]).incomplete_reason).toBe('fatiga');
    expect('incomplete_reason' in run([st('w', 1, 8, { shortfall_reason: 'fatiga' })])).toBe(false);
    expect('incomplete_reason' in run([st('w', 1, 5, { set_kind: 'aproximacion', shortfall_reason: 'fatiga' })])).toBe(
      false,
    );
    expect('incomplete_reason' in run([st('w', 1, 5, { set_kind: 'drop', shortfall_reason: 'fatiga' })])).toBe(false);
    expect('incomplete_reason' in run([st('w', 1, 5, { shortfall_reason: 'inventado' })])).toBe(false);
    expect('incomplete_reason' in run([st('w', 1, 5)])).toBe(false);
    expect(
      run([st('w', 1, 7, { shortfall_reason: 'tecnica' }), st('w', 2, 6, { shortfall_reason: 'fuerza' })])
        .incomplete_reason,
    ).toBe('tecnica');
    expect(run([st('w', 1, 5, { set_kind: 'top', shortfall_reason: 'dolor' })]).incomplete_reason).toBe('dolor');
  });
  it('la calificación solo viene si existe para ese entreno y ese ejercicio (incluido 0 no, pero 1 sí)', () => {
    const w = [wo('w', '2026-03-01')];
    const s = [st('w', 1, 10)];
    const r = (workout_id: string, exercise_id: string, rating: number): DbRatingRow => ({
      workout_id,
      exercise_id,
      rating,
    });
    expect(toExerciseHistory(ITEM, w, s, [r('w', 'e1', 7)], []).history[0].rating).toBe(7);
    expect('rating' in toExerciseHistory(ITEM, w, s, [r('w', 'otro', 7), r('otro', 'e1', 7)], []).history[0]).toBe(
      false,
    );
    expect('rating' in toExerciseHistory(ITEM, w, s, [], []).history[0]).toBe(false);
  });
  it('contexto: molestias solo de zonas del ejercicio (sin distinguir mayúsculas ni espacios), puntaje, preparación y fatiga', () => {
    const w = wo('w', '2026-03-01', {
      discomfort_areas: ['Hombro ', 'rodilla'],
      discomfort_score: 6,
      readiness: 3,
      fatigue: 0,
    });
    const { sessions } = toExerciseHistory(ITEM, [w], [st('w', 1, 10)], [], ['  hombro']);
    expect(sessions[0]).toEqual({ pain: [{ area: 'Hombro ', score: 6 }], readiness: 3, fatigue: 0 });
    const empty = toExerciseHistory(ITEM, [wo('w', '2026-03-01')], [st('w', 1, 10)], [], ['hombro']).sessions[0];
    expect(empty).toEqual({ pain: [] });
    const noScore = toExerciseHistory(
      ITEM,
      [wo('w', '2026-03-01', { discomfort_areas: ['hombro'] })],
      [st('w', 1, 10)],
      [],
      ['hombro'],
    ).sessions[0];
    expect(noScore).toEqual({ pain: [{ area: 'hombro' }] });
    const up = toExerciseHistory(
      ITEM,
      [wo('w', '2026-03-01', { discomfort_areas: ['HOMBRO'] })],
      [st('w', 1, 10)],
      [],
      ['hombro'],
    ).sessions[0];
    expect(up.pain).toHaveLength(1);
  });
});

describe('lastWorkingLoad', () => {
  const h = (...sets: { load: number | null; kind: SetSpec['kind'] }[]) => ({ sets });
  it('el top manda; si no hay top, la primera efectiva; nunca aproximación, back-off ni drop', () => {
    expect(
      lastWorkingLoad([
        h({ load: 20, kind: 'aproximacion' }, { load: 60, kind: 'efectiva' }, { load: 70, kind: 'top' }),
      ]),
    ).toBe(70);
    expect(
      lastWorkingLoad([
        h({ load: 20, kind: 'aproximacion' }, { load: 60, kind: 'efectiva' }, { load: 50, kind: 'efectiva' }),
      ]),
    ).toBe(60);
    expect(
      lastWorkingLoad([
        h({ load: 20, kind: 'aproximacion' }, { load: 54, kind: 'backoff' }, { load: 10, kind: 'drop' }),
      ]),
    ).toBeNull();
  });
  it('ignora series sin carga y retrocede a la sesión anterior si la última no tiene carga', () => {
    expect(lastWorkingLoad([h({ load: 40, kind: 'efectiva' }), h({ load: null, kind: 'efectiva' })])).toBe(40);
    expect(
      lastWorkingLoad([
        h({ load: 55, kind: 'efectiva' }),
        h({ load: null, kind: 'top' }, { load: 44, kind: 'efectiva' }),
      ]),
    ).toBe(44);
    expect(lastWorkingLoad([h({ load: 40, kind: 'efectiva' }), h({ load: 42, kind: 'efectiva' })])).toBe(42);
    expect(lastWorkingLoad([])).toBeNull();
    expect(lastWorkingLoad([h({ load: null, kind: 'efectiva' })])).toBeNull();
  });
});

describe('planSessionExercise', () => {
  const WEEK: WeekPlan = {
    week: 3,
    phase: 'acumulacion',
    rule: 'M2',
    volume_delta_sets: 0,
    rir_offset: 0,
    volume_factor: 1,
    justification: 'x',
    evidence: [],
  };
  const CTX: PlanCtx = { level: 1, cautious: false, increment: 2.5, exercise_areas: ['hombro'] };
  let n = 0;
  const lg = (reps: number[], rir = 2, o: Partial<ExerciseSessionLog> = {}): ExerciseSessionLog => {
    n++;
    return {
      session_id: `p${n}`,
      date: `2026-03-${String(n).padStart(2, '0')}`,
      exercise_id: 'e1',
      target: { reps: [8, 12], rir: [2, 3], sets: 3, rest_sec: 90 },
      sets: reps.map((r) => ({ load: 30, reps: r, rir, kind: 'efectiva' as const })),
      ...o,
    };
  };
  const plan = (
    history: ExerciseSessionLog[],
    o: {
      ctx?: Partial<PlanCtx>;
      week?: Partial<WeekPlan>;
      sessions?: { pain?: { area: string; score?: number }[] }[];
      item?: Partial<RoutineItemRow>;
      last?: string | null;
      today?: string;
    } = {},
  ) =>
    planSessionExercise({
      item: { ...ITEM, ...o.item },
      history,
      sessions: o.sessions ?? history.map(() => ({})),
      week: { ...WEEK, ...o.week },
      ctx: { ...CTX, ...o.ctx },
      today: o.today ?? '2026-03-15',
      last_session_date: o.last === undefined ? (history.length ? '2026-03-14' : null) : o.last,
    });

  describe('qué decisión explica la carga (load_explanation)', () => {
    it('subir carga', () => {
      const p = plan([lg([12, 12, 12])], { ctx: { level: 0 } });
      expect(p.load).toBe(32.5);
      expect(p.load_explanation).toContain('sube de 30 a 32,5');
    });
    it('bajar carga', () => {
      const p = plan([lg([7, 7, 7]), lg([7, 7, 7])]);
      expect(p.load).toBe(27.5);
      expect(p.load_explanation).toContain('baja de 30 a 27,5');
    });
    it('bloqueo por dolor', () => {
      const p = plan([lg([9, 9, 9])], { sessions: [{ pain: [{ area: 'hombro', score: 3 }] }] });
      expect(p.progression_blocked).toBe(true);
      expect(p.load_explanation).toContain('Dolor de hombro');
    });
    it('A3: tope de reps con RIR bajo', () => {
      expect(plan([lg([12, 12, 12], 0)]).load_explanation).toContain('Llegó al tope');
    });
    it('A8: la cautela veta la subida', () => {
      const h = [lg([12, 12, 12], 3), lg([12, 12, 12], 3)];
      h[1]!.sets[0]!.rir = 1;
      expect(plan(h, { ctx: { cautious: true } }).load_explanation).toContain('Con cautela no se sube');
    });
    it('regreso tras 14 días (E1)', () => {
      expect(plan([lg([9, 9, 9])], { last: '2026-03-01', today: '2026-03-15' }).load_explanation).toContain(
        'Regreso tras una pausa',
      );
    });
    it('reducir volumen y "sin criterio" (A0) NO fijan la carga', () => {
      const fat = plan([lg([7, 7, 7]), lg([7, 7, 7], 2, { incomplete_reason: 'fatiga' })]);
      expect(fat.decisions.map((d) => d.kind)).toContain('reducir_volumen');
      expect(fat.sets).toBe(2);
      expect(fat.load_explanation).toBeNull();
      const a0 = plan([lg([9, 9, 9])]);
      expect(a0.decisions[0]!.rule).toBe('A0');
      expect(a0.load_explanation).toBeNull();
    });
    it('sin historial no hay explicación de carga y se explica la calibración', () => {
      const p = plan([]);
      expect(p.load_explanation).toBeNull();
      expect(p.explanation).toEqual([
        'Primera sesión de este ejercicio: calibración de la carga con margen: terminas cada serie con repeticiones de sobra.',
      ]);
      expect(p.load).toBeNull();
    });
    it('con historial la explicación son las justificaciones aplicadas, sin repetir', () => {
      const p = plan([lg([9, 9, 9])]);
      expect(p.explanation).toEqual([...new Set(p.decisions.map((d) => d.justification))]);
      expect(p.explanation).not.toContain(
        'Primera sesión de este ejercicio: calibración de la carga con margen: terminas cada serie con repeticiones de sobra.',
      );
    });
  });

  describe('pausa de 14 días', () => {
    const e1 = (o: { last?: string | null; today?: string }, history = [lg([9, 9, 9])]) =>
      plan(history, o).decisions.some((d) => d.rule === 'E1');
    it('14 días o más añaden E1; 13 no', () => {
      expect(e1({ last: '2026-03-01', today: '2026-03-15' })).toBe(true);
      expect(e1({ last: '2026-03-02', today: '2026-03-15' })).toBe(false);
    });
    it('la fecha con hora se lee por su día', () => {
      expect(e1({ last: '2026-03-01T23:59:00Z', today: '2026-03-15' })).toBe(true);
    });
    it('sin fecha de última sesión, con fecha inválida, o sin historial, no hay E1 y no falla', () => {
      expect(e1({ last: null })).toBe(false);
      expect(e1({ last: 'nada', today: '2026-03-15' })).toBe(false);
      expect(e1({ last: 'nada', today: 'nada' })).toBe(false);
      expect(e1({ last: '2026-03-01', today: 'nada' })).toBe(false);
      expect(plan([], { last: '2026-01-01', today: '2026-03-15' }).decisions).toEqual([]);
    });
  });

  describe('plan resultante', () => {
    it('pasa la dirección asistida al motor (menos asistencia al progresar)', () => {
      const p = plan([lg([12, 12, 12])], { ctx: { level: 0, load_direction: 'asistido' } });
      expect(p.load).toBe(27.5);
    });
    it('conserva reps y RIR de la fila; con prescripción usa su rir_target', () => {
      expect(plan([lg([9, 9, 9])]).reps).toEqual([8, 12]);
      expect(plan([lg([9, 9, 9])]).rir).toEqual([2, 3]);
      const prescription = {
        role: 'aislamiento',
        set_plan: [
          {
            kind: 'efectiva' as const,
            reps: [8, 12] as [number, number],
            rir: 1,
            rest_sec: 90,
            counts_as_volume: true,
          },
        ],
        rir_target: [1, 2] as [number, number],
        rule_ids: [],
        engine_version: '2.0.0',
      };
      const p = plan([lg([9, 9, 9])], { item: { prescription } });
      expect(p.rir).toEqual([1, 2]);
      expect(p.sets).toBe(1);
    });
    it('set_plan sin prescripción: n efectivas con el RIR y el descanso de la fila', () => {
      const p = plan([lg([9, 9, 9])]);
      expect(p.set_plan).toHaveLength(3);
      expect(p.set_plan[0]).toEqual({ kind: 'efectiva', reps: [8, 12], rir: 2, rest_sec: 90, counts_as_volume: true });
    });
    it('aproximaciones se mantienen, drops se quitan solo en descarga, el RIR sigue el desplazamiento y una serie sin RIR sigue sin RIR', () => {
      const prescription = {
        role: 'compuesto_principal',
        set_plan: [
          {
            kind: 'aproximacion' as const,
            reps: [5, 5] as [number, number],
            rir: null,
            rest_sec: 60,
            counts_as_volume: false,
          },
          {
            kind: 'efectiva' as const,
            reps: [8, 12] as [number, number],
            rir: null,
            rest_sec: 90,
            counts_as_volume: true,
          },
          {
            kind: 'efectiva' as const,
            reps: [8, 12] as [number, number],
            rir: 2,
            rest_sec: 90,
            counts_as_volume: true,
          },
          { kind: 'drop' as const, reps: [6, 12] as [number, number], rir: 1, rest_sec: 0, counts_as_volume: false },
        ],
        rir_target: [2, 3] as [number, number],
        rule_ids: [],
        engine_version: '2.0.0',
      };
      const item = { prescription, sets: 2 };
      const normal = plan([lg([9, 9, 9])], { item });
      expect(normal.set_plan.map((s) => s.kind)).toEqual(['aproximacion', 'efectiva', 'efectiva', 'drop']);
      expect(normal.set_plan[0]!.reps).toEqual([5, 5]);
      expect(normal.set_plan[1]!.rir).toBeNull();
      expect(normal.set_plan[2]!.rir).toBe(2);
      expect(normal.set_plan[3]!.reps).toEqual([6, 12]);
      const deload = plan([lg([9, 9, 9])], { item, week: { phase: 'descarga', rir_offset: 2, volume_factor: 0.55 } });
      expect(deload.set_plan.map((s) => s.kind)).toEqual(['aproximacion', 'efectiva']);
      expect(deload.sets).toBe(1);
      expect(deload.set_plan[1]!.rir).toBeNull();
      const harder = plan([lg([9, 9, 9])], { item, week: { rir_offset: 1 } });
      expect(harder.set_plan[2]!.rir).toBe(3);
    });
    it('en descarga el descanso y las series siguen al plan de la semana', () => {
      const p = plan([lg([9, 9, 9])], { week: { phase: 'descarga', volume_factor: 0.55, rir_offset: 2 } });
      expect(p.sets).toBe(2); // round(3 x 0,55)
      expect(p.set_plan).toHaveLength(2);
      expect(p.rir).toEqual([4, 5]);
    });
  });
});
