/**
 * Puente entre filas de base de datos y el motor adaptativo (fase 6b). TypeScript puro y determinista,
 * sin Angular, sin reloj (la fecha llega como argumento) y sin mutar las entradas.
 *
 * - `toExerciseHistory`: filas (workouts, series, valoraciones) -> historial y contexto del motor.
 * - `planSessionExercise`: decisiones del motor + plan semanal -> prescripción concreta de la próxima sesión.
 */
import {
  adaptNextSession,
  type Decision,
  type ExerciseSessionLog,
  type IncompleteReason,
  type SessionContext,
  type SetLog,
} from '../adaptation/analyze';
import { weeklyRecoveryReason, type WeeklyRecovery } from '../analysis/recovery-over-week';
import type { WeekPlan } from '../planning/mesocycle';
import { ENGINE_VERSION, type SetKind, type SetSpec } from '../prescription/set-plan';
import { ENGINE_RULES, applyDecisions, shiftRir, type ExerciseState } from './next-session';

// ---------------------------------------------------------------- Tipos de filas

export interface StoredPrescription {
  role: string;
  set_plan: SetSpec[];
  rir_target: [number, number];
  rule_ids: string[];
  engine_version: string;
}

export interface RoutineItemRow {
  exercise_id: string;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  rir_min: number;
  rir_max: number;
  prescription: StoredPrescription | null;
}

export interface DbWorkoutRow {
  id: string;
  started_at: string;
  readiness: number | null;
  fatigue: number | null;
  session_rpe: number | null;
  discomfort_areas: string[];
  discomfort_score: number | null;
}

export interface DbSetRow {
  workout_id: string;
  exercise_id: string;
  set_number: number;
  reps: number;
  rir: number | null;
  load_value: number | null;
  set_kind: SetKind | null;
  shortfall_reason: string | null;
}

export interface DbRatingRow {
  workout_id: string;
  exercise_id: string;
  rating: number;
}

export interface PlanCtx {
  level: 0 | 1 | 2;
  cautious: boolean;
  increment: number;
  exercise_areas: string[];
  /** 'asistido' si la carga del ejercicio es de asistencia (más carga = más fácil). */
  load_direction?: 'normal' | 'asistido';
  /** Unidad que se escribe tras un peso ("kg", "lb"); "" si no es de masa. Por defecto "kg". */
  unit_label?: string;
}

export interface PlanInput {
  item: RoutineItemRow;
  history: readonly ExerciseSessionLog[];
  sessions: readonly SessionContext[];
  week: WeekPlan;
  ctx: PlanCtx;
  /** Fecha de hoy (ISO, AAAA-MM-DD...). */
  today: string;
  /** Fecha de la última sesión con este ejercicio; null si nunca. */
  last_session_date: string | null;
  /** Señales de la semana anterior, mientras no se registre recuperación en este ejercicio. */
  weekly_recovery?: WeeklyRecovery & { current_week_start: string };
}

export interface PlannedExercise {
  exercise_id: string;
  load: number | null;
  sets: number;
  reps: [number, number];
  rir: [number, number];
  rest_sec: number;
  set_plan: SetSpec[];
  decisions: Decision[];
  explanation: string[];
  /** Justificación (uno de los textos de `explanation`) de la decisión aplicada que fija la carga; null si no hay. */
  load_explanation: string | null;
  swap_suggested: boolean;
  progression_blocked: boolean;
  recovery_recommended: boolean;
}

// ---------------------------------------------------------------- Utilidades

const EFFECTIVE_KINDS: readonly SetKind[] = ['efectiva', 'top', 'backoff'];
const REASONS: readonly string[] = ['fuerza', 'fatiga', 'tecnica', 'dolor', 'descanso', 'tiempo'];
const MS_PER_DAY = 86_400_000;
const CALIBRATION_TEXT = 'Primera vez con este ejercicio: elige una carga con la que te sobren repeticiones.';

/** Decisiones que fijan la carga: subir/bajar, E1 y los mantener por A3/A8/bloqueo de progresión. */
const LOAD_RULES: readonly string[] = ['E1', 'A3', 'A8'];
const fixesLoad = (d: Decision): boolean =>
  d.kind === 'subir_carga' ||
  d.kind === 'bajar_carga' ||
  d.kind === 'bloquear_progresion' ||
  LOAD_RULES.includes(d.rule);

const isEffective = (k: SetKind): boolean => EFFECTIVE_KINDS.includes(k);
const norm = (s: string): string => s.trim().toLowerCase();

/** Motivo de serie incompleta guardado en la base -> valor del motor; desconocido = sin motivo. */
export const toIncompleteReason = (raw: string | null | undefined): IncompleteReason | undefined =>
  raw !== null && raw !== undefined && REASONS.includes(raw) ? (raw as IncompleteReason) : undefined;

const effectiveCount = (item: RoutineItemRow): number =>
  item.prescription ? item.prescription.set_plan.filter((s) => isEffective(s.kind)).length : item.sets;

const targetOf = (item: RoutineItemRow): ExerciseSessionLog['target'] => ({
  reps: [item.reps_min, item.reps_max],
  rir: item.prescription
    ? [item.prescription.rir_target[0], item.prescription.rir_target[1]]
    : [item.rir_min, item.rir_max],
  sets: effectiveCount(item),
  rest_sec: item.rest_seconds,
});

// ---------------------------------------------------------------- Filas -> historial

export function toExerciseHistory(
  item: RoutineItemRow,
  workouts: readonly DbWorkoutRow[],
  sets: readonly DbSetRow[],
  ratings: readonly DbRatingRow[],
  exerciseAreas: readonly string[],
): { history: ExerciseSessionLog[]; sessions: SessionContext[] } {
  const areas = new Set(exerciseAreas.map(norm));
  const ordered = [...workouts].sort((a, b) =>
    a.started_at < b.started_at ? -1 : a.started_at > b.started_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const history: ExerciseSessionLog[] = [];
  const sessions: SessionContext[] = [];

  for (const w of ordered) {
    const rows = sets
      .filter((s) => s.workout_id === w.id && s.exercise_id === item.exercise_id)
      .sort((a, b) => a.set_number - b.set_number);
    if (!rows.length) continue;
    const target = targetOf(item);
    const logs: SetLog[] = rows.map((s) => ({
      load: s.load_value,
      reps: s.reps,
      rir: s.rir,
      kind: s.set_kind ?? 'efectiva',
    }));
    const firstShort = rows.find((s) => isEffective(s.set_kind ?? 'efectiva') && s.reps < target.reps[0]);
    const reason = firstShort ? toIncompleteReason(firstShort.shortfall_reason) : undefined;
    const rating = ratings.find((r) => r.workout_id === w.id && r.exercise_id === item.exercise_id)?.rating;
    history.push({
      session_id: w.id,
      date: w.started_at,
      exercise_id: item.exercise_id,
      target,
      sets: logs,
      ...(rating !== undefined ? { rating } : {}),
      ...(reason !== undefined ? { incomplete_reason: reason } : {}),
    });
    sessions.push({
      pain: w.discomfort_areas
        .filter((a) => areas.has(norm(a)))
        .map((area) => ({ area, ...(w.discomfort_score !== null ? { score: w.discomfort_score } : {}) })),
      ...(w.readiness !== null ? { readiness: w.readiness } : {}),
      ...(w.fatigue !== null ? { fatigue: w.fatigue } : {}),
    });
  }
  return { history, sessions };
}

// ---------------------------------------------------------------- Historial -> próxima sesión

/**
 * Carga de trabajo de la sesión más reciente que la tenga: la del primer `top` con carga; si no hay, la de la
 * primera `efectiva` (misma regla que `analyze.ts`). Nunca aproximación, back-off ni drop.
 */
export function lastWorkingLoad(
  history: readonly { sets: readonly { load: number | null; kind: SetKind }[] }[],
): number | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const sets = history[i]!.sets.filter((s) => s.load !== null);
    const w = sets.find((s) => s.kind === 'top') ?? sets.find((s) => s.kind === 'efectiva');
    if (w) return w.load;
  }
  return null;
}

function daysBetween(from: string, to: string): number | undefined {
  const a = Date.parse(from.slice(0, 10));
  const b = Date.parse(to.slice(0, 10));
  return Number.isFinite(a) && Number.isFinite(b) ? Math.floor((b - a) / MS_PER_DAY) : undefined;
}

/** Conserva las aproximaciones y ajusta el número de series efectivas. */
function buildSetPlan(
  item: RoutineItemRow,
  n: number,
  omitDrops: boolean,
  week: WeekPlan,
  ctx: PlanCtx,
  rest: number,
): SetSpec[] {
  const base: SetSpec[] = item.prescription
    ? item.prescription.set_plan
    : Array.from({ length: item.sets }, () => ({
        kind: 'efectiva' as const,
        reps: [item.reps_min, item.reps_max] as [number, number],
        rir: item.rir_min,
        rest_sec: item.rest_seconds,
        counts_as_volume: true,
      }));
  const lastEff = base.map((s) => isEffective(s.kind)).lastIndexOf(true);
  const adjust = (s: SetSpec): SetSpec => ({
    ...s,
    reps: [s.reps[0], s.reps[1]],
    rir: s.rir === null ? null : shiftRir(s.rir, week.rir_offset, ctx),
    rest_sec: rest,
  });
  const out: SetSpec[] = [];
  let kept = 0;
  base.forEach((s, i) => {
    if (s.kind === 'aproximacion') out.push({ ...s, reps: [s.reps[0], s.reps[1]] });
    else if (s.kind === 'drop') {
      if (!omitDrops) out.push({ ...s, reps: [s.reps[0], s.reps[1]] });
    } else if (kept < n) {
      out.push(adjust(s));
      kept++;
    }
    if (i === lastEff) {
      while (kept < n) {
        out.push(adjust(s));
        kept++;
      }
    }
  });
  return out;
}

export function planSessionExercise(input: PlanInput): PlannedExercise {
  const { item, history, sessions, week, ctx, today, last_session_date } = input;
  const deload = week.phase === 'descarga';
  const proposed = adaptNextSession(history, sessions, {
    increment: ctx.increment,
    cautious: ctx.cautious,
    level: ctx.level,
    exercise_areas: ctx.exercise_areas,
    ...(ctx.load_direction ? { load_direction: ctx.load_direction } : {}),
    ...(ctx.unit_label !== undefined ? { unit_label: ctx.unit_label } : {}),
  });
  const base = effectiveCount(item);
  const state: ExerciseState = {
    exercise_id: item.exercise_id,
    load: lastWorkingLoad(history),
    sets: base,
    base_sets: base,
    reps: [item.reps_min, item.reps_max],
    rir: item.prescription
      ? [item.prescription.rir_target[0], item.prescription.rir_target[1]]
      : [item.rir_min, item.rir_max],
    rest_sec: item.rest_seconds,
    increment: ctx.increment,
  };
  const weekly = input.weekly_recovery;
  const lastContext = sessions.at(-1);
  const recovered =
    weekly &&
    last_session_date &&
    Date.parse(last_session_date) >= Date.parse(weekly.current_week_start) &&
    lastContext &&
    lastContext.readiness !== undefined &&
    lastContext.readiness > 2 &&
    lastContext.fatigue !== undefined &&
    lastContext.fatigue < 4 &&
    !lastContext.pain?.length &&
    history.at(-1)?.incomplete_reason !== 'dolor';
  const weeklyReason = weekly && history.length && !recovered ? weeklyRecoveryReason(weekly) : null;
  const safeWeek = weeklyReason && week.rir_offset < 0 ? { ...week, rir_offset: 0 } : week;
  if (weeklyReason && !proposed.some((d) => d.kind === 'bloquear_progresion')) {
    proposed.push({
      kind: 'bloquear_progresion',
      rule: 'E4',
      scope: 'proxima',
      engine_version: ENGINE_VERSION,
      data_used: { ...weekly, evidence: ENGINE_RULES['E4'].evidence },
      previous: { load: state.load, rir: state.rir },
      change: { load: state.load, rir_offset: safeWeek.rir_offset },
      justification: weeklyReason,
    });
  }
  const days = last_session_date !== null && history.length ? daysBetween(last_session_date, today) : undefined;
  const r = applyDecisions(state, proposed, safeWeek, {
    cautious: ctx.cautious,
    level: ctx.level,
    ...(ctx.unit_label !== undefined ? { unit_label: ctx.unit_label } : {}),
    ...(days !== undefined ? { days_since_last_session: days } : {}),
  });
  const explanation = history.length ? [...new Set(r.applied.map((d) => d.justification))] : [CALIBRATION_TEXT];
  const loadDecision = history.length ? r.applied.find(fixesLoad) : undefined;
  return {
    exercise_id: item.exercise_id,
    load: r.next.load,
    sets: r.next.sets,
    reps: r.next.reps,
    rir: r.next.rir,
    rest_sec: r.next.rest_sec,
    set_plan: buildSetPlan(item, r.next.sets, deload || Boolean(weeklyReason), safeWeek, ctx, r.next.rest_sec),
    decisions: r.applied,
    explanation,
    load_explanation: loadDecision?.justification ?? null,
    swap_suggested: r.swap_suggested,
    progression_blocked: r.progression_blocked,
    recovery_recommended: r.recovery_recommended,
  };
}
