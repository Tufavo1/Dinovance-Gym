import { MOVEMENT_PATTERNS } from '../anatomy/muscles';
import { isOwnGearCode } from '../equipment';

/** Listas y límites de un ejercicio propio. DEBEN coincidir con la migración 024 (_own_exercise_clean). */
export const OWN_EXERCISE_CATEGORIES = [
  'strength',
  'powerlifting',
  'olympic weightlifting',
  'strongman',
  'plyometrics',
  'cardio',
  'stretching',
] as const;

export const OWN_EXERCISE_EQUIPMENT = [
  'body only',
  'dumbbell',
  'barbell',
  'e-z curl bar',
  'kettlebells',
  'machine',
  'cable',
  'bands',
  'exercise ball',
  'medicine ball',
  'foam roll',
] as const;

/** Músculos gruesos del catálogo (los mismos de Exercise.primary_muscles). */
export const OWN_EXERCISE_MUSCLES = [
  'abdominals',
  'abductors',
  'adductors',
  'biceps',
  'calves',
  'chest',
  'forearms',
  'glutes',
  'hamstrings',
  'lats',
  'lower back',
  'middle back',
  'neck',
  'quadriceps',
  'shoulders',
  'traps',
  'triceps',
] as const;

export const OWN_EXERCISE_LIMITS = {
  nameMin: 2,
  nameMax: 60,
  stepsMax: 8,
  stepMax: 300,
  imagesMax: 3,
  secondaryMax: 5,
  perUserMax: 200,
} as const;

export type OwnExerciseVisibility = 'personal' | 'pareja';

/** Lo que la persona define al crear o editar (el id, el dueño y la revisión los fija el servidor). */
export interface OwnExerciseInput {
  name: string;
  category: (typeof OWN_EXERCISE_CATEGORIES)[number];
  equipment: (typeof OWN_EXERCISE_EQUIPMENT)[number];
  /** Un solo músculo principal (obligatorio). */
  primary_muscle: (typeof OWN_EXERCISE_MUSCLES)[number];
  secondary_muscles?: string[];
  /** Código de MOVEMENT_PATTERNS (obligatorio: la validación de seguridad depende de él). */
  movement_pattern: string;
  /** Por omisión 'beginner' (para que ningún filtro de nivel lo oculte a quien lo creó). */
  level?: 'beginner' | 'intermediate' | 'expert';
  mechanic?: 'compound' | 'isolation' | null;
  force_type?: 'push' | 'pull' | 'static' | null;
  instructions?: string[];
  /** Por omisión 'personal'. */
  visibility?: OwnExerciseVisibility;
  /**
   * Implemento propio que exige el ejercicio (`propio:<uuid>` de OwnGearService). Solo implementos del dueño del
   * ejercicio. Con él, el ejercicio solo es elegible en los lugares donde ese implemento esté marcado.
   */
  own_gear?: string | null;
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * Comprobación previa en el cliente (la base vuelve a validar todo). Devuelve los problemas en español,
 * vacío si no hay ninguno.
 */
export function validateOwnExercise(input: OwnExerciseInput): string[] {
  const L = OWN_EXERCISE_LIMITS;
  const problems: string[] = [];
  const name = (input.name ?? '').trim();
  if (name.length < L.nameMin || name.length > L.nameMax || CONTROL.test(name)) {
    problems.push(`El nombre debe tener entre ${L.nameMin} y ${L.nameMax} caracteres.`);
  }
  if (!(OWN_EXERCISE_CATEGORIES as readonly string[]).includes(input.category)) problems.push('Elige una categoría.');
  if (!(OWN_EXERCISE_EQUIPMENT as readonly string[]).includes(input.equipment)) problems.push('Elige el equipo.');
  if (!(OWN_EXERCISE_MUSCLES as readonly string[]).includes(input.primary_muscle)) {
    problems.push('Elige el músculo principal.');
  }
  if (!MOVEMENT_PATTERNS.some((p) => p.code === input.movement_pattern))
    problems.push('Elige el patrón de movimiento.');
  const secondary = input.secondary_muscles ?? [];
  if (
    secondary.length > L.secondaryMax ||
    secondary.includes(input.primary_muscle) ||
    secondary.some((m) => !(OWN_EXERCISE_MUSCLES as readonly string[]).includes(m))
  ) {
    problems.push('Los músculos secundarios no son válidos.');
  }
  if (input.own_gear && !isOwnGearCode(input.own_gear)) problems.push('El implemento propio no es válido.');
  const steps = (input.instructions ?? []).map((s) => s.trim());
  if (steps.length > L.stepsMax) problems.push(`Las instrucciones admiten hasta ${L.stepsMax} pasos.`);
  if (steps.some((s) => s.length < 1 || s.length > L.stepMax || CONTROL.test(s))) {
    problems.push(`Cada paso debe tener entre 1 y ${L.stepMax} caracteres.`);
  }
  return problems;
}
