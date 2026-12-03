/**
 * Simulación longitudinal (solo pruebas). Atleta sintético determinista: PRNG con semilla, sin reloj
 * ni azar global. Encadena generateRoutine -> series -> adaptWithinSession / adaptNextSession ->
 * planWeek -> applyDecisions, regenera la rutina cuando cambia el equipo, la disponibilidad, el
 * objetivo o se sugiere cambiar un ejercicio, y valida cada rutina con validatePlan.
 *
 * Modelo: e1RM verdadero por ejercicio (hash del id) x factor del escenario. Series al fallo según Epley
 * inverso: RM = 30 x (e1RM / carga - 1), con -3 % de capacidad por serie. RIR verdadero = RM - reps;
 * el reportado lleva ruido de +-1. Todo el estado vive dentro de `simulate` (nada compartido entre llamadas).
 */
import {
  adaptNextSession,
  adaptWithinSession,
  type AdaptCtx,
  type Decision,
  type ExerciseSessionLog,
  type SessionContext,
  type SetLog,
} from '../adaptation/analyze';
import { applyDecisions, applyWeeklyVolume, type ExerciseState } from '../engine/next-session';
import {
  planSessionExercise,
  toExerciseHistory,
  type DbSetRow,
  type DbWorkoutRow,
  type RoutineItemRow,
} from '../engine/session-plan';
import type { SetKind, SetSpec } from '../prescription/set-plan';
import { planNextRun, type RunLog, type RunPlan } from '../planning/cardio';
import { planWeek, type WeekPlan } from '../planning/mesocycle';
import {
  generateRoutine,
  type GeneratedExercise,
  type GeneratedRoutine,
  type GeneratorInput,
} from '../routine/generator';
import { validatePlan, type SafetyFinding } from '../safety/validate';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from './synthetic-catalog';
import type { SyntheticProfile } from './synthetic-profiles';

export type Scenario =
  | {
      kind:
        | 'progreso_constante'
        | 'estancamiento'
        | 'fatiga_acumulada'
        | 'recuperacion_insuficiente'
        | 'mejora_tecnica'
        | 'baja_rendimiento'
        | 'sesiones_omitidas'
        | 'sesiones_incompletas'
        | 'feedback_inconsistente'
        | 'cardio';
    }
  | { kind: 'dolor'; week: number; area: string }
  | { kind: 'interrupcion'; week: number }
  | { kind: 'cambio_equipo' | 'cambio_disponibilidad' | 'cambio_objetivo'; week: number };

export interface SimConfig {
  profile: SyntheticProfile;
  scenario: Scenario;
  weeks: number;
  seed: number;
  mesocycle_weeks?: number;
}

export interface TraceRow {
  week: number;
  session: number;
  day_index: number;
  exercise_id: string;
  role: string | undefined;
  areas: string[];
  phase: WeekPlan['phase'];
  load: number | null;
  sets: number;
  rir: [number, number];
  reps: [number, number];
  /** Decisiones de la sesión anterior de este ejercicio (las que producen el estado de esta sesión). */
  applied: Decision[];
  /** Decisiones tomadas dentro de esta sesión. */
  within: Decision[];
  /** Decisiones para la próxima sesión, calculadas con esta. */
  next_decisions: Decision[];
  swap_suggested: boolean;
  progression_blocked: boolean;
  recovery_recommended: boolean;
  done: SetLog[];
}

export interface Regeneration {
  week: number;
  cause: 'inicial' | 'cambio_equipo' | 'cambio_disponibilidad' | 'cambio_objetivo' | 'swap';
  exercise_ids: string[];
  findings: SafetyFinding[];
}

export interface SimTrace {
  profile_id: string;
  scenario: Scenario;
  seed: number;
  weeks: number;
  rows: TraceRow[];
  week_plans: WeekPlan[];
  regenerations: Regeneration[];
  /** Semanas sin ninguna sesión (interrupción). */
  gaps: number[];
  skipped: { week: number; day_index: number }[];
  runs: { week: number; plan: RunPlan; logged: RunLog }[];
}

export const BY_ID = new Map(SYNTHETIC_CATALOG.map((e) => [e.id, e]));
export const isStrengthEx = (id: string): boolean => {
  const e = BY_ID.get(id);
  return !!e && e.category !== 'stretching' && e.category !== 'cardio';
};

/** Áreas corporales que trabaja un ejercicio, según la tabla de zonas. */
export function areasOf(id: string): string[] {
  const muscles = BY_ID.get(id)?.primary_muscles ?? [];
  return [...new Set(SYNTHETIC_AREA_MUSCLES.filter((a) => muscles.includes(a.muscle)).map((a) => a.area))].sort();
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const INCREMENT = 2.5;
const MAX_SETS_PER_EXERCISE = 10;
const NEUTRAL: WeekPlan = {
  week: 0,
  phase: 'acumulacion',
  volume_delta_sets: 0,
  rir_offset: 0,
  volume_factor: 1,
  rule: 'neutral',
  justification: 'semana neutra para acumular decisiones',
  evidence: [],
};

/** Factor del e1RM verdadero en la semana `w` (1 = primera). */
function strengthFactor(s: Scenario, w: number): number {
  switch (s.kind) {
    case 'progreso_constante':
      return 1.03 ** (w - 1);
    case 'mejora_tecnica':
      return w <= 2 ? 1.04 ** (w - 1) : 1.04 * 1.01 ** (w - 2);
    case 'fatiga_acumulada':
      return 0.98 ** (w - 1);
    case 'baja_rendimiento':
      return 0.97 ** (w - 1);
    case 'interrupcion':
      return w >= s.week + 2 ? 0.95 : 1;
    case 'sesiones_omitidas':
      return 1.02 ** (w - 1);
    case 'estancamiento':
    case 'recuperacion_insuficiente':
    case 'sesiones_incompletas':
    case 'feedback_inconsistente':
      return 1;
    default:
      return 1.01 ** (w - 1);
  }
}

const dateOf = (week: number, dayIdx: number): string =>
  new Date(Date.UTC(2026, 0, 5 + 7 * (week - 1) + dayIdx * 2)).toISOString().slice(0, 10);

function inputFor(p: SyntheticProfile, o: Partial<GeneratorInput>): GeneratorInput {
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
    seed: 'simulacion',
    history: p.history,
    ...o,
  };
}

function findingsOf(r: GeneratedRoutine, p: SyntheticProfile, injuries: SyntheticProfile['injuries'], gear: string[]) {
  return validatePlan(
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
      injuries,
      pregnancy_status: p.health.pregnancy_status,
      has_medical_condition: p.health.has_medical_condition,
      age: p.age,
      equipment: gear,
      level: p.level,
    },
    BY_ID,
  );
}

export function simulate(cfg: SimConfig): SimTrace {
  const { profile, scenario, weeks, seed } = cfg;
  const rand = mulberry32(seed);
  const meso = cfg.mesocycle_weeks ?? 5;
  const cautious =
    profile.tags.includes('cautela') || !!profile.health.has_medical_condition || (profile.age ?? 0) >= 60;

  let health = profile.health;
  let gear = profile.gear;
  let injuries = [...profile.injuries];
  let avoid: string[] = [];
  let routine = generateRoutine(inputFor(profile, { health, gear, injuries, avoid }));

  const trace: SimTrace = {
    profile_id: profile.id,
    scenario,
    seed,
    weeks,
    rows: [],
    week_plans: [],
    regenerations: [
      {
        week: 1,
        cause: 'inicial',
        exercise_ids: routine.days.flatMap((d) => d.exercises.map((e) => e.exercise_id)),
        findings: findingsOf(routine, profile, injuries, gear),
      },
    ],
    gaps: [],
    skipped: [],
    runs: [],
  };

  const bases = new Map<string, ExerciseState>();
  const history = new Map<string, ExerciseSessionLog[]>();
  const contexts = new Map<string, SessionContext[]>();
  /** Decisiones pendientes de aplicar al inicio de la próxima sesión de cada ejercicio. */
  const pending = new Map<string, Decision[]>();
  const runs: RunLog[] = [];
  let fatigueStreak = 0;
  let lastDeload: number | null = null;
  let sessionCounter = 0;
  let pendingSwap: string[] = [];

  const init = (item: GeneratedExercise): ExerciseState => {
    const reps: [number, number] = [item.reps_min, item.reps_max];
    const rir: [number, number] = item.rir_target ?? [item.rir_min ?? 2, item.rir_max ?? 3];
    const e1 = 60 + (hash(item.exercise_id) % 60);
    const rm0 = Math.floor((reps[0] + reps[1]) / 2) + rir[0];
    return {
      exercise_id: item.exercise_id,
      load: Math.max(INCREMENT, Math.floor(e1 / (1 + rm0 / 30) / INCREMENT) * INCREMENT),
      sets: item.sets,
      base_sets: item.sets,
      reps,
      rir,
      rest_sec: item.rest_seconds,
      increment: INCREMENT,
    };
  };

  const regenerate = (week: number, cause: Regeneration['cause']) => {
    const previous = routine.days.flatMap((d) => d.exercises.map((e) => e.exercise_id));
    routine = generateRoutine(inputFor(profile, { health, gear, injuries, avoid, previous }));
    trace.regenerations.push({
      week,
      cause,
      exercise_ids: routine.days.flatMap((d) => d.exercises.map((e) => e.exercise_id)),
      findings: findingsOf(routine, profile, injuries, gear),
    });
  };

  for (let week = 1; week <= weeks; week++) {
    // ---- eventos que regeneran la rutina ----
    if (scenario.kind === 'cambio_equipo' && scenario.week === week) {
      gear = gear.filter((g) => g !== 'barra' && g !== 'banco');
      regenerate(week, 'cambio_equipo');
    } else if (scenario.kind === 'cambio_disponibilidad' && scenario.week === week) {
      health = { ...health, days_per_week: Math.max(2, (health.days_per_week ?? 3) - 1), session_minutes: 40 };
      regenerate(week, 'cambio_disponibilidad');
    } else if (scenario.kind === 'cambio_objetivo' && scenario.week === week) {
      health = { ...health, goal: 'fuerza', training_styles: ['fuerza'] };
      regenerate(week, 'cambio_objetivo');
    } else if (pendingSwap.length > 0) {
      avoid = [...new Set([...avoid, ...pendingSwap])];
      if (scenario.kind === 'dolor' && !injuries.some((i) => i.body_area === scenario.area)) {
        injuries = [
          ...injuries,
          {
            id: 'synthetic-inj-sim',
            body_area: scenario.area,
            kind: 'lesion',
            status: 'activa',
            year: null,
            description: null,
          },
        ];
      }
      regenerate(week, 'swap');
    }
    pendingSwap = [];

    const plan = planWeek({
      week_index: week,
      has_history: profile.history !== undefined,
      level: profile.level,
      cautious,
      mesocycle_weeks: meso,
      fatigue_weeks: fatigueStreak,
      last_deload_week: lastDeload,
    });
    trace.week_plans.push(plan);
    if (plan.phase === 'descarga') lastDeload = week;

    // Volumen semanal por grupo (una vez por semana).
    const strengthItems = routine.days.flatMap((d) => d.exercises).filter((i) => isStrengthEx(i.exercise_id));
    const weekly = applyWeeklyVolume(
      strengthItems.map((i) => ({
        ...(bases.get(i.exercise_id) ?? init(i)),
        group: BY_ID.get(i.exercise_id)?.primary_muscles[0] ?? null,
        role: i.role ?? 'aislamiento',
      })),
      plan,
      MAX_SETS_PER_EXERCISE,
    );
    for (const w of weekly) {
      bases.set(w.exercise_id, {
        exercise_id: w.exercise_id,
        load: w.load,
        sets: w.sets,
        base_sets: w.base_sets,
        reps: w.reps,
        rir: w.rir,
        rest_sec: w.rest_sec,
        increment: w.increment,
      });
    }

    if (scenario.kind === 'interrupcion' && (week === scenario.week || week === scenario.week + 1)) {
      trace.gaps.push(week);
      continue;
    }

    let weekFatigued = false;
    for (const day of routine.days) {
      sessionCounter++;
      if (scenario.kind === 'sesiones_omitidas' && sessionCounter % 3 === 0) {
        trace.skipped.push({ week, day_index: day.day_index });
        continue;
      }
      for (const item of day.exercises) {
        if (!isStrengthEx(item.exercise_id)) continue;
        const id = item.exercise_id;
        const areas = areasOf(id);
        const base = bases.get(id) ?? init(item);
        const prevLogs = history.get(id) ?? [];
        const lastLog = prevLogs[prevLogs.length - 1];
        const sessionDate = dateOf(week, day.day_index);
        const days = lastLog
          ? Math.round((Date.parse(sessionDate) - Date.parse(lastLog.date)) / 86_400_000)
          : undefined;
        // Se aplican al inicio de la sesión las decisiones de la anterior (así E1 ve la pausa).
        // En descarga la carga no cambia (contrato): no se hornean subidas pendientes esa semana.
        const due = (pending.get(id) ?? []).filter((d) => !(plan.phase === 'descarga' && d.kind === 'subir_carga'));
        const start = applyDecisions(base, due, NEUTRAL, {
          cautious,
          level: profile.level,
          days_since_last_session: days,
        });
        const baseNow = start.next;
        const eff = applyDecisions(baseNow, [], plan, { cautious, level: profile.level }).next;
        const target = { reps: eff.reps, rir: eff.rir, sets: eff.sets, rest_sec: eff.rest_sec };
        const adaptCtx: AdaptCtx = { increment: INCREMENT, cautious, level: profile.level, exercise_areas: areas };

        // ---- contexto de la sesión según el escenario ----
        const overreach = scenario.kind === 'fatiga_acumulada' && week >= 2;
        const tired = overreach || scenario.kind === 'recuperacion_insuficiente';
        const ctx: SessionContext = {
          readiness: tired ? 2 : 4,
          fatigue: tired ? 4 : 2,
        };
        let rating = scenario.kind === 'mejora_tecnica' ? 8 : 7;
        if (scenario.kind === 'feedback_inconsistente') {
          ctx.readiness = 1 + Math.floor(rand() * 5);
          ctx.fatigue = 1 + Math.floor(rand() * 5);
          rating = 1 + Math.floor(rand() * 10);
        }
        if (scenario.kind === 'dolor' && week >= scenario.week && areas.includes(scenario.area)) {
          ctx.pain = [{ area: scenario.area, score: 4 }];
        }

        // ---- series ----
        const e1 = (60 + (hash(id) % 60)) * strengthFactor(scenario, week);
        const aim = overreach ? 0 : eff.rir[0];
        const nSets = scenario.kind === 'sesiones_incompletas' ? Math.min(2, eff.sets) : eff.sets;
        const done: SetLog[] = [];
        const within: Decision[] = [];
        let load = eff.load ?? INCREMENT;
        for (let k = 0; k < nSets; k++) {
          if (k > 0) {
            const w = adaptWithinSession(done, target, adaptCtx);
            if (w) {
              within.push(w);
              if (typeof w.change['load'] === 'number') load = w.change['load'];
            }
          }
          const rm = 30 * (e1 / load - 1) * (1 - 0.03 * k);
          const reps = clamp(Math.floor(rm) - aim, 1, eff.reps[1]);
          const trueRir = Math.max(0, Math.floor(rm) - reps);
          const noise = Math.floor(rand() * 3) - 1;
          done.push({ load, reps, rir: clamp(trueRir + noise, 0, 10), kind: 'efectiva' });
        }

        const log: ExerciseSessionLog = {
          session_id: `${profile.id}-${sessionCounter}-${id}`,
          date: dateOf(week, day.day_index),
          exercise_id: id,
          target,
          sets: done,
          rating,
          ...(scenario.kind === 'sesiones_incompletas' ? { incomplete_reason: 'tiempo' as const } : {}),
        };
        const h = [...(history.get(id) ?? []), log];
        const cs = [...(contexts.get(id) ?? []), ctx];
        history.set(id, h);
        contexts.set(id, cs);
        const decisions = adaptNextSession(h, cs, adaptCtx);
        const carried = applyDecisions(baseNow, decisions, NEUTRAL, { cautious, level: profile.level });
        bases.set(id, baseNow);
        pending.set(id, decisions);
        if (decisions.some((d) => d.rule === 'A5')) weekFatigued = true;
        if (carried.swap_suggested) pendingSwap.push(id);

        trace.rows.push({
          week,
          session: sessionCounter,
          day_index: day.day_index,
          exercise_id: id,
          role: item.role,
          areas,
          phase: plan.phase,
          load: eff.load,
          sets: eff.sets,
          rir: eff.rir,
          reps: eff.reps,
          applied: start.applied,
          within,
          next_decisions: decisions,
          swap_suggested: carried.swap_suggested,
          progression_blocked: carried.progression_blocked,
          recovery_recommended: carried.recovery_recommended,
          done,
        });
      }
    }
    fatigueStreak = weekFatigued ? fatigueStreak + 1 : 0;

    if (scenario.kind === 'cardio') {
      const logged: RunLog = {
        date: dateOf(week, 5),
        minutes: 30 + 2 * week,
        distance_km: Math.round((5 + 0.3 * week) * 10) / 10,
        rpe: 6,
      };
      const runPlan = planNextRun({
        today: dateOf(week, 6),
        history: [...runs, logged],
        strength_volume_increasing: plan.volume_delta_sets > 0,
        pain_lower_body: false,
      });
      runs.push(logged);
      trace.runs.push({ week, plan: runPlan, logged });
    }
  }
  return trace;
}

// ---------------------------------------------------------------------------------------------
// Simulación que PASA por `planSessionExercise` (puente BD -> motor) con un compuesto principal de
// fuerza intermedio con aproximación + top set + back-off al 90 %. Detecta regresiones de la carga
// base (p. ej. confundir el back-off con la carga de trabajo). Determinista, sin azar.
// ---------------------------------------------------------------------------------------------
export type PlannedScenario = 'progreso' | 'estancamiento' | 'dolor';

export interface PlannedRow {
  week: number;
  /** Carga que propone el plan (null en la primera sesión). */
  planned_load: number | null;
  /** Carga realmente ejecutada en el top set y en el back-off. */
  top_load: number;
  backoff_load: number;
  /** Tipos de decisión aplicados por el motor para esta sesión. */
  kinds: string[];
  blocked: boolean;
  phase: WeekPlan['phase'];
}

export function simulatePlanned(cfg: {
  scenario: PlannedScenario;
  weeks: number;
  painFromWeek?: number;
}): PlannedRow[] {
  const SPEC = (kind: SetKind, reps: [number, number], rir: number | null, pct?: number): SetSpec => ({
    kind,
    reps,
    rir,
    rest_sec: 120,
    counts_as_volume: kind !== 'aproximacion',
    ...(pct ? { load_pct: pct } : {}),
  });
  const EX = 'sim-press';
  const item: RoutineItemRow = {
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
      set_plan: [SPEC('aproximacion', [5, 5], null, 0.5), SPEC('top', [6, 8], 1), SPEC('backoff', [8, 10], 2, 0.9)],
    },
  };
  const workouts: DbWorkoutRow[] = [];
  const sets: DbSetRow[] = [];
  const rows: PlannedRow[] = [];
  const round = (x: number) => Math.round(x / INCREMENT) * INCREMENT;
  let lastDeload: number | null = null;
  let lastDate: string | null = null;

  for (let week = 1; week <= cfg.weeks; week++) {
    const wp = planWeek({
      week_index: week,
      has_history: week > 1,
      level: 1,
      cautious: false,
      mesocycle_weeks: 5,
      fatigue_weeks: 0,
      last_deload_week: lastDeload,
    });
    if (wp.phase === 'descarga') lastDeload = week;
    const date = `${dateOf(week, 0)}T10:00:00Z`;
    const { history, sessions } = toExerciseHistory(item, workouts, sets, [], ['pecho']);
    const planned = planSessionExercise({
      item,
      history,
      sessions,
      week: wp,
      ctx: { level: 1, cautious: false, increment: INCREMENT, exercise_areas: ['pecho'] },
      today: date,
      last_session_date: lastDate,
    });
    const top = planned.load ?? 80;
    const e1 = 100 * (cfg.scenario === 'progreso' ? 1.03 ** (week - 1) : 1);
    const wid = `w${week}`;
    const pain = cfg.scenario === 'dolor' && week >= (cfg.painFromWeek ?? 3);
    workouts.push({
      id: wid,
      started_at: date,
      readiness: 4,
      fatigue: 2,
      session_rpe: 7,
      discomfort_areas: pain ? ['pecho'] : [],
      discomfort_score: pain ? 8 : null,
    });
    let n = 0;
    let backoff = 0;
    for (const s of planned.set_plan) {
      const load =
        s.kind === 'aproximacion' ? round(top * (s.load_pct ?? 0.5)) : s.load_pct ? round(top * s.load_pct) : top;
      let reps = 5;
      let rir: number | null = null;
      if (s.kind !== 'aproximacion') {
        const rm = 30 * (e1 / load - 1);
        const aim = s.rir ?? 1;
        reps = clamp(Math.floor(rm) - aim, 1, s.reps[1]);
        rir = Math.max(0, Math.floor(rm) - reps);
      }
      if (s.kind === 'backoff') backoff = load;
      n++;
      sets.push({
        workout_id: wid,
        exercise_id: EX,
        set_number: n,
        reps,
        rir,
        load_value: load,
        set_kind: s.kind,
        shortfall_reason: null,
      });
    }
    lastDate = date;
    rows.push({
      week,
      planned_load: planned.load,
      top_load: top,
      backoff_load: backoff,
      kinds: planned.decisions.map((d) => d.kind),
      blocked: planned.progression_blocked,
      phase: wp.phase,
    });
  }
  return rows;
}
