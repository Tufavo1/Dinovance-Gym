/**
 * FUENTE ÚNICA de las reglas de contraindicación (ADR-002). Las usan el generador de rutinas, el
 * creador manual (vía `validate.ts`) y, convertidas a datos por `scripts/build-safety-sql.mjs`,
 * la base de datos (tabla `public.safety_rules`, función `public.exercise_block_reasons`).
 *
 * Son restricciones de seguridad: nunca se relajan para que una rutina "salga". No reemplazan a un
 * profesional. TypeScript puro y determinista.
 */
import type { AreaMuscle, Exercise } from '../models';

/** Categorías que se evitan con condición médica, embarazo o edad avanzada. */
export const HIGH_RISK_CATS = new Set(['plyometrics', 'olympic weightlifting', 'powerlifting', 'strongman']);

/** Categorías que se bloquean por zona lesionada. */
export const AREA_BLOCKED_CATS: Record<string, string[]> = {
  espalda_baja: ['olympic weightlifting', 'powerlifting', 'strongman'],
  rodilla: ['plyometrics', 'olympic weightlifting', 'strongman'],
  tobillo: ['plyometrics', 'olympic weightlifting', 'strongman'],
  cadera: ['plyometrics', 'olympic weightlifting', 'strongman'],
  hombro: ['olympic weightlifting', 'strongman'],
  muneca: ['olympic weightlifting', 'strongman'],
  codo: ['strongman'],
  cuello: ['olympic weightlifting', 'strongman'],
};

/** Movimientos que cargan la zona, más allá del músculo principal. */
export const AREA_NAME_RULES: Record<string, RegExp> = {
  hombro:
    /overhead|behind the neck|snatch|jerk|military|arnold|upright row|push press|handstand|\bdips?\b|plank|push-?up/i,
  espalda_baja:
    /deadlift|good morning|bent over|bent-over|t-bar|long bar|hyperextension|back extension|clean|snatch|superman|stiff|romanian|sit-up|situp|barbell.*(row|lunge|squat)|walking lunge|hip thrust|glute bridge/i,
  rodilla:
    /squat|lunge|jump|leg extension|leg press|hack|step-up|step ups|sprint|pistol|box|hop|jogging|running|stairmaster|step mill/i,
  cadera: /squat|lunge|deadlift|hip|jump|sprint|abduct|adduct|good morning/i,
  tobillo: /jump|sprint|calf|hop|skip|run|jog|box|lunge|stairmaster|step mill/i,
  muneca: /push-up|pushup|handstand|clean|snatch|wrist|plank|front squat/i,
  codo: /skull|french|extension|\bdips?\b|chin|close-grip|preacher/i,
  cuello: /neck|shrug|behind the neck|bridge|headstand/i,
  abdomen: /sit-up|situp|crunch|plank|leg raise|twist|woodchop/i,
};

/** Embarazo: sin ejercicios boca arriba/abajo, impacto, torsión ni presión abdominal. */
export const PREGNANCY_AVOID =
  /crunch|sit-up|situp|leg raise|twist|plank|jump|hop|sprint|running|jogging|bench press|prone|lying|superman|bridge|hip thrust|woodchop|mountain|burpee|push-up|pushup|dead bug|air bike|bicycle|inchworm|locust|lower back curl|cobra|olympic|snatch|clean|jerk|deadlift/i;
/** Posparto: se evita la presión abdominal fuerte hasta que un profesional lo autorice. */
export const POSTPARTUM_AVOID =
  /crunch|sit-up|situp|leg raise|twist|plank|woodchop|mountain|burpee|jump|hop|running|jogging/i;

/**
 * Embarazo (migración 031): colgarse con carga o con anillas, trepar la cuerda, balanceos balísticos con pesa rusa,
 * lanzamientos de balón y thrusters. Aumentan la presión abdominal o exigen una fuerza explosiva con la columna
 * cargada. Solo AÑADE exclusiones: el generador y el creador manual las aplican junto con PREGNANCY_AVOID.
 */
export const PREGNANCY_AVOID_LOADED =
  /rope climb|weighted (pull|chin)|ring dips?|glute.?ham raise|kettlebell swing|wall ball|thruster/i;
/**
 * Posparto (migración 031), mismo criterio que POSTPARTUM_AVOID (presión abdominal fuerte e impacto): trepar cuerda,
 * balanceos con pesa rusa y lanzamientos. Dominadas con lastre, fondos en anillas y glute-ham no se añaden: no
 * cargan el abdomen ni el suelo pélvico más que otro ejercicio de fuerza.
 */
export const POSTPARTUM_AVOID_BALLISTIC = /rope climb|kettlebell swing|wall ball|thruster/i;

/*
 * DEF-SALUD-1 (Etapa 0). Las listas de palabras del nombre dejan pasar ejercicios que incumplen la
 * política declarada arriba (p. ej. "Dumbbell Flyes" se hace tumbada boca arriba). Las reglas
 * siguientes SOLO AÑADEN exclusiones, con datos reales del catálogo: el texto de ejecución del
 * dataset, el patrón de movimiento de la ficha, los músculos y el equipo. No hay datos de postura
 * en el catálogo, así que si no se puede determinar que un ejercicio cumple la política, se
 * excluye de la selección automática (mejor de menos que de más).
 * PENDIENTE: revisión clínica humana de esta política (no la sustituye).
 */

/**
 * Ejecución tumbada (boca arriba, boca abajo o con la cabeza más baja) según las instrucciones del
 * dataset en inglés ("Lie down on a flat bench…", "lie facedown…", "decline bench…").
 */
export const LYING_INSTRUCTIONS =
  /\b(lie|lies|lying|lay|laying|supine|prone|decline)\b|face ?down|face ?up|on your back|on your stomach/i;
/** Lo mismo en las instrucciones propias en español ("Túmbate de lado…", "boca arriba"…). */
export const LYING_INSTRUCTIONS_ES =
  /t[uú]mbate|tumbad[oa]|ac[uú]estate|acostad[oa]|boca arriba|boca abajo|dec[uú]bito|declinad[oa]/i;

/**
 * Embarazo — patrones de la ficha que implican presión o flexión abdominal, extensión de columna
 * (habitualmente boca abajo) o elevación de piernas/cadera (habitualmente tumbada o colgada).
 */
export const PREGNANCY_AVOID_PATTERNS = new Set([
  'flexion_columna',
  'extension_columna',
  'core_estabilidad',
  'flexion_cadera',
]);
/** Embarazo — motor principal en el abdomen o la zona lumbar (claves de músculo del dataset). */
export const PREGNANCY_AVOID_MUSCLES = new Set(['abdominals', 'lower back']);
/** Equipo libre: con él, un empuje horizontal o unas aperturas de pecho se hacen tumbada o reclinada. */
export const FREE_WEIGHT_EQUIPMENT = new Set(['barbell', 'dumbbell', 'kettlebells', 'e-z curl bar']);
export const HORIZONTAL_CHEST_PATTERNS = new Set(['empuje_horizontal', 'aduccion_horizontal_hombro']);

/** Posparto — flexión de columna declarada en la ficha (abdominales tipo crunch). */
export const POSTPARTUM_AVOID_PATTERNS = new Set(['flexion_columna']);

/**
 * Patrones de la ficha que cargan cada zona lesionada. Traducen a datos estructurados las mismas
 * familias de movimiento que AREA_NAME_RULES ya busca por nombre (press por encima de la cabeza,
 * bisagra, sentadilla, gemelos, agarre, codo, encogimientos, abdominales). Solo añaden exclusiones.
 */
export const AREA_PATTERN_RULES: Record<string, string[]> = {
  hombro: ['empuje_vertical'],
  espalda_baja: ['dominante_cadera', 'extension_columna', 'flexion_columna'],
  rodilla: ['dominante_rodilla', 'extension_rodilla'],
  cadera: ['dominante_cadera', 'dominante_rodilla', 'aduccion_cadera', 'abduccion_cadera', 'flexion_cadera'],
  tobillo: ['flexion_plantar', 'flexion_dorsal', 'eversion_tobillo'],
  muneca: ['antebrazo_agarre'],
  codo: ['flexion_codo', 'extension_codo'],
  cuello: ['elevacion_escapular'],
  abdomen: ['flexion_columna', 'core_estabilidad', 'flexion_cadera'],
};

/**
 * Qué músculos del dataset cargan cada zona y con qué riesgo. Copia de `public.area_muscles`
 * (supabase/schema.sql); el generador sigue aceptando la tabla que cargó del catálogo y este valor
 * es el de referencia para el núcleo compartido y para la base.
 */
export const AREA_MUSCLES: AreaMuscle[] = (
  [
    ['cuello', 'neck', 'alto'],
    ['cuello', 'traps', 'medio'],
    ['hombro', 'shoulders', 'alto'],
    ['hombro', 'chest', 'medio'],
    ['hombro', 'lats', 'medio'],
    ['hombro', 'traps', 'medio'],
    ['hombro', 'triceps', 'medio'],
    ['codo', 'biceps', 'alto'],
    ['codo', 'triceps', 'alto'],
    ['codo', 'forearms', 'medio'],
    ['muneca', 'forearms', 'alto'],
    ['muneca', 'biceps', 'medio'],
    ['muneca', 'triceps', 'medio'],
    ['pecho', 'chest', 'alto'],
    ['espalda_alta', 'middle back', 'alto'],
    ['espalda_alta', 'lats', 'alto'],
    ['espalda_alta', 'traps', 'medio'],
    ['espalda_baja', 'lower back', 'alto'],
    ['espalda_baja', 'hamstrings', 'medio'],
    ['espalda_baja', 'glutes', 'medio'],
    ['espalda_baja', 'abdominals', 'medio'],
    ['abdomen', 'abdominals', 'alto'],
    ['cadera', 'glutes', 'alto'],
    ['cadera', 'abductors', 'alto'],
    ['cadera', 'adductors', 'alto'],
    ['cadera', 'hamstrings', 'medio'],
    ['cadera', 'quadriceps', 'medio'],
    ['rodilla', 'quadriceps', 'alto'],
    ['rodilla', 'hamstrings', 'medio'],
    ['rodilla', 'calves', 'medio'],
    ['tobillo', 'calves', 'alto'],
  ] as const
).map(([area, muscle, risk]) => ({ area, muscle, risk }));

export interface InjuryLite {
  body_area: string;
  status: string;
  kind?: string | null;
}

/**
 * Embarazo (DEF-SALUD-1): ¿los datos del catálogo indican que el ejercicio se hace tumbada, con
 * presión o flexión abdominal, o no permiten descartarlo? Complementa a PREGNANCY_AVOID (nombre).
 */
export function pregnancyUnsafe(ex: Exercise): boolean {
  if (PREGNANCY_AVOID_PATTERNS.has(ex.movement_pattern ?? '')) return true;
  if (ex.primary_muscles.some((m) => PREGNANCY_AVOID_MUSCLES.has(m))) return true;
  if ((ex.instructions ?? []).some((t) => LYING_INSTRUCTIONS.test(t))) return true;
  if ((ex.instructions_es ?? []).some((t) => LYING_INSTRUCTIONS_ES.test(t))) return true;
  // Con peso libre, un empuje horizontal o unas aperturas de pecho exigen estar tumbada o reclinada
  // en un banco o en el suelo. Sin patrón en la ficha no se puede descartar: también se excluye.
  if (FREE_WEIGHT_EQUIPMENT.has(ex.equipment ?? '')) {
    const pattern = ex.movement_pattern ?? null;
    if (pattern ? HORIZONTAL_CHEST_PATTERNS.has(pattern) : ex.primary_muscles[0] === 'chest') return true;
  }
  return false;
}

/** Embarazo: el ejercicio se evita por nombre o por los datos del catálogo. */
export function pregnancyBlocks(ex: Exercise): boolean {
  const name = ex.name.toLowerCase();
  return PREGNANCY_AVOID.test(name) || PREGNANCY_AVOID_LOADED.test(name) || pregnancyUnsafe(ex);
}

/** Posparto: el ejercicio se evita por nombre o por el patrón de la ficha. */
export function postpartumBlocks(ex: Exercise): boolean {
  const name = ex.name.toLowerCase();
  return (
    POSTPARTUM_AVOID.test(name) ||
    POSTPARTUM_AVOID_BALLISTIC.test(name) ||
    POSTPARTUM_AVOID_PATTERNS.has(ex.movement_pattern ?? '')
  );
}

/** Categoría de alto riesgo (impacto, halterofilia...) que se evita con cautela. */
export function highRiskCategory(ex: Exercise): boolean {
  return !!ex.category && HIGH_RISK_CATS.has(ex.category);
}

/** Cautela: condición médica, embarazo, posparto o 60 años o más. */
export function isCautious(o: {
  has_medical_condition?: boolean | null;
  pregnancy_status?: string | null;
  age?: number | null;
}): boolean {
  return (
    !!o.has_medical_condition ||
    o.pregnancy_status === 'embarazada' ||
    o.pregnancy_status === 'posparto' ||
    (o.age !== null && o.age !== undefined && o.age >= 60)
  );
}

/** ¿Alguna lesión ACTIVA de la lista contraindica el ejercicio? (músculos, patrón, categoría y nombre). */
export function injuryBlocks(ex: Exercise, injuries: InjuryLite[], areaMuscles: AreaMuscle[] = AREA_MUSCLES): boolean {
  const name = ex.name.toLowerCase();
  for (const inj of injuries) {
    if (inj.status !== 'activa') continue;
    if (AREA_PATTERN_RULES[inj.body_area]?.includes(ex.movement_pattern ?? '')) return true;
    const rows = areaMuscles.filter((a) => a.area === inj.body_area);
    const high = new Set(rows.filter((r) => r.risk === 'alto').map((r) => r.muscle));
    const mid = new Set(rows.filter((r) => r.risk === 'medio').map((r) => r.muscle));
    if (ex.category !== 'cardio' && ex.category !== 'stretching') {
      if (ex.primary_muscles.some((m) => high.has(m))) return true;
      if (ex.secondary_muscles.some((m) => high.has(m))) return true;
      if (inj.kind === 'cirugia' && ex.primary_muscles.some((m) => mid.has(m))) return true;
    }
    if (ex.category && AREA_BLOCKED_CATS[inj.body_area]?.includes(ex.category)) return true;
    if (AREA_NAME_RULES[inj.body_area]?.test(name)) return true;
  }
  return false;
}

/** Fila de `public.safety_rules` (la base aplica las mismas reglas; ver `scripts/build-safety-sql.mjs`). */
export interface SafetyRuleRow {
  rule: 'lesion' | 'embarazo' | 'posparto' | 'riesgo_alto';
  /** Zona corporal (solo en 'lesion'); '' en el resto. */
  area: string;
  kind:
    | 'musculo'
    | 'musculo_cirugia'
    | 'musculo_primario'
    | 'categoria'
    | 'patron'
    | 'nombre_regex'
    | 'instruccion_regex'
    | 'equipo_pecho'
    | 'patron_pecho';
  value: string;
}

/** Sintaxis ARE de Postgres: `\b` (límite de palabra de JS) es `\y`. El resto de estos patrones coincide. */
const pgRegex = (r: RegExp) => r.source.replace(/\\b/g, '\\y');

/**
 * Reglas de la migración 020 (publicada: no cambia). `scripts/build-safety-sql.mjs` comprueba que 020 coincide
 * con esta lista y que la 031 contiene `safetyRuleRowsAdded031()`.
 */
export function safetyRuleRowsBase(): SafetyRuleRow[] {
  const rows: SafetyRuleRow[] = [];
  const add = (rule: SafetyRuleRow['rule'], area: string, kind: SafetyRuleRow['kind'], value: string) =>
    rows.push({ rule, area, kind, value });
  const areas = [...new Set([...AREA_MUSCLES.map((a) => a.area), ...Object.keys(AREA_PATTERN_RULES)])].sort();
  for (const area of areas) {
    for (const a of AREA_MUSCLES.filter((x) => x.area === area)) {
      add('lesion', area, a.risk === 'alto' ? 'musculo' : 'musculo_cirugia', a.muscle);
    }
    for (const c of AREA_BLOCKED_CATS[area] ?? []) add('lesion', area, 'categoria', c);
    for (const p of AREA_PATTERN_RULES[area] ?? []) add('lesion', area, 'patron', p);
    if (AREA_NAME_RULES[area]) add('lesion', area, 'nombre_regex', pgRegex(AREA_NAME_RULES[area]));
  }
  add('embarazo', '', 'nombre_regex', pgRegex(PREGNANCY_AVOID));
  for (const p of PREGNANCY_AVOID_PATTERNS) add('embarazo', '', 'patron', p);
  for (const m of PREGNANCY_AVOID_MUSCLES) add('embarazo', '', 'musculo_primario', m);
  add('embarazo', '', 'instruccion_regex', pgRegex(LYING_INSTRUCTIONS));
  add('embarazo', '', 'instruccion_regex', pgRegex(LYING_INSTRUCTIONS_ES));
  for (const e of FREE_WEIGHT_EQUIPMENT) add('embarazo', '', 'equipo_pecho', e);
  for (const p of HORIZONTAL_CHEST_PATTERNS) add('embarazo', '', 'patron_pecho', p);
  add('posparto', '', 'nombre_regex', pgRegex(POSTPARTUM_AVOID));
  for (const p of POSTPARTUM_AVOID_PATTERNS) add('posparto', '', 'patron', p);
  for (const c of HIGH_RISK_CATS) add('riesgo_alto', '', 'categoria', c);
  return rows;
}

/** Reglas que agrega la migración 031 (auditoría M-3), a continuación de las de la 020. */
export function safetyRuleRowsAdded031(): SafetyRuleRow[] {
  return [
    { rule: 'embarazo', area: '', kind: 'nombre_regex', value: pgRegex(PREGNANCY_AVOID_LOADED) },
    { rule: 'posparto', area: '', kind: 'nombre_regex', value: pgRegex(POSTPARTUM_AVOID_BALLISTIC) },
  ];
}

/** Todas las reglas como filas, en orden determinista (es lo que hay en la base tras la migración 031). */
export function safetyRuleRows(): SafetyRuleRow[] {
  return [...safetyRuleRowsBase(), ...safetyRuleRowsAdded031()];
}
