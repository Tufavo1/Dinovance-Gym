import type { Exercise } from '../models';
import type { ExerciseRole } from '../prescription/set-plan';
import type { GeneratedDay, GeneratedExercise, GeneratedRoutine } from '../routine/generator';
import type { StoredDay, StoredExercise, StoredRoutine } from '../routine.service';
import { supportsRir } from './manual-prescription';
import type { PlanItem } from './manual-plan';

/**
 * De una rutina guardada a algo editable. TypeScript puro (sin Angular), sin tocar la entrada.
 *
 * - `storedToEditable`: la rutina como `GeneratedRoutine` con el id de cada día (`dayId`), para enviarla a
 *   `RoutineService.updateRoutine`. Conserva series, repeticiones, descanso, RIR, notas, tempo, justificación y la
 *   prescripción del motor (rol, plan de series con su drop set, RIR objetivo, reglas). Sin cambios, enviarla de
 *   vuelta deja el mismo contenido.
 * - `storedToPlanDays`: los días como elementos del creador manual (`PlanItem`), para precargar la pantalla.
 */

export function storedToEditable(stored: StoredRoutine): GeneratedRoutine {
  const days = [...stored.routine_days].sort((a, b) => a.day_index - b.day_index);
  return {
    name: stored.name,
    goal: stored.goal ?? '',
    days_per_week: days.length,
    place: stored.place ?? '',
    notes: stored.notes ? stored.notes.split('\n') : [],
    ...(stored.require_effort ? { require_effort: true } : {}),
    days: days.map(storedDayToEditable),
  };
}

function storedDayToEditable(day: StoredDay): GeneratedDay {
  const exercises = [...day.routine_exercises].sort((a, b) => a.position - b.position);
  return {
    dayId: day.id,
    day_index: day.day_index,
    name: day.name,
    estimated_minutes: day.estimated_minutes ?? 0,
    ...(day.objective ? { objective: day.objective } : {}),
    exercises: exercises.map(storedExerciseToEditable),
  };
}

function storedExerciseToEditable(e: StoredExercise): GeneratedExercise {
  const p = e.prescription;
  return {
    exercise_id: e.exercise_id,
    sets: e.sets,
    reps_min: e.reps_min,
    reps_max: e.reps_max,
    rest_seconds: e.rest_seconds,
    notes: e.notes,
    rir_min: e.rir_min ?? null,
    rir_max: e.rir_max ?? null,
    tempo: e.tempo ?? null,
    rationale: e.rationale ?? null,
    ...(p
      ? {
          role: p.role as ExerciseRole,
          set_plan: p.set_plan.map((s) => ({ ...s, reps: [s.reps[0], s.reps[1]] as [number, number] })),
          rir_target: [p.rir_target[0], p.rir_target[1]] as [number, number],
          rule_ids: [...p.rule_ids],
        }
      : {}),
  };
}

export interface EditablePlanDay {
  dayId: string;
  name: string;
  objective: string | null;
  estimated_minutes: number | null;
  items: PlanItem[];
}

export interface EditablePlan {
  days: EditablePlanDay[];
  /** Ejercicios de la rutina que el catálogo cargado no tiene (se omiten): avisa antes de guardar. */
  missing: string[];
}

/**
 * Los días de una rutina guardada como `PlanItem`. `recommend` da lo recomendado para la persona (para el botón
 * «volver a lo recomendado»); sin él, lo recomendado es lo guardado. El RIR solo es «elegido» si es un valor fijo
 * (mín = máx); un rango se deja como «el del generador» (`rir: null`). `drop` = el plan de series trae una serie drop.
 */
export function storedToPlanDays(
  stored: StoredRoutine,
  byId: ReadonlyMap<string, Exercise>,
  recommend?: (exercise: Exercise) => PlanItem['recommended'],
): EditablePlan {
  const missing: string[] = [];
  const days = [...stored.routine_days]
    .sort((a, b) => a.day_index - b.day_index)
    .map<EditablePlanDay>((d) => {
      const items: PlanItem[] = [];
      for (const e of [...d.routine_exercises].sort((a, b) => a.position - b.position)) {
        const exercise = byId.get(e.exercise_id);
        if (!exercise) {
          missing.push(e.exercise_id);
          continue;
        }
        const stub = { exercise, reps_min: e.reps_min, reps_max: e.reps_max };
        const fixedRir = typeof e.rir_min === 'number' && e.rir_min === e.rir_max ? e.rir_min : null;
        items.push({
          exercise,
          sets: e.sets,
          reps_min: e.reps_min,
          reps_max: e.reps_max,
          rest_seconds: e.rest_seconds,
          notes: e.notes,
          rir: supportsRir(stub) ? fixedRir : null,
          drop: supportsRir(stub) && (e.prescription?.set_plan.some((s) => s.kind === 'drop') ?? false),
          recommended: recommend?.(exercise) ?? {
            sets: e.sets,
            reps_min: e.reps_min,
            reps_max: e.reps_max,
            rest_seconds: e.rest_seconds,
          },
        });
      }
      return {
        dayId: d.id,
        name: d.name,
        objective: d.objective ?? null,
        estimated_minutes: d.estimated_minutes,
        items,
      };
    });
  return { days, missing };
}
