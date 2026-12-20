import type { Exercise } from '../models';
import { estimateMinutesFor } from '../routine/estimate';
import type { GeneratedExercise, GeneratedRoutine } from '../routine/generator';
import { validatePlan, type PlanDayLite, type SafetyContext, type SafetyFinding } from '../safety/validate';
import { plural } from '../format-number';
import {
  MAX_ADDED_SETS_PER_SESSION,
  MIN_SETS_PER_EXERCISE,
  type ExerciseRecommendation,
  type MuscleRecommendation,
  type WeeklyRecommendations,
} from './weekly-plan';
import { exerciseKey, muscleKey } from './weekly-summary';

/**
 * Aplica a la rutina los cambios de la decisión semanal que la persona eligió. Función pura: no guarda
 * nada (la pantalla llama a `updateRoutine` tras confirmar el `diff`).
 *
 * Solo la rutina guarda series y rangos de repeticiones. La carga sugerida y la semana suave no se
 * guardan: viven en la recomendación de la próxima sesión, y se devuelven como «excluidos» con su motivo.
 * Cada cambio pasa por `validatePlan` (la misma seguridad del generador y del creador manual): si crea un
 * bloqueo nuevo, o deja un músculo fuera de su rango de series, se excluye con el motivo.
 */

export interface ApplyContext {
  safety: SafetyContext;
  catalog: Map<string, Exercise>;
  /** Rango de series semanales por músculo. Si falta, no se controla el rango. */
  weeklyRange?: (muscleKey: string) => [number, number] | null;
  /** Tope de series por ejercicio (por defecto 5). */
  maxSetsPerExercise?: number;
}

export interface PlanDiffLine {
  key: string;
  dayIndex: number;
  dayName: string;
  exerciseId: string;
  /** «Press de banca: pasa de 3 a 4 series». */
  text: string;
}

export interface ExcludedChange {
  key: string;
  label: string;
  motive: string;
}

export interface ApplyResult {
  routine: GeneratedRoutine;
  diff: PlanDiffLine[];
  excluded: ExcludedChange[];
}

/** Tope de repeticiones al desplazar el rango. */
const MAX_REPS = 30;

interface Change {
  key: string;
  exerciseId: string;
  dayIndex?: number;
  label: string;
  /** Series a sumar (positivo) o quitar (negativo). */
  sets: number;
  /** Repeticiones que se desplazan en el rango. */
  reps: number;
}

const setsWord = (n: number) => plural(n, 'serie', 'series');

function toLite(routine: GeneratedRoutine): PlanDayLite[] {
  return routine.days.map((d) => ({
    day: d.day_index,
    items: d.exercises.map((e) => ({
      exercise_id: e.exercise_id,
      sets: e.sets,
      reps_min: e.reps_min,
      reps_max: e.reps_max,
      rest_seconds: e.rest_seconds,
    })),
  }));
}

const findingKey = (f: SafetyFinding) => `${f.code}|${f.day ?? ''}|${f.exercise_id ?? ''}`;

function resizeSetPlan(ex: GeneratedExercise, delta: number): void {
  const plan = ex.set_plan;
  if (!plan?.length) return;
  const volume = plan.map((s, i) => (s.counts_as_volume ? i : -1)).filter((i) => i >= 0);
  if (!volume.length) return;
  if (delta > 0) {
    const last = volume[volume.length - 1];
    for (let n = 0; n < delta; n++) plan.splice(last + 1, 0, { ...plan[last] });
  } else {
    for (let n = 0; n < -delta && plan.filter((s) => s.counts_as_volume).length > 1; n++) {
      const idx = plan.map((s, i) => (s.counts_as_volume ? i : -1)).filter((i) => i >= 0);
      plan.splice(idx[idx.length - 1], 1);
    }
  }
}

function shiftReps(ex: GeneratedExercise, shift: number): void {
  ex.reps_min += shift;
  ex.reps_max += shift;
  for (const s of ex.set_plan ?? []) {
    if (s.counts_as_volume) s.reps = [s.reps[0] + shift, s.reps[1] + shift];
  }
}

function weeklySetsOf(routine: GeneratedRoutine, catalog: Map<string, Exercise>, key: string): number {
  let total = 0;
  for (const d of routine.days) {
    for (const e of d.exercises) {
      if (catalog.get(e.exercise_id)?.primary_muscles.includes(key)) total += e.sets;
    }
  }
  return total;
}

function collect(
  recs: WeeklyRecommendations,
  selected: ReadonlySet<string>,
): { changes: Change[]; excluded: ExcludedChange[] } {
  const changes: Change[] = [];
  const excluded: ExcludedChange[] = [];
  const byExercise = new Map<string, Change>();
  const add = (key: string, exerciseId: string, label: string, sets: number, reps: number, dayIndex?: number) => {
    const prev = byExercise.get(exerciseId);
    // Un músculo y su ejercicio apuntan al mismo cambio de series: se aplica una sola vez.
    if (prev && prev.sets === sets && prev.reps === reps) return;
    const c: Change = { key, exerciseId, label, sets, reps, ...(dayIndex !== undefined ? { dayIndex } : {}) };
    byExercise.set(exerciseId, c);
    changes.push(c);
  };
  const skip = (key: string, label: string, motive: string) => excluded.push({ key, label, motive });
  const exByKey = new Map<string, ExerciseRecommendation>(recs.exercises.map((e) => [exerciseKey(e.exerciseId), e]));
  const muByKey = new Map<string, MuscleRecommendation>(recs.muscles.map((m) => [muscleKey(m.muscleKey), m]));

  for (const key of [...selected].sort()) {
    const e = exByKey.get(key);
    if (e) {
      if ((e.action === 'subir_series' || e.action === 'bajar_series') && e.amount?.sets) {
        add(key, e.exerciseId, e.name, e.action === 'subir_series' ? e.amount.sets : -e.amount.sets, 0, e.dayIndex);
      } else if (e.action === 'subir_reps' && e.reason.code === 'liviano_subir_reps' && e.amount?.reps) {
        add(key, e.exerciseId, e.name, 0, e.amount.reps, e.dayIndex);
      } else if (e.action === 'subir_peso' || e.action === 'bajar_peso') {
        skip(key, e.name, 'La carga se usa en tu próxima sesión. No se guarda en la rutina.');
      } else if (e.action === 'descarga') {
        skip(key, e.name, 'La semana suave dura solo esta semana. No se guarda en la rutina.');
      } else if (e.action === 'subir_reps') {
        skip(key, e.name, 'Las repeticiones suben dentro del rango actual. No hay nada que cambiar.');
      } else {
        skip(key, e.name, 'No hay nada que cambiar en la rutina.');
      }
      continue;
    }
    const m = muByKey.get(key);
    if (m) {
      if ((m.action === 'subir_series' || m.action === 'bajar_series') && m.exerciseId && m.amount?.sets) {
        add(key, m.exerciseId, m.name, m.action === 'subir_series' ? m.amount.sets : -m.amount.sets, 0);
      } else {
        skip(key, m.name, 'No hay nada que cambiar en la rutina.');
      }
      continue;
    }
    skip(key, key, 'Ese cambio ya no está en la recomendación.');
  }
  return { changes, excluded };
}

export function applyWeeklyPlan(
  routine: GeneratedRoutine,
  recs: WeeklyRecommendations,
  selected: ReadonlySet<string>,
  ctx: ApplyContext,
): ApplyResult {
  const next: GeneratedRoutine = structuredClone(routine);
  const maxSets = ctx.maxSetsPerExercise ?? 5;
  const { changes, excluded } = collect(recs, selected);
  const diff: PlanDiffLine[] = [];
  const addedByDay = new Map<number, number>();
  const baseline = new Set(validatePlan(toLite(routine), ctx.safety, ctx.catalog).map(findingKey));
  const changedDays = new Set<number>();

  for (const c of changes) {
    const day = next.days.find(
      (d) =>
        (c.dayIndex === undefined || d.day_index === c.dayIndex) &&
        d.exercises.some((e) => e.exercise_id === c.exerciseId),
    );
    const ex = day?.exercises.find((e) => e.exercise_id === c.exerciseId);
    if (!day || !ex) {
      excluded.push({ key: c.key, label: c.label, motive: 'El ejercicio ya no está en la rutina.' });
      continue;
    }
    const beforeSets = ex.sets;
    const beforeMin = ex.reps_min;
    const beforeMax = ex.reps_max;
    const fail = (motive: string) => excluded.push({ key: c.key, label: c.label, motive });

    if (c.sets > 0) {
      if (ex.sets + c.sets > maxSets) {
        fail(`Ya tiene el máximo de ${maxSets} series por ejercicio.`);
        continue;
      }
      if ((addedByDay.get(day.day_index) ?? 0) + c.sets > MAX_ADDED_SETS_PER_SESSION) {
        fail(`Una sesión suma como máximo ${MAX_ADDED_SETS_PER_SESSION} series nuevas.`);
        continue;
      }
    }
    if (c.sets < 0 && ex.sets + c.sets < MIN_SETS_PER_EXERCISE) {
      fail(`Un ejercicio conserva al menos ${MIN_SETS_PER_EXERCISE} series.`);
      continue;
    }
    if (c.reps > 0 && ex.reps_max + c.reps > MAX_REPS) {
      fail(`Las repeticiones no pasan de ${MAX_REPS}.`);
      continue;
    }

    // Prueba el cambio y lo deshace si la seguridad, el tiempo o el rango de series lo rechazan.
    const snapshot = structuredClone(ex);
    if (c.sets !== 0) {
      ex.sets += c.sets;
      resizeSetPlan(ex, c.sets);
    }
    if (c.reps !== 0) shiftReps(ex, c.reps);

    const added = validatePlan(toLite(next), ctx.safety, ctx.catalog).filter((f) => !baseline.has(findingKey(f)));
    const blocking = added.find((f) => f.level === 'bloqueo' || (f.code === 'TIEMPO' && !!ctx.safety.session_minutes));
    let motive: string | null = blocking ? blocking.message : null;
    if (!motive && c.sets !== 0 && ctx.weeklyRange) {
      const key = ctx.catalog.get(c.exerciseId)?.primary_muscles[0];
      const range = key ? ctx.weeklyRange(key) : null;
      if (key && range) {
        const total = weeklySetsOf(next, ctx.catalog, key);
        if (c.sets > 0 && total > range[1])
          motive = `Pasaría el máximo de ${range[1]} series por semana de ese músculo.`;
        if (c.sets < 0 && total < range[0])
          motive = `Quedaría bajo el mínimo de ${range[0]} series por semana de ese músculo.`;
      }
    }
    if (motive) {
      Object.assign(ex, snapshot);
      ex.set_plan = snapshot.set_plan;
      fail(motive);
      continue;
    }

    if (c.sets > 0) addedByDay.set(day.day_index, (addedByDay.get(day.day_index) ?? 0) + c.sets);
    changedDays.add(day.day_index);
    const parts: string[] = [];
    if (ex.sets !== beforeSets) parts.push(`pasa de ${beforeSets} a ${ex.sets} ${setsWord(ex.sets)}`);
    if (ex.reps_min !== beforeMin || ex.reps_max !== beforeMax) {
      parts.push(`repeticiones de ${beforeMin} a ${beforeMax} pasan a ${ex.reps_min} a ${ex.reps_max}`);
    }
    diff.push({
      key: c.key,
      dayIndex: day.day_index,
      dayName: day.name,
      exerciseId: c.exerciseId,
      text: `${c.label}: ${parts.join(' y ')}`,
    });
  }

  for (const d of next.days) {
    if (changedDays.has(d.day_index)) d.estimated_minutes = estimateMinutesFor(d.exercises, ctx.catalog);
  }
  return { routine: next, diff, excluded };
}
