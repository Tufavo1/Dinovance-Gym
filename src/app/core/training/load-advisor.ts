import type { Exercise } from '../models';
import { patternOf } from '../routine/rules';
import type { StrengthMarks } from '../models';
import { LIFT_GROUPS, markE1rm } from './benchmarks';
import { loadFor, pctOf1RM } from './strength-math';
import { isRecentManualOneRm, type ManualOneRm, type OneRmSource } from './one-rm';

/**
 * Carga de PARTIDA para ENTRENAR (no para competir): la primera vez que se hace un ejercicio. Siempre
 * conservadora: e1RM estimado desde la marca de fuerza declarada o, sin ella, desde el peso corporal, sexo,
 * experiencia y edad, con un margen extra. La persona ajusta tras la primera serie según su RIR.
 * Con registros propios la carga la propone el motor adaptativo (`engine/advice.ts`), no este módulo.
 */

export type LoadMode = 'total' | 'mancuerna' | 'contrapeso' | 'corporal' | 'tiempo';

export interface LoadAdvice {
  kg: number | null;
  mode: LoadMode;
  step: number;
  /** Explicación de una línea. */
  reason: string;
  /**
   * De dónde sale el número: de una marca de fuerza que la persona declaró, o de una estimación poblacional por peso corporal (que NO es un dato suyo).
   */
  basis?: 'marca' | 'estimacion' | 'manual';
  /** Origen del 1RM de referencia: el que anotó la persona o el estimado. Solo en cargas con peso. */
  source?: OneRmSource;
}

export interface LoadAthlete {
  bodyweightKg: number | null;
  gender: string | null;
  rank: number;
  beginner: boolean;
  senior: boolean;
  cautious: boolean;
  /** Marcas de fuerza (PR) de la persona: si existen, reemplazan la estimación por peso corporal. */
  marks?: StrengthMarks;
}

export interface LoadTarget {
  reps_min: number;
  reps_max: number;
}

/** RIR objetivo: principiantes y personas con precauciones dejan más margen. */
export function rirTarget(a: Pick<LoadAthlete, 'beginner' | 'cautious'>): [number, number] {
  return a.beginner || a.cautious ? [2, 3] : [1, 2];
}

const LOWER = new Set([
  'sentadilla',
  'prensa',
  'zancada',
  'bisagra',
  'puente_gluteo',
  'extension_cuadriceps',
  'curl_femoral',
  'abductor',
  'aductor',
  'pantorrilla',
]);

/** Fracción del peso corporal que mueve un hombre principiante para ~10 repeticiones al fallo. */
const RATIOS: Record<string, { total?: number; maquina?: number; mancuerna?: number }> = {
  sentadilla: { total: 0.5, maquina: 0.6, mancuerna: 0.15 },
  prensa: { total: 1.0, maquina: 1.0 },
  zancada: { total: 0.3, mancuerna: 0.1 },
  bisagra: { total: 0.5, mancuerna: 0.15 },
  puente_gluteo: { total: 0.5, maquina: 0.5 },
  extension_cuadriceps: { maquina: 0.3 },
  curl_femoral: { maquina: 0.25 },
  abductor: { maquina: 0.35 },
  aductor: { maquina: 0.3 },
  pantorrilla: { maquina: 0.5, total: 0.4, mancuerna: 0.15 },
  press_pecho: { total: 0.4, maquina: 0.4, mancuerna: 0.12 },
  press_inclinado: { total: 0.33, maquina: 0.33, mancuerna: 0.1 },
  aperturas: { maquina: 0.2, mancuerna: 0.06 },
  press_hombro: { total: 0.25, maquina: 0.25, mancuerna: 0.08 },
  elevacion_lateral: { maquina: 0.05, mancuerna: 0.04 },
  elevacion_frontal: { maquina: 0.05, mancuerna: 0.05 },
  deltoide_posterior: { maquina: 0.1, mancuerna: 0.04 },
  jalon: { maquina: 0.45 },
  remo: { total: 0.4, maquina: 0.4, mancuerna: 0.15 },
  encogimiento: { total: 0.4, maquina: 0.4, mancuerna: 0.15 },
  curl: { total: 0.15, maquina: 0.12, mancuerna: 0.06 },
  curl_martillo: { maquina: 0.12, mancuerna: 0.07 },
  curl_predicador: { total: 0.12, maquina: 0.12, mancuerna: 0.05 },
  pushdown: { maquina: 0.15 },
  extension_triceps: { total: 0.12, maquina: 0.12, mancuerna: 0.06 },
  crunch: { maquina: 0.2 },
};
const DEFAULT_RATIO = { total: 0.2, maquina: 0.2, mancuerna: 0.06 };

const isPullUp = (name: string) => /pull-?ups?|chin-?up/i.test(name);

export function loadModeOf(ex: Exercise, timed: boolean, assisted: boolean): LoadMode {
  if (timed || ex.category === 'stretching' || ex.category === 'cardio') return 'tiempo';
  if (isPullUp(ex.name)) return assisted ? 'contrapeso' : 'corporal';
  if (!ex.equipment || ex.equipment === 'body only') return 'corporal';
  if (ex.equipment === 'dumbbell' || ex.equipment === 'kettlebells') return 'mancuerna';
  return 'total';
}

export function loadStep(mode: LoadMode, kg: number): number {
  if (mode === 'mancuerna') return kg < 10 ? 1 : 2;
  if (mode === 'contrapeso') return 5;
  return 2.5;
}

function roundTo(kg: number, step: number): number {
  return Math.max(step, Math.round(kg / step) * step);
}

export function adviseLoad(
  ex: Exercise,
  target: LoadTarget,
  athlete: LoadAthlete,
  opts: {
    timed?: boolean;
    assisted?: boolean;
    /** 1RM manual de ESTE ejercicio; se usa si tiene 12 semanas o menos respecto de `today`. */
    manualOneRm?: ManualOneRm | null;
    today?: Date | string;
  } = {},
): LoadAdvice {
  const mode = loadModeOf(ex, !!opts.timed, !!opts.assisted);
  const bw = athlete.bodyweightKg ?? (athlete.gender === 'femenino' ? 60 : 70);
  const [rirLow] = rirTarget(athlete);

  if (mode === 'tiempo') return { kg: null, mode, step: 0, reason: '' };
  if (mode === 'corporal') {
    return { kg: null, mode, step: 0, reason: 'Con tu peso corporal. Si te sobran muchas, hazlas más lento.' };
  }

  const pattern = patternOf(ex.name, 'otro');

  // ---- Contrapeso (dominadas asistidas): menos asistencia = más difícil ----
  if (mode === 'contrapeso') {
    const assist = athlete.beginner ? 0.6 : athlete.rank >= 2 ? 0.25 : 0.4;
    const extra = athlete.gender === 'femenino' ? 0.1 : 0;
    return {
      kg: roundTo(bw * Math.min(0.8, assist + extra), 5),
      mode,
      step: 5,
      reason: 'Asistencia de partida. Si te sobran repeticiones, bájala.',
    };
  }

  // ---- 1RM manual reciente: es la referencia, antes que cualquier estimación ----
  if (isRecentManualOneRm(opts.manualOneRm, opts.today ?? new Date())) {
    const manual = opts.manualOneRm;
    const step = loadStep(mode, manual.kg);
    let kg = roundTo(loadFor(manual.kg, target.reps_max, rirLow) * 0.95, step); // mismo margen que con una marca propia
    if (ex.equipment === 'barbell' && !/smith/i.test(ex.name)) kg = Math.max(20, kg);
    return {
      kg,
      mode,
      step,
      reason: 'Calculado con tu 1RM manual. Ajústalo tras la 1.ª serie.',
      basis: 'manual',
      source: 'manual',
    };
  }

  // ---- Primera vez: e1RM estimado desde el perfil ----
  const kind = mode === 'mancuerna' ? 'mancuerna' : ex.equipment === 'barbell' ? 'total' : 'maquina';

  const lower = LOWER.has(pattern);
  const sex =
    athlete.gender === 'femenino' ? (lower ? 0.75 : 0.55) : athlete.gender === 'masculino' ? 1 : lower ? 0.85 : 0.7;
  const level = athlete.beginner ? 1 : athlete.rank >= 2 ? 1.7 : 1.35;
  const age = athlete.senior ? 0.75 : 1;
  const care = athlete.cautious ? 0.85 : 1;

  const baseTenRm = (pat: string, k: 'total' | 'maquina' | 'mancuerna') => {
    const rr = RATIOS[pat] ?? DEFAULT_RATIO;
    const rt = rr[k] ?? rr.total ?? rr.maquina ?? DEFAULT_RATIO[k];
    return bw * rt * sex * level * age * care;
  };
  let tenRm = baseTenRm(pattern, kind);

  // Con marcas propias (PR), el peso parte de lo que la persona ya levanta: se compara su 10RM
  // real con el que la fórmula supone para ese levantamiento y se escala el patrón relacionado.
  let personal = false;
  const refs = (LIFT_GROUPS[pattern] ?? []).filter((l) => markE1rm(athlete.marks?.[l]) !== null);
  if (refs.length > 0) {
    const factors = refs.map((l) => {
      const mine = (markE1rm(athlete.marks?.[l])! * pctOf1RM(10)) / 100;
      return mine / baseTenRm(l, 'total');
    });
    const f = factors.reduce((a, b) => a + b, 0) / factors.length;
    tenRm *= Math.min(3, Math.max(0.5, f));
    personal = true;
  }
  const estimated1rm = tenRm / (pctOf1RM(10) / 100);
  let kg = loadFor(estimated1rm, target.reps_max, rirLow) * (personal ? 0.95 : 0.9); // margen la primera vez

  const step = loadStep(mode, kg);
  kg = roundTo(kg, step);
  if (ex.equipment === 'barbell' && !/smith/i.test(ex.name)) kg = Math.max(20, kg); // barra olímpica
  return {
    kg,
    mode,
    step,
    reason: personal
      ? 'Calculado con tu marca de fuerza. Ajústalo tras la 1.ª serie.'
      : 'Es un peso de partida: si la 1.ª serie se siente muy fácil o muy difícil, ajústalo.',
    basis: personal ? 'marca' : 'estimacion',
    source: 'estimado',
  };
}

/**
 * Ajuste en vivo entre series (autorregulación): si el RIR real se aleja del objetivo,
 * sugiere cambiar el peso de la siguiente serie. Devuelve los kg a sumar (negativo = bajar).
 */
export function adjustAfterSet(rir: number, target: [number, number], mode: LoadMode, kg: number): number {
  if (mode === 'tiempo' || mode === 'corporal') return 0;
  const step = loadStep(mode, kg);
  const dir = mode === 'contrapeso' ? -1 : 1;
  if (rir < target[0]) return -dir * step; // más pesado de lo previsto
  if (rir > target[1]) return dir * step; // más liviano de lo previsto
  return 0;
}
