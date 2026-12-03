import type { HealthProfile } from '../models';
import { repsRest, type ExerciseRole } from '../prescription/set-plan';

/**
 * Reglas de programación basadas en evidencia. Cada número viene de un meta-análisis o de los
 * marcos de Helms (pirámide), Israetel (MEV/MAV/MRV), Schoenfeld (volumen, frecuencia, carga),
 * Wolf / Androulakis-Korakakis (dosis mínima, recorrido) y Mentzer (alta intensidad).
 * Ver references.ts para las citas.
 */

export type Approach = 'equilibrado' | 'alta_intensidad' | 'alto_volumen';

export interface ProgrammeInput {
  rank: number;
  beginner: boolean;
  cautious: boolean;
  poorSleep: boolean;
  highStress: boolean;
  approach: Approach;
  nutrition: string;
  goal: string;
  styles: string[];
  minutes: number;
  daysPerWeek: number;
}

export interface Programme {
  approach: Approach;
  /** Series semanales objetivo por músculo grande (rango). */
  weeklySets: [number, number];
  /** Máximo de series por ejercicio. */
  maxSetsPerExercise: number;
  /** Repeticiones en reserva objetivo en las series de trabajo. */
  rir: [number, number];
  /** Días de entrenamiento recomendados como máximo para este enfoque. */
  maxDays: number;
  /** Máximo de ejercicios por día. */
  maxExercises: number;
  /** Semanas de acumulación antes de una descarga. */
  mesocycleWeeks: number;
}

export function approachOf(health: Pick<HealthProfile, 'training_approach'>): Approach {
  const a = health.training_approach;
  return a === 'alta_intensidad' || a === 'alto_volumen' ? a : 'equilibrado';
}

/**
 * Decide el programa. Las personas principiantes o con precauciones nunca reciben alta
 * intensidad (llegar al fallo con técnica nueva no aporta y sube el riesgo).
 */
export function programmeFor(i: ProgrammeInput): Programme {
  let approach = i.approach;
  if (approach === 'alta_intensidad' && (i.beginner || i.cautious)) approach = 'equilibrado';
  if (approach === 'alto_volumen' && (i.beginner || i.cautious)) approach = 'equilibrado';

  // Base según nivel (Schoenfeld 2017: ≥10 series/semana rinden más; principiantes crecen con menos).
  let weeklySets: [number, number] = i.beginner ? [6, 10] : i.rank >= 2 ? [12, 18] : [10, 14];
  let maxSetsPerExercise = i.beginner ? 3 : 4;
  let rir: [number, number] = i.beginner || i.cautious ? [2, 3] : i.rank >= 2 ? [0, 2] : [1, 2];
  let maxExercises = 10;
  let maxDays = 6;
  let mesocycleWeeks = i.beginner ? 8 : 5;

  if (approach === 'alta_intensidad') {
    // Mentzer / Androulakis-Korakakis: dosis mínima efectiva, series duras y mucha recuperación.
    weeklySets = [4, 8];
    maxSetsPerExercise = 2;
    rir = [0, 1];
    maxExercises = 7;
    maxDays = 3;
    mesocycleWeeks = 6;
  } else if (approach === 'alto_volumen') {
    weeklySets = [Math.min(weeklySets[0] + 4, 16), Math.min(weeklySets[1] + 4, 22)];
    maxSetsPerExercise = 5;
    maxExercises = 11;
  }

  // Recuperación: dormir poco, estrés alto o déficit calórico recortan el volumen tolerable.
  let cut = 0;
  if (i.poorSleep) cut += 2;
  if (i.highStress) cut += 2;
  if (i.nutrition === 'deficit') cut += 1;
  if (i.nutrition === 'superavit' && !i.beginner) cut -= 1;
  if (cut !== 0) weeklySets = [Math.max(4, weeklySets[0] - cut), Math.max(6, weeklySets[1] - cut)];

  // Poco tiempo: priorizar compuestos y acotar ejercicios (Iversen 2021).
  if (i.minutes <= 30) maxExercises = Math.min(maxExercises, 5);
  else if (i.minutes <= 45) maxExercises = Math.min(maxExercises, 7);

  return { approach, weeklySets, maxSetsPerExercise, rir, maxDays, maxExercises, mesocycleWeeks };
}

/**
 * Rango semanal de series fraccionales por grupo grande (R-02): principiante 6-10, intermedio 10-16,
 * avanzado 12-20. Con cautela o recuperación insuficiente se apunta al extremo bajo.
 * Fuente única: la usan el generador y el creador manual.
 */
export function bigGroupRange(o: {
  rank: number;
  beginner: boolean;
  cautious: boolean;
  poorSleep: boolean;
  goal?: string;
}): [number, number] {
  // Resistencia: el volumen de fuerza no es el objetivo (4-12 series por grupo).
  if (o.goal === 'resistencia') return [4, 12];
  const [lo, hi]: [number, number] = o.beginner ? [6, 10] : o.rank >= 2 ? [12, 20] : [10, 16];
  return o.cautious || o.poorSleep ? [lo, lo + Math.floor((hi - lo) / 2)] : [lo, hi];
}

/** Rango de series semanales útiles por músculo (orientativo: Israetel MEV a MAV; Schoenfeld 2017). */
const BASE_RANGE: Record<string, [number, number]> = {
  chest: [8, 16],
  lats: [8, 16],
  'middle back': [6, 14],
  shoulders: [8, 16],
  biceps: [6, 14],
  triceps: [6, 14],
  quadriceps: [8, 14],
  hamstrings: [6, 12],
  glutes: [6, 14],
  calves: [6, 12],
  abdominals: [6, 14],
};

export function weeklyRange(muscle: string, programme: Programme): [number, number] | null {
  const base = BASE_RANGE[muscle];
  if (!base) return null;
  // Escala el rango base (pensado para un intermedio: 10 a 14 series) al programa de la persona.
  const lo = Math.max(3, Math.round((base[0] * programme.weeklySets[0]) / 10));
  const hi = Math.max(lo + 2, Math.round((base[1] * programme.weeklySets[1]) / 14));
  return [lo, hi];
}

export const MUSCLE_LABEL_ES: Record<string, string> = {
  chest: 'Pecho',
  lats: 'Dorsales',
  'middle back': 'Espalda media',
  shoulders: 'Hombros',
  biceps: 'Bíceps',
  triceps: 'Tríceps',
  quadriceps: 'Cuádriceps',
  hamstrings: 'Isquiotibiales',
  glutes: 'Glúteos',
  calves: 'Pantorrillas',
  abdominals: 'Abdomen',
};

export const TRACKED_MUSCLES = Object.keys(MUSCLE_LABEL_ES);

/** Proteína diaria (g): 1,6 a 2,2 g/kg (Morton 2018); en déficit 2,0 a 2,4 g/kg (Helms 2014). */
export function proteinTarget(weightKg: number | null, nutrition: string | null | undefined): [number, number] | null {
  if (!weightKg || weightKg < 30) return null;
  const [lo, hi] = nutrition === 'deficit' ? [2.0, 2.4] : [1.6, 2.2];
  return [Math.round(weightKg * lo), Math.round(weightKg * hi)];
}

/** Ejercicios que cargan el músculo en posición alargada (Maeo, Wolf, Nippard): se prefieren. */
export const LENGTHENED_BIAS =
  /overhead.*(tricep|extension)|incline.*curl|seated leg curl|romanian|stiff|preacher|fly|flye|butterfly|crossover|pulldown|pullover|hack squat|leg press|split squat|lunge|full squat|front squat|hip thrust|glute bridge/i;

/** Series, reps y descanso base según el rol del ejercicio y el objetivo (Schoenfeld 2016, 2017, 2021). */
export interface Scheme {
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
}

/**
 * Las series salen del programa (enfoque y máximo por ejercicio); las repeticiones y el descanso
 * salen de la tabla única `prescription/set-plan.ts` (`repsRest`).
 */
export function scheme(opts: {
  role: ExerciseRole;
  goal: string;
  styles: string[];
  programme: Programme;
  beginner: boolean;
  rank: number;
  calves?: boolean;
}): Scheme {
  const { role, goal, styles, programme, beginner } = opts;
  const compound = role === 'compuesto_principal' || role === 'compuesto_secundario';
  const strength = styles.includes('fuerza') || goal === 'fuerza';
  const cap = programme.maxSetsPerExercise;
  const baseSets = programme.approach === 'alta_intensidad' ? 2 : programme.approach === 'alto_volumen' ? 4 : 3;
  let sets = Math.min(cap, baseSets);
  // Fuerza: más series en básicos (4) y menos en accesorios (3), con el tope del programa.
  if (strength) sets = compound ? Math.min(cap, programme.approach === 'alta_intensidad' ? 2 : 4) : Math.min(cap, 3);
  const kind = strength ? 'fuerza' : goal === 'resistencia' ? 'resistencia' : 'hipertrofia';
  const { reps, rest } = repsRest(role, kind, beginner, opts.calves);
  return { sets, reps_min: reps[0], reps_max: reps[1], rest_seconds: rest };
}
