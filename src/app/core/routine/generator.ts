import { CALISTHENICS_GEAR, availableGear, gearFor, isPullUp } from '../equipment';
import {
  BODY_AREA_OPTIONS,
  FOCUS_OPTIONS,
  FREQUENCY_GROUPS,
  GOAL_OPTIONS,
  labelOf,
  type AreaMuscle,
  type Exercise,
  type ExerciseContraindication,
  type HealthProfile,
  type InjuryRecord,
} from '../models';
import { LENGTHENED_BIAS, bigGroupRange, proteinTarget, weeklyRange } from '../evidence/programming';
import { buildAthleteProfile, type AthleteProfile } from './athlete-profile';
import { KNOWN_NAMES } from './exercise-names';
import { cardioMinutes, estimateMinutes, ctxFor, goalKindOf, planFor, prescribe } from './prescription';
import { MAX_DROPS_PER_SESSION, dropEligible, isLoadedEquipment } from '../prescription/set-plan';
import {
  BIG_GROUPS,
  BIG_GROUP_LABEL,
  COVERAGE,
  COVERAGE_MIN_SETS,
  coverageSets,
  fractionalSets,
  setWeight,
} from '../prescription/volume';
import type { ExerciseRole, SetSpec } from '../prescription/set-plan';
import type { VolumeWarning } from '../prescription/volume';
import {
  COOLDOWN_STRETCHES,
  FOCUS_SLOTS,
  GYM_CARDIO,
  LEVEL_RANK,
  LOW_IMPACT_CARDIO,
  MAIN_LIFTS,
  LOWER_DAY_KEYS,
  MINOR_MUSCLES,
  MUSCLE_ES,
  NOT_FOR_ROUTINE,
  OUTDOOR_CARDIO,
  STAPLES,
  STYLE_CATS,
  TEMPLATES,
  patternOf,
  splitFor,
  type Slot,
} from './rules';
import { FREQUENCY_MUSCLES, bigGroupFrequency } from '../training/benchmarks';
import {
  highRiskCategory,
  injuryBlocks,
  postpartumBlocks,
  pregnancyBlocks,
  pregnancyUnsafe,
} from '../safety/contraindications';
import { patternName, volumeKeyName } from '../anatomy/muscles';
import { plural } from '../format-number';

/**
 * Generador de rutinas por REGLAS (sin IA y sin azar): los mismos datos dan siempre la misma rutina.
 *
 * Orden de decisión:
 *  1. Perfil del atleta (historial, salud, hábitos)  -> nivel, volumen y precauciones.
 *  2. Lugar y equipamiento                            -> qué ejercicios son posibles.
 *  3. Lesiones / embarazo                             -> qué ejercicios se descartan.
 *  4. Objetivo, modalidad, zonas y género             -> qué se elige y cómo se prescribe.
 *  5. Tiempo disponible                               -> cuántos ejercicios caben.
 */

export interface GeneratorInput {
  exercises: Exercise[];
  areaMuscles: AreaMuscle[];
  manualContra: ExerciseContraindication[];
  health: HealthProfile;
  injuries: InjuryRecord[];
  place: string;
  gear: string[];
  age: number | null;
  gender?: string | null;
  /** Ejercicios que la persona marcó como "no me gusta": nunca se proponen. */
  avoid?: string[];
  /** Peso corporal (kg), para recomendar la proteína diaria. */
  weightKg?: number | null;
  /** Ya no se usa: el generador es determinista sin azar. Se conserva por compatibilidad. */
  seed: string;
  /** Ejercicios de la rutina que se está reemplazando (para variar lo que nunca se entrenó). */
  previous?: string[];
  /** Lo que dicen los registros reales de la persona (nunca de otra). Sin historial se omite. */
  history?: TrainingHistory;
  /**
   * Admite los ejercicios propios (owner_id) de la persona o de su pareja. Solo lo activan el creador
   * manual y el editor. El generador automático (generateRoutine) lo ignora: solo lo aprobado lo alimenta.
   */
  includeOwnExercises?: boolean;
}

/** Resumen del historial de entrenamiento de UNA persona, para que la rutina lo tenga en cuenta. */
export interface TrainingHistory {
  /** Ejercicios que la persona ya registró (sabe hacerlos y tienen progresión en curso). */
  performed: string[];
  /** Ejercicios con estancamiento detectado: conviene rotar a una variante equivalente. */
  stalled: string[];
  /** Horas desde la última vez que se trabajó cada clave de volumen como músculo principal. */
  hoursSince: Record<string, number>;
  /** Series directas por clave de volumen en los últimos 7 días. */
  weeklySets: Record<string, number>;
}

export interface GeneratedExercise {
  exercise_id: string;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  notes: string | null;
  /** RIR objetivo de las series de trabajo. */
  rir_min?: number | null;
  rir_max?: number | null;
  /** Tempo, solo cuando es relevante para el ejercicio. */
  tempo?: string | null;
  /** Por qué se eligió este ejercicio (reglas y datos concretos). */
  rationale?: string | null;
  /*
   * Prescripción estructurada (motor 2.0). El generador SIEMPRE la rellena; es opcional en el tipo
   * porque las rutinas manuales y la edición de día (UI) aún no la producen ni se persiste (ADR-002).
   */
  /** Rol del ejercicio en la sesión (decide RIR, reps, descanso y estructura de series). */
  role?: ExerciseRole;
  /** Series estructuradas. `sets` = las que cuentan como volumen. */
  set_plan?: SetSpec[];
  /** RIR objetivo [mín, máx] (RPE = 10 - RIR, derivado). */
  rir_target?: [number, number];
  /** Reglas de la tabla de prescripción aplicadas (p. ej. R-04, R-07). */
  rule_ids?: string[];
}

export interface GeneratedDay {
  /** Id del día guardado (solo al editar una rutina existente): `update_routine` actualiza ese día y conserva su historial. */
  dayId?: string;
  day_index: number;
  name: string;
  estimated_minutes: number;
  /** Objetivo de la sesión. */
  objective?: string;
  exercises: GeneratedExercise[];
}

export interface GeneratedRoutine {
  name: string;
  goal: string;
  days_per_week: number;
  place: string;
  notes: string[];
  days: GeneratedDay[];
  /** La rutina exige registrar el esfuerzo (RIR/RPE) en cada serie (migración 031). Ausente = no. */
  require_effort?: boolean;
  /** Grupos grandes que quedaron bajo el mínimo semanal y por qué (aviso honesto, no culpa). */
  volume_warnings?: VolumeWarning[];
}

const WARMUP_MINUTES = 5;
const MIN_EXERCISES = 4;
const GYMS = new Set(['smartfit', 'otro_gimnasio']);

/** Ajustes de un ejercicio según el equipo disponible (categoría, nivel y nota). */
export function adapt(ex: Exercise, gear: Set<string>): { ex: Exercise; note: string | null } {
  if (ex.name === 'Barbell Hip Thrust' && gear.has('hip_thrust')) {
    return {
      ex: { ...ex, category: 'strength', level: 'beginner' },
      note: 'En la máquina de hip thrust',
    };
  }
  if (isPullUp(ex.name) && gear.has('dominadas_asistidas')) {
    return {
      ex: { ...ex, level: 'beginner' },
      note: 'En la máquina asistida: elige un contrapeso que te permita hacer las repeticiones',
    };
  }
  return { ex, note: null };
}

export { pregnancyUnsafe };

/** Ejercicio creado por una persona (no pertenece al catálogo revisado). */
export function isOwnExercise(ex: Pick<Exercise, 'owner_id'>): boolean {
  return !!ex.owner_id;
}

/**
 * Contexto común: perfil del atleta, equipo efectivo y ejercicios posibles (ya filtrados por
 * equipamiento, nivel, salud y preferencias). Lo usan el generador y la búsqueda de alternativas.
 */
function buildContext(input: GeneratorInput) {
  // ---- 1. Perfil del atleta ----
  const p = buildAthleteProfile(input.health, input.injuries, input.age, input.gender ?? null, input.weightKg ?? null);
  // Calibración: sin registros reales de la persona el RIR objetivo es más conservador.
  p.calibrating = !(input.history && input.history.performed.length > 0);
  const { goals, styles } = p;

  // ---- 2. Equipamiento efectivo ----
  const bodyweightOnly = styles.includes('gimnasia') && styles.every((s) => s === 'gimnasia' || s === 'movilidad');
  const gear = availableGear(bodyweightOnly ? input.gear.filter((g) => CALISTHENICS_GEAR.includes(g)) : input.gear);

  // ---- Categorías según la modalidad ----
  const cats = new Set<string>();
  for (const s of styles) for (const c of STYLE_CATS[s] ?? ['strength']) cats.add(c);
  const mainCats = new Set([...cats].filter((c) => c !== 'stretching' && c !== 'cardio'));
  const stretchOnly = mainCats.size === 0;
  if (stretchOnly) mainCats.add('stretching');
  if (goals.includes('deporte') && !p.cautious && !stretchOnly) mainCats.add('plyometrics');
  const preferredCats = new Set<string>();
  if (styles.includes('fuerza')) preferredCats.add('powerlifting');
  if (styles.includes('halterofilia')) preferredCats.add('olympic weightlifting');

  // ---- 3. Exclusiones por salud ----
  const activeInjuries = input.injuries.filter((i) => i.status === 'activa');
  const isExcludedByHealth = (ex: Exercise): boolean => {
    if (p.pregnant && pregnancyBlocks(ex)) return true;
    if (p.postpartum && postpartumBlocks(ex)) return true;
    if (injuryBlocks(ex, activeInjuries, input.areaMuscles)) return true;
    for (const c of input.manualContra) {
      if (c.exercise_id !== ex.id) continue;
      if (c.severity === 'evitar' && p.allInjuryAreas.has(c.body_area)) return true;
      if (c.severity === 'precaucion' && p.activeInjuryAreas.has(c.body_area)) return true;
    }
    return false;
  };

  // ---- Pool de ejercicios posibles ----
  const avoid = new Set(input.avoid ?? []);
  const exerciseNote = new Map<string, string>();
  const pool: Exercise[] = [];
  for (const raw of input.exercises) {
    if (isOwnExercise(raw) && !input.includeOwnExercises) continue;
    if (NOT_FOR_ROUTINE.test(raw.name)) continue;
    const need = gearFor(raw, gear, p.maxRank);
    if (!need || !need.every((g) => gear.has(g))) continue;
    const { ex, note } = adapt(raw, gear);
    if ((LEVEL_RANK[ex.level ?? 'intermediate'] ?? 1) > p.maxRank) continue;
    // La seguridad se evalúa con la categoría REAL del catálogo (la que usan validatePlan y la base), no con
    // la que `adapt` cambia para el equipo: si no, el guardado bloquearía lo que el generador propuso.
    if (p.cautious && highRiskCategory(raw)) continue;
    if (isExcludedByHealth(raw)) continue;
    if (avoid.has(ex.id)) continue;
    if (note) exerciseNote.set(ex.id, note);
    pool.push(ex);
  }

  const mainPool = pool.filter((e) => e.category && mainCats.has(e.category));
  const stretchPool = pool.filter(
    (e) => e.category === 'stretching' && (COOLDOWN_STRETCHES.has(e.name) || stretchOnly),
  );
  const cardioNames = GYMS.has(input.place) ? GYM_CARDIO : OUTDOOR_CARDIO;
  const cardioPool = pool
    .filter((e) => e.category === 'cardio' && cardioNames.includes(e.name))
    .filter(
      (e) =>
        !(p.lowerLimbInjury || p.pregnant || p.senior) ||
        LOW_IMPACT_CARDIO.has(e.name) ||
        e.name === 'Trail Running/Walking',
    );

  return {
    p,
    goals,
    styles,
    gear,
    bodyweightOnly,
    mainCats,
    stretchOnly,
    preferredCats,
    exerciseNote,
    mainPool,
    stretchPool,
    cardioPool,
  };
}

/** Prescripción + nota de máquina para un ejercicio, con su duración estimada. */
function itemFor(ex: Exercise, p: AthleteProfile, exerciseNote: Map<string, string>) {
  const r = prescribe(ex, p);
  const extra = exerciseNote.get(ex.id);
  const timed = r.reps_min === 1 && r.reps_max === 1;
  const strength = ex.category !== 'stretching' && ex.category !== 'cardio';
  const item: GeneratedExercise = {
    exercise_id: ex.id,
    ...r,
    notes: [extra, r.notes].filter(Boolean).join('. ') || null,
    rir_min: strength && !timed ? r.rir_target[0] : null,
    rir_max: strength && !timed ? r.rir_target[1] : null,
    tempo: strength && !timed ? tempoFor(ex) : null,
    rationale: null,
  };
  return { item, minutes: estimateMinutes(ex, r, p) };
}

/**
 * Tempo solo donde aporta: aislados de recorrido largo, aductores y pantorrillas, en los que el
 * error típico es rebotar o soltar la bajada. En el resto no se prescribe (no cambia el resultado).
 */
function tempoFor(ex: Exercise): string | null {
  const key = ex.primary_muscles[0];
  if (key === 'calves') return 'pausa 1 s abajo';
  if (key === 'adductors' || key === 'abductors') return 'bajada 2-3 s';
  if (ex.mechanic === 'isolation' && LENGTHENED_BIAS.test(ex.name)) return 'bajada 2-3 s';
  return null;
}

/** Equipo del ejercicio en palabras, para la justificación. */
const EQUIPMENT_ES: Record<string, string> = {
  barbell: 'barra',
  dumbbell: 'mancuernas',
  cable: 'polea',
  machine: 'máquina',
  kettlebells: 'kettlebell',
  bands: 'banda elástica',
  'e-z curl bar': 'barra EZ',
  'exercise ball': 'pelota',
  'medicine ball': 'balón medicinal',
  'body only': 'peso corporal',
};

/**
 * Justificación de un ejercicio: solo afirma lo que consta en su ficha (músculos, patrón, equipo,
 * nivel) y en el perfil o historial de la persona.
 */
export function rationaleFor(
  ex: Exercise,
  ctx: { slot?: string[]; p: AthleteProfile; history?: TrainingHistory; extra?: string },
): string {
  const parts: string[] = [];
  const target = ctx.slot?.find((k) => ex.primary_muscles.includes(k)) ?? ex.primary_muscles[0];
  if (ctx.extra) parts.push(ctx.extra);
  if (target) parts.push(`Trabajo directo de ${volumeKeyName(target).toLowerCase()}`);
  let text = parts.join('. ') + '.';
  const why: string[] = [];
  why.push(
    ex.mechanic === 'compound' ? 'Compuesto' : ex.mechanic === 'isolation' ? 'Aislamiento' : 'Tipo no informado',
  );
  const eq = EQUIPMENT_ES[ex.equipment ?? 'body only'];
  if (eq) why.push(`con ${eq}`);
  if (ctx.p.beginner && (ex.equipment === 'machine' || ex.equipment === 'cable')) why.push('guiado para tu nivel');
  if (LENGTHENED_BIAS.test(ex.name)) why.push('estira el músculo');
  if (ctx.history?.performed.includes(ex.id)) why.push('ya lo registraste');
  text += ` ${why.join(', ')}.`;
  text += ex.review_status === 'verificado' ? ' Ficha verificada.' : ' Ficha por revisar.';
  return text.slice(0, 600);
}

export interface Alternative {
  exercise: Exercise;
  item: GeneratedExercise;
  /** Justificación biomecánica de por qué sirve como reemplazo. */
  why?: string;
}

/**
 * Alternativas para reemplazar un ejercicio: mismo motor primario y mismo patrón de movimiento
 * (ver substitutionMatch), compatibles con el equipamiento, el nivel, las lesiones y las
 * preferencias de la persona, y sin repetir ejercicios de la rutina. Si no hay ninguna
 * equivalente, devuelve una lista vacía: no se ofrece "algo parecido".
 */
export function findAlternatives(
  input: GeneratorInput,
  exerciseId: string,
  exclude: Iterable<string>,
  count = 4,
): Alternative[] {
  const original = input.exercises.find((e) => e.id === exerciseId);
  if (!original) return [];
  const ctx = buildContext(input);
  const skip = new Set([exerciseId, ...exclude]);
  const list =
    original.category === 'stretching'
      ? ctx.stretchPool
      : original.category === 'cardio'
        ? ctx.cardioPool
        : ctx.mainPool;
  const strength = original.category !== 'stretching' && original.category !== 'cardio';
  const scored = list
    .filter((e) => !skip.has(e.id))
    .map((e) => ({ e, match: strength ? substitutionMatch(original, e) : looseMatch(original, e) }))
    .filter((x): x is { e: Exercise; match: SubstitutionMatch } => x.match !== null)
    .map(({ e, match }) => {
      let score = match.score;
      if (STAPLES.has(e.name)) score += 1.5;
      if (KNOWN_NAMES.has(e.name)) score += 0.5;
      if (e.review_status === 'verificado') score += 0.5;
      const bodyOnly = !e.equipment || e.equipment === 'body only';
      if (bodyOnly && !ctx.bodyweightOnly && ctx.gear.size > 2 && !e.primary_muscles.includes('abdominals')) {
        score -= 1;
      }
      return { e, score, match };
    })
    .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name))
    .slice(0, count);

  return scored.map(({ e, match }) => {
    const item = itemFor(e, ctx.p, ctx.exerciseNote).item;
    item.rationale = rationaleFor(e, {
      p: ctx.p,
      extra: `Sustituye a ${original.name_es ?? original.name}: ${match.why}`,
    });
    return { exercise: e, item, why: match.why };
  });
}

export interface SubstitutionMatch {
  score: number;
  /** Justificación biomecánica de la equivalencia. */
  why: string;
}

/** Músculos principales detallados de un ejercicio (códigos), o las claves gruesas si no hay ficha. */
function mainCodes(ex: Exercise): string[] {
  const codes = (ex.muscles ?? []).filter((m) => m.role === 'principal').map((m) => m.code);
  return codes.length ? codes : ex.primary_muscles;
}

/**
 * ¿Puede `candidate` reemplazar a `original`? Solo si hay una equivalencia biomecánica:
 * el MISMO motor primario y, además, el mismo patrón de movimiento o (si falta el patrón de alguno)
 * el mismo tipo de ejercicio (compuesto/aislamiento). Trabajar "la misma zona" no basta: una
 * prensa no reemplaza a la máquina de aductores aunque ambas sean de pierna.
 */
export function substitutionMatch(original: Exercise, candidate: Exercise): SubstitutionMatch | null {
  const key = original.primary_muscles[0];
  if (!key || candidate.primary_muscles[0] !== key) return null;
  const samePattern =
    !!original.movement_pattern &&
    !!candidate.movement_pattern &&
    original.movement_pattern === candidate.movement_pattern;
  const patternUnknown = !original.movement_pattern || !candidate.movement_pattern;
  if (!samePattern && !(patternUnknown && original.mechanic === candidate.mechanic)) return null;

  const a = new Set(mainCodes(original));
  const shared = mainCodes(candidate).filter((c) => a.has(c));
  const secA = new Set(original.secondary_muscles);
  const sharedSecondary = candidate.secondary_muscles.filter((k) => secA.has(k)).length;

  let score = samePattern ? 4 : 1.5;
  score += Math.min(2, shared.length);
  score += Math.min(1, sharedSecondary * 0.25);
  if (candidate.mechanic === original.mechanic) score += 1;
  if (candidate.level === original.level) score += 0.5;

  const reasons = [`mismo músculo principal (${volumeKeyName(key).toLowerCase()})`];
  reasons.push(
    samePattern
      ? `mismo patrón de movimiento (${patternName(original.movement_pattern).toLowerCase()})`
      : 'patrón pendiente de revisión en alguno de los dos, pero coincide el tipo de ejercicio',
  );
  if (candidate.equipment !== original.equipment) {
    reasons.push(`con ${EQUIPMENT_ES[candidate.equipment ?? 'body only'] ?? 'otro equipo'}`);
  }
  return { score, why: reasons.join(', ') + '.' };
}

/** Estiramientos y cardio: basta con que trabajen el mismo músculo o sean el mismo tipo de cardio. */
function looseMatch(original: Exercise, candidate: Exercise): SubstitutionMatch | null {
  if (original.category === 'cardio') return { score: 1, why: 'otra opción de cardio disponible en tu lugar.' };
  return candidate.primary_muscles.some((m) => original.primary_muscles.includes(m))
    ? { score: 1, why: 'estira el mismo grupo muscular.' }
    : null;
}

/** Datos que faltan para generar una rutina segura. Si la lista no está vacía, se piden: no se adivinan. */
export function missingGeneratorData(
  input: Pick<GeneratorInput, 'health' | 'age' | 'place' | 'gear'> & { gearConfirmed: boolean },
): string[] {
  const h = input.health;
  const missing: string[] = [];
  if (!h.experience) missing.push('tu experiencia entrenando');
  if (!h.goal) missing.push('tu objetivo principal');
  if (!h.days_per_week) missing.push('cuántos días por semana puedes entrenar');
  if (!h.session_minutes) missing.push('cuánto dura cada sesión');
  if (!h.last_trained) missing.push('cuándo entrenaste por última vez');
  if (input.age === null) missing.push('tu fecha de nacimiento (edad)');
  if (!input.place) missing.push('el lugar donde entrenas');
  if (!input.gearConfirmed) missing.push('el equipamiento disponible en ese lugar');
  return missing;
}

/** Ids de ejercicios que sirven a esta persona (equipo, nivel, salud y preferencias). */
export function allowedExerciseIds(input: GeneratorInput): Set<string> {
  const ctx = buildContext(input);
  return new Set([...ctx.mainPool, ...ctx.stretchPool, ...ctx.cardioPool].map((e) => e.id));
}

/** Prescripción recomendada para un ejercicio que la persona agrega a mano. */
export function prescriptionFor(input: GeneratorInput, ex: Exercise): { item: GeneratedExercise; minutes: number } {
  const ctx = buildContext(input);
  return itemFor(ex, ctx.p, ctx.exerciseNote);
}

export interface MuscleOption {
  exercise: Exercise;
  /** Prescripción recomendada según el perfil (la persona puede cambiarla). */
  item: GeneratedExercise;
  /** Entre los 3 mejores para este músculo. */
  recommended: boolean;
}

/**
 * Todos los ejercicios que le sirven a la persona para un músculo (equipo, nivel, salud y
 * preferencias), con los recomendados primero. Se usa para crear rutinas a mano.
 */
export function exercisesForMuscle(input: GeneratorInput, muscle: string): MuscleOption[] {
  const ctx = buildContext(input);
  return ctx.mainPool
    .filter((e) => e.primary_muscles.includes(muscle))
    .map((e) => {
      let score = 0;
      if (STAPLES.has(e.name)) score += 3;
      if (KNOWN_NAMES.has(e.name)) score += 1;
      if (LENGTHENED_BIAS.test(e.name)) score += 0.8;
      if (e.primary_muscles[0] === muscle) score += 1;
      if (ctx.p.beginner && (e.equipment === 'machine' || e.equipment === 'cable')) score += 0.6;
      if (e.mechanic === 'compound') score += 0.5;
      const bodyOnly = !e.equipment || e.equipment === 'body only';
      if (
        bodyOnly &&
        !ctx.bodyweightOnly &&
        ctx.gear.size > 2 &&
        muscle !== 'abdominals' &&
        !ctx.exerciseNote.has(e.id)
      ) {
        score -= 2;
      }
      return { e, score };
    })
    .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name))
    .map(({ e }, i) => ({ exercise: e, item: itemFor(e, ctx.p, ctx.exerciseNote).item, recommended: i < 3 }));
}

export function generateRoutine(input: GeneratorInput): GeneratedRoutine {
  const notes = new Set<string>();
  const {
    p,
    goals,
    styles,
    gear,
    bodyweightOnly,
    stretchOnly,
    preferredCats,
    exerciseNote,
    mainPool,
    stretchPool,
    cardioPool,
  } = buildContext({ ...input, includeOwnExercises: false });

  // ---- 4. Objetivo, zonas y género ----
  const wantsCardio = styles.includes('cardio') || goals.includes('perder_grasa') || goals.includes('resistencia');
  const wantsMobility = styles.includes('movilidad') || goals.includes('movilidad') || goals.includes('postura');

  const focusAreas = new Set(input.health.focus_areas ?? []);
  if (goals.includes('postura')) {
    focusAreas.add('espalda');
    focusAreas.add('abdomen');
  }
  const focusSlots = [...focusAreas].map((a) => FOCUS_SLOTS[a]).filter((s): s is string[] => !!s);

  const used = new Set<string>();
  const performed = new Set(input.history?.performed ?? []);
  const stalled = new Set(input.history?.stalled ?? []);
  const previous = new Set(input.previous ?? []);
  const trainedMuscles = new Set<string>();
  /** Músculos para los que no existe ningún ejercicio posible (no por falta de tiempo). */
  const unavailable = new Set<string>();

  const pick = (
    slot: Slot,
    index: number,
    dayUsed: Set<string>,
    dayPatterns: Set<string>,
    allowPlyo: boolean,
    force: 'push' | 'pull' | undefined,
  ) => {
    const wantCompound = index < 4;
    let best: Exercise | null = null;
    let bestScore = -Infinity;
    for (const ex of mainPool) {
      if (dayUsed.has(ex.id)) continue;
      // Cada lugar de la plantilla lo ocupa un ejercicio cuyo MOTOR PRIMARIO es ese músculo: una prensa
      // (cuádriceps y glúteo) no cuenta como el ejercicio de isquiotibiales o glúteos del día.
      if (!slot.includes(ex.primary_muscles[0])) continue;
      if (ex.category === 'plyometrics' && !allowPlyo) continue;
      if (dayPatterns.has(patternOf(ex.name, ex.id))) continue;
      // Sin azar: la elección la deciden las reglas y, a igualdad de puntaje, el orden alfabético.
      let score = 0;
      if (!used.has(ex.id)) score += 1.5;
      // Al regenerar, lo que nunca se llegó a entrenar de la rutina anterior cede su lugar a una
      // alternativa equivalente (variedad); lo que ya tiene registros se conserva (progresión).
      if (previous.has(ex.id) && !performed.has(ex.id)) score -= 0.4;
      if (STAPLES.has(ex.name)) score += 4;
      // Ficha revisada a mano: se sabe con certeza qué trabaja.
      if (ex.review_status === 'verificado') score += 0.7;
      // Historial propio: se conserva lo que ya progresa y se rota lo que está estancado.
      if (performed.has(ex.id)) score += 0.6;
      if (stalled.has(ex.id)) score -= 3;
      if (KNOWN_NAMES.has(ex.name)) score += 0.5;
      // Tensión en posición alargada (Maeo, Wolf, Nippard): mejor estímulo por serie.
      if (LENGTHENED_BIAS.test(ex.name)) score += 0.8;
      // Con pesas disponibles, el peso corporal queda para el core y la calistenia.
      const bodyOnly = !ex.equipment || ex.equipment === 'body only';
      if (bodyOnly && !bodyweightOnly && gear.size > 2 && !slot.includes('abdominals') && !exerciseNote.has(ex.id)) {
        score -= 2.5;
      }
      // Principiantes: máquinas y poleas son más seguras para aprender.
      if (p.beginner && (ex.equipment === 'machine' || ex.equipment === 'cable')) score += 0.6;
      if (styles.includes('fuerza') && ex.equipment === 'barbell' && ex.mechanic === 'compound') score += 1.5;
      if ((ex.mechanic === 'compound') === wantCompound) score += 1;
      // Los básicos (sentadilla, press, jalón, remo...) van al inicio de la sesión.
      if (index < 2 && MAIN_LIFTS.has(patternOf(ex.name, ex.id))) score += 1;
      // En días de empuje o tirón se respeta el tipo de movimiento.
      if (force && ex.force_type) score += ex.force_type === force ? 1.5 : ex.force_type === 'static' ? 0 : -3;
      if (ex.category && preferredCats.has(ex.category)) score += 1.5;
      // Intermedios y avanzados: aprovechar ejercicios de su nivel.
      if (p.maxRank > 0 && (LEVEL_RANK[ex.level ?? ''] ?? 0) === p.maxRank) score += 0.8;
      if (score > bestScore || (score === bestScore && best !== null && ex.name < best.name)) {
        best = ex;
        bestScore = score;
      }
    }
    return best;
  };

  const pickFrom = (list: Exercise[], muscles: Set<string>, dayUsed: Set<string>) => {
    let best: Exercise | null = null;
    let bestScore = -Infinity;
    for (const ex of list) {
      if (dayUsed.has(ex.id)) continue;
      let score = 0;
      if (!used.has(ex.id)) score += 1;
      if (ex.primary_muscles.some((m) => muscles.has(m))) score += 2;
      if (score > bestScore || (score === bestScore && best !== null && ex.name < best.name)) {
        best = ex;
        bestScore = score;
      }
    }
    return best;
  };

  const toItem = (ex: Exercise) => itemFor(ex, p, exerciseNote);

  // ---- 5. Construcción de los días (los días con la misma plantilla repiten ejercicios) ----
  const cardioReserve = wantsCardio && cardioPool.length > 0 ? cardioMinutes(p) : 0;
  const stretchCount = stretchOnly ? 0 : wantsMobility ? 4 : 2;
  const budget = Math.max(15, p.minutes - WARMUP_MINUTES - cardioReserve - stretchCount);

  const buildDay = (
    key: string,
  ): { name: string; items: GeneratedExercise[]; minutes: number; raw: number; main: number; compounds: number } => {
    const tpl = TEMPLATES[key];
    const dayUsed = new Set<string>();
    const dayPatterns = new Set<string>();
    const muscles = new Set<string>();
    const items: GeneratedExercise[] = [];
    let minutes = WARMUP_MINUTES;
    let spent = 0;
    let plyo = 0;
    let compounds = 0;

    const dayMuscles = new Set(tpl.slots.flat());
    const dayHas = (m: string) =>
      dayMuscles.has(m) || (m === 'glutes' && (dayMuscles.has('hamstrings') || dayMuscles.has('quadriceps')));
    // Las zonas que eligió la persona suman hasta 2 ejercicios; el énfasis por género, solo 1.
    const extra = focusSlots.filter((s) => s.some(dayHas)).slice(0, 2);
    const slots = [...tpl.slots.slice(0, 4), ...extra, ...tpl.slots.slice(4)];

    for (let i = 0; i < slots.length && items.length < p.programme.maxExercises; i++) {
      const slot = slots[i];
      const ex = pick(slot, i, dayUsed, dayPatterns, plyo < 2, tpl.force);
      if (!ex) {
        slot.forEach((m) => unavailable.add(m));
        continue;
      }
      const { item, minutes: m } = toItem(ex);
      if (items.length >= MIN_EXERCISES && spent + m > budget) break;
      item.rationale = rationaleFor(ex, { slot, p, history: input.history });
      if (ex.category === 'plyometrics') plyo++;
      if (ex.mechanic === 'compound' && !ex.primary_muscles.includes('abdominals')) compounds++;
      dayUsed.add(ex.id);
      dayPatterns.add(patternOf(ex.name, ex.id));
      used.add(ex.id);
      ex.primary_muscles.forEach((mu) => {
        muscles.add(mu);
        trainedMuscles.add(mu);
      });
      items.push(item);
      spent += m;
    }
    minutes += spent;
    const main = items.length;

    if (wantsCardio && cardioPool.length > 0) {
      const c = pickFrom(cardioPool, new Set(), dayUsed);
      if (c) {
        dayUsed.add(c.id);
        const { item, minutes: m } = toItem(c);
        items.push(item);
        minutes += m;
      }
    }

    for (let s = 0; s < stretchCount; s++) {
      const st = pickFrom(stretchPool, muscles, dayUsed);
      if (!st) break;
      dayUsed.add(st.id);
      const { item, minutes: m } = toItem(st);
      items.push(item);
      minutes += m;
    }

    return { name: tpl.name, items, minutes: Math.round(minutes / 5) * 5, raw: minutes, main, compounds };
  };

  const buildWeek = (split: string[]) => {
    used.clear();
    trainedMuscles.clear();
    unavailable.clear();
    const built = new Map<string, ReturnType<typeof buildDay>>();
    for (const key of split) if (!built.has(key)) built.set(key, buildDay(key));
    return { split, built };
  };

  // Si una lesión deja algún día dividido casi vacío (por ejemplo "empuje" con el hombro
  // lesionado), se usa cuerpo completo: reparte lo que sí se puede hacer en todos los días.
  let week = buildWeek(splitFor(p.daysPerWeek, p.rank, bigGroupFrequency(p.frequency.target)));
  // Un día sin ningún ejercicio compuesto (solo aislados) tampoco sirve como sesión principal.
  const thin = [...week.built.values()].some((d) => d.main < MIN_EXERCISES || d.compounds === 0);
  const isFullBody = week.split.every((k) => k.startsWith('FULL'));
  if (thin && !isFullBody) {
    week = buildWeek(Array.from({ length: p.daysPerWeek }, (_, i) => (i % 2 === 0 ? 'FULL_A' : 'FULL_B')));
    notes.add('Por tu lesión: cuerpo completo, con ejercicios seguros.');
  }

  // ---- 6. Cobertura, volumen semanal, orden por rol y tiempo ----
  // Todo el ajuste opera sobre los días ya construidos. `refresh` deja cada día consistente: ordena
  // por rol, recalcula las series estructuradas (aproximaciones y drop sets) y los minutos reales.
  const exMap = new Map(input.exercises.map((e) => [e.id, e]));
  const isTimed = (it: GeneratedExercise) => it.reps_min === 1 && it.reps_max === 1;
  const coverageNotes: string[] = [];
  const uniqueDays = () => [...new Set(week.split.map((k) => week.built.get(k)!))];
  const occurrences = (day: ReturnType<typeof buildDay>) => week.split.filter((k) => week.built.get(k) === day).length;
  // Tope de tiempo: la duración redondeada a 5 min no pasa de la declarada + 10 %.
  const maxRaw = Math.floor((p.minutes * 1.1) / 5) * 5 + 2.49;
  const ROLE_RANK: Record<string, number> = {
    compuesto_principal: 0,
    compuesto_secundario: 1,
    aislamiento: 2,
    core: 3,
    cardio: 4,
    movilidad: 5,
  };
  const refresh = (day: ReturnType<typeof buildDay>) => {
    day.items.sort((a, b) => (ROLE_RANK[a.role ?? 'aislamiento'] ?? 2) - (ROLE_RANK[b.role ?? 'aislamiento'] ?? 2));
    // Los drop sets solo entran si la sesión sigue dentro del tiempo.
    for (const allowDrop of [true, false]) {
      let warmed = false;
      let drops = 0;
      let raw = WARMUP_MINUTES;
      for (const it of day.items) {
        const ex = exMap.get(it.exercise_id);
        if (!ex) continue;
        const warmup = !warmed && it.role === 'compuesto_principal' && isLoadedEquipment(ex.equipment);
        if (warmup) warmed = true;
        const drop = allowDrop && drops < MAX_DROPS_PER_SESSION && dropEligible(ctxFor(ex, p, it));
        if (drop) drops++;
        const plan = planFor(ex, p, it, { warmup, drop });
        it.set_plan = plan.set_plan;
        it.rir_target = plan.rir_target;
        it.rule_ids = plan.rule_ids;
        it.rest_seconds = plan.rest_seconds;
        raw += estimateMinutes(ex, it, p);
      }
      day.raw = raw;
      if (raw <= maxRaw || drops === 0) break;
    }
    day.main = day.items.filter((i) => i.role !== 'cardio' && i.role !== 'movilidad').length;
  };
  const allDays = uniqueDays();
  allDays.forEach(refresh);

  /** Ejercicios añadidos por cobertura o volumen: sus series pueden bajar a 2, pero no se quitan. */
  const kept = new WeakSet<GeneratedExercise>();
  const isCoverItem = (it: GeneratedExercise) => {
    const ex = exMap.get(it.exercise_id);
    return (
      !!ex &&
      ex.category !== 'stretching' &&
      ex.category !== 'cardio' &&
      Object.values(COVERAGE).some((c) => c.direct(ex))
    );
  };
  /** Un paso para liberar tiempo sin tocar cobertura ni compuestos: recorta series, luego quita aislamientos. */
  const trimStep = (day: ReturnType<typeof buildDay>): boolean => {
    const iso = day.items.filter((it) => it.role === 'aislamiento' && !isCoverItem(it) && !kept.has(it));
    const cut = [...iso].reverse().find((it) => it.sets > 2);
    if (cut) {
      cut.sets -= 1;
      refresh(day);
      return true;
    }
    // Cobertura: sus series bajan hasta 2 (con 2 por sesión ya se cumple el mínimo semanal).
    const coverCut = [...day.items]
      .reverse()
      .find(
        (it) =>
          isCoverItem(it) &&
          !isTimed(it) &&
          it.sets > 2 &&
          it.role !== 'cardio' &&
          it.role !== 'movilidad' &&
          it.role !== 'compuesto_principal',
      );
    if (coverCut) {
      coverCut.sets -= 1;
      refresh(day);
      return true;
    }
    const drop = iso[iso.length - 1];
    if (drop) {
      day.items.splice(day.items.indexOf(drop), 1);
      refresh(day);
      return true;
    }
    return false;
  };
  /** Último recurso (tiempo): series de compuestos no cobertura hasta 2, luego estiramientos. */
  const lastResortStep = (day: ReturnType<typeof buildDay>): boolean => {
    const cut = [...day.items]
      .reverse()
      .find((it) => !isTimed(it) && it.sets > 2 && it.role !== 'cardio' && it.role !== 'movilidad');
    if (cut) {
      cut.sets -= 1;
      refresh(day);
      return true;
    }
    const stretch = [...day.items].reverse().find((it) => it.role === 'movilidad');
    if (stretch) {
      day.items.splice(day.items.indexOf(stretch), 1);
      refresh(day);
      return true;
    }
    // Con 4 compuestos principales ya no cabe nada más: sale el último ejercicio sin cobertura.
    const mains = day.items.filter((it) => it.role !== 'cardio' && it.role !== 'movilidad');
    const out = [...mains].reverse().find((it) => !isCoverItem(it) && !kept.has(it));
    if (out && mains.length > 3) {
      day.items.splice(day.items.indexOf(out), 1);
      refresh(day);
      return true;
    }
    return false;
  };
  /**
   * Libera tiempo para un grupo con déficit quitando una serie a un ejercicio de OTRO grupo que
   * seguiría dentro de su rango mínimo (R-02). Nunca baja de 2 series.
   */
  const reallocateStep = (day: ReturnType<typeof buildDay>, needy: string[]): boolean => {
    const occ = week.split.filter((k) => week.built.get(k) === day).length;
    // Piso del donante: 80 % del mínimo del grupo (no se desnuda un grupo para vestir a otro).
    const floor = Math.ceil(bigGroupRange(p)[0] * 0.8);
    const needyTotal = week.split.reduce((n, k) => n + fractionalSets(week.built.get(k)!.items, exMap, needy), 0);
    const cut = [...day.items].reverse().find((it) => {
      const e = exMap.get(it.exercise_id);
      if (!e || isTimed(it) || it.sets <= 2 || it.role === 'cardio' || it.role === 'movilidad') return false;
      if (setWeight(e, needy) > 0) return false;
      return Object.values(BIG_GROUPS).every((g) => {
        const w = setWeight(e, g);
        if (w === 0) return true;
        const total = week.split.reduce((n, k) => n + fractionalSets(week.built.get(k)!.items, exMap, g), 0);
        // Solo cede quien queda por encima del grupo que se refuerza (reparto parejo).
        return total - occ * w >= Math.max(needyTotal + 1, floor);
      });
    });
    if (!cut) {
      // Sin series que ceder: los estiramientos (1 min c/u) son lo último que se sacrifica.
      const stretch = [...day.items].reverse().find((it) => it.role === 'movilidad');
      if (!stretch) return false;
      day.items.splice(day.items.indexOf(stretch), 1);
      refresh(day);
      return true;
    }
    cut.sets -= 1;
    refresh(day);
    return true;
  };
  const snapshot = (day: ReturnType<typeof buildDay>) => day.items.map((it) => ({ it, sets: it.sets }));
  const restore = (day: ReturnType<typeof buildDay>, snap: ReturnType<typeof snapshot>) => {
    day.items = snap.map((s) => {
      s.it.sets = s.sets;
      return s.it;
    });
    refresh(day);
  };
  /** Añade un ejercicio a un día liberando tiempo si hace falta. Falla (y restaura) si no cabe. */
  const tryAdd = (
    day: ReturnType<typeof buildDay>,
    item: GeneratedExercise,
    force = false,
    needy?: string[],
  ): boolean => {
    const snap = snapshot(day);
    // Tope de ejercicios por día del programa: si está lleno, cede el último aislamiento sin cobertura.
    while (day.main >= p.programme.maxExercises) {
      const out = [...day.items].reverse().find((it) => it.role === 'aislamiento' && !isCoverItem(it) && !kept.has(it));
      if (!out) break;
      day.items.splice(day.items.indexOf(out), 1);
      refresh(day);
    }
    if (force) {
      const out = [...day.items]
        .reverse()
        .find(
          (it) =>
            it.role !== 'compuesto_principal' && it.role !== 'cardio' && it.role !== 'movilidad' && !isCoverItem(it),
        );
      if (day.main >= p.programme.maxExercises && out) {
        day.items.splice(day.items.indexOf(out), 1);
        refresh(day);
      }
    }
    if (day.main >= p.programme.maxExercises) {
      restore(day, snap);
      return false;
    }
    const at = day.items.findIndex((i) => i.role === 'cardio' || i.role === 'movilidad');
    day.items.splice(at < 0 ? day.items.length : at, 0, item);
    refresh(day);
    kept.add(item);
    while (day.raw > maxRaw && (trimStep(day) || (needy && reallocateStep(day, needy))));
    if (day.raw > maxRaw && !force) {
      restore(day, snap);
      return false;
    }
    return true;
  };
  const candidatesFor = (day: ReturnType<typeof buildDay>, match: (e: Exercise) => boolean, strictPattern: boolean) => {
    const inDay = new Set(day.items.map((i) => i.exercise_id));
    const patterns = new Set(day.items.map((i) => patternOf(exMap.get(i.exercise_id)?.name ?? '', i.exercise_id)));
    return mainPool
      .filter(
        (e) =>
          match(e) &&
          !inDay.has(e.id) &&
          e.category !== 'plyometrics' &&
          e.category !== 'stretching' &&
          e.category !== 'cardio' &&
          !(strictPattern && patterns.has(patternOf(e.name, e.id))),
      )
      .map((e) => ({
        e,
        score:
          (STAPLES.has(e.name) ? 4 : 0) +
          (e.review_status === 'verificado' ? 1 : 0) +
          (performed.has(e.id) ? 0.6 : 0) -
          (stalled.has(e.id) ? 3 : 0) +
          (p.beginner && (e.equipment === 'machine' || e.equipment === 'cable') ? 0.6 : 0),
      }))
      .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name))
      .map((x) => x.e);
  };
  const weekSets = (f: (items: GeneratedExercise[]) => number) =>
    week.split.reduce((n, k) => n + f(week.built.get(k)!.items), 0);

  // -- Cobertura (P4): >= 2 series fraccionales semanales de grupos que suelen quedar fuera --
  if (!stretchOnly) {
    for (const [key, cover] of Object.entries(COVERAGE)) {
      // Aductores, abductores y pantorrillas se cubren siempre; el resto desde 3 días por semana.
      if (p.daysPerWeek < 3 && !['adductors', 'abductors', 'calves'].includes(key)) continue;
      const total = () => weekSets((items) => coverageSets(items, exMap, key));
      if (total() >= COVERAGE_MIN_SETS) continue;
      // 1) Subir las series de un ejercicio directo que ya está en la rutina.
      for (const day of uniqueDays()) {
        for (const it of day.items) {
          const ex = exMap.get(it.exercise_id);
          if (!ex || ex.category === 'stretching' || ex.category === 'cardio' || !cover.direct(ex)) continue;
          if (it.sets >= p.programme.maxSetsPerExercise) continue;
          while (total() < COVERAGE_MIN_SETS && it.sets < p.programme.maxSetsPerExercise) {
            it.sets += 1;
            refresh(day);
          }
        }
      }
      if (total() >= COVERAGE_MIN_SETS) continue;
      // 2) Añadir un ejercicio directo seguro (el catálogo ya viene filtrado por salud y equipo).
      const lower = uniqueDays().filter(
        (d) => d.name && LOWER_DAY_KEYS.has(week.split.find((k) => week.built.get(k) === d) ?? ''),
      );
      const pool = cover.lower && lower.length > 0 ? lower : uniqueDays();
      const days = [...pool].sort((a, b) => a.raw - b.raw);
      let added = false;
      for (const force of [false, true]) {
        for (const day of days) {
          const cand = candidatesFor(day, cover.direct, true)[0] ?? candidatesFor(day, cover.direct, false)[0];
          if (!cand) continue;
          const { item } = toItem(cand);
          item.sets = Math.max(2, Math.min(item.sets, 3));
          item.rationale = rationaleFor(cand, {
            slot: [cand.primary_muscles[0]],
            p,
            history: input.history,
            extra: `Cobertura mínima: ${volumeKeyName(cand.primary_muscles[0]).toLowerCase()}`,
          });
          if (tryAdd(day, item, force)) {
            added = true;
            used.add(cand.id);
            cand.primary_muscles.forEach((m) => trainedMuscles.add(m));
            break;
          }
        }
        if (added) break;
      }
      if (!added && !mainPool.some((e) => cover.direct(e))) {
        const indirect = uniqueDays()
          .flatMap((d) => d.items)
          .filter((it) => {
            const e = exMap.get(it.exercise_id);
            return !!e && e.secondary_muscles.includes(key);
          });
        if (cover.lower)
          coverageNotes.push(
            indirect.length > 0
              ? `${volumeKeyName(key)}: sin ejercicio directo posible con tu equipo, con trabajo indirecto en ${indirect.length} ejercicio(s).`
              : `${volumeKeyName(key)}: no hay ejercicio posible con tu equipo y limitaciones.`,
          );
      }
    }
  }

  // -- Volumen semanal por grupo grande con series fraccionales (R-02) --
  const [groupLo, groupHi] = bigGroupRange(p);
  const groupTotal = (muscles: string[]) => weekSets((items) => fractionalSets(items, exMap, muscles));
  for (const [, muscles] of Object.entries(BIG_GROUPS)) {
    for (let guard = 0; guard < 40; guard++) {
      const now = groupTotal(muscles);
      if (now === 0 || now >= groupLo) break;
      let done = false;
      // Primero: más series en un ejercicio existente (hasta el máximo por ejercicio).
      for (const day of uniqueDays()) {
        const occ = occurrences(day);
        const it = day.items.find((x) => {
          const e = exMap.get(x.exercise_id);
          return !!e && !isTimed(x) && x.sets < p.programme.maxSetsPerExercise && setWeight(e, muscles) === 1;
        });
        if (!it || now + occ > groupHi) continue;
        const snap = snapshot(day);
        it.sets += 1;
        refresh(day);
        while (day.raw > maxRaw && (trimStep(day) || reallocateStep(day, muscles)));
        if (day.raw > maxRaw) {
          restore(day, snap);
          continue;
        }
        done = true;
        break;
      }
      // Después: un segundo ejercicio del grupo.
      if (!done) {
        const trains = (d: ReturnType<typeof buildDay>) =>
          d.items.some((x) => {
            const e = exMap.get(x.exercise_id);
            return !!e && setWeight(e, muscles) === 1;
          });
        for (const day of [...uniqueDays()].sort((a, b) => Number(trains(b)) - Number(trains(a)) || a.raw - b.raw)) {
          const occ = occurrences(day);
          const cand = candidatesFor(day, (e) => e.primary_muscles.some((m) => muscles.includes(m)), true)[0];
          if (!cand || now + occ * 2 > groupHi) continue;
          const { item } = toItem(cand);
          item.sets = 2;
          item.rationale = rationaleFor(cand, {
            slot: [cand.primary_muscles[0]],
            p,
            history: input.history,
            extra: 'Grupo bajo lo recomendado',
          });
          if (tryAdd(day, item, false, muscles)) {
            used.add(cand.id);
            done = true;
            break;
          }
        }
      }
      if (!done) break;
    }
    for (let guard = 0; guard < 40; guard++) {
      if (groupTotal(muscles) <= groupHi) break;
      let done = false;
      for (const day of uniqueDays()) {
        const it = [...day.items].reverse().find((x) => {
          const e = exMap.get(x.exercise_id);
          return !!e && !isTimed(x) && x.sets > 2 && setWeight(e, muscles) > 0;
        });
        if (!it) continue;
        it.sets -= 1;
        refresh(day);
        done = true;
        break;
      }
      if (!done) break;
    }
  }

  // -- Músculos menores (bíceps, tríceps, pantorrillas, abdomen...): tope semanal por serie principal --
  const bigMuscles = new Set(Object.values(BIG_GROUPS).flat());
  const primaryTotals = () => {
    const tot = new Map<string, number>();
    for (const k of week.split)
      for (const it of week.built.get(k)!.items) {
        const m = exMap.get(it.exercise_id)?.primary_muscles[0];
        if (m && !bigMuscles.has(m) && !isTimed(it) && it.role !== 'cardio' && it.role !== 'movilidad')
          tot.set(m, (tot.get(m) ?? 0) + it.sets);
      }
    return tot;
  };
  for (let guard = 0; guard < 40; guard++) {
    const over = [...primaryTotals().entries()].find(([m, n]) => n > (weeklyRange(m, p.programme)?.[1] ?? 99));
    if (!over) break;
    let done = false;
    for (const day of uniqueDays()) {
      const it = day.items.find(
        (x) => exMap.get(x.exercise_id)?.primary_muscles[0] === over[0] && !isTimed(x) && x.sets > 2,
      );
      if (!it) continue;
      it.sets -= 1;
      refresh(day);
      done = true;
      break;
    }
    if (!done) break;
  }

  // -- Tiempo (P10): nada pasa de la duración declarada + 10 % --
  for (const day of uniqueDays()) {
    for (let guard = 0; guard < 60 && day.raw > maxRaw; guard++) {
      if (!trimStep(day) && !lastResortStep(day)) break;
    }
  }
  for (const d of week.built.values()) d.minutes = Math.round(d.raw / 5) * 5;

  // ---- Marcas de fuerza y frecuencia pedida ----
  if (p.strength) {
    notes.add(
      `Tus marcas indican nivel ${['principiante', 'intermedio', 'avanzado'][p.strength.rank]}: las cargas parten de ahí.`,
    );
  }
  for (const g of p.frequency.raised) {
    notes.add(`${labelOf(FREQUENCY_GROUPS, g)}: subimos de 1 a 2 veces por semana, rinde más.`);
  }
  const shortOf: string[] = [];
  for (const [g, want] of Object.entries(p.frequency.target)) {
    const muscles = FREQUENCY_MUSCLES[g] ?? [];
    const got = week.split.filter((k) =>
      week.built
        .get(k)!
        .items.some((it) => !isTimed(it) && muscles.includes(exMap.get(it.exercise_id)?.primary_muscles[0] ?? '')),
    ).length;
    if (got < want)
      shortOf.push(
        `${labelOf(FREQUENCY_GROUPS, g).toLowerCase()} ${got} ${plural(got, 'vez', 'veces')} (pediste ${want})`,
      );
  }
  if (shortOf.length > 0) notes.add(`Con tus ${p.daysPerWeek} días quedó: ${shortOf.join(', ')}.`);

  /** Claves de volumen con trabajo directo en un día. */
  const directKeysOf = (key: string): string[] => [
    ...new Set(
      week.built
        .get(key)!
        .items.filter((it) => !isTimed(it))
        .map((it) => exMap.get(it.exercise_id)?.primary_muscles[0])
        .filter((k): k is string => !!k),
    ),
  ];

  const days: GeneratedDay[] = week.split.map((key, d) => {
    const day = week.built.get(key)!;
    const keys = directKeysOf(key);
    return {
      day_index: d + 1,
      name: `Día ${d + 1} · ${day.name}`,
      estimated_minutes: day.minutes,
      objective: keys.length
        ? `${labelOf(GOAL_OPTIONS, p.goal)}: trabajo directo de ${keys.map((k) => volumeKeyName(k).toLowerCase()).join(', ')}.`
        : `${labelOf(GOAL_OPTIONS, p.goal)}.`,
      exercises: day.items.map((e) => ({ ...e })),
    };
  });

  // ---- Recuperación entre sesiones consecutivas ----
  const allFullBody = week.split.every((k) => k.startsWith('FULL'));
  if (allFullBody && week.split.length > 1) {
    notes.add('Cuerpo completo: deja al menos un día de descanso entre sesiones.');
  }
  for (let d = 0; !allFullBody && d + 1 < week.split.length; d++) {
    const a = new Set(directKeysOf(week.split[d]));
    const shared = directKeysOf(week.split[d + 1]).filter((k) => a.has(k) && k !== 'abdominals');
    if (shared.length > 0) {
      notes.add(
        `Día ${d + 1} y Día ${d + 2} comparten ${shared.map((k) => volumeKeyName(k).toLowerCase()).join(', ')}: deja al menos un día de descanso entre ellos.`,
      );
    }
  }
  // Con historial: avisa si el primer día repite un grupo entrenado hace menos de 48 h.
  if (input.history && days.length > 0) {
    const recent = directKeysOf(week.split[0]).filter((k) => (input.history!.hoursSince[k] ?? Infinity) < 48);
    if (recent.length > 0) {
      const alt = week.split.findIndex((k) =>
        directKeysOf(k).every((m) => (input.history!.hoursSince[m] ?? Infinity) >= 48),
      );
      notes.add(
        `Según tus registros entrenaste ${recent.map((k) => volumeKeyName(k).toLowerCase()).join(', ')} hace menos de 48 h: ${
          alt > 0 ? `empieza por el Día ${alt + 1}` : 'espera un día antes de empezar'
        }.`,
      );
    }
  }
  for (const n of coverageNotes) notes.add(n);

  // ---- Avisos para la persona (lo más importante primero) ----
  const labelArea = (a: string) => labelOf(BODY_AREA_OPTIONS, a).toLowerCase();

  if (p.pregnant) {
    notes.add('Embarazo: sin impacto ni presión abdominal. Que tu médico la apruebe.');
  } else if (p.postpartum) {
    notes.add('Posparto: sin abdomen intenso ni impacto. Pide el visto bueno médico.');
  }
  if (input.health.has_medical_condition) {
    notes.add('Condición médica: consulta a tu médico antes de empezar.');
  } else if (p.senior) {
    notes.add('Ajustada a tu edad: sin impacto fuerte.');
  }
  if (p.activeInjuryAreas.size > 0) {
    notes.add(`Sin ejercicios que carguen: ${[...p.activeInjuryAreas].map(labelArea).join(', ')}.`);
  }
  if (p.recoveredSurgeries > 0) {
    notes.add('Cirugías previas: empieza con cargas bajas.');
  }
  if (p.longLayoff) {
    notes.add('Más de 6 meses sin entrenar: partes como principiante.');
  } else if (p.midLayoff) {
    notes.add('Hace un tiempo sin entrenar: empiezas suave.');
  } else if (goals.includes('retomar')) {
    notes.add('Retomas: ejercicios básicos y poco peso.');
  }
  if (p.starterVolume) {
    notes.add('Empiezas con 2 series por ejercicio para adaptarte. Las series suben con tu progreso.');
  }
  if (p.poorSleep) {
    notes.add('Duermes poco: menos series. Dormir 7-8 h ayuda mucho.');
  }
  if (p.sedentary && p.beginner) {
    notes.add('Camina a diario y sube la intensidad de a poco.');
  }
  if (!stretchOnly) {
    const [r0, r1] = p.programme.rir;
    notes.add(
      r0 === 0
        ? `Termina cada serie cerca del fallo (máx. ${r1} ${plural(r1, 'repetición', 'repeticiones')} en reserva).`
        : `Termina cada serie con ${r0}-${r1} repeticiones en reserva. La técnica va primero.`,
    );
    notes.add('Calienta: 5 min de cardio suave y 1 serie liviana.');
    notes.add('Cuando completes todas las repeticiones, sube un poco el peso.');
    const weeks = p.programme.mesocycleWeeks;
    notes.add(`Semana ${weeks + 1}: semana más suave (descarga) con la mitad de series.`);
  }
  if (p.programme.approach === 'alta_intensidad') {
    notes.add('Pocas series muy exigentes y descansos largos entre días.');
    if (input.health.days_per_week && input.health.days_per_week > p.programme.maxDays) {
      notes.add(`Con este enfoque bastan ${p.programme.maxDays} días.`);
    }
  } else if (p.programme.approach === 'alto_volumen') {
    notes.add('Muchas series: si no te recuperas, baja una serie.');
  }
  if (p.highStress) {
    notes.add('Estrés alto: menos series para que te recuperes.');
  }
  const protein = proteinTarget(input.weightKg ?? null, input.health.nutrition_phase);
  if (protein) {
    notes.add(`Proteína al día: ${protein[0]}-${protein[1]} g.`);
  }
  if (wantsCardio && !stretchOnly) {
    notes.add('Cardio después de las pesas, a ritmo moderado.');
  }
  if (styles.includes('no_se')) {
    notes.add('Rutina básica de musculación para partir.');
  }
  if (styles.includes('halterofilia')) {
    notes.add(
      gear.has('plataforma')
        ? 'Halterofilia: aprende la técnica con un entrenador.'
        : 'Sin plataforma: solo fuerza base, no levantamientos olímpicos.',
    );
  }
  if (goals.includes('postura')) {
    notes.add('Más espalda, abdomen y estiramientos para tu postura.');
  }
  if (focusAreas.size > 0) {
    notes.add(`Más trabajo en: ${[...focusAreas].map((a) => labelOf(FOCUS_OPTIONS, a).toLowerCase()).join(', ')}.`);
  }
  if (wantsCardio && cardioPool.length === 0) {
    notes.add('Cardio: 15-20 min de caminata rápida al final.');
  }
  if (GYMS.has(input.place)) {
    notes.add('Si falta una máquina, pide un reemplazo al profesor.');
  }
  if (gear.size === 0 && !stretchOnly) {
    notes.add('Sin equipo: ejercicios con tu peso. Unas bandas ayudan mucho.');
  }
  const missing = [...unavailable].filter((m) => !trainedMuscles.has(m) && !MINOR_MUSCLES.has(m));
  if (missing.length > 0) {
    notes.add(`Sin ejercicios seguros para: ${missing.map((m) => MUSCLE_ES[m] ?? m).join(', ')}.`);
  }
  if (days.every((d) => d.exercises.length === 0)) {
    notes.add('No se pudo armar la rutina. Revisa tu equipo y lesiones.');
  }

  // ---- Avisos honestos: grupos grandes bajo el mínimo semanal tras el ajuste ----
  const volumeWarnings: VolumeWarning[] = [];
  const [minSets] = bigGroupRange(p);
  const REASON_TEXT: Record<VolumeWarning['reason'], string> = {
    tiempo: `Con sesiones de ${p.minutes} min no caben más.`,
    dias: 'Con 2 días por semana no caben más.',
    lesion: 'Tu lesión activa limita ese grupo.',
    objetivo: 'El cardio ocupa parte de la sesión.',
  };
  const GROUP_ES: Record<string, string> = {
    pecho: 'Pecho',
    espalda: 'Espalda',
    cuadriceps: 'Cuádriceps',
    isquios: 'Isquiotibiales',
    gluteos: 'Glúteos',
    hombros: 'Hombros',
  };
  if (!stretchOnly) {
    for (const [key, muscles] of Object.entries(BIG_GROUPS)) {
      const sets = week.split.reduce((n, k) => n + fractionalSets(week.built.get(k)!.items, exMap, muscles), 0);
      if (sets >= minSets) continue;
      const hasOptions = mainPool.some((e) => e.primary_muscles.some((m) => muscles.includes(m)));
      const injured = p.activeInjuryAreas.size > 0 && !hasOptions;
      // Un grupo sin ningún trabajo solo se avisa si una lesión lo excluye.
      if (sets === 0 && !injured) continue;
      const reason: VolumeWarning['reason'] = injured
        ? 'lesion'
        : p.daysPerWeek === 2
          ? 'dias'
          : goalKindOf(p) === 'resistencia' || (wantsCardio && cardioPool.length > 0)
            ? 'objetivo'
            : 'tiempo';
      const group = BIG_GROUP_LABEL[key];
      volumeWarnings.push({ group, sets, min: minSets, reason });
      notes.add(
        `${GROUP_ES[group]}: ${String(sets).replace('.', ',')} ${plural(sets, 'serie semanal', 'series semanales')} (ideal: ${minSets} o más). ${REASON_TEXT[reason]}`,
      );
    }
  }

  return {
    name: `Rutina ${labelOf(GOAL_OPTIONS, p.goal).toLowerCase()} · ${p.daysPerWeek} días`,
    goal: p.goal,
    days_per_week: p.daysPerWeek,
    place: input.place,
    notes: [...notes],
    days,
    volume_warnings: volumeWarnings,
  };
}
