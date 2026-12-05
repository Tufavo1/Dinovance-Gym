/**
 * Pruebas dirigidas por mutación (Stryker) del puente entre registros y motor adaptativo:
 * conversión de sesiones, límites de escala del equipo, acción resultante, banderas y textos.
 */
import type { Decision } from '../adaptation/analyze';
import { DEFAULT_LOAD_SETTINGS, type LoadSettings } from '../progression/load-units';
import type { ExerciseSession, ProgressionTarget, RecordedSet } from '../progression/progression';
import { adviceFromEngine, areasOfExercise, engineLevel, sessionsToLogs, type AdviceInput } from './advice';

const TARGET: ProgressionTarget = { sets: 3, repsMin: 8, repsMax: 12, rirMin: 2, rirMax: 3 };
const sess = (
  id: string,
  day: number,
  load: number,
  reps: number[],
  rir: number | null = 2,
  unit: ExerciseSession['unit'] = 'kg',
  extra: Partial<RecordedSet> = {},
): ExerciseSession => ({
  workoutId: id,
  date: `2026-03-${String(day).padStart(2, '0')}T10:00:00Z`,
  unit,
  sets: reps.map((r, i) => ({ reps: r, load, rir, order: i + 1, ...extra })),
});
const inp = (sessions: ExerciseSession[], o: Partial<AdviceInput> = {}): AdviceInput => ({
  exerciseId: 'press',
  sessions,
  target: TARGET,
  settings: DEFAULT_LOAD_SETTINGS,
  isolation: false,
  level: 0,
  cautious: false,
  ...o,
});
const dec = (
  kind: Decision['kind'],
  rule: string,
  change: Record<string, unknown> = {},
  justification = 'j',
): Decision => ({
  kind,
  rule,
  scope: 'proxima',
  engine_version: '2.0.0',
  data_used: {},
  previous: {},
  change,
  justification,
});

describe('engineLevel y areasOfExercise', () => {
  it('niveles: <=0 -> 0, 1 -> 1, >=2 -> 2', () => {
    expect([engineLevel(0), engineLevel(1), engineLevel(2), engineLevel(3), engineLevel(-1)]).toEqual([0, 1, 2, 2, 0]);
  });
  it('áreas: únicas, ordenadas, solo de los músculos principales; sin ejercicio, vacío', () => {
    const am = [
      { area: 'hombro', muscle: 'chest', risk: 'medio' as const },
      { area: 'pecho', muscle: 'chest', risk: 'alto' as const },
      { area: 'hombro', muscle: 'triceps', risk: 'medio' as const },
      { area: 'codo', muscle: 'triceps', risk: 'alto' as const },
      { area: 'cuello', muscle: 'neck', risk: 'alto' as const },
    ];
    expect(areasOfExercise({ primary_muscles: ['chest', 'triceps'] }, am)).toEqual(['codo', 'hombro', 'pecho']);
    expect(areasOfExercise({ primary_muscles: ['biceps'] }, am)).toEqual([]);
    expect(areasOfExercise(undefined, am)).toEqual([]);
  });
});

describe('sessionsToLogs', () => {
  const base = { exerciseId: 'press', target: TARGET };
  it('descarta series sin repeticiones y sesiones vacías; conserva id, fecha, objetivo y descanso', () => {
    const s1: ExerciseSession = {
      workoutId: 'w1',
      date: '2026-03-01',
      unit: 'kg',
      sets: [
        { reps: null, load: 30, rir: 2 },
        { reps: 0, load: 30, rir: 2 },
        { reps: 10, load: 30, rir: 2 },
      ],
    };
    const s2: ExerciseSession = {
      workoutId: 'w2',
      date: '2026-03-02',
      unit: 'kg',
      sets: [{ reps: 0, load: 30, rir: 1 }],
    };
    const { history, sessionCtx } = sessionsToLogs([s1, s2], base);
    expect(history).toHaveLength(1);
    expect(sessionCtx).toHaveLength(1);
    expect(history[0]).toEqual({
      session_id: 'w1',
      date: '2026-03-01',
      exercise_id: 'press',
      target: { reps: [8, 12], rir: [2, 3], sets: 3, rest_sec: 90 },
      sets: [{ load: 30, reps: 10, rir: 2, kind: 'efectiva' }],
    });
    expect(sessionsToLogs([s1], { ...base, restSec: 120 }).history[0].target.rest_sec).toBe(120);
  });
  it('el tipo de serie se conserva; sin tipo es efectiva', () => {
    const s = sess('w', 1, 30, [10, 10], 2, 'kg', {});
    s.sets[1].kind = 'top';
    expect(sessionsToLogs([s], base).history[0].sets.map((x) => x.kind)).toEqual(['efectiva', 'top']);
  });
  it('el motivo sale de la primera serie de trabajo bajo el mínimo (no de aproximaciones, drops ni series completas)', () => {
    const mk = (sets: RecordedSet[]): ExerciseSession => ({ workoutId: 'w', date: 'd', unit: 'kg', sets });
    const reason = (sets: RecordedSet[]) => sessionsToLogs([mk(sets)], base).history[0].incomplete_reason;
    expect(
      reason([
        { reps: 10, load: 30, rir: 2 },
        { reps: 6, load: 30, rir: 1, shortfall: 'fatiga' },
      ]),
    ).toBe('fatiga');
    expect(
      reason([
        { reps: 6, load: 30, rir: 1, shortfall: 'tecnica' },
        { reps: 5, load: 30, rir: 1, shortfall: 'fatiga' },
      ]),
    ).toBe('tecnica');
    expect(
      reason([
        { reps: 3, load: 10, rir: null, kind: 'aproximacion', shortfall: 'fatiga' },
        { reps: 10, load: 30, rir: 2 },
      ]),
    ).toBeUndefined();
    expect(
      reason([
        { reps: 6, load: 30, rir: 0, kind: 'drop', shortfall: 'fatiga' },
        { reps: 10, load: 30, rir: 2 },
      ]),
    ).toBeUndefined();
    expect(reason([{ reps: 8, load: 30, rir: 2, shortfall: 'fatiga' }])).toBeUndefined(); // 8 no está por debajo de 8
    expect(reason([{ reps: 7, load: 30, rir: 2, shortfall: 'fatiga' }])).toBe('fatiga');
    expect(reason([{ reps: 7, load: 30, rir: 2, shortfall: 'inventado' }])).toBeUndefined();
    expect(reason([{ reps: 7, load: 30, rir: 2 }])).toBeUndefined();
    expect('incomplete_reason' in sessionsToLogs([mk([{ reps: 10, load: 30, rir: 2 }])], base).history[0]).toBe(false);
  });
  it('el contexto de cada sesión viene de contextOf por id; sin él, vacío', () => {
    const s = sess('w9', 1, 30, [10]);
    const ctx = { readiness: 2 };
    expect(sessionsToLogs([s], { ...base, contextOf: (id) => (id === 'w9' ? ctx : undefined) }).sessionCtx).toEqual([
      ctx,
    ]);
    expect(sessionsToLogs([s], { ...base, contextOf: () => undefined }).sessionCtx).toEqual([{}]);
    expect(sessionsToLogs([s], base).sessionCtx).toEqual([{}]);
  });
});

describe('adviceFromEngine', () => {
  it('sin datos y con carga inicial: la propone con su unidad; sin carga inicial, no inventa', () => {
    const a = adviceFromEngine(inp([], { settings: { ...DEFAULT_LOAD_SETTINGS, startLoad: 20 } }));
    expect(a).toMatchObject({ action: 'sin_datos', unit: 'kg', currentLoad: null, suggestedLoad: 20, flags: [] });
    expect(a.reason).toContain('carga inicial que configuraste (20 kg)');
    expect(a.nextGoal).toContain('8-12 repeticiones dejando 2 o 3 repeticiones en reserva');
    expect(a.evidence).toEqual({ rule: 'sin_registros', target: TARGET, sessions: [] });
    const b = adviceFromEngine(inp([]));
    expect(b.suggestedLoad).toBeNull();
    expect(b.reason).toContain('no hay base para recomendar una carga');
  });
  it('solo usa sesiones con carga, en la unidad de la última; el resto marca unidades_distintas', () => {
    const lb = sess('b', 8, 70, [10, 10, 10], 2, 'lb');
    const a = adviceFromEngine(inp([sess('a', 1, 30, [10, 10, 10]), lb]));
    expect(a.unit).toBe('lb');
    expect(a.currentLoad).toBe(70);
    expect(a.flags).toContain('unidades_distintas');
    expect(a.evidence.sessions).toHaveLength(1);
    const noLoad: ExerciseSession = {
      workoutId: 'n',
      date: '2026-03-09',
      unit: 'kg',
      sets: [{ reps: 10, load: null, rir: 2 }],
    };
    const b = adviceFromEngine(inp([sess('a', 1, 30, [10, 10, 10]), noLoad]));
    expect(b.unit).toBe('kg');
    expect(b.currentLoad).toBe(30);
    expect(b.flags).not.toContain('unidades_distintas');
    expect(adviceFromEngine(inp([noLoad])).action).toBe('sin_datos');
  });
  it('series_incompletas: menos series registradas que las del objetivo', () => {
    expect(adviceFromEngine(inp([sess('a', 1, 30, [10, 10])])).flags).toContain('series_incompletas');
    expect(adviceFromEngine(inp([sess('a', 1, 30, [10, 10, 10])])).flags).not.toContain('series_incompletas');
  });
  it('estancamiento: 3 sesiones con la misma carga sin sumar reps y sin llegar al tope', () => {
    const three = [sess('a', 1, 30, [9, 9, 9]), sess('b', 8, 30, [9, 9, 9]), sess('c', 15, 30, [9, 9, 9])];
    expect(adviceFromEngine(inp(three)).flags).toContain('estancamiento');
    expect(adviceFromEngine(inp(three.slice(1))).flags).not.toContain('estancamiento');
  });
  it('sube un salto y lo explica; el objetivo siguiente cita la carga nueva', () => {
    const a = adviceFromEngine(inp([sess('a', 1, 30, [12, 12, 12])]));
    expect(a.action).toBe('subir');
    expect(a.suggestedLoad).toBe(32.5);
    expect(a.reason).toContain('Carga propuesta: 32,5 kg.');
    expect(a.nextGoal).toBe('Con 32,5 kg parte desde 8 repeticiones y vuelve a subir hasta 12.');
    expect(a.evidence.rule).toBe('A2');
  });
  it('baja carga cuando el motor la baja', () => {
    const a = adviceFromEngine(inp([sess('a', 1, 40, [7, 7, 7]), sess('b', 8, 40, [7, 7, 7])]));
    expect(a.action).toBe('bajar');
    expect(a.suggestedLoad as number).toBeLessThan(40);
    expect(a.reason).toContain('Carga propuesta:');
    expect(a.nextGoal).toBe(
      `Con ${(a.suggestedLoad as number).toString().replace('.', ',')} kg busca 3 × 8-12 con buena técnica.`,
    );
  });
  it('mantiene: objetivo con la carga actual y su RIR; sin decisión de cambio la acción es progresar_reps (A0)', () => {
    const a = adviceFromEngine(inp([sess('a', 1, 30, [9, 9, 9])]));
    expect(a.action).toBe('progresar_reps');
    expect(a.evidence.rule).toBe('A0');
    expect(a.nextGoal).toBe(
      'Mantén 30 kg: 3 × 8-12 cuando te queden 2 o 3 repeticiones en reserva; suma repeticiones antes de subir.',
    );
    expect(a.suggestedLoad).toBe(30);
    // con una decisión A3 (mantener por RIR bajo) la acción es mantener
    const b = adviceFromEngine(inp([sess('a', 1, 30, [12, 12, 12], 0)]));
    expect(b.action).toBe('mantener');
    expect(b.evidence.rule).toBe('A3');
  });
  it('escala del equipo: no propone cargas fuera de [scaleMin, scaleMax]', () => {
    const s = (o: Partial<LoadSettings>): LoadSettings => ({ ...DEFAULT_LOAD_SETTINGS, ...o });
    const up = [sess('a', 1, 30, [12, 12, 12])];
    expect(adviceFromEngine(inp(up, { settings: s({ scaleMax: 32 }) })).suggestedLoad).toBe(30);
    expect(adviceFromEngine(inp(up, { settings: s({ scaleMax: 32.5 }) })).suggestedLoad).toBe(32.5);
    const lowSession = [sess('a', 1, 40, [7, 7, 7]), sess('b', 8, 40, [7, 7, 7])];
    expect(adviceFromEngine(inp(lowSession, { settings: s({ scaleMin: 40 }) })).suggestedLoad).toBe(40);
    expect(adviceFromEngine(inp(lowSession, { settings: s({ scaleMin: 0 }) })).suggestedLoad as number).toBeLessThan(
      40,
    );
  });
  it('el salto configurado manda; en aislamiento el salto por defecto es 1 kg', () => {
    expect(adviceFromEngine(inp([sess('a', 1, 30, [12, 12, 12])], { isolation: true })).suggestedLoad).toBe(31);
    expect(
      adviceFromEngine(
        inp([sess('a', 1, 30, [12, 12, 12])], { settings: { ...DEFAULT_LOAD_SETTINGS, minIncrement: 5 } }),
      ).suggestedLoad,
    ).toBe(35);
  });
  it('la evidencia guarda las últimas 3 sesiones', () => {
    const many = [1, 2, 3, 4, 5].map((d) => sess(`s${d}`, d, 30, [9, 9, 9]));
    expect(adviceFromEngine(inp(many)).evidence.sessions).toHaveLength(3);
    expect(adviceFromEngine(inp(many)).evidence.sessions.map((x) => x.date.slice(8, 10))).toEqual(['03', '04', '05']);
  });
  it('con plan del motor usa su carga, sus decisiones y su explicación', () => {
    const sessions = [sess('a', 1, 30, [9, 9, 9])];
    const planned = {
      load: 35,
      decisions: [dec('subir_carga', 'A2', { load: 35 })],
      explanation: ['Explicación del plan.'],
    };
    const a = adviceFromEngine(inp(sessions), planned);
    expect(a.action).toBe('subir');
    expect(a.suggestedLoad).toBe(35);
    expect(a.reason).toBe('Explicación del plan. Carga propuesta: 35 kg.');
    expect(a.evidence.rule).toBe('A2');
    // sin explicación usa las justificaciones sin repetirlas
    const b = adviceFromEngine(inp(sessions), {
      load: 30,
      decisions: [
        dec('mantener', 'A3', {}, 'igual'),
        dec('mantener', 'A3', {}, 'igual'),
        dec('mantener', 'A3', {}, 'otra'),
      ],
      explanation: [],
    });
    expect(b.reason).toBe('igual otra');
    expect(b.action).toBe('mantener');
    // sin decisiones: texto de respaldo
    const c = adviceFromEngine(inp(sessions), { load: null, decisions: [], explanation: [] });
    expect(c.reason).toBe('Se mantiene 30 kg.');
    expect(c.suggestedLoad).toBe(30);
    expect(c.action).toBe('mantener');
    expect(c.evidence.rule).toBe('A0');
  });
  it('una bajada del plan se etiqueta "bajar"', () => {
    const a = adviceFromEngine(inp([sess('a', 1, 30, [9, 9, 9])]), {
      load: 27.5,
      decisions: [dec('bajar_carga', 'A4', { load: 27.5 })],
      explanation: [],
    });
    expect(a.action).toBe('bajar');
  });
  it('unidad sin salto definido: no cambia la carga aunque el plan lo pida', () => {
    const settings = { ...DEFAULT_LOAD_SETTINGS, unit: 'otro' as const, minIncrement: null };
    const a = adviceFromEngine(inp([sess('a', 1, 4, [9, 9, 9], 2, 'otro')], { settings }), {
      load: 5,
      decisions: [dec('subir_carga', 'A2', { load: 5 })],
      explanation: [],
    });
    expect(a.suggestedLoad).toBe(4);
  });
  it('el motor recibe cautela, nivel, zonas y dirección asistida del equipo', () => {
    // cautela: RIR 1 en una serie veta la subida (A8)
    const h = [sess('a', 1, 30, [12, 12, 12], 3), sess('b', 8, 30, [12, 12, 12], 3)];
    h[1].sets[0].rir = 1;
    expect(adviceFromEngine(inp(h, { level: 1, cautious: true })).evidence.rule).toBe('A8');
    expect(adviceFromEngine(inp(h, { level: 1, cautious: false })).evidence.rule).toBe('A2');
    // zonas: dolor en la zona del ejercicio bloquea (A1)
    const ctx = { pain: [{ area: 'hombro', score: 3 }] };
    const hh = [sess('a', 1, 30, [12, 12, 12])];
    const pain = adviceFromEngine(inp(hh, { exerciseAreas: ['hombro'], contextOf: () => ctx }));
    expect(pain.evidence.rule).toBe('A1');
    expect(pain.action).not.toBe('subir');
    expect(adviceFromEngine(inp(hh, { exerciseAreas: ['rodilla'], contextOf: () => ctx })).evidence.rule).toBe('A2');
    expect(adviceFromEngine(inp(hh, { contextOf: () => ctx })).evidence.rule).toBe('A2');
  });
});
