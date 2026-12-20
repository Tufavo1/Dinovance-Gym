/**
 * Decisión semanal: casos concretos y propiedades con datos sintéticos (nadie real).
 */
import { DEFAULT_LOAD_SETTINGS, type LoadSettings } from '../progression/load-units';
import type { ExerciseSession, ProgressionTarget, RecordedSet } from '../progression/progression';
import { REFERENCE_BY_ID } from '../evidence/references';
import {
  effortVerdict,
  exerciseTrend,
  weeklyRecommendation,
  type WeeklyExerciseInput,
  type WeeklyPlanInput,
  type WeeklyRecommendations,
} from './weekly-plan';
import { FORBIDDEN_SYMBOLS, MAX_WORDS, weeklySummary } from './weekly-summary';

// Lunes 2 de marzo de 2026, hora local.
const WEEK = new Date(2026, 2, 2, 0, 0, 0, 0);
const dateOf = (weeksAgo: number, day = 0) => new Date(2026, 2, 2 + day - 7 * weeksAgo, 12).toISOString();

const TARGET: ProgressionTarget = { sets: 3, repsMin: 8, repsMax: 12, rirMin: 1, rirMax: 2 };
const RANGE: [number, number] = [10, 16];

function session(
  weeksAgo: number,
  reps: number[],
  rir: (number | null) | (number | null)[],
  load: number | null = 80,
  day = 0,
): ExerciseSession {
  return {
    workoutId: `w${weeksAgo}-${day}`,
    date: dateOf(weeksAgo, day),
    unit: 'kg',
    sets: reps.map<RecordedSet>((r, i) => ({
      reps: r,
      load,
      rir: Array.isArray(rir) ? rir[i] : rir,
      kind: 'efectiva',
      order: i,
    })),
  };
}

function ex(over: Partial<WeeklyExerciseInput> = {}): WeeklyExerciseInput {
  return {
    exerciseId: 'ex-a',
    name: 'Press de banca',
    primaryMuscles: ['chest'],
    secondaryMuscles: [],
    isolation: false,
    target: TARGET,
    settings: { ...DEFAULT_LOAD_SETTINGS, minIncrement: 2.5 },
    sessions: [],
    baseAdvice: null,
    dayIndex: 0,
    ...over,
  };
}

function plan(exercises: WeeklyExerciseInput[], over: Partial<WeeklyPlanInput> = {}): WeeklyPlanInput {
  return {
    weekStart: WEEK,
    exercises,
    weeklyRange: () => RANGE,
    recovery: { highFatigue: false, discomfort: false, avgSessionRpe: 7, avgFatigue: 2 },
    today: WEEK,
    ...over,
  };
}

const one = (r: WeeklyRecommendations, id = 'ex-a') => r.exercises.find((e) => e.exerciseId === id)!;

describe('effortVerdict', () => {
  it('liviano cuando la mayoría de las series deja 2 o más repeticiones sobre el objetivo', () => {
    const v = effortVerdict(session(0, [10, 10, 10], 4).sets, TARGET);
    expect(v.level).toBe('liviano');
    expect(v.avgRir).toBe(4);
  });
  it('justo en el objetivo y pesado por debajo del mínimo', () => {
    expect(effortVerdict(session(0, [10, 10, 10], 2).sets, TARGET).level).toBe('justo');
    expect(effortVerdict(session(0, [10, 10, 10], 0).sets, TARGET).level).toBe('pesado');
  });
  it('sin esfuerzos anotados es sin_datos', () => {
    expect(effortVerdict(session(0, [10, 10], null).sets, TARGET).level).toBe('sin_datos');
  });
  it('ignora aproximaciones y series cortas por un motivo declarado', () => {
    const sets: RecordedSet[] = [
      { reps: 8, load: 40, rir: 5, kind: 'aproximacion' },
      { reps: 6, load: 80, rir: 5, kind: 'efectiva', shortfall: 'fatiga' },
      { reps: 10, load: 80, rir: 1, kind: 'efectiva' },
    ];
    expect(effortVerdict(sets, TARGET)).toMatchObject({ rated: 1, level: 'justo' });
  });
});

describe('weeklyRecommendation: te quedó liviano', () => {
  it('RIR real 4 con objetivo 1 a 2: lo dice y propone un salto mayor al normal', () => {
    const r = weeklyRecommendation(
      plan([
        ex({
          sessions: [session(0, [10, 10, 10], 4)],
          baseAdvice: { action: 'progresar_reps', currentLoad: 80, suggestedLoad: 80, unit: 'kg' },
        }),
      ]),
    );
    const e = one(r);
    expect(e.action).toBe('subir_peso');
    expect(e.effort).toBe('liviano');
    expect(e.reason.code).toBe('liviano_subir_peso');
    expect(e.reason.text).toBe('Te quedó liviano.');
    // Un salto normal es 2,5 kg: aquí son al menos dos saltos y no más de 10 % (8 kg).
    expect(e.amount!.kg!).toBeGreaterThanOrEqual(5);
    expect(e.amount!.kg!).toBeLessThanOrEqual(8);
    expect(e.amount!.kg! % 2.5).toBe(0);
    expect(e.amount!.load).toBe(80 + e.amount!.kg!);
    expect(e.phrase).toBe(`te quedó liviano, sube ${String(e.amount!.kg).replace('.', ',')} kg`);
    expect(e.evidence.every((id) => REFERENCE_BY_ID.has(id))).toBe(true);
  });

  it('usa el 1RM manual reciente si no hay estimación posible', () => {
    // Series con RIR anotado alto pero repeticiones totales fuera de la tabla: sin estimación, entra el 1RM manual.
    const r = weeklyRecommendation(
      plan([ex({ sessions: [session(0, [20, 20, 20], 4)], oneRm: { kg: 120, measured_on: '2026-02-20' } })]),
    );
    expect(one(r).action).toBe('subir_peso');
    expect(one(r).amount!.kg!).toBeGreaterThanOrEqual(5);
  });

  it('respeta el máximo de la escala: un solo salto si solo cabe uno', () => {
    const r = weeklyRecommendation(
      plan([
        ex({
          settings: { ...DEFAULT_LOAD_SETTINGS, minIncrement: 2.5, scaleMax: 82.5 },
          sessions: [session(0, [10, 10, 10], 4)],
        }),
      ]),
    );
    expect(one(r).amount).toMatchObject({ kg: 2.5, load: 82.5 });
  });

  it('niveles de máquina: sube 2 niveles', () => {
    const settings: LoadSettings = {
      ...DEFAULT_LOAD_SETTINGS,
      unit: 'nivel',
      kind: 'total',
      scaleMin: 1,
      scaleMax: 10,
    };
    const s = session(0, [10, 10, 10], 4, 5);
    s.unit = 'nivel';
    const r = weeklyRecommendation(plan([ex({ settings, sessions: [s] })]));
    expect(one(r).amount).toMatchObject({ delta: 2, unit: 'nivel', load: 7 });
    expect(one(r).phrase).toBe('te quedó liviano, sube 2 niveles');
    expect(one(r).amount!.kg).toBeUndefined();
  });

  it('libras: el salto se expresa en libras y en kilos', () => {
    const s = session(0, [10, 10, 10], 4, 100);
    s.unit = 'lb';
    const r = weeklyRecommendation(
      plan([ex({ settings: { ...DEFAULT_LOAD_SETTINGS, unit: 'lb', minIncrement: 5 }, sessions: [s] })]),
    );
    const e = one(r);
    expect(e.amount!.unit).toBe('lb');
    expect(e.amount!.delta! % 5).toBe(0);
    expect(e.amount!.kg).toBe(Math.round(e.amount!.delta! * 0.45359237 * 100) / 100);
    expect(e.phrase).toContain('lb');
  });

  it('peso corporal fácil con repeticiones por debajo del tope: sube repeticiones dentro del rango', () => {
    const settings: LoadSettings = { ...DEFAULT_LOAD_SETTINGS, kind: 'corporal' };
    const r = weeklyRecommendation(plan([ex({ settings, sessions: [session(0, [9, 9, 9], 4, 0)] })]));
    expect(one(r)).toMatchObject({ action: 'subir_reps', amount: { reps: 2 } });
  });

  it('peso corporal fácil en el tope sin lastre: agrega 1 serie', () => {
    const settings: LoadSettings = { ...DEFAULT_LOAD_SETTINGS, kind: 'corporal' };
    const r = weeklyRecommendation(plan([ex({ settings, sessions: [session(0, [13, 13, 13], 4, 0)] })]));
    expect(one(r)).toMatchObject({ action: 'subir_series', amount: { sets: 1 } });
    expect(r.muscles[0]).toMatchObject({ action: 'subir_series', exerciseId: 'ex-a' });
  });

  it('peso corporal fácil en el tope con lastre posible: añade lastre antes que una serie', () => {
    const settings: LoadSettings = { ...DEFAULT_LOAD_SETTINGS, kind: 'corporal' };
    const r = weeklyRecommendation(
      plan([ex({ settings, canAddWeight: true, sessions: [session(0, [13, 13, 13], 4, 0)] })]),
    );
    expect(one(r)).toMatchObject({ action: 'subir_peso', reason: { code: 'liviano_lastre' }, amount: { kg: 2.5 } });
  });

  it('sin lugar para series: propone una variante más difícil', () => {
    const settings: LoadSettings = { ...DEFAULT_LOAD_SETTINGS, kind: 'corporal' };
    const r = weeklyRecommendation(
      plan([ex({ settings, target: { ...TARGET, sets: 5 }, sessions: [session(0, [13, 13, 13, 13, 13], 4, 0)] })]),
    );
    expect(one(r).action).toBe('cambiar_ejercicio');
  });

  it('liviano pero sobre el máximo de series: variante más difícil, no más series', () => {
    const settings: LoadSettings = { ...DEFAULT_LOAD_SETTINGS, kind: 'corporal' };
    const r = weeklyRecommendation(
      plan([ex({ settings, sessions: [session(0, [13, 13, 13], 4, 0)] })], { weeklyRange: () => [1, 2] }),
    );
    expect(one(r).action).toBe('cambiar_ejercicio');
  });
});

describe('weeklyRecommendation: sin datos y esfuerzo pesado', () => {
  it('sin esfuerzos anotados indica qué falta', () => {
    const r = weeklyRecommendation(plan([ex({ sessions: [session(0, [12, 12, 12], null)] })]));
    expect(one(r)).toMatchObject({ action: 'sin_datos', reason: { code: 'falta_esfuerzo' }, confidence: 'baja' });
    expect(one(r).reason.detail).toContain('Anota');
  });
  it('sin series esta semana', () => {
    const r = weeklyRecommendation(plan([ex({ sessions: [session(1, [12, 12, 12], 2)] })]));
    expect(one(r)).toMatchObject({ action: 'sin_datos', reason: { code: 'sin_series' } });
  });
  it('si fue pesado lo dice y mantiene', () => {
    const r = weeklyRecommendation(plan([ex({ sessions: [session(0, [9, 9, 8], 0)] })]));
    expect(one(r)).toMatchObject({ action: 'mantener', effort: 'pesado', reason: { code: 'fue_pesado' } });
  });
  it('usa la base del motor cuando el esfuerzo fue el pedido', () => {
    const subir = weeklyRecommendation(
      plan([
        ex({
          sessions: [session(0, [12, 12, 12], 1)],
          baseAdvice: { action: 'subir', currentLoad: 80, suggestedLoad: 82.5, unit: 'kg' },
        }),
      ]),
    );
    expect(one(subir)).toMatchObject({ action: 'subir_peso', phrase: 'sube 2,5 kg', amount: { kg: 2.5, load: 82.5 } });
    const reps = weeklyRecommendation(
      plan([
        ex({
          sessions: [session(0, [10, 9, 9], 1)],
          baseAdvice: { action: 'progresar_reps', currentLoad: 80, suggestedLoad: 80, unit: 'kg' },
        }),
      ]),
    );
    expect(one(reps)).toMatchObject({ action: 'subir_reps', phrase: 'suma 1 repetición' });
    const bajar = weeklyRecommendation(
      plan([
        ex({
          sessions: [session(0, [6, 6, 6], 1)],
          baseAdvice: { action: 'bajar', currentLoad: 80, suggestedLoad: 77.5, unit: 'kg' },
        }),
      ]),
    );
    expect(one(bajar)).toMatchObject({ action: 'bajar_peso', phrase: 'baja 2,5 kg' });
  });
});

describe('weeklyRecommendation: series por músculo', () => {
  const history = (rirNow = 1) => [
    session(2, [10, 10, 10], 1, 80),
    session(1, [10, 10, 10], 1, 80),
    session(0, [12, 11, 11], rirNow, 80),
  ];

  it('progresa, se recupera bien y está bajo el máximo: +1 serie', () => {
    const r = weeklyRecommendation(plan([ex({ sessions: history() })], { weeklyRange: () => [2, 8] }));
    expect(r.muscles[0]).toMatchObject({
      action: 'subir_series',
      amount: { sets: 1 },
      reason: { code: 'progresa' },
      exerciseId: 'ex-a',
    });
    expect(one(r)).toMatchObject({ action: 'subir_series', amount: { sets: 1 } });
  });

  it('progresa pero la recuperación está justa: mantiene', () => {
    const r = weeklyRecommendation(
      plan([ex({ sessions: history() })], {
        recovery: { highFatigue: false, discomfort: false, avgSessionRpe: 8.5, avgFatigue: 2 },
        weeklyRange: () => [2, 8],
      }),
    );
    expect(r.muscles[0]).toMatchObject({ action: 'mantener', reason: { code: 'recuperacion_regular' } });
  });

  it('estancado 2 o más semanas con buena recuperación: +1 serie', () => {
    const flat = [
      session(3, [10, 10, 10], 1),
      session(2, [10, 10, 10], 1),
      session(1, [10, 10, 10], 1),
      session(0, [10, 10, 10], 1),
    ];
    expect(exerciseTrend(ex({ sessions: flat }), WEEK)).toEqual({ performance: 'igual', flatWeeks: 3 });
    const r = weeklyRecommendation(plan([ex({ sessions: flat })], { weeklyRange: () => [2, 8] }));
    expect(r.muscles[0]).toMatchObject({ action: 'subir_series', reason: { code: 'estancado' } });
  });

  it('una semana igual todavía no basta: mantiene', () => {
    const r = weeklyRecommendation(
      plan([ex({ sessions: [session(1, [10, 10, 10], 1), session(0, [10, 10, 10], 1)] })], {
        weeklyRange: () => [2, 8],
      }),
    );
    expect(r.muscles[0].action).toBe('mantener');
  });

  it('en el máximo del rango: no agrega', () => {
    const r = weeklyRecommendation(plan([ex({ sessions: history() })], { weeklyRange: () => [1, 3] }));
    expect(r.muscles[0].action).toBe('mantener');
    expect(r.muscles[0].reason.code).toBe('en_el_maximo');
  });

  it('bajo el mínimo y recuperado: +1 aunque no progrese', () => {
    const r = weeklyRecommendation(
      plan([ex({ sessions: [session(0, [10, 10, 10], 1)] })], { weeklyRange: () => [12, 18] }),
    );
    expect(r.muscles[0]).toMatchObject({ action: 'subir_series', reason: { code: 'bajo_el_minimo' } });
  });

  it('fatiga alta con volumen sobre el máximo: quita 2 series', () => {
    const big = ex({ target: { ...TARGET, sets: 5 }, sessions: [session(0, [10, 10, 10, 10, 10], 1)] });
    const r = weeklyRecommendation(
      plan([big], { weeklyRange: () => [3, 4], recovery: { highFatigue: true, discomfort: false, avgSessionRpe: 7 } }),
    );
    expect(r.muscles[0]).toMatchObject({ action: 'bajar_series', amount: { sets: 2 } });
    expect(one(r)).toMatchObject({ action: 'bajar_series', amount: { sets: 2 } });
  });

  it('una bajada de rendimiento con volumen en rango quita 1 serie', () => {
    const drop = [session(1, [10, 10, 10], 1, 100), session(0, [8, 8, 7], 1, 80)];
    const r = weeklyRecommendation(plan([ex({ sessions: drop })], { weeklyRange: () => [2, 8] }));
    expect(r.muscles[0]).toMatchObject({ action: 'bajar_series', amount: { sets: 1 } });
  });

  it('nunca baja del mínimo del rango', () => {
    const r = weeklyRecommendation(
      plan([ex({ sessions: [session(0, [10, 10, 10], 1)] })], {
        weeklyRange: () => [3, 12],
        recovery: { highFatigue: true, discomfort: false, avgSessionRpe: 7 },
      }),
    );
    expect(r.muscles[0].action).toBe('mantener');
    expect(r.muscles[0].reason.code).toBe('en_el_minimo');
  });

  it('descarga con varias señales: anula toda subida', () => {
    const r = weeklyRecommendation(
      plan([ex({ sessions: history(4) })], { recovery: { highFatigue: true, discomfort: false, avgSessionRpe: 9.5 } }),
    );
    expect(r.deload).toBe(true);
    expect(one(r).action).toBe('descarga');
    expect(r.muscles[0].action).toBe('descarga');
    expect(weeklySummary(r)).toHaveLength(1);
    expect(weeklySummary(r)[0].text).toBe('Haz una semana suave');
  });

  it('una molestia en la zona detiene toda subida de ese ejercicio', () => {
    const r = weeklyRecommendation(
      plan([ex({ areas: ['hombro'], sessions: [session(0, [10, 10, 10], 4)] })], {
        recovery: { highFatigue: false, discomfort: true, discomfortAreas: ['hombro'], avgSessionRpe: 7 },
      }),
    );
    expect(one(r)).toMatchObject({ action: 'mantener', reason: { code: 'molestia' } });
  });

  it('una molestia en otra zona no frena este ejercicio', () => {
    const r = weeklyRecommendation(
      plan([ex({ areas: ['rodilla'], sessions: [session(0, [10, 10, 10], 4)] })], {
        recovery: { highFatigue: false, discomfort: true, discomfortAreas: ['hombro'], avgSessionRpe: 7 },
      }),
    );
    expect(one(r).action).toBe('subir_peso');
  });

  it('máximo +2 series por sesión', () => {
    const a = (id: string, muscle: string) =>
      ex({
        exerciseId: id,
        name: id,
        primaryMuscles: [muscle],
        sessions: [session(0, [10, 10, 10], 1)],
        settings: { ...DEFAULT_LOAD_SETTINGS, minIncrement: 2.5 },
      });
    const r = weeklyRecommendation(
      plan([a('e1', 'chest'), a('e2', 'back'), a('e3', 'legs')], { weeklyRange: () => [12, 18] }),
    );
    const added = r.exercises.filter((e) => e.action === 'subir_series');
    expect(added).toHaveLength(2);
    expect(r.muscles.filter((m) => m.action === 'mantener')).toHaveLength(1);
    expect(r.muscles.find((m) => m.action === 'mantener')!.reason.code).toBe('sin_lugar');
  });

  it('respeta el tiempo solo si la persona lo configuró', () => {
    const e = ex({ sessions: [session(0, [10, 10, 10], 1)], restSeconds: 90 });
    const base = plan([e], { weeklyRange: () => [12, 18] });
    expect(weeklyRecommendation(base).muscles[0].action).toBe('subir_series');
    const limited = weeklyRecommendation({ ...base, sessionMinutes: 45, dayMinutes: { 0: 50 } });
    expect(limited.muscles[0].action).toBe('mantener');
    const free = weeklyRecommendation({ ...base, sessionMinutes: null, dayMinutes: { 0: 50 } });
    expect(free.muscles[0].action).toBe('subir_series');
  });

  it('nunca sube peso y series del mismo ejercicio', () => {
    const r = weeklyRecommendation(
      plan([
        ex({
          sessions: [session(2, [10, 10, 10], 1), session(1, [10, 10, 10], 1), session(0, [12, 12, 12], 1)],
          baseAdvice: { action: 'subir', currentLoad: 80, suggestedLoad: 82.5, unit: 'kg' },
        }),
      ]),
    );
    expect(one(r).action).toBe('subir_peso');
    expect(r.muscles[0].action).toBe('mantener');
    expect(r.muscles[0].reason.code).toBe('sin_lugar');
  });
});

// ---------------------------------------------------------------- propiedades

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const MUSCLES = ['chest', 'back', 'quads', 'hamstrings', 'shoulders', 'biceps'];
const KINDS = ['total', 'por_lado', 'corporal', 'lastre'] as const;

function scenario(seed: number): WeeklyPlanInput {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const n = 1 + Math.floor(r() * 6);
  const exercises: WeeklyExerciseInput[] = [];
  for (let i = 0; i < n; i++) {
    const target: ProgressionTarget = {
      sets: 2 + Math.floor(r() * 3),
      repsMin: 6 + Math.floor(r() * 4),
      repsMax: 10 + Math.floor(r() * 5),
      rirMin: 0 + Math.floor(r() * 2),
      rirMax: 1 + Math.floor(r() * 2),
    };
    const kind = pick(KINDS);
    const sessions: ExerciseSession[] = [];
    let load = 20 + Math.floor(r() * 80);
    for (let w = 3; w >= 0; w--) {
      if (w > 0 && r() < 0.25) continue;
      const reps = Array.from(
        { length: target.sets },
        () => target.repsMin + Math.floor(r() * (target.repsMax - target.repsMin + 3)),
      );
      const rir = Array.from({ length: target.sets }, () => (r() < 0.1 ? null : Math.floor(r() * 6)));
      sessions.push(session(w, reps, rir, kind === 'corporal' ? 0 : load, Math.floor(r() * 3)));
      if (r() < 0.5) load += 2.5;
    }
    exercises.push(
      ex({
        exerciseId: `e${i}`,
        name: `Ejercicio de prueba número ${i}`,
        primaryMuscles: [pick(MUSCLES)],
        secondaryMuscles: r() < 0.3 ? [pick(MUSCLES)] : [],
        isolation: r() < 0.4,
        canAddWeight: r() < 0.5,
        dayIndex: Math.floor(r() * 3),
        target,
        settings: { ...DEFAULT_LOAD_SETTINGS, kind, minIncrement: pick([1, 2.5, null]) },
        sessions,
        baseAdvice: pick([
          null,
          { action: 'subir' as const, currentLoad: load, suggestedLoad: load + 2.5, unit: 'kg' as const },
          { action: 'progresar_reps' as const, currentLoad: load, suggestedLoad: load, unit: 'kg' as const },
          { action: 'mantener' as const, currentLoad: load, suggestedLoad: load, unit: 'kg' as const },
        ]),
      }),
    );
  }
  const lo = 4 + Math.floor(r() * 6);
  return plan(exercises, {
    weeklyRange: () => [lo, lo + 4 + Math.floor(r() * 6)],
    recovery: {
      highFatigue: r() < 0.25,
      discomfort: r() < 0.15,
      avgSessionRpe: r() < 0.2 ? 9.5 : 7 + r(),
      avgFatigue: 1 + Math.floor(r() * 5),
    },
  });
}

const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);

describe('weeklyRecommendation: propiedades', () => {
  it('es determinista', () => {
    for (const seed of SEEDS.slice(0, 60)) {
      expect(JSON.stringify(weeklyRecommendation(scenario(seed)))).toBe(
        JSON.stringify(weeklyRecommendation(scenario(seed))),
      );
    }
  });

  it('nunca sube peso y series del mismo ejercicio; cada ejercicio tiene una sola acción coherente', () => {
    for (const seed of SEEDS) {
      const r = weeklyRecommendation(scenario(seed));
      for (const e of r.exercises) {
        if (e.action === 'subir_series') expect(e.amount?.kg, `seed ${seed}`).toBeUndefined();
        if (e.action === 'subir_peso') expect(e.amount?.sets, `seed ${seed}`).toBeUndefined();
      }
      for (const m of r.muscles.filter((x) => x.action === 'subir_series' || x.action === 'bajar_series')) {
        const e = r.exercises.find((x) => x.exerciseId === m.exerciseId)!;
        expect(e.action, `seed ${seed}`).toBe(m.action);
      }
    }
  });

  it('nunca baja del volumen mínimo del rango con bajar_series', () => {
    for (const seed of SEEDS) {
      const input = scenario(seed);
      const r = weeklyRecommendation(input);
      for (const m of r.muscles.filter((x) => x.action === 'bajar_series')) {
        expect(m.weeklySets - m.amount!.sets, `seed ${seed}`).toBeGreaterThanOrEqual(m.range![0]);
        const e = input.exercises.find((x) => x.exerciseId === m.exerciseId)!;
        expect(e.target.sets - m.amount!.sets, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('con descarga no se sube nada', () => {
    let seen = 0;
    for (const seed of SEEDS) {
      const r = weeklyRecommendation(scenario(seed));
      if (!r.deload) continue;
      seen++;
      for (const e of r.exercises) expect(['descarga', 'sin_datos'], `seed ${seed}`).toContain(e.action);
      for (const m of r.muscles) expect(['descarga'], `seed ${seed}`).toContain(m.action);
    }
    expect(seen).toBeGreaterThan(10);
  });

  it('máximo +1 serie por músculo y +2 por sesión', () => {
    for (const seed of SEEDS) {
      const input = scenario(seed);
      const r = weeklyRecommendation(input);
      for (const key of MUSCLES) {
        expect(r.muscles.filter((m) => m.muscleKey === key && m.action === 'subir_series').length).toBeLessThanOrEqual(
          1,
        );
      }
      const byDay = new Map<number, number>();
      for (const e of r.exercises.filter((x) => x.action === 'subir_series')) {
        byDay.set(e.dayIndex ?? -1, (byDay.get(e.dayIndex ?? -1) ?? 0) + (e.amount?.sets ?? 0));
      }
      for (const total of byDay.values()) expect(total, `seed ${seed}`).toBeLessThanOrEqual(2);
    }
  });

  it('«demasiado fácil» sin fatiga ni molestias siempre produce una subida o una variante más difícil', () => {
    for (const seed of SEEDS.slice(0, 120)) {
      const input = scenario(seed);
      input.recovery = { highFatigue: false, discomfort: false, avgSessionRpe: 6, avgFatigue: 1 };
      for (const e of input.exercises) {
        e.baseAdvice = { action: 'mantener', currentLoad: 50, suggestedLoad: 50, unit: 'kg' };
        e.sessions = [
          session(
            0,
            Array(e.target.sets).fill(e.target.repsMin),
            e.target.rirMax + 3,
            e.settings.kind === 'corporal' ? 0 : 50,
          ),
        ];
      }
      const r = weeklyRecommendation(input);
      for (const e of r.exercises) {
        expect(
          ['subir_peso', 'subir_reps', 'subir_series', 'cambiar_ejercicio'],
          `seed ${seed} ${e.exerciseId}`,
        ).toContain(e.action);
        expect(e.reason.text, `seed ${seed}`).toBe('Te quedó liviano.');
      }
    }
  });

  it('el salto de carga por «liviano» es mayor al normal (2 saltos o más) cuando la carga puede subir', () => {
    for (const seed of SEEDS.slice(0, 120)) {
      const input = scenario(seed);
      input.recovery = { highFatigue: false, discomfort: false, avgSessionRpe: 6, avgFatigue: 1 };
      for (const e of input.exercises) {
        e.settings = { ...DEFAULT_LOAD_SETTINGS, kind: 'total', minIncrement: 2.5 };
        e.sessions = [session(0, Array(e.target.sets).fill(e.target.repsMin), e.target.rirMax + 3, 60)];
      }
      for (const e of weeklyRecommendation(input).exercises) {
        expect(e.action).toBe('subir_peso');
        expect(e.amount!.kg!).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it('las referencias citadas existen y los textos no llevan símbolos prohibidos ni pasan de 8 palabras', () => {
    for (const seed of SEEDS) {
      const r = weeklyRecommendation(scenario(seed));
      const texts: string[] = [];
      for (const e of [...r.exercises, ...r.muscles]) {
        for (const id of e.evidence) expect(REFERENCE_BY_ID.has(id), id).toBe(true);
        texts.push(e.reason.text, e.reason.detail, e.phrase);
        if ('technical' in e.reason && e.reason.technical) texts.push(e.reason.technical);
      }
      for (const basic of [true, false]) {
        for (const l of weeklySummary(r, { basic })) {
          texts.push(l.text, l.detail);
          expect(l.text.split(/\s+/).length, l.text).toBeLessThanOrEqual(MAX_WORDS);
        }
      }
      for (const t of texts) expect(t, `seed ${seed}`).not.toMatch(FORBIDDEN_SYMBOLS);
    }
  });

  it('el modo básico no usa siglas', () => {
    for (const seed of SEEDS) {
      for (const l of weeklySummary(weeklyRecommendation(scenario(seed)), { basic: true })) {
        expect(l.text + ' ' + l.detail, `seed ${seed}`).not.toMatch(/\b(RIR|RPE|1RM|e1RM)\b/);
      }
    }
  });
});
