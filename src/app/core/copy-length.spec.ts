/**
 * Longitud de los textos que ve la persona: el mensaje principal de cada decisión, aviso o nota del
 * motor mide como máximo 90 caracteres ya renderizado, con números típicos. Recorre los perfiles
 * sintéticos y los escenarios de las specs del motor; los datos son 100 % sintéticos.
 *
 * Fuera de este recorrido: `message.service.ts` (necesita servicios de Angular y Supabase; sus textos
 * se acortaron a mano: título principal y detalle <= 140) y `progression.ts#recommendProgression`
 * (obsoleta, sin consumidores).
 */
import type { ExerciseSessionLog, SessionContext, SetLog, AdaptCtx, ExerciseTarget } from './adaptation/analyze';
import { adaptNextSession, adaptWithinSession } from './adaptation/analyze';
import {
  buildWeeklyReport,
  type ReportSet,
  type ReportWorkout,
  type WeeklyReportInput,
} from './analysis/weekly-report';
import type { Exercise } from './models';
import { planNextRun } from './planning/cardio';
import { planWeek } from './planning/mesocycle';
import { DEFAULT_LOAD_SETTINGS } from './progression/load-units';
import { generateRoutine, type GeneratedRoutine, type GeneratorInput } from './routine/generator';
import { validatePlan } from './safety/validate';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from './testing/synthetic-catalog';
import { SYNTHETIC_PROFILES, type SyntheticProfile } from './testing/synthetic-profiles';

const MAX_MAIN = 90;
const MAX_DETAIL = 140;

const offenders = new Set<string>();
function check(origin: string, text: string | null | undefined, max = MAX_MAIN): void {
  if (!text) return;
  if (text.length > max) offenders.add(`[${origin}] (${text.length}) ${text}`);
  if (/\([^)]*\(/.test(text)) offenders.add(`[${origin}] paréntesis anidados: ${text}`);
  if (/\bx\d/.test(text)) offenders.add(`[${origin}] multiplicador: ${text}`);
  if (/[;=≈~→≥≤×]/.test(text)) offenders.add(`[${origin}] símbolo que la gente no entiende: ${text}`);
  if (/\breps?\b/i.test(text)) offenders.add(`[${origin}] usa "reps": ${text}`);
  if (/(?<!, )\b1 repeticiones\b|\b[02-9] repetición\b|\bte (quedaban|quedaron|sobraban) 1 repetici/.test(text))
    offenders.add(`[${origin}] concordancia: ${text}`);
}

beforeEach(() => offenders.clear());
const found = (): string[] => [...offenders];

// ---------------------------------------------------------------- adaptación (A0-A8, W1, W2)

const T: ExerciseTarget = { reps: [8, 12], rir: [2, 3], sets: 3, rest_sec: 90 };
let n = 0;
function lg(
  reps: number[],
  rir: number | null | (number | null)[] = 2,
  o: Partial<ExerciseSessionLog> & { load?: number | null; target?: ExerciseTarget } = {},
): ExerciseSessionLog {
  n++;
  const { load = 80, ...rest } = o;
  return {
    session_id: `c${n}`,
    date: `2026-04-${String((n % 28) + 1).padStart(2, '0')}`,
    exercise_id: 'ex1',
    target: T,
    sets: reps.map((r, i) => ({ load, reps: r, rir: Array.isArray(rir) ? rir[i] : rir, kind: 'efectiva' as const })),
    ...rest,
  };
}

describe('Longitud del texto: adaptación', () => {
  const ctxs: AdaptCtx[] = [
    { increment: 2.5, cautious: false, level: 0, exercise_areas: ['hombro'] },
    { increment: 2.5, cautious: true, level: 1, exercise_areas: ['hombro'] },
    { increment: 2.5, cautious: false, level: 1, exercise_areas: ['hombro'], load_direction: 'asistido' },
  ];
  const hists: ExerciseSessionLog[][] = [
    [lg([9, 9, 9])],
    [lg([12, 12, 12], 2)],
    [lg([12, 12, 12], 2), lg([12, 12, 12], 2)],
    [lg([12, 12, 12], 5)],
    [lg([12, 12, 12], 0)],
    [lg([12, 12, 12], 1), lg([12, 12, 12], 1)],
    [lg([12, 12, 12], 2, { load: null })],
    [lg([20, 20, 20], 3, { load: null, target: { ...T, reps: [15, 20] } })],
    [lg([12, 12, 12], null)],
    [lg([7, 7, 7]), lg([7, 7, 7])],
    [lg([7, 7, 7]), lg([7, 7, 7], 2, { incomplete_reason: 'tecnica' })],
    [lg([7, 7, 7]), lg([7, 7, 7], 2, { incomplete_reason: 'fuerza' })],
    [lg([7, 7, 7]), lg([7, 7, 7], 2, { incomplete_reason: 'descanso' })],
    [lg([7, 7, 7]), lg([7, 7, 7], 2, { incomplete_reason: 'fatiga' })],
    [
      lg([7, 7, 7], 2, { target: { ...T, sets: 2 } }),
      lg([7, 7, 7], 2, { target: { ...T, sets: 2 }, incomplete_reason: 'fatiga' }),
    ],
    [lg([10, 10, 10], 1), lg([10, 10, 10], 1)],
    [lg([10, 10, 10], 1, { target: { ...T, sets: 2 } }), lg([10, 10, 10], 1, { target: { ...T, sets: 2 } })],
    [lg([10, 10, 10], 5, { rating: 3 }), lg([10, 10, 10], 5, { rating: 4 })],
    [lg([10, 10, 10], 5, { load: 100 }), lg([10, 10, 10], 5, { load: 100 })],
  ];
  const sessionCtxs: SessionContext[][] = [
    [],
    [{ pain: [{ area: 'hombro', score: 3 }] }],
    [{ pain: [{ area: 'hombro', score: 7 }] }],
    [{ pain: [{ area: 'hombro', score: 8 }] }, { pain: [{ area: 'hombro', score: 8 }] }],
    [{ pain: [{ area: 'hombro' }] }],
    [
      { readiness: 2, fatigue: 5 },
      { readiness: 1, fatigue: 5 },
    ],
    [{ readiness: 2 }, { readiness: 2 }],
  ];

  it('las decisiones para la próxima sesión miden 90 caracteres o menos', () => {
    for (const ctx of ctxs)
      for (const h of hists)
        for (const s of sessionCtxs) {
          const padded = h.map((_, i) => s[i] ?? {});
          for (const d of adaptNextSession(h, padded, ctx)) check(`${d.rule}:${d.kind}`, d.justification);
        }
    expect(found()).toEqual([]);
  });

  it('los ajustes dentro de la sesión miden 90 caracteres o menos', () => {
    const eff = (reps: number, rir: number, load = 80): SetLog => ({ load, reps, rir, kind: 'efectiva' });
    for (const ctx of ctxs)
      for (const sets of [[eff(8, 0)], [eff(8, 0, 100)], [eff(12, 6)], [eff(12, 6, 100)]]) {
        const d = adaptWithinSession(sets, T, ctx);
        if (d) check(`${d.rule}:${d.kind}`, d.justification);
      }
    expect(found()).toEqual([]);
  });
});

// ---------------------------------------------------------------- planificación semanal y cardio

describe('Longitud del texto: planificación', () => {
  it('las justificaciones de cada semana miden 90 caracteres o menos', () => {
    for (const meso of [4, 5, 6])
      for (const week of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
        for (const fatigue_weeks of [0, 1, 2, 3])
          for (const last_deload_week of [null, 1, week - 1, week - 2])
            for (const has_history of [false, true])
              for (const cautious of [false, true]) {
                if (last_deload_week !== null && last_deload_week < 1) continue;
                const p = planWeek({
                  week_index: week,
                  has_history,
                  level: 1,
                  cautious,
                  mesocycle_weeks: meso,
                  fatigue_weeks,
                  last_deload_week,
                });
                check(`${p.rule} semana ${week}`, p.justification);
              }
    expect(found()).toEqual([]);
  });

  it('las cotas de carrera miden 90 caracteres o menos', () => {
    const history = [
      { date: '2026-04-20', minutes: 30, distance_km: 10 },
      { date: '2026-04-10', minutes: 25, distance_km: null },
    ];
    for (const h of [[], history, [{ date: '2026-04-20', minutes: 30, distance_km: null }]])
      for (const strength_volume_increasing of [false, true])
        for (const pain_lower_body of [false, true]) {
          const p = planNextRun({ today: '2026-04-25', history: h, strength_volume_increasing, pain_lower_body });
          check(`cardio ${p.rule}`, p.justification);
        }
    expect(found()).toEqual([]);
  });
});

// ---------------------------------------------------------------- generador y seguridad

const BY_ID = new Map(SYNTHETIC_CATALOG.map((e) => [e.id, e]));
function inputFor(p: SyntheticProfile): GeneratorInput {
  return {
    exercises: SYNTHETIC_CATALOG,
    areaMuscles: SYNTHETIC_AREA_MUSCLES,
    manualContra: [],
    health: p.health,
    injuries: p.injuries,
    place: p.place,
    gear: p.gear,
    age: p.age,
    gender: p.gender,
    seed: 'longitud',
    history: p.history,
  };
}

describe('Longitud del texto: generador y seguridad', () => {
  for (const p of SYNTHETIC_PROFILES) {
    it(`notas, motivos y avisos de seguridad | ${p.label}`, () => {
      const r: GeneratedRoutine = generateRoutine(inputFor(p));
      for (const note of r.notes) check(`nota ${p.id}`, note);
      for (const d of r.days) {
        check(`objetivo ${p.id}`, d.objective, MAX_DETAIL);
        for (const i of d.exercises) {
          check(`nota de ejercicio ${p.id}`, i.notes, MAX_DETAIL);
          check(`motivo ${p.id}`, i.rationale, MAX_DETAIL);
        }
      }
      const findings = validatePlan(
        r.days.map((d) => ({
          day: d.day_index,
          items: d.exercises.map((i) => ({
            exercise_id: i.exercise_id,
            sets: i.sets,
            reps_min: i.reps_min,
            reps_max: i.reps_max,
            rest_seconds: i.rest_seconds,
          })),
        })),
        {
          injuries: p.injuries,
          pregnancy_status: p.health.pregnancy_status,
          has_medical_condition: p.health.has_medical_condition,
          age: p.age,
          equipment: p.gear,
          level: p.level,
        },
        BY_ID,
      );
      for (const f of findings) check(`seguridad ${f.code}`, f.message);
      expect(found()).toEqual([]);
    });
  }
});

// ---------------------------------------------------------------- informe semanal

function ex(id: string, o: Partial<Exercise>): Exercise {
  return {
    id,
    name: id,
    name_es: id,
    category: 'strength',
    level: 'beginner',
    force_type: 'push',
    mechanic: 'compound',
    equipment: 'machine',
    primary_muscles: ['chest'],
    secondary_muscles: [],
    instructions: [],
    images: [],
    ...o,
  };
}

describe('Longitud del texto: informe semanal', () => {
  const EXERCISES = new Map(
    [
      ex('press', {
        primary_muscles: ['chest'],
        secondary_muscles: ['triceps'],
        movement_pattern: 'empuje_horizontal',
      }),
      ex('prensa', { primary_muscles: ['quadriceps'], movement_pattern: 'dominante_rodilla' }),
    ].map((e) => [e.id, e]),
  );
  const WEEK = new Date(2026, 2, 2);
  let seq = 0;
  const workout = (offset: number, o: Partial<ReportWorkout> = {}): ReportWorkout => {
    const start = new Date(2026, 2, 2 + offset, 18).toISOString();
    return {
      id: `w${++seq}`,
      started_at: start,
      finished_at: new Date(new Date(start).getTime() + 3_600_000).toISOString(),
      session_rpe: 7,
      paused_s: 0,
      ended_early: false,
      exercises_planned: 2,
      exercises_done: 2,
      readiness: null,
      fatigue: null,
      discomfort_areas: [],
      discomfort_note: null,
      ...o,
    };
  };
  const sets = (w: ReportWorkout, id: string, load: number, reps: number[], rir: number | null = 2): ReportSet[] =>
    reps.map((r, i) => ({
      workout_id: w.id,
      exercise_id: id,
      set_number: i + 1,
      reps: r,
      load_value: load,
      load_unit: 'kg',
      rir,
    }));

  function report(over: Partial<WeeklyReportInput>) {
    return buildWeeklyReport({
      weekStart: WEEK,
      workouts: [],
      sets: [],
      exercises: EXERCISES,
      plannedSessions: 3,
      plan: new Map(),
      settings: new Map([['press', DEFAULT_LOAD_SETTINGS]]),
      weeklyRange: (k) => (k === 'chest' ? [10, 20] : null),
      defaultRir: [2, 3],
      ...over,
    });
  }

  it('resumen, recomendaciones, avisos y cambios miden 90 caracteres o menos', () => {
    const prev = workout(-7);
    const a = workout(0, { fatigue: 5, readiness: 1, discomfort_areas: ['hombro'] });
    const b = workout(2, { fatigue: 5, readiness: 1, discomfort_areas: ['hombro'] });
    const reports = [
      report({}),
      report({ plannedSessions: null }),
      report({
        workouts: [prev, a, b],
        sets: [
          ...sets(prev, 'press', 60, [10, 10]),
          ...sets(a, 'press', 62.5, [12, 12, 12, 12, 12], 2),
          ...sets(b, 'press', 62.5, [12, 12, 12, 12, 12, 12], 2),
          ...sets(b, 'prensa', 100, [10, 10], null),
        ],
        engine: { level: 1, cautious: false },
      }),
    ];
    for (const r of reports) {
      check('resumen', r.summary);
      for (const t of r.recommendations) check('recomendación', t);
      for (const t of r.imbalances) check('desequilibrio', t);
      for (const t of r.volumeSpikes) check('aumento de series', t);
      for (const t of r.dataNotes) check('nota de datos', t);
      for (const t of [...r.improved, ...r.worsened, ...r.stalled]) check('rendimiento', t);
      for (const c of r.routineChanges) check('cambio de rutina', c.change);
      for (const e of r.exercises) check('detalle de ejercicio', e.detail);
    }
    expect(found()).toEqual([]);
  });
});
