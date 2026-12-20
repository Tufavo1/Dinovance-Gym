import { volumeKeyName } from '../anatomy/muscles';
import { formatDecimal, plural } from '../format-number';
import {
  harderDirection,
  incrementFor,
  isMass,
  nextAvailableLoad,
  toKg,
  type LoadSettings,
  type LoadUnit,
} from '../progression/load-units';
import type { ExerciseSession, ProgressionAdvice, ProgressionTarget, RecordedSet } from '../progression/progression';
import { isRecentManualOneRm, type ManualOneRm } from '../training/one-rm';
import { loadFor, pctOf1RM } from '../training/strength-math';
import { mondayOfWeek } from './recovery-over-week';

/**
 * Decisión semanal por reglas: qué subir (peso, repeticiones o series), qué mantener y qué bajar.
 *
 * Función pura y determinista: mismos datos, misma salida. No inventa datos: si faltan esfuerzos
 * (repeticiones en reserva) devuelve `sin_datos` e indica qué falta. Las referencias de cada regla
 * están en `evidence/references.ts` (ids en `evidence`).
 *
 * Reglas, en orden de prioridad:
 *  1. Descarga: dos o más señales de fatiga a la vez. Anula toda subida.
 *  2. Molestia en la zona del ejercicio: no se sube nada.
 *  3. «Te quedó liviano»: la mayoría de las series con 2 o más repeticiones en reserva sobre el objetivo.
 *     Salto de carga mayor al normal (mínimo 2 saltos del equipo, máximo 10 %). Si la carga no puede
 *     subir: repeticiones dentro del rango, lastre, una serie más o una variante más difícil.
 *  4. Si no, se usa la recomendación base del motor (subir, repeticiones, mantener, bajar).
 *  5. Series por músculo: sube 1 si progresa o lleva 2 o más semanas estancado, recupera bien y está
 *     bajo el máximo del rango. Baja 1 o 2 con fatiga, bajada de rendimiento o sobre el máximo, sin bajar
 *     nunca del mínimo del rango. Tope de +1 serie por músculo y +2 por sesión.
 *  6. Nunca se sube peso y series del mismo ejercicio en la misma semana.
 */

export type WeeklyAction =
  | 'subir_peso'
  | 'subir_reps'
  | 'subir_series'
  | 'bajar_series'
  | 'mantener'
  | 'bajar_peso'
  | 'descarga'
  | 'cambiar_ejercicio'
  | 'sin_datos';

export type Confidence = 'alta' | 'media' | 'baja';

/** Cantidades siempre positivas: la dirección la da la acción. */
export interface WeeklyAmount {
  /** Cambio de carga en kilos (solo si la unidad es kg o lb). */
  kg?: number;
  reps?: number;
  sets?: number;
  /** Cambio de carga en la unidad del ejercicio (kg, lb, niveles, placas). */
  delta?: number;
  unit?: LoadUnit;
  /** Carga propuesta para la próxima sesión, en la unidad del ejercicio. */
  load?: number;
}

export interface WeeklyReason {
  code: string;
  /** Una frase corta, sin siglas ni símbolos. */
  text: string;
  /** Explicación breve en lenguaje simple. */
  detail: string;
  /** Dato técnico con siglas (RIR), solo para el modo avanzado. */
  technical?: string;
}

export type EffortLevel = 'liviano' | 'justo' | 'pesado' | 'sin_datos';

export interface ExerciseRecommendation {
  exerciseId: string;
  name: string;
  muscle: string | null;
  action: WeeklyAction;
  amount?: WeeklyAmount;
  reason: WeeklyReason;
  evidence: string[];
  confidence: Confidence;
  /** Cómo fue el esfuerzo de la semana frente al objetivo. */
  effort: EffortLevel;
  /** Qué hacer, en pocas palabras (sin el nombre): «sube 2,5 kg». */
  phrase: string;
  dayIndex?: number;
}

export interface MuscleRecommendation {
  muscleKey: string;
  name: string;
  action: 'subir_series' | 'bajar_series' | 'mantener' | 'descarga' | 'sin_datos';
  amount?: { sets: number };
  /** Ejercicio donde se aplica el cambio de series. */
  exerciseId: string | null;
  weeklySets: number;
  range: [number, number] | null;
  reason: WeeklyReason;
  evidence: string[];
  confidence: Confidence;
  phrase: string;
}

export interface WeeklyRecommendations {
  weekStart: string;
  deload: boolean;
  exercises: ExerciseRecommendation[];
  muscles: MuscleRecommendation[];
}

export interface WeeklyExerciseInput {
  exerciseId: string;
  name: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  /** Zonas del cuerpo que trabaja (para cruzarlas con las molestias). */
  areas?: string[];
  isolation: boolean;
  /** Se puede añadir lastre (peso corporal con cinturón o chaleco). */
  canAddWeight?: boolean;
  target: ProgressionTarget;
  settings: LoadSettings;
  /** Sesiones de este ejercicio, de la más antigua a la más reciente (las 4 semanas previas y la actual). */
  sessions: ExerciseSession[];
  /** Recomendación base del motor (`ExerciseReport.advice`). */
  baseAdvice?: Pick<ProgressionAdvice, 'action' | 'currentLoad' | 'suggestedLoad' | 'unit'> | null;
  /** 1RM manual de este ejercicio (se usa si es reciente y no hay estimación). */
  oneRm?: ManualOneRm | null;
  dayIndex?: number;
  restSeconds?: number;
}

export interface WeeklyRecoveryInput {
  highFatigue: boolean;
  discomfort: boolean;
  discomfortAreas?: readonly string[];
  /** Esfuerzo medio de las sesiones (0 a 10). */
  avgSessionRpe?: number | null;
  /** Fatiga media (1 a 5). */
  avgFatigue?: number | null;
}

export interface WeeklyPlanInput {
  /** Lunes de la semana (00:00 hora local). */
  weekStart: Date;
  exercises: WeeklyExerciseInput[];
  /** Rango de series semanales por músculo (el mismo del informe semanal). */
  weeklyRange: (muscleKey: string) => [number, number] | null;
  recovery: WeeklyRecoveryInput;
  /** Tope de series por ejercicio (por defecto 5). */
  maxSetsPerExercise?: number;
  /** Duración de sesión configurada por la persona. Si no la definió, no se limita el tiempo. */
  sessionMinutes?: number | null;
  /** Minutos estimados de cada día de la rutina. */
  dayMinutes?: Record<number, number>;
  /** Fecha de hoy, para decidir si el 1RM manual es reciente. */
  today?: Date | string;
}

// ---------------------------------------------------------------- constantes

/** Máximo de series que se suman a un músculo por semana. */
export const MAX_ADDED_SETS_PER_MUSCLE = 1;
/** Máximo de series que se suman en una misma sesión. */
export const MAX_ADDED_SETS_PER_SESSION = 2;
/** Mínimo de series que conserva un ejercicio al quitar series. */
export const MIN_SETS_PER_EXERCISE = 2;
/** Salto máximo de carga en un ejercicio «liviano»: 10 % de la carga actual. */
export const EASY_MAX_JUMP_RATIO = 0.1;
/** Saltos mínimos del equipo cuando algo quedó liviano (más que el salto normal, que es 1). */
export const EASY_MIN_STEPS = 2;
/** Repeticiones en reserva sobre el objetivo para decir «liviano». */
export const EASY_RIR_MARGIN = 2;
/** Esfuerzo medio de sesión desde el que se considera fatiga. */
export const HIGH_SESSION_RPE = 9;
const DEFAULT_MAX_SETS = 5;
const EVIDENCE_EFFORT = ['helms2016-rir', 'zourdos2016-rir', 'refalo2023-failure'];
const EVIDENCE_EASY = ['helms2016-rir', 'zourdos2016-rir', 'brzycki1993-1rm', 'lesuer1997-1rm'];
const EVIDENCE_VOLUME = ['schoenfeld2017-volume', 'krieger2010-sets', 'israetel-sph'];
const EVIDENCE_FATIGUE = ['foster1998-srpe', 'bell2022-deload'];
const WEEK_MS = 7 * 86_400_000;
const KG_PER_LB = 0.45359237;

// ---------------------------------------------------------------- series y esfuerzo

type WorkSet = RecordedSet & { reps: number };

function isWork(set: RecordedSet): set is WorkSet {
  return (
    set.kind !== 'aproximacion' &&
    set.kind !== 'drop' &&
    set.reps !== null &&
    Number.isInteger(set.reps) &&
    set.reps > 0 &&
    !set.shortfall
  );
}

const inWeek = (iso: string, start: number) => {
  const t = new Date(iso).getTime();
  return t >= start && t < start + WEEK_MS;
};

const workOf = (sessions: readonly ExerciseSession[]): WorkSet[] => sessions.flatMap((s) => s.sets.filter(isWork));

/** Carga de la última sesión (la más repetida entre sus series de trabajo; si hay empate, la más alta). */
function currentLoadOf(session: ExerciseSession | undefined): number | null {
  if (!session) return null;
  const sets = session.sets.filter((s) => isWork(s) && s.load !== null);
  if (!sets.length) return null;
  const counts = new Map<number, number>();
  for (const s of sets) counts.set(s.load!, (counts.get(s.load!) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

interface EffortVerdict {
  level: EffortLevel;
  rated: number;
  total: number;
  avgRir: number | null;
  easySets: number;
}

/** Esfuerzo de las series de trabajo frente al objetivo. */
export function effortVerdict(sets: readonly RecordedSet[], target: ProgressionTarget): EffortVerdict {
  const work = sets.filter(isWork);
  const rated = work.filter((s) => s.rir !== null && Number.isInteger(s.rir) && s.rir >= 0);
  if (!rated.length) return { level: 'sin_datos', rated: 0, total: work.length, avgRir: null, easySets: 0 };
  const avgRir = rated.reduce((t, s) => t + (s.rir as number), 0) / rated.length;
  const easy = rated.filter(
    (s) =>
      (s.rir as number) >= target.rirMax + EASY_RIR_MARGIN ||
      (s.reps > target.repsMax && (s.rir as number) >= target.rirMax + 1),
  );
  const hard = rated.filter((s) => (s.rir as number) < target.rirMin);
  const level: EffortLevel =
    easy.length * 2 > rated.length ? 'liviano' : hard.length * 2 > rated.length ? 'pesado' : 'justo';
  return {
    level,
    rated: rated.length,
    total: work.length,
    avgRir: Math.round(avgRir * 10) / 10,
    easySets: easy.length,
  };
}

/** 1RM estimado con la misma tabla de repeticiones al fallo que usa `loadFor`, para que ida y vuelta coincidan. */
function estimatedMax(sets: readonly WorkSet[]): number | null {
  let best = 0;
  for (const s of sets) {
    if (s.load === null || s.load <= 0 || s.rir === null || s.reps + s.rir > 20) continue;
    best = Math.max(best, (s.load * 100) / pctOf1RM(s.reps + s.rir));
  }
  return best > 0 ? best : null;
}

// ---------------------------------------------------------------- tendencia

type Performance = 'mejora' | 'igual' | 'baja' | 'sin_datos';

interface Trend {
  performance: Performance;
  /** Semanas seguidas sin mejora hasta la actual. */
  flatWeeks: number;
}

/**
 * Compara la mejor marca de cada semana: 1RM estimado si hay carga total, y repeticiones si no.
 * Mejora: +1,5 % (o +1 repetición). Baja: −3 % (o −2 repeticiones).
 */
export function exerciseTrend(ex: WeeklyExerciseInput, weekStart: Date): Trend {
  const byWeek = new Map<number, ExerciseSession[]>();
  for (const s of ex.sessions) {
    const wk = mondayOfWeek(new Date(s.date)).getTime();
    byWeek.set(wk, [...(byWeek.get(wk) ?? []), s]);
  }
  const useMax = isMass(ex.settings.unit) && (ex.settings.kind === 'total' || ex.settings.kind === 'por_lado');
  const metric = (sessions: ExerciseSession[]): number | null => {
    const work = workOf(sessions);
    if (!work.length) return null;
    if (useMax) {
      const best = estimatedMax(work.map((s) => ({ ...s, rir: s.rir ?? 0 })));
      return best;
    }
    return Math.max(...work.map((s) => s.reps));
  };
  const weeks = [...byWeek.keys()]
    .filter((w) => w <= weekStart.getTime())
    .sort((a, b) => a - b)
    .map((w) => ({ w, value: metric(byWeek.get(w)!) }))
    .filter((x): x is { w: number; value: number } => x.value !== null);
  if (weeks.length < 2 || weeks[weeks.length - 1].w !== weekStart.getTime())
    return { performance: 'sin_datos', flatWeeks: 0 };
  const kindOf = (a: number, b: number): Performance => {
    if (useMax) {
      const r = b / a;
      return r >= 1.015 ? 'mejora' : r <= 0.97 ? 'baja' : 'igual';
    }
    const d = b - a;
    return d >= 1 ? 'mejora' : d <= -2 ? 'baja' : 'igual';
  };
  const steps: Performance[] = [];
  for (let i = 1; i < weeks.length; i++) {
    // Solo semanas seguidas: un hueco rompe la comparación.
    steps.push(weeks[i].w - weeks[i - 1].w <= WEEK_MS ? kindOf(weeks[i - 1].value, weeks[i].value) : 'sin_datos');
  }
  const performance = steps[steps.length - 1];
  let flatWeeks = 0;
  for (let i = steps.length - 1; i >= 0 && steps[i] === 'igual'; i--) flatWeeks++;
  return { performance, flatWeeks };
}

// ---------------------------------------------------------------- textos

const unitWord = (unit: LoadUnit, n: number, label: string | null): string => {
  if (unit === 'nivel') return plural(n, 'nivel', 'niveles');
  if (unit === 'placas') return plural(n, 'placa', 'placas');
  if (unit === 'kg' || unit === 'lb') return unit;
  return label?.trim() || plural(n, 'unidad', 'unidades');
};

/** «2,5 kg», «2 niveles». */
export function amountText(value: number, unit: LoadUnit, label: string | null = null): string {
  return `${formatDecimal(value, 2)} ${unitWord(unit, value, label)}`;
}

/** Carga con su unidad: «85 kg», «nivel 6». */
function loadText(value: number, unit: LoadUnit, label: string | null): string {
  if (unit === 'nivel') return `nivel ${formatDecimal(value, 2)}`;
  if (unit === 'placas') return `placa ${formatDecimal(value, 2)}`;
  return `${formatDecimal(value, 2)} ${unitWord(unit, value, label)}`;
}

const setsText = (n: number) => `${n} ${plural(n, 'serie', 'series')}`;
const repsText = (n: number) => `${n} ${plural(n, 'repetición', 'repeticiones')}`;

// ---------------------------------------------------------------- decisión por ejercicio

interface Internal {
  ex: WeeklyExerciseInput;
  rec: ExerciseRecommendation;
  trend: Trend;
  /** Esfuerzo liviano que ya no puede subir carga ni repeticiones: espera una serie más. */
  easySeries: boolean;
  weekSets: WorkSet[];
  muscleKey: string | null;
  /** Series efectivas de la semana (con esfuerzo cercano al fallo, o sin esfuerzo anotado). */
  effective: number;
  discomfort: boolean;
}

function confidenceOf(v: EffortVerdict, sessions: number): Confidence {
  if (v.rated >= 6 && sessions >= 2 && v.rated >= v.total * 0.8) return 'alta';
  if (v.rated >= 3) return 'media';
  return 'baja';
}

function baseRec(ex: WeeklyExerciseInput): ExerciseRecommendation {
  return {
    exerciseId: ex.exerciseId,
    name: ex.name,
    muscle: ex.primaryMuscles[0] ?? null,
    action: 'mantener',
    reason: { code: 'mantener', text: 'Mantén la carga.', detail: 'Repite lo de esta semana e intenta mejorar.' },
    evidence: [],
    confidence: 'baja',
    effort: 'sin_datos',
    phrase: 'mantén',
    ...(ex.dayIndex !== undefined ? { dayIndex: ex.dayIndex } : {}),
  };
}

/** Salto de carga para un ejercicio liviano: null si la carga no puede subir. */
function easyJump(
  ex: WeeklyExerciseInput,
  load: number,
  weekSets: readonly WorkSet[],
  today: Date | string,
): { load: number; steps: number; delta: number } | null {
  const { settings } = ex;
  const inc = incrementFor(settings, ex.isolation);
  if (!inc || settings.kind === 'corporal') return null;
  const dir = harderDirection(settings.kind);
  const computed = (settings.kind === 'total' || settings.kind === 'por_lado') && isMass(settings.unit);
  let wanted = EASY_MIN_STEPS;
  let maxSteps = EASY_MIN_STEPS;
  if (computed) {
    let ref = estimatedMax(weekSets.filter((s) => s.load === load));
    if (ref === null && isRecentManualOneRm(ex.oneRm, today)) {
      ref = settings.unit === 'lb' ? ex.oneRm.kg / KG_PER_LB : ex.oneRm.kg;
    }
    if (ref !== null) {
      const mid = Math.round((ex.target.repsMin + ex.target.repsMax) / 2);
      const goal = loadFor(ref, mid, ex.target.rirMax);
      wanted = Math.round((goal - load) / inc.step);
    }
    maxSteps = Math.max(EASY_MIN_STEPS, Math.floor((EASY_MAX_JUMP_RATIO * load) / inc.step));
  }
  const steps = Math.min(Math.max(wanted, EASY_MIN_STEPS), maxSteps);
  let next = load;
  let done = 0;
  for (let i = 0; i < steps; i++) {
    const n = nextAvailableLoad(next, settings, ex.isolation, dir);
    if (n === null) break;
    next = n;
    done++;
  }
  if (done === 0) return null;
  return { load: next, steps: done, delta: Math.round(Math.abs(next - load) * 100) / 100 };
}

function deltaAmount(ex: WeeklyExerciseInput, load: number, next: number): WeeklyAmount {
  const unit = ex.settings.unit;
  const delta = Math.round(Math.abs(next - load) * 100) / 100;
  const kg = isMass(unit) ? toKg(delta, unit) : null;
  return { ...(kg !== null ? { kg } : {}), delta, unit, load: next };
}

function decideExercise(ex: WeeklyExerciseInput, input: WeeklyPlanInput, recovery: WeeklyRecoveryInput): Internal {
  const start = input.weekStart.getTime();
  const weekSessions = ex.sessions.filter((s) => inWeek(s.date, start));
  const weekSets = workOf(weekSessions);
  const muscleKey = ex.primaryMuscles[0] ?? null;
  const trend = exerciseTrend(ex, input.weekStart);
  const rec = baseRec(ex);
  const maxSets = input.maxSetsPerExercise ?? DEFAULT_MAX_SETS;
  const effective = weekSets.filter((s) => s.rir === null || s.rir <= 4).length;
  const discomfort =
    recovery.discomfort &&
    (!recovery.discomfortAreas?.length ||
      !ex.areas?.length ||
      ex.areas.some((a) => recovery.discomfortAreas!.includes(a)));
  const out: Internal = { ex, rec, trend, easySeries: false, weekSets, muscleKey, effective, discomfort };
  const unit = ex.settings.unit;
  const label = ex.settings.unitLabel;

  const finish = (
    action: WeeklyAction,
    phrase: string,
    reason: WeeklyReason,
    evidence: string[],
    confidence: Confidence,
    amount?: WeeklyAmount,
  ) => {
    rec.action = action;
    rec.phrase = phrase;
    rec.reason = reason;
    rec.evidence = evidence;
    rec.confidence = confidence;
    if (amount) rec.amount = amount;
    return out;
  };

  // ---- Sin datos: ni series ni esfuerzos
  if (!weekSets.length) {
    return finish(
      'sin_datos',
      'sin registros',
      {
        code: 'sin_series',
        text: 'No hay series esta semana.',
        detail: 'No registraste este ejercicio. Entrena y anota cada serie.',
      },
      [],
      'baja',
    );
  }
  const latest = weekSessions[weekSessions.length - 1];
  const load = currentLoadOf(latest);
  const sameLoad = load === null ? weekSets : weekSets.filter((s) => s.load === load);
  const verdict = effortVerdict(sameLoad, ex.target);
  rec.effort = verdict.level;
  const confidence = confidenceOf(verdict, weekSessions.length);
  const technical =
    verdict.avgRir === null
      ? undefined
      : `RIR medio ${formatDecimal(verdict.avgRir, 1)} con objetivo ${ex.target.rirMin} a ${ex.target.rirMax}.`;
  const withTech = (r: WeeklyReason): WeeklyReason => (technical ? { ...r, technical } : r);

  if (verdict.level === 'sin_datos' || verdict.rated * 2 < verdict.total) {
    return finish(
      'sin_datos',
      'anota el esfuerzo',
      {
        code: 'falta_esfuerzo',
        text: 'Falta anotar el esfuerzo.',
        detail: 'Anota cuántas repeticiones te quedaron en cada serie. Sin eso no se sabe si debes subir.',
      },
      EVIDENCE_EFFORT,
      'baja',
    );
  }

  // ---- Molestia: no se sube nada
  if (discomfort) {
    return finish(
      'mantener',
      'mantén y cuida la zona',
      withTech({
        code: 'molestia',
        text: 'Hubo molestias: no subas.',
        detail: 'Esta semana hubo molestias en la zona. Mantén la carga y revisa la técnica antes de subir.',
      }),
      EVIDENCE_FATIGUE,
      confidence,
    );
  }

  const base = ex.baseAdvice ?? null;

  // ---- Bajar peso: la base lo pide y no fue liviano
  if (
    verdict.level !== 'liviano' &&
    base?.action === 'bajar' &&
    base.currentLoad !== null &&
    base.suggestedLoad !== null
  ) {
    const amount = deltaAmount(ex, base.currentLoad, base.suggestedLoad);
    return finish(
      'bajar_peso',
      `baja ${amountText(amount.delta!, unit, label)}`,
      withTech({
        code: 'bajo_el_minimo',
        text: `Baja ${amountText(amount.delta!, unit, label)}.`,
        detail: `No llegaste al mínimo de repeticiones dos veces seguidas. Baja a ${loadText(base.suggestedLoad, unit, label)} y cuida la técnica.`,
      }),
      EVIDENCE_EFFORT,
      confidence,
      amount,
    );
  }

  // ---- Liviano: salto mayor
  if (verdict.level === 'liviano' && load !== null) {
    const jump = easyJump(ex, load, sameLoad, input.today ?? new Date());
    const easyDetail = (extra: string) =>
      `Te quedaban unas ${formatDecimal(verdict.avgRir ?? 0, 0)} repeticiones en reserva y el objetivo era ${ex.target.rirMin} a ${ex.target.rirMax}. ${extra}`;
    if (jump) {
      const amount = deltaAmount(ex, load, jump.load);
      const dir = harderDirection(ex.settings.kind) === 1 ? 'Sube' : 'Baja la asistencia en';
      return finish(
        'subir_peso',
        `te quedó liviano, ${harderDirection(ex.settings.kind) === 1 ? 'sube' : 'baja la asistencia'} ${amountText(jump.delta, unit, label)}`,
        withTech({
          code: 'liviano_subir_peso',
          text: 'Te quedó liviano.',
          detail: easyDetail(
            `${dir} ${amountText(jump.delta, unit, label)}, a ${loadText(jump.load, unit, label)}. Es más que un salto normal.`,
          ),
        }),
        EVIDENCE_EASY,
        confidence,
        amount,
      );
    }
    // La carga no puede subir: repeticiones, lastre, una serie más o una variante más difícil.
    const topReps = Math.max(...sameLoad.map((s) => s.reps));
    if (topReps < ex.target.repsMax) {
      const reps = Math.min(2, ex.target.repsMax - topReps);
      return finish(
        'subir_reps',
        `te quedó liviano, suma ${repsText(reps)}`,
        withTech({
          code: 'liviano_subir_reps',
          text: 'Te quedó liviano.',
          detail: easyDetail(`La carga ya no puede subir: suma ${repsText(reps)} por serie.`),
        }),
        EVIDENCE_EASY,
        confidence,
        { reps },
      );
    }
    if (ex.settings.kind === 'corporal' && ex.canAddWeight) {
      const kg = 2.5;
      return finish(
        'subir_peso',
        `te quedó liviano, añade ${amountText(kg, 'kg')} de lastre`,
        withTech({
          code: 'liviano_lastre',
          text: 'Te quedó liviano.',
          detail: easyDetail(
            `Añade ${amountText(kg, 'kg')} de lastre y vuelve a empezar desde ${ex.target.repsMin} repeticiones.`,
          ),
        }),
        EVIDENCE_EASY,
        confidence,
        { kg, delta: kg, unit: 'kg' },
      );
    }
    if (ex.target.sets < maxSets) {
      out.easySeries = true;
      return finish(
        'subir_series',
        'te quedó liviano, agrega 1 serie',
        withTech({
          code: 'liviano_subir_series',
          text: 'Te quedó liviano.',
          detail: easyDetail('La carga ya no puede subir: agrega 1 serie.'),
        }),
        [...EVIDENCE_EASY, ...EVIDENCE_VOLUME],
        confidence,
        { sets: 1 },
      );
    }
    return finish(
      'cambiar_ejercicio',
      'te quedó liviano, prueba una variante difícil',
      withTech({
        code: 'liviano_variante',
        text: 'Te quedó liviano.',
        detail: easyDetail('Ya no puedes subir carga ni series: baja en 3 segundos o prueba una variante más difícil.'),
      }),
      EVIDENCE_EASY,
      confidence,
    );
  }

  // ---- Recomendación base del motor
  const pesado = verdict.level === 'pesado';
  switch (base?.action) {
    case 'subir': {
      if (base.currentLoad !== null && base.suggestedLoad !== null) {
        const amount = deltaAmount(ex, base.currentLoad, base.suggestedLoad);
        return finish(
          'subir_peso',
          `sube ${amountText(amount.delta!, unit, label)}`,
          withTech({
            code: 'tope_del_rango',
            text: `Sube ${amountText(amount.delta!, unit, label)}.`,
            detail: `Llegaste al tope de repeticiones en todas las series. La próxima vez usa ${loadText(base.suggestedLoad, unit, label)}.`,
          }),
          EVIDENCE_EFFORT,
          confidence,
          amount,
        );
      }
      break;
    }
    case 'progresar_reps':
      return finish(
        'subir_reps',
        'suma 1 repetición',
        withTech({
          code: 'dentro_del_rango',
          text: 'Suma 1 repetición.',
          detail: `Mantén la carga y suma 1 repetición por serie hasta llegar a ${ex.target.repsMax}.`,
        }),
        EVIDENCE_EFFORT,
        confidence,
        { reps: 1 },
      );
    case 'bajar':
      break;
    default:
      break;
  }
  return finish(
    'mantener',
    pesado ? 'mantén, fue pesado' : 'mantén',
    withTech(
      pesado
        ? {
            code: 'fue_pesado',
            text: 'Fue pesado: mantén la carga.',
            detail: 'Terminaste las series muy cerca del límite. Repite la carga antes de subir.',
          }
        : {
            code: 'mantener',
            text: 'Mantén la carga.',
            detail: 'Aún no llegaste al tope con el esfuerzo pedido. Repite la carga e intenta mejorar.',
          },
    ),
    EVIDENCE_EFFORT,
    confidence,
  );
}

// ---------------------------------------------------------------- decisión por músculo

interface MuscleStat {
  key: string;
  weekly: number;
  members: Internal[];
  perf: Performance;
  flatWeeks: number;
}

const PERF_RANK: Record<Performance, number> = { mejora: 0, igual: 1, sin_datos: 2, baja: 3 };

function muscleStats(items: Internal[]): MuscleStat[] {
  const keys = new Set<string>();
  for (const i of items) {
    if (i.muscleKey) keys.add(i.muscleKey);
  }
  const out: MuscleStat[] = [];
  for (const key of [...keys].sort()) {
    let weekly = 0;
    for (const i of items) {
      if (i.ex.primaryMuscles.includes(key)) weekly += i.effective;
      else if (i.ex.secondaryMuscles.includes(key)) weekly += 0.5 * i.effective;
    }
    const members = items.filter((i) => i.muscleKey === key && i.weekSets.length > 0);
    const perfs = members.map((m) => m.trend.performance).filter((p) => p !== 'sin_datos');
    let perf: Performance = 'sin_datos';
    if (perfs.length) {
      if (perfs.includes('baja') && !perfs.includes('mejora')) perf = 'baja';
      else if (perfs.includes('mejora') && !perfs.includes('baja')) perf = 'mejora';
      else perf = 'igual';
    }
    const flatWeeks =
      perf === 'igual' && perfs.every((p) => p === 'igual')
        ? Math.min(...members.filter((m) => m.trend.performance === 'igual').map((m) => m.trend.flatWeeks))
        : 0;
    out.push({ key, weekly: Math.round(weekly * 10) / 10, members, perf, flatWeeks });
  }
  return out;
}

const setMinutes = (i: Internal) => (i.ex.target.repsMax * 3.5 + (i.ex.restSeconds ?? 90)) / 60;

// ---------------------------------------------------------------- principal

/**
 * Decisión semanal de cada ejercicio y de cada músculo (series). Ver el comentario del archivo para las reglas.
 */
export function weeklyRecommendation(input: WeeklyPlanInput): WeeklyRecommendations {
  const recovery = input.recovery;
  const maxSets = input.maxSetsPerExercise ?? DEFAULT_MAX_SETS;
  const items = [...input.exercises]
    .sort((a, b) => a.exerciseId.localeCompare(b.exerciseId))
    .map((ex) => decideExercise(ex, input, recovery));
  const stats = muscleStats(items);
  const sRpeHigh = (recovery.avgSessionRpe ?? 0) >= HIGH_SESSION_RPE;
  const bajaCount = items.filter((i) => i.trend.performance === 'baja').length;
  const withData = items.filter((i) => i.rec.action !== 'sin_datos');

  // ---- Descarga: dos o más señales a la vez
  const signals = [recovery.highFatigue, recovery.discomfort, sRpeHigh, bajaCount >= 2].filter(Boolean).length;
  const deload = signals >= 2 && withData.length > 0;
  const muscles: MuscleRecommendation[] = [];

  if (deload) {
    for (const i of withData) {
      const r = i.rec;
      r.action = 'descarga';
      r.amount = { sets: i.ex.target.sets > MIN_SETS_PER_EXERCISE ? 1 : 0 };
      r.phrase = 'semana suave';
      r.reason = {
        code: 'descarga',
        text: 'Semana suave.',
        detail:
          'Hay varias señales de cansancio. Esta semana haz una serie menos y deja 3 repeticiones en reserva. No subas nada.',
      };
      r.evidence = EVIDENCE_FATIGUE;
      i.easySeries = false;
    }
    for (const s of stats) {
      muscles.push({
        muscleKey: s.key,
        name: volumeKeyName(s.key),
        action: 'descarga',
        exerciseId: null,
        weeklySets: s.weekly,
        range: input.weeklyRange(s.key),
        reason: {
          code: 'descarga',
          text: 'Semana suave.',
          detail: 'Hay varias señales de cansancio. No subas series esta semana.',
        },
        evidence: EVIDENCE_FATIGUE,
        confidence: 'media',
        phrase: 'semana suave',
      });
    }
    return { weekStart: dateKey(input.weekStart), deload: true, exercises: items.map((i) => i.rec), muscles };
  }

  // ---- Series por músculo
  const addedByDay = new Map<number, number>();
  const minutesLeft = new Map<number, number>();
  const dayOf = (i: Internal) => i.ex.dayIndex ?? -1;
  const canAddToDay = (i: Internal): boolean => {
    const day = dayOf(i);
    if ((addedByDay.get(day) ?? 0) + 1 > MAX_ADDED_SETS_PER_SESSION) return false;
    if (input.sessionMinutes && input.dayMinutes && i.ex.dayIndex !== undefined) {
      const used = (minutesLeft.get(day) ?? input.dayMinutes[day] ?? 0) + setMinutes(i);
      if (used > input.sessionMinutes * 1.1) return false;
    }
    return true;
  };
  const registerAdd = (i: Internal) => {
    const day = dayOf(i);
    addedByDay.set(day, (addedByDay.get(day) ?? 0) + 1);
    if (i.ex.dayIndex !== undefined && input.dayMinutes) {
      minutesLeft.set(day, (minutesLeft.get(day) ?? input.dayMinutes[day] ?? 0) + setMinutes(i));
    }
  };
  const recoveryRegular = (recovery.avgSessionRpe ?? 0) >= 8 || (recovery.avgFatigue ?? 0) >= 3;

  for (const s of stats) {
    const range = input.weeklyRange(s.key);
    const name = volumeKeyName(s.key);
    const members = s.members;
    const mk = (
      action: MuscleRecommendation['action'],
      phrase: string,
      reason: WeeklyReason,
      evidence: string[],
      confidence: Confidence,
      exerciseId: string | null = null,
      sets?: number,
    ): MuscleRecommendation => ({
      muscleKey: s.key,
      name,
      action,
      ...(sets !== undefined ? { amount: { sets } } : {}),
      exerciseId,
      weeklySets: s.weekly,
      range,
      reason,
      evidence,
      confidence,
      phrase,
    });
    if (!members.length) {
      muscles.push(
        mk(
          'sin_datos',
          'sin registros',
          { code: 'sin_series', text: 'No hay series esta semana.', detail: 'Sin series no se puede decidir.' },
          [],
          'baja',
        ),
      );
      continue;
    }
    const confidence: Confidence = s.perf === 'sin_datos' ? 'baja' : members.length >= 2 ? 'alta' : 'media';
    if (!range) {
      muscles.push(
        mk(
          'mantener',
          'mantén',
          {
            code: 'sin_referencia',
            text: 'Sin rango de series.',
            detail: 'No hay un rango de series para este músculo. Mantén lo que haces.',
          },
          EVIDENCE_VOLUME,
          'baja',
        ),
      );
      continue;
    }
    const [min, max] = range;
    const local = members.some((m) => m.discomfort);
    const fatigueSignal = recovery.highFatigue || sRpeHigh || local || s.perf === 'baja';
    const over = s.weekly > max;

    // -- Bajar series (con fatiga, bajada de rendimiento o sobre el máximo); nunca bajo el mínimo
    if (over || fatigueSignal) {
      const strong = (over ? 1 : 0) + (fatigueSignal ? 1 : 0) + (local && s.perf === 'baja' ? 1 : 0) >= 2;
      const wanted = strong ? 2 : 1;
      const room = Math.floor(s.weekly - min);
      const picks = members
        .filter(
          (m) =>
            m.rec.action !== 'subir_peso' &&
            m.rec.action !== 'subir_series' &&
            m.ex.target.sets > MIN_SETS_PER_EXERCISE,
        )
        .sort(
          (a, b) =>
            (a.rec.action === 'mantener' ? 0 : 1) - (b.rec.action === 'mantener' ? 0 : 1) ||
            PERF_RANK[b.trend.performance] - PERF_RANK[a.trend.performance] ||
            Number(b.ex.isolation) - Number(a.ex.isolation) ||
            b.ex.target.sets - a.ex.target.sets ||
            a.ex.exerciseId.localeCompare(b.ex.exerciseId),
        );
      const pick = picks[0];
      const amount = pick ? Math.min(wanted, room, pick.ex.target.sets - MIN_SETS_PER_EXERCISE) : 0;
      if (pick && amount >= 1) {
        pick.rec.action = 'bajar_series';
        pick.rec.amount = { sets: amount };
        pick.rec.phrase = `quita ${setsText(amount)}`;
        pick.rec.reason = {
          code: over ? 'sobre_el_maximo' : 'fatiga',
          text: `Quita ${setsText(amount)}.`,
          detail: over
            ? `Haces ${formatDecimal(s.weekly, 1)} series por semana y tu máximo es ${max}. Quita ${setsText(amount)} para recuperarte.`
            : `Hay señales de cansancio o baja de rendimiento. Quita ${setsText(amount)} para recuperarte.`,
        };
        pick.rec.evidence = [...EVIDENCE_VOLUME, ...EVIDENCE_FATIGUE];
        pick.easySeries = false;
        muscles.push(
          mk(
            'bajar_series',
            `quita ${setsText(amount)}`,
            {
              code: over ? 'sobre_el_maximo' : 'fatiga',
              text: `Quita ${setsText(amount)}.`,
              detail: over
                ? `Haces ${formatDecimal(s.weekly, 1)} series por semana y tu máximo es ${max}. Quita ${setsText(amount)} en ${pick.ex.name}.`
                : `Hay señales de cansancio o baja de rendimiento. Quita ${setsText(amount)} en ${pick.ex.name}.`,
            },
            [...EVIDENCE_VOLUME, ...EVIDENCE_FATIGUE],
            confidence,
            pick.ex.exerciseId,
            amount,
          ),
        );
      } else {
        muscles.push(
          mk(
            'mantener',
            'mantén',
            {
              code: 'en_el_minimo',
              text: 'Ya estás en el mínimo de series.',
              detail: `Hay señales de cansancio, pero ya haces ${formatDecimal(s.weekly, 1)} series y no conviene bajar de ${min}. Descansa bien y mantén.`,
            },
            EVIDENCE_VOLUME,
            confidence,
          ),
        );
      }
      continue;
    }

    // -- Subir series: recupera bien y está bajo el máximo
    const underMin = s.weekly < min;
    const progresses = s.perf === 'mejora';
    const stalled = s.perf === 'igual' && s.flatWeeks >= 2;
    const wantsMore = s.weekly < max && !recoveryRegular && (underMin || progresses || stalled);
    if (wantsMore) {
      const easyFirst = members.filter((m) => m.easySeries);
      const normal = members.filter(
        (m) => m.rec.action === 'mantener' && m.rec.effort !== 'pesado' && !m.discomfort && m.ex.target.sets < maxSets,
      );
      const ranked = [
        ...easyFirst,
        ...normal.sort(
          (a, b) =>
            PERF_RANK[a.trend.performance] - PERF_RANK[b.trend.performance] ||
            Number(a.ex.isolation) - Number(b.ex.isolation) ||
            a.ex.target.sets - b.ex.target.sets ||
            a.ex.exerciseId.localeCompare(b.ex.exerciseId),
        ),
      ];
      const pick = ranked.find((m) => canAddToDay(m));
      if (pick) {
        registerAdd(pick);
        const code = underMin ? 'bajo_el_minimo' : progresses ? 'progresa' : 'estancado';
        const detail = underMin
          ? `Haces ${formatDecimal(s.weekly, 1)} series por semana y el mínimo es ${min}. Agrega 1 serie en ${pick.ex.name}.`
          : progresses
            ? `Progresas y te recuperas bien, con ${formatDecimal(s.weekly, 1)} de ${max} series posibles. Agrega 1 serie en ${pick.ex.name}.`
            : `Llevas ${s.flatWeeks} semanas sin mejorar y te recuperas bien. Agrega 1 serie en ${pick.ex.name}.`;
        pick.rec.action = 'subir_series';
        pick.rec.amount = { sets: 1 };
        pick.rec.phrase = 'agrega 1 serie';
        if (!pick.easySeries) pick.rec.reason = { code, text: 'Agrega 1 serie.', detail };
        pick.rec.evidence = pick.easySeries ? pick.rec.evidence : EVIDENCE_VOLUME;
        pick.easySeries = false;
        muscles.push(
          mk(
            'subir_series',
            'agrega 1 serie',
            { code, text: 'Agrega 1 serie.', detail },
            EVIDENCE_VOLUME,
            confidence,
            pick.ex.exerciseId,
            1,
          ),
        );
        continue;
      }
      muscles.push(
        mk(
          'mantener',
          'mantén',
          {
            code: 'sin_lugar',
            text: 'No cabe otra serie.',
            detail: 'Ya subes carga en estos ejercicios, o no hay más lugar en la sesión. Mantén las series.',
          },
          EVIDENCE_VOLUME,
          confidence,
        ),
      );
      continue;
    }
    const code = s.weekly >= max ? 'en_el_maximo' : recoveryRegular ? 'recuperacion_regular' : 'esperar';
    muscles.push(
      mk(
        'mantener',
        'mantén',
        {
          code,
          text: 'Mantén las series.',
          detail:
            code === 'en_el_maximo'
              ? `Ya haces ${formatDecimal(s.weekly, 1)} series por semana, cerca de tu máximo de ${max}.`
              : code === 'recuperacion_regular'
                ? 'Progresas, pero la recuperación está justa. Mantén las series una semana más.'
                : 'Aún no hay señal clara para agregar series. Mantén y sigue registrando.',
        },
        EVIDENCE_VOLUME,
        confidence,
      ),
    );
  }

  // ---- «Liviano» sin lugar para una serie más: variante más difícil (o mantener si hay fatiga)
  for (const i of items) {
    if (!i.easySeries) continue;
    i.easySeries = false;
    const mus = muscles.find((m) => m.muscleKey === i.muscleKey);
    if (mus && (mus.action === 'bajar_series' || mus.action === 'descarga')) {
      i.rec.action = 'mantener';
      i.rec.phrase = 'mantén';
      i.rec.amount = undefined;
      i.rec.reason = {
        code: 'liviano_con_fatiga',
        text: 'Mantén la carga.',
        detail: 'Te quedó liviano, pero hay señales de cansancio. Mantén esta semana.',
      };
      continue;
    }
    i.rec.action = 'cambiar_ejercicio';
    i.rec.phrase = 'te quedó liviano, prueba una variante difícil';
    i.rec.amount = undefined;
    i.rec.reason = {
      code: 'liviano_variante',
      text: 'Te quedó liviano.',
      detail: 'Ya no caben más series. Baja en 3 segundos o prueba una variante más difícil.',
    };
  }

  return { weekStart: dateKey(input.weekStart), deload: false, exercises: items.map((i) => i.rec), muscles };
}

function dateKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
