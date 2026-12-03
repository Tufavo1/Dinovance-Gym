/**
 * Volumen fraccional (R-02). TypeScript puro y determinista.
 *
 * Una serie efectiva cuenta 1 para el músculo principal del ejercicio y 0,5 para cada grupo en
 * el que solo trabaja como secundario. Es la ÚNICA fuente de este cálculo: la usan el ajuste de
 * volumen del generador y las pruebas de propiedades.
 */

export interface VolumeExercise {
  name: string;
  category: string | null;
  primary_muscles: string[];
  secondary_muscles: string[];
}

/** Grupos grandes con rango semanal propio (R-02). */
export const BIG_GROUPS: Record<string, string[]> = {
  chest: ['chest'],
  back: ['lats', 'middle back'],
  quadriceps: ['quadriceps'],
  hamstrings: ['hamstrings'],
  glutes: ['glutes'],
  shoulders: ['shoulders'],
};

/** Nombre (clave estable en español) de cada grupo grande, para avisos y notas. */
export const BIG_GROUP_LABEL: Record<string, string> = {
  chest: 'pecho',
  back: 'espalda',
  quadriceps: 'cuadriceps',
  hamstrings: 'isquios',
  glutes: 'gluteos',
  shoulders: 'hombros',
};

export type VolumeWarningReason = 'tiempo' | 'dias' | 'lesion' | 'objetivo';

export interface VolumeWarning {
  group: string;
  sets: number;
  min: number;
  reason: VolumeWarningReason;
}

/** Objetivos de cobertura mínima semanal (>= COVERAGE_MIN_SETS series fraccionales). */
export const COVERAGE_MIN_SETS = 2;
export const COVERAGE: Record<
  string,
  { direct: (e: VolumeExercise) => boolean; indirect?: (e: VolumeExercise) => boolean; lower: boolean }
> = {
  hamstrings: { direct: (e) => e.primary_muscles.includes('hamstrings'), lower: true },
  adductors: { direct: (e) => e.primary_muscles.includes('adductors'), lower: true },
  abductors: { direct: (e) => e.primary_muscles.includes('abductors'), lower: true },
  calves: { direct: (e) => e.primary_muscles.includes('calves'), lower: true },
  rear_delts: { direct: (e) => /rear delt|reverse fly|face pull/i.test(e.name), lower: false },
  abdominals: {
    direct: (e) => e.primary_muscles.includes('abdominals'),
    indirect: (e) => e.secondary_muscles.includes('abdominals'),
    lower: false,
  },
};

const isWork = (e: VolumeExercise) => e.category !== 'stretching' && e.category !== 'cardio';

/** Peso de una serie de este ejercicio para un grupo de músculos: 1, 0,5 o 0. */
export function setWeight(e: VolumeExercise, muscles: string[]): number {
  if (!isWork(e)) return 0;
  if (e.primary_muscles.some((m) => muscles.includes(m))) return 1;
  if (e.secondary_muscles.some((m) => muscles.includes(m))) return 0.5;
  return 0;
}

/** Series fraccionales de un conjunto de ejercicios para un grupo de músculos. */
export function fractionalSets(
  items: { exercise_id: string; sets: number }[],
  byId: Map<string, VolumeExercise>,
  muscles: string[],
): number {
  let total = 0;
  for (const it of items) {
    const e = byId.get(it.exercise_id);
    if (e) total += it.sets * setWeight(e, muscles);
  }
  return total;
}

/** Series fraccionales para un objetivo de cobertura. */
export function coverageSets(
  items: { exercise_id: string; sets: number }[],
  byId: Map<string, VolumeExercise>,
  key: string,
): number {
  const c = COVERAGE[key];
  let total = 0;
  for (const it of items) {
    const e = byId.get(it.exercise_id);
    if (!e || !isWork(e)) continue;
    if (c.direct(e)) total += it.sets;
    else if (c.indirect?.(e)) total += it.sets * 0.5;
  }
  return total;
}
