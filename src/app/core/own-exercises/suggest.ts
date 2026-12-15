import { PATTERN_BY_CODE } from '../anatomy/muscles';
import type { OwnExerciseInput } from './own-exercise.model';

/**
 * Patrón de movimiento PROPUESTO para un ejercicio propio a partir de su músculo principal (y del equipo
 * cuando cambia el movimiento típico). Es solo una propuesta: la persona puede cambiarla y la validación
 * (`validateOwnExercise`) sigue exigiendo un código válido de MOVEMENT_PATTERNS.
 * Los músculos son los gruesos de OWN_EXERCISE_MUSCLES; los patrones, los más comunes de cada uno.
 */
const PATTERN_BY_MUSCLE: Record<string, string> = {
  chest: 'empuje_horizontal',
  lats: 'traccion_vertical',
  'middle back': 'traccion_horizontal',
  'lower back': 'extension_columna',
  traps: 'elevacion_escapular',
  shoulders: 'empuje_vertical',
  biceps: 'flexion_codo',
  triceps: 'extension_codo',
  forearms: 'antebrazo_agarre',
  abdominals: 'core_estabilidad',
  quadriceps: 'dominante_rodilla',
  hamstrings: 'flexion_rodilla',
  glutes: 'extension_cadera',
  calves: 'flexion_plantar',
  abductors: 'abduccion_cadera',
  adductors: 'aduccion_cadera',
};

/** Excepciones por equipo: en máquina el cuádriceps suele ser extensión; con peso libre el isquio es bisagra de cadera. */
const PATTERN_BY_MUSCLE_AND_EQUIPMENT: Record<string, Partial<Record<OwnExerciseInput['equipment'], string>>> = {
  quadriceps: { machine: 'extension_rodilla' },
  hamstrings: { barbell: 'dominante_cadera', dumbbell: 'dominante_cadera', kettlebells: 'dominante_cadera' },
};

/** Devuelve un código de MOVEMENT_PATTERNS, o null si no hay propuesta razonable (p. ej. cuello). */
export function suggestPattern(primaryMuscle: string, equipment?: string): string | null {
  const byEquipment = PATTERN_BY_MUSCLE_AND_EQUIPMENT[primaryMuscle] as Record<string, string> | undefined;
  const code = (equipment ? byEquipment?.[equipment] : undefined) ?? PATTERN_BY_MUSCLE[primaryMuscle];
  return code && PATTERN_BY_CODE.has(code) ? code : null;
}
