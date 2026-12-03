/**
 * Entrada/salida de la prescripción estructurada (fase 6b). TypeScript puro, sin Angular.
 * - `toStoredPrescription`: GeneratedExercise -> JSON que guarda routine_exercises.prescription.
 * - `parseStoredPrescription`: JSON de la base -> StoredPrescription validado, o null si no tiene la forma esperada
 *   (la columna admite cualquier objeto < 8000 bytes; el motor no debe fiarse de ella).
 */
import { ENGINE_VERSION, type SetKind, type SetSpec } from '../prescription/set-plan';
import type { GeneratedExercise } from '../routine/generator';
import type { StoredPrescription } from './session-plan';

const KINDS: readonly string[] = ['aproximacion', 'efectiva', 'top', 'backoff', 'drop'];
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isPair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && isInt(v[0]) && isInt(v[1]) && v[0] >= 0 && v[1] >= v[0];

function parseSpec(v: unknown): SetSpec | null {
  if (typeof v !== 'object' || v === null) return null;
  const s = v as Record<string, unknown>;
  const rir = s['rir'];
  const pct = s['load_pct'];
  if (
    typeof s['kind'] !== 'string' ||
    !KINDS.includes(s['kind']) ||
    !isPair(s['reps']) ||
    !(rir === null || isInt(rir)) ||
    !isInt(s['rest_sec']) ||
    typeof s['counts_as_volume'] !== 'boolean' ||
    !(pct === undefined || (typeof pct === 'number' && pct > 0 && pct <= 1))
  ) {
    return null;
  }
  return {
    kind: s['kind'] as SetKind,
    reps: [s['reps'][0], s['reps'][1]],
    rir: rir as number | null,
    rest_sec: s['rest_sec'],
    counts_as_volume: s['counts_as_volume'],
    ...(typeof pct === 'number' ? { load_pct: pct } : {}),
  };
}

export function parseStoredPrescription(raw: unknown): StoredPrescription | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  if (
    typeof p['role'] !== 'string' ||
    !Array.isArray(p['set_plan']) ||
    p['set_plan'].length === 0 ||
    !isPair(p['rir_target']) ||
    !Array.isArray(p['rule_ids']) ||
    !p['rule_ids'].every((r) => typeof r === 'string') ||
    typeof p['engine_version'] !== 'string'
  ) {
    return null;
  }
  const plan = p['set_plan'].map(parseSpec);
  if (plan.some((s) => s === null)) return null;
  return {
    role: p['role'],
    set_plan: plan as SetSpec[],
    rir_target: [p['rir_target'][0], p['rir_target'][1]],
    rule_ids: p['rule_ids'] as string[],
    engine_version: p['engine_version'],
  };
}

/** Prescripción a guardar, o null si el ejercicio no la trae (rutina manual, edición de día). */
export function toStoredPrescription(ex: GeneratedExercise): StoredPrescription | null {
  if (!ex.role || !ex.set_plan?.length || !ex.rir_target) return null;
  return {
    role: ex.role,
    set_plan: ex.set_plan.map((s) => ({ ...s, reps: [s.reps[0], s.reps[1]] })),
    rir_target: [ex.rir_target[0], ex.rir_target[1]],
    rule_ids: [...(ex.rule_ids ?? [])],
    engine_version: ENGINE_VERSION,
  };
}

/** Ejercicio listo para las funciones save_routine / replace_day_exercises / swap_exercise. */
export function withPrescription(ex: GeneratedExercise): GeneratedExercise & { prescription?: StoredPrescription } {
  const prescription = toStoredPrescription(ex);
  return prescription ? { ...ex, prescription } : { ...ex };
}
