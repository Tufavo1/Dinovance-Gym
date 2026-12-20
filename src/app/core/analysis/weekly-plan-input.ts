import type { Exercise } from '../models';
import { defaultSettingsFor } from '../progression/session-advice';
import type { ExerciseSession } from '../progression/progression';
import type { ManualOneRm } from '../training/one-rm';
import { loadModeOf } from '../training/load-advisor';
import { recoveryOverWeek } from './recovery-over-week';
import type { WeeklyReport, WeeklyReportInput } from './weekly-report';
import type { WeeklyExerciseInput, WeeklyPlanInput } from './weekly-plan';

/**
 * Arma la entrada de la decisión semanal con los mismos datos del informe semanal: sin consultas nuevas
 * y sin reglas propias. Función pura. El ejercicio entra si el informe lo analizó (fuerza, con series esa semana).
 */

export interface PlanInputExtras {
  /** Informe ya calculado de esa semana: de él salen la recomendación base y la recuperación. */
  report: WeeklyReport;
  /** Hoy (para decidir si el 1RM manual es reciente). */
  today: Date;
  /** 1RM manual por ejercicio. */
  oneRm?: ReadonlyMap<string, ManualOneRm>;
  /** Dónde está cada ejercicio en la rutina activa. */
  placement?: ReadonlyMap<string, { dayIndex: number; restSeconds?: number }>;
  /** Minutos estimados por día de la rutina y duración que eligió la persona. */
  dayMinutes?: Record<number, number>;
  sessionMinutes?: number | null;
  maxSetsPerExercise?: number;
}

const WEEK_MS = 7 * 86_400_000;
const isStrength = (ex: Exercise | undefined): ex is Exercise =>
  !!ex && ex.category !== 'stretching' && ex.category !== 'cardio';

export function buildWeeklyPlanInput(input: WeeklyReportInput, extras: PlanInputExtras): WeeklyPlanInput {
  const start = input.weekStart.getTime();
  const end = start + WEEK_MS;
  const done = input.workouts.filter((w) => w.finished_at);
  const byWorkout = new Map(done.map((w) => [w.id, w]));
  const weekWorkouts = done.filter((w) => {
    const t = new Date(w.started_at).getTime();
    return t >= start && t < end;
  });

  // Sesiones por ejercicio (hasta el fin de la semana), de la más antigua a la más reciente.
  const sessionsOf = new Map<string, ExerciseSession[]>();
  const mixed = new Set<ExerciseSession>();
  const ordered = [...input.sets].sort((a, b) => {
    const wa = byWorkout.get(a.workout_id)?.started_at ?? '';
    const wb = byWorkout.get(b.workout_id)?.started_at ?? '';
    return wa.localeCompare(wb) || a.set_number - b.set_number;
  });
  for (const s of ordered) {
    const w = byWorkout.get(s.workout_id);
    if (!w || new Date(w.started_at).getTime() >= end) continue;
    const list = sessionsOf.get(s.exercise_id) ?? [];
    let session = list.find((x) => x.workoutId === s.workout_id);
    if (!session) {
      session = { workoutId: s.workout_id, date: w.started_at, unit: s.load_unit, sets: [] };
      list.push(session);
      sessionsOf.set(s.exercise_id, list);
    }
    if (s.load_unit !== session.unit) mixed.add(session);
    session.sets.push({
      reps: s.reps,
      load: s.load_value,
      rir: s.rir,
      ...(s.set_kind ? { kind: s.set_kind } : {}),
      ...(s.shortfall_reason ? { shortfall: s.shortfall_reason } : {}),
    });
  }

  const exercises: WeeklyExerciseInput[] = [];
  for (const row of extras.report.exercises) {
    const ex = input.exercises.get(row.exercise_id);
    if (!isStrength(ex)) continue;
    const sessions = (sessionsOf.get(row.exercise_id) ?? []).filter((s) => !mixed.has(s));
    const planned = input.plan.get(row.exercise_id);
    const place = extras.placement?.get(row.exercise_id);
    const advice = row.advice;
    exercises.push({
      exerciseId: row.exercise_id,
      name: row.name,
      primaryMuscles: ex.primary_muscles,
      secondaryMuscles: ex.secondary_muscles,
      areas: input.engine?.areasOf?.(row.exercise_id) ?? [],
      isolation: ex.mechanic === 'isolation',
      target: planned ?? {
        sets: row.reps.length,
        repsMin: ex.rep_range_min ?? 8,
        repsMax: ex.rep_range_max ?? 12,
        rirMin: input.defaultRir[0],
        rirMax: input.defaultRir[1],
      },
      settings: input.settings.get(row.exercise_id) ?? defaultSettingsFor(ex, loadModeOf(ex, false, false)),
      sessions,
      baseAdvice: {
        action: advice.action,
        currentLoad: advice.currentLoad,
        suggestedLoad: advice.suggestedLoad,
        unit: advice.unit,
      },
      oneRm: extras.oneRm?.get(row.exercise_id) ?? null,
      ...(place ? { dayIndex: place.dayIndex, ...(place.restSeconds ? { restSeconds: place.restSeconds } : {}) } : {}),
    });
  }

  const recovery = recoveryOverWeek(weekWorkouts);
  return {
    weekStart: input.weekStart,
    exercises,
    weeklyRange: input.weeklyRange,
    recovery: {
      highFatigue: recovery.highFatigue,
      discomfort: recovery.discomfort,
      discomfortAreas: extras.report.recovery.discomfortAreas.map((d) => d.area),
      avgSessionRpe: extras.report.recovery.avgSessionRpe,
      avgFatigue: extras.report.recovery.avgFatigue,
    },
    ...(extras.maxSetsPerExercise ? { maxSetsPerExercise: extras.maxSetsPerExercise } : {}),
    ...(extras.sessionMinutes ? { sessionMinutes: extras.sessionMinutes } : {}),
    ...(extras.dayMinutes ? { dayMinutes: extras.dayMinutes } : {}),
    today: extras.today,
  };
}
