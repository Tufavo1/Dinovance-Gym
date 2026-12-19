import type { Exercise } from '../models';
import { truncateText } from '../truncate-text';
import { MAX_DROPS_PER_SESSION, rirTarget, type ExerciseRole, type SetSpec } from '../prescription/set-plan';
import type { AthleteProfile } from '../routine/athlete-profile';
import type { GeneratedExercise } from '../routine/generator';
import { ctxFor, roleOf } from '../routine/prescription';
import type { PlanDay, PlanItem } from './manual-plan';

/**
 * Prescripción del creador manual: RIR objetivo, drop set y notas por ejercicio. TypeScript puro.
 *
 * El RIR por defecto sale de `rirTarget()` (la misma tabla del generador, R-04), así que lo que la persona
 * ve al empezar es lo que el generador le habría asignado. `defaultRirFor` es la pieza reutilizable que la
 * Parte C (modo básico) usará para asignar el RIR automático sin mostrar el campo.
 *
 * El drop set manual NO depende del equipo (decisión del dueño): solo respeta el tope por sesión (R-08).
 */

/** Largo máximo de las notas de un ejercicio (lo mismo que acepta la base). */
export const MAX_NOTES_LENGTH = 300;
export const MIN_RIR = 0;
export const MAX_RIR = 4;

/** Rol del ejercicio (el mismo que usa el generador). */
export const manualRole = (ex: Exercise): ExerciseRole => roleOf(ex);

type RxFields = Pick<PlanItem, 'exercise' | 'sets' | 'reps_min' | 'reps_max' | 'rest_seconds'>;

/** ¿Tiene sentido un RIR en este ejercicio? No en cardio, movilidad ni trabajo por tiempo (1 × 1). */
export function supportsRir(item: Pick<PlanItem, 'exercise' | 'reps_min' | 'reps_max'>): boolean {
  const role = roleOf(item.exercise);
  if (role === 'cardio' || role === 'movilidad') return false;
  return !(item.reps_min === 1 && item.reps_max === 1);
}

/** Drop set: mismo criterio que el RIR (necesita series con carga y repeticiones reales). */
export const supportsDrop = supportsRir;

/** Rango de RIR que asignaría el generador a este ejercicio para esta persona. */
export function defaultRirRange(item: RxFields, p: AthleteProfile): [number, number] {
  return rirTarget(ctxFor(item.exercise, p, item));
}

/** RIR inicial de una serie de trabajo (el mínimo del rango, como en `prescribeSets`), o null si no aplica. */
export function defaultRirFor(item: RxFields, p: AthleteProfile): number | null {
  return supportsRir(item) ? defaultRirRange(item, p)[0] : null;
}

/** RIR que se aplicará: el elegido (acotado a 0-4) o, si no eligió, el del generador. */
export function effectiveRir(item: RxFields & Pick<PlanItem, 'rir'>, p: AthleteProfile): number | null {
  if (!supportsRir(item)) return null;
  if (item.rir === undefined || item.rir === null) return defaultRirFor(item, p);
  return Math.min(MAX_RIR, Math.max(MIN_RIR, Math.round(item.rir)));
}

/** Drop sets activos en un día: solo cuentan los ejercicios que todavía pueden llevarlo. */
export const dropCount = (day: PlanDay): number => day.filter((it) => it.drop === true && supportsDrop(it)).length;

/** ¿Se puede activar un drop set en este ejercicio sin pasar el tope de la sesión? */
export function canActivateDrop(day: PlanDay, item: PlanItem): boolean {
  if (!supportsDrop(item)) return false;
  if (item.drop === true) return true;
  return dropCount(day) < MAX_DROPS_PER_SESSION;
}

/**
 * Ejercicios que llegan a un día: conservan su drop set mientras quepa en el tope (R-08); los drop sets
 * del día de destino tienen prioridad y los que llegan de más se desactivan.
 */
export function withDropRoom(destination: PlanDay, incoming: PlanItem[]): PlanItem[] {
  let room = MAX_DROPS_PER_SESSION - dropCount(destination);
  return incoming.map((it) => {
    if (it.drop !== true) return it;
    // Un ejercicio que ya no admite drop set no gasta cupo y llega apagado.
    if (!supportsDrop(it)) return { ...it, drop: false };
    if (room > 0) {
      room--;
      return it;
    }
    return { ...it, drop: false };
  });
}

/** Ejercicio listo para guardar: set_plan, RIR y notas (el servicio añade `engine_version` al serializar). */
export function toManualExercise(item: PlanItem, p: AthleteProfile): GeneratedExercise {
  const base = {
    exercise_id: item.exercise.id,
    sets: item.sets,
    reps_min: item.reps_min,
    reps_max: item.reps_max,
    rest_seconds: item.rest_seconds,
    notes: item.notes?.trim() ? truncateText(item.notes.trim(), MAX_NOTES_LENGTH) : null,
  };
  const role = roleOf(item.exercise);
  const rir = effectiveRir(item, p);
  const set_plan: SetSpec[] = Array.from({ length: item.sets }, () => ({
    kind: 'efectiva',
    reps: [item.reps_min, item.reps_max],
    rir,
    rest_sec: item.rest_seconds,
    counts_as_volume: true,
  }));
  if (rir === null) {
    // Sin RIR (cardio, movilidad, trabajo por tiempo): solo series efectivas, como el generador.
    return { ...base, role, set_plan, rir_target: [0, 0], rule_ids: ['R-04', 'R-07'], rir_min: null, rir_max: null };
  }
  const drop = item.drop === true;
  if (drop) {
    set_plan.push({ kind: 'drop', reps: [6, 12], rir: 1, load_pct: 0.75, rest_sec: 0, counts_as_volume: false });
  }
  // Sin elección, el rango del generador se conserva entero; con elección, el RIR fijo.
  const range: [number, number] = item.rir === undefined || item.rir === null ? defaultRirRange(item, p) : [rir, rir];
  return {
    ...base,
    role,
    set_plan,
    rir_target: range,
    rule_ids: drop ? ['R-04', 'R-07', 'R-08'] : ['R-04', 'R-07'],
    rir_min: range[0],
    rir_max: range[1],
  };
}
