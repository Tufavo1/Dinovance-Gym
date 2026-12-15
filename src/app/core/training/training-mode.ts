import type { TrainingMode } from '../models';
import type { ProgressionAction, ProgressionAdvice } from '../progression/progression';
import type { LoadMode } from './load-advisor';
import type { PlanItem } from '../manual/manual-plan';
import { defaultRirFor, toManualExercise } from '../manual/manual-prescription';
import type { AthleteProfile } from '../routine/athlete-profile';
import type { GeneratedExercise } from '../routine/generator';

/**
 * Modos de entrenamiento "básico" y "avanzado". TypeScript puro.
 *
 * Los dos modos usan EL MISMO motor (generador, prescripción, adaptación, progresión, seguridad). Solo cambian
 * la interfaz y qué se puede editar. Ningún modo cambia validaciones, bloqueos ni límites. Todo lo que el
 * modo básico simplifica se traduce aquí a los mismos valores que el motor ya entiende (RIR, sRPE, dirección
 * de la carga), de modo que lo que se guarda es idéntico al del modo avanzado.
 */

export type { TrainingMode };
export const TRAINING_MODES: readonly TrainingMode[] = ['basico', 'avanzado'];
export const TRAINING_MODE_LABELS: Record<TrainingMode, string> = { basico: 'Básico', avanzado: 'Avanzado' };

export const isTrainingMode = (v: unknown): v is TrainingMode => v === 'basico' || v === 'avanzado';

/**
 * Modo que se propone al crear el perfil por primera vez, según la experiencia del cuestionario
 * (`nunca` | `principiante` | `intermedio` | `avanzado`). Sin dato conocido: básico (lo más simple).
 */
export function proposeMode(experience: string | null | undefined): TrainingMode {
  return experience === 'intermedio' || experience === 'avanzado' ? 'avanzado' : 'basico';
}

// ---------------------------------------------------------------- Visibilidad

/** Qué muestra la interfaz en cada modo. La UI consume estas banderas; nunca compara el modo. */
export interface ModeVisibility {
  /** Repeticiones en reserva (objetivo y registro). */
  showRir: boolean;
  /** Esfuerzo percibido numérico (RPE / sRPE 1-10). */
  showRpe: boolean;
  /** 1RM estimado y % del 1RM. */
  showOneRm: boolean;
  /** Tipo de serie (top set / back-off / aproximación). */
  showSetKinds: boolean;
  /** Porcentaje de carga (load_pct) de las series. */
  showLoadPct: boolean;
  /** Volumen semanal por músculo. */
  showWeeklyVolume: boolean;
  /** Informe semanal completo (si no, el resumen corto). */
  showFullReport: boolean;
  /** Cómo se registra el esfuerzo de una serie: 3 botones simples o RIR 0-4. */
  effortInput: 'simple' | 'rir';
  /** Cómo se califica la sesión: 5 caritas o escala 1-10. */
  sessionFeel: 'faces' | 'scale';
  /** Campos avanzados del creador manual (RIR objetivo, drop set, notas por ejercicio). */
  manualAdvancedFields: boolean;
  /** Formulario completo al crear un ejercicio propio (si no, el corto). */
  ownExerciseFullForm: boolean;
  /** Indicación de carga: 'cue' = sube / mantén / baja; 'detail' = kilos y razón completa. */
  loadAdvice: 'cue' | 'detail';
}

const ADVANCED: ModeVisibility = {
  showRir: true,
  showRpe: true,
  showOneRm: true,
  showSetKinds: true,
  showLoadPct: true,
  showWeeklyVolume: true,
  showFullReport: true,
  effortInput: 'rir',
  sessionFeel: 'scale',
  manualAdvancedFields: true,
  ownExerciseFullForm: true,
  loadAdvice: 'detail',
};

const BASIC: ModeVisibility = {
  showRir: false,
  showRpe: false,
  showOneRm: false,
  showSetKinds: false,
  showLoadPct: false,
  showWeeklyVolume: false,
  showFullReport: false,
  effortInput: 'simple',
  sessionFeel: 'faces',
  manualAdvancedFields: false,
  ownExerciseFullForm: false,
  loadAdvice: 'cue',
};

export const visibilityFor = (mode: TrainingMode): ModeVisibility =>
  mode === 'basico' ? { ...BASIC } : { ...ADVANCED };

// ---------------------------------------------------------------- Esfuerzo simple -> RIR

export type Effort = 'facil' | 'justo' | 'limite';

export interface EffortOption {
  value: Effort;
  label: string;
  /** RIR que se registra (el mismo que habría ingresado la persona en modo avanzado). */
  rir: number;
}

/** Fácil = sobraban 4 o más; Justo = 2; Al límite = 0. */
export const EFFORT_OPTIONS: readonly EffortOption[] = [
  { value: 'facil', label: 'Fácil', rir: 4 },
  { value: 'justo', label: 'Justo', rir: 2 },
  { value: 'limite', label: 'Al límite', rir: 0 },
];

const EFFORT_RIR: Record<Effort, number> = { facil: 4, justo: 2, limite: 0 };

export const rirFromEffort = (effort: Effort): number => EFFORT_RIR[effort];

export const effortLabel = (effort: Effort): string => EFFORT_OPTIONS.find((o) => o.value === effort)!.label;

/**
 * Cómo mostrar en modo básico un RIR ya registrado (p. ej. el historial hecho en modo avanzado):
 * 3 o más -> Fácil, 1 y 2 -> Justo, 0 -> Al límite. Solo para mostrar; no cambia el dato guardado.
 */
export function effortFromRir(rir: number): Effort {
  return rir >= 3 ? 'facil' : rir >= 1 ? 'justo' : 'limite';
}

// ---------------------------------------------------------------- 5 caritas -> sRPE

export interface FaceOption {
  /** 1 = muy suave ... 5 = máximo. */
  value: 1 | 2 | 3 | 4 | 5;
  label: string;
  /** sRPE (1-10) que se guarda en session_rpe. */
  srpe: number;
}

/**
 * Tabla pareja carita -> sRPE de Foster. Cada carita cubre dos valores de la escala y se guarda el
 * superior, que coincide con las etiquetas de la pantalla de entrenamiento (1-2 Muy suave, 3-4 Suave,
 * 5-6 Moderado, 7-8 Duro, 9-10 Muy duro / Máximo):
 *   1 -> 2 (Muy suave), 2 -> 4 (Suave), 3 -> 6 (Moderado), 4 -> 8 (Duro), 5 -> 10 (Máximo).
 */
export const FACE_OPTIONS: readonly FaceOption[] = [
  { value: 1, label: 'Muy suave', srpe: 2 },
  { value: 2, label: 'Suave', srpe: 4 },
  { value: 3, label: 'Moderado', srpe: 6 },
  { value: 4, label: 'Duro', srpe: 8 },
  { value: 5, label: 'Máximo', srpe: 10 },
];

export function srpeFromFace(face: number): number {
  const f = FACE_OPTIONS.find((o) => o.value === face);
  if (!f) throw new RangeError(`Carita no válida: ${face}`);
  return f.srpe;
}

/** Carita (1-5) que corresponde a un sRPE 1-10 ya registrado; null si no es un entero entre 1 y 10. */
export function faceFromSrpe(srpe: number | null | undefined): FaceOption['value'] | null {
  if (srpe === null || srpe === undefined || !Number.isInteger(srpe) || srpe < 1 || srpe > 10) return null;
  return Math.ceil(srpe / 2) as FaceOption['value'];
}

// ---------------------------------------------------------------- Indicación de carga

export type LoadCue = 'sube' | 'mantén' | 'baja';
export const LOAD_CUE_LABELS: Record<LoadCue, string> = {
  sube: 'Sube un poco el peso',
  mantén: 'Mantén el peso',
  baja: 'Baja un poco el peso',
};

const ACTION_CUE: Record<ProgressionAction, LoadCue | null> = {
  subir: 'sube',
  mantener: 'mantén',
  bajar: 'baja',
  // Sube repeticiones con la misma carga.
  progresar_reps: 'mantén',
  sin_datos: null,
};

/**
 * Recomendación de progresión -> indicación sin porcentajes ni kilos. Null si no hay datos suficientes
 * (la UI no muestra nada en ese caso).
 */
export function loadCue(advice: Pick<ProgressionAdvice, 'action'> | null | undefined): LoadCue | null {
  return advice ? ACTION_CUE[advice.action] : null;
}

/**
 * Ajuste en vivo entre series (`adjustAfterSet` de load-advisor, en kg a sumar al campo de carga) ->
 * indicación. En ejercicios con contrapeso (asistidos) sumar kg es ayudar más, es decir, bajar la carga real.
 */
export function loadCueFromDelta(deltaKg: number, mode: LoadMode): LoadCue {
  const effective = mode === 'contrapeso' ? -deltaKg : deltaKg;
  return effective > 0 ? 'sube' : effective < 0 ? 'baja' : 'mantén';
}

// ---------------------------------------------------------------- Drop set

/** Etiqueta del drop set en modo básico (el modo avanzado sigue diciendo "drop set"). */
export const DROP_LABEL_BASIC = 'Serie extra: baja el peso y sigue sin descanso';

// ---------------------------------------------------------------- Creador manual

/**
 * Ejercicio del creador manual tal como se guarda en cada modo. En básico no hay RIR elegido ni drop set:
 * `rir: null` hace que al guardar se asigne el del generador (`defaultRirFor`, que sale de `rirTarget`) y
 * `drop: false`. En avanzado el ejercicio no se toca. Las demás reglas (topes por día y por músculo, seguridad)
 * no dependen del modo.
 */
export function manualItemForMode(mode: TrainingMode, item: PlanItem): PlanItem {
  return mode === 'basico' ? { ...item, rir: null, drop: false } : item;
}

/** Conversión final al formato de la rutina, aplicando las reglas del modo. */
export function toManualExerciseForMode(mode: TrainingMode, item: PlanItem, p: AthleteProfile): GeneratedExercise {
  return toManualExercise(manualItemForMode(mode, item), p);
}

/** RIR que se asignará automáticamente a un ejercicio del creador manual (null si no aplica). */
export const autoManualRir = defaultRirFor;
