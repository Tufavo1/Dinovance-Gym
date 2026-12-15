/**
 * PRUEBAS DE CARACTERIZACIÓN del generador de rutinas (línea de referencia de la Etapa 0).
 *
 * Fijan el comportamiento de HOY para que el refactor a patrones motrices no relaje ninguna
 * restricción de salud sin que una prueba lo delate. Amplían generator.spec.ts, no lo repiten.
 *
 * Datos: catálogo sintético cuyos nombres y atributos imitan al dataset real (free-exercise-db),
 * porque las reglas de salud trabajan sobre el nombre en inglés, la categoría y los músculos.
 * No hay ningún dato personal.
 */
import { ALL_GEAR, PLACE_PRESETS, requiredGear } from '../equipment';
import { BODY_AREA_OPTIONS, type AreaMuscle, type Exercise, type HealthProfile, type InjuryRecord } from '../models';
import {
  allowedExerciseIds,
  exercisesForMuscle,
  findAlternatives,
  generateRoutine,
  type GeneratedRoutine,
  type GeneratorInput,
} from './generator';

type Extra = Partial<Omit<Exercise, 'id' | 'name' | 'primary_muscles'>>;

function ex(name: string, primary: string[], o: Extra = {}): Exercise {
  return {
    id: name.replace(/[^A-Za-z0-9]+/g, '_'),
    name,
    category: 'strength',
    level: 'beginner',
    force_type: 'push',
    mechanic: 'compound',
    equipment: 'machine',
    primary_muscles: primary,
    secondary_muscles: [],
    instructions: [],
    images: [],
    ...o,
  };
}

const iso: Extra = { mechanic: 'isolation' };
const body: Extra = { equipment: 'body only' };
const stretch = (name: string, primary: string[]): Exercise =>
  ex(name, primary, { category: 'stretching', equipment: null, mechanic: null, force_type: 'static' });
const cardio = (name: string, o: Extra = {}): Exercise =>
  ex(name, ['quadriceps'], { category: 'cardio', mechanic: null, ...o });

const CATALOG: Exercise[] = [
  // ---- Tren inferior ----
  ex('Hack Squat', ['quadriceps'], { secondary_muscles: ['glutes', 'adductors'] }),
  ex('Leg Press', ['quadriceps'], { secondary_muscles: ['glutes', 'hamstrings'] }),
  ex('Leg Extensions', ['quadriceps'], iso),
  ex('Bodyweight Squat', ['quadriceps'], { ...body, secondary_muscles: ['glutes', 'hamstrings'] }),
  ex('Dumbbell Lunges', ['quadriceps'], { equipment: 'dumbbell', secondary_muscles: ['glutes', 'hamstrings'] }),
  ex('Barbell Full Squat', ['quadriceps'], {
    equipment: 'barbell',
    level: 'intermediate',
    secondary_muscles: ['glutes', 'hamstrings', 'lower back'],
  }),
  ex('Seated Leg Curl', ['hamstrings'], { ...iso, force_type: 'pull', secondary_muscles: ['calves'] }),
  ex('Standing Leg Curl', ['hamstrings'], { ...iso, force_type: 'pull' }),
  ex('Romanian Deadlift', ['hamstrings'], {
    equipment: 'barbell',
    force_type: 'pull',
    secondary_muscles: ['glutes', 'lower back'],
  }),
  ex('Stiff-Legged Dumbbell Deadlift', ['hamstrings'], {
    equipment: 'dumbbell',
    force_type: 'pull',
    secondary_muscles: ['glutes', 'lower back'],
  }),
  ex('Barbell Deadlift', ['lower back'], {
    equipment: 'barbell',
    level: 'intermediate',
    force_type: 'pull',
    secondary_muscles: ['hamstrings', 'glutes', 'quadriceps', 'traps', 'forearms'],
  }),
  ex('Superman', ['lower back'], { ...body, secondary_muscles: ['glutes', 'hamstrings'] }),
  ex('Barbell Hip Thrust', ['glutes'], {
    equipment: 'barbell',
    category: 'powerlifting',
    level: 'intermediate',
    secondary_muscles: ['hamstrings'],
  }),
  ex('Glute Kickback', ['glutes'], { ...body, ...iso, secondary_muscles: ['hamstrings'] }),
  ex('Pull Through', ['glutes'], { equipment: 'cable', force_type: 'pull', secondary_muscles: ['hamstrings'] }),
  ex('Thigh Adductor', ['adductors'], { ...iso, movement_pattern: 'aduccion_cadera', review_status: 'verificado' }),
  ex('Cable Hip Adduction', ['adductors'], {
    ...iso,
    equipment: 'cable',
    movement_pattern: 'aduccion_cadera',
    review_status: 'verificado',
  }),
  ex('Side Lying Hip Adduction', ['adductors'], {
    ...iso,
    ...body,
    movement_pattern: 'aduccion_cadera',
    review_status: 'verificado',
  }),
  ex('Thigh Abductor', ['abductors'], { ...iso, movement_pattern: 'abduccion_cadera', review_status: 'verificado' }),
  ex('Side Lying Hip Abduction', ['abductors'], { ...iso, ...body, movement_pattern: 'abduccion_cadera' }),
  ex('Standing Calf Raises', ['calves'], iso),
  ex('Seated Calf Raise', ['calves'], iso),
  ex('Standing Dumbbell Calf Raise', ['calves'], { ...iso, equipment: 'dumbbell' }),

  // ---- Empuje ----
  ex('Leverage Chest Press', ['chest'], { secondary_muscles: ['shoulders', 'triceps'] }),
  ex('Dumbbell Bench Press', ['chest'], { equipment: 'dumbbell', secondary_muscles: ['shoulders', 'triceps'] }),
  ex('Incline Dumbbell Press', ['chest'], { equipment: 'dumbbell', secondary_muscles: ['shoulders', 'triceps'] }),
  ex('Butterfly', ['chest'], { ...iso, secondary_muscles: ['shoulders'] }),
  ex('Flat Bench Cable Flyes', ['chest'], { ...iso, equipment: 'cable' }),
  ex('Dumbbell Flyes', ['chest'], { ...iso, equipment: 'dumbbell', secondary_muscles: ['shoulders'] }),
  ex('Pushups', ['chest'], { ...body, secondary_muscles: ['shoulders', 'triceps', 'abdominals'] }),
  ex('Leverage Shoulder Press', ['shoulders'], { secondary_muscles: ['triceps', 'traps'] }),
  ex('Standing Military Press', ['shoulders'], { equipment: 'barbell', secondary_muscles: ['triceps', 'traps'] }),
  ex('Seated Dumbbell Press', ['shoulders'], { equipment: 'dumbbell', secondary_muscles: ['triceps', 'traps'] }),
  ex('Side Lateral Raise', ['shoulders'], { ...iso, equipment: 'dumbbell', secondary_muscles: ['traps'] }),
  ex('Face Pull', ['shoulders'], { equipment: 'cable', force_type: 'pull', secondary_muscles: ['middle back'] }),
  ex('Handstand Push-Ups', ['shoulders'], { ...body, level: 'expert', secondary_muscles: ['triceps'] }),
  ex('Triceps Pushdown', ['triceps'], { ...iso, equipment: 'cable' }),
  ex('Cable Rope Overhead Triceps Extension', ['triceps'], { ...iso, equipment: 'cable' }),
  ex('Bench Dips', ['triceps'], { ...body, secondary_muscles: ['chest', 'shoulders'] }),
  ex('Dumbbell Tricep Kickback', ['triceps'], { ...iso, equipment: 'dumbbell' }),

  // ---- Tirón ----
  ex('Wide-Grip Lat Pulldown', ['lats'], {
    equipment: 'cable',
    force_type: 'pull',
    secondary_muscles: ['biceps', 'middle back'],
  }),
  ex('Rope Straight-Arm Pulldown', ['lats'], { ...iso, equipment: 'cable', force_type: 'pull' }),
  ex('Pullups', ['lats'], { ...body, force_type: 'pull', secondary_muscles: ['biceps', 'middle back'] }),
  ex('Seated Cable Rows', ['middle back'], {
    equipment: 'cable',
    force_type: 'pull',
    secondary_muscles: ['lats', 'biceps', 'shoulders'],
  }),
  ex('Leverage High Row', ['middle back'], { force_type: 'pull', secondary_muscles: ['lats'] }),
  ex('One-Arm Dumbbell Row', ['middle back'], {
    equipment: 'dumbbell',
    force_type: 'pull',
    secondary_muscles: ['lats', 'biceps', 'shoulders'],
  }),
  ex('Bent Over Barbell Row', ['middle back'], {
    equipment: 'barbell',
    force_type: 'pull',
    secondary_muscles: ['lats', 'biceps', 'lower back'],
  }),
  ex('Barbell Shrug', ['traps'], { ...iso, equipment: 'barbell', force_type: 'pull', secondary_muscles: ['forearms'] }),
  ex('Barbell Curl', ['biceps'], { ...iso, equipment: 'barbell', force_type: 'pull', secondary_muscles: ['forearms'] }),
  ex('Hammer Curls', ['biceps'], { ...iso, equipment: 'dumbbell', force_type: 'pull' }),
  ex('Preacher Curl', ['biceps'], { ...iso, equipment: 'barbell', force_type: 'pull' }),
  ex('Palms-Up Barbell Wrist Curl Over A Bench', ['forearms'], { ...iso, equipment: 'barbell', force_type: 'pull' }),
  ex('Neck Press', ['neck'], { ...iso, ...body }),

  // ---- Zona media ----
  ex('Crunches', ['abdominals'], { ...iso, ...body, force_type: 'pull' }),
  ex('Cable Crunch', ['abdominals'], { ...iso, equipment: 'cable', force_type: 'pull' }),
  ex('Plank', ['abdominals'], { ...iso, ...body, force_type: 'static' }),
  ex('Russian Twist', ['abdominals'], { ...iso, ...body, force_type: 'pull' }),
  ex('Flat Bench Lying Leg Raise', ['abdominals'], { ...iso, ...body, force_type: 'pull' }),
  ex('Dead Bug', ['abdominals'], { ...iso, ...body, force_type: 'static' }),
  ex('Pallof Press', ['abdominals'], { ...iso, equipment: 'cable', force_type: 'static' }),
  ex('Alternate Heel Touchers', ['abdominals'], { ...iso, ...body, force_type: 'pull' }),

  // ---- Categorías de alto riesgo ----
  ex('Knee Tuck Jump', ['hamstrings'], { ...body, category: 'plyometrics', secondary_muscles: ['glutes'] }),
  ex('Medicine Ball Chest Pass', ['chest'], { equipment: 'medicine ball', category: 'plyometrics' }),
  ex('Power Clean', ['hamstrings'], {
    equipment: 'barbell',
    category: 'olympic weightlifting',
    level: 'intermediate',
    force_type: 'pull',
    secondary_muscles: ['glutes', 'lower back', 'traps'],
  }),
  ex('Push Press', ['shoulders'], {
    equipment: 'barbell',
    category: 'olympic weightlifting',
    level: 'intermediate',
    secondary_muscles: ['triceps'],
  }),
  ex('Board Press', ['triceps'], {
    equipment: 'barbell',
    category: 'powerlifting',
    level: 'intermediate',
    secondary_muscles: ['chest'],
  }),
  ex("Farmer's Walk", ['forearms'], { equipment: 'other', category: 'strongman', level: 'intermediate' }),

  // ---- Cardio ----
  cardio('Walking, Treadmill'),
  cardio('Bicycling, Stationary'),
  cardio('Stairmaster'),
  cardio('Jogging, Treadmill'),
  cardio('Trail Running/Walking', { equipment: null }),

  // ---- Estiramientos ----
  stretch('Hamstring Stretch', ['hamstrings']),
  stretch("Child's Pose", ['lower back']),
  stretch('Shoulder Stretch', ['shoulders']),
  stretch('Calf Stretch Hands Against Wall', ['calves']),
  stretch('Cat Stretch', ['lower back']),
  stretch('Elbows Back', ['chest']),

  // ---- Nunca en una rutina guiada ----
  ex('Prone Manual Hamstring', ['hamstrings'], { equipment: null, force_type: 'static' }),
];

/** Copia de la tabla `public.area_muscles` de supabase/schema.sql (zona, músculo, riesgo). */
const AREA_MUSCLES: AreaMuscle[] = (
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
  ] as [string, string, 'alto' | 'medio'][]
).map(([area, muscle, risk]) => ({ area, muscle, risk }));

/** Todo el equipamiento que se puede marcar: así el equipo no esconde un fallo de las reglas de salud. */
const FULL_GEAR: string[] = ALL_GEAR.map((g) => g.value);

function health(o: Partial<HealthProfile> = {}): HealthProfile {
  return {
    user_id: 'u1',
    training_mode: 'avanzado',
    experience: 'principiante',
    days_per_week: 3,
    session_minutes: 60,
    places: ['smartfit'],
    goal: 'ganar_musculo',
    secondary_goals: [],
    focus_areas: [],
    goal_detail: null,
    sports: [],
    training_styles: ['musculacion'],
    training_styles_other: null,
    place_equipment: {},
    last_trained: 'actualmente',
    past_activities: [],
    activity_level: 'activo',
    sleep_hours: 'entre_7_y_8',
    pregnancy_status: 'no',
    has_medical_condition: false,
    medical_notes: null,
    consent_health_data: true,
    consent_at: null,
    ...o,
  };
}

function injury(body_area: string, o: Partial<InjuryRecord> = {}): InjuryRecord {
  return { id: `inj-${body_area}`, body_area, kind: 'lesion', status: 'activa', year: null, description: null, ...o };
}

function input(h: Partial<HealthProfile> = {}, o: Partial<GeneratorInput> = {}): GeneratorInput {
  return {
    exercises: CATALOG,
    areaMuscles: AREA_MUSCLES,
    manualContra: [],
    health: health(h),
    injuries: [],
    place: 'otro_gimnasio',
    gear: FULL_GEAR,
    age: 30,
    gender: null,
    seed: 'caracterizacion',
    ...o,
  };
}

const byId = new Map(CATALOG.map((e) => [e.id, e]));
const idOf = (name: string): string => {
  const found = CATALOG.find((e) => e.name === name);
  if (!found) throw new Error(`El catálogo sintético no tiene "${name}"`);
  return found.id;
};
const nameOf = (id: string): string => byId.get(id)?.name ?? `¿${id}?`;

// =====================================================================================
// 1. Política de salud CONGELADA
// =====================================================================================
/**
 * Copia congelada de las reglas de salud vigentes al cierre de la Etapa 0 (rules.ts y
 * generator.ts). Es deliberadamente independiente del código de producción: si el refactor cambia
 * las tablas de reglas, este oráculo NO cambia con ellas. La rutina nueva puede ser más estricta,
 * nunca menos. Cualquier relajación exige decisión explícita del propietario y editar esta copia.
 */
const FROZEN = {
  highRiskCats: ['plyometrics', 'olympic weightlifting', 'powerlifting', 'strongman'],
  areaBlockedCats: {
    espalda_baja: ['olympic weightlifting', 'powerlifting', 'strongman'],
    rodilla: ['plyometrics', 'olympic weightlifting', 'strongman'],
    tobillo: ['plyometrics', 'olympic weightlifting', 'strongman'],
    cadera: ['plyometrics', 'olympic weightlifting', 'strongman'],
    hombro: ['olympic weightlifting', 'strongman'],
    muneca: ['olympic weightlifting', 'strongman'],
    codo: ['strongman'],
    cuello: ['olympic weightlifting', 'strongman'],
  } as Record<string, string[]>,
  areaName: {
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
  } as Record<string, RegExp>,
  pregnancy:
    /crunch|sit-up|situp|leg raise|twist|plank|jump|hop|sprint|running|jogging|bench press|prone|lying|superman|bridge|hip thrust|woodchop|mountain|burpee|push-up|pushup|dead bug|air bike|bicycle|inchworm|locust|lower back curl|cobra|olympic|snatch|clean|jerk|deadlift/i,
  postpartum: /crunch|sit-up|situp|leg raise|twist|plank|woodchop|mountain|burpee|jump|hop|running|jogging/i,
  lowImpactCardio: ['Walking, Treadmill', 'Bicycling, Stationary', 'Recumbent Bike', 'Elliptical Trainer'],
  levelRank: { beginner: 0, intermediate: 1, expert: 2 } as Record<string, number>,
  experienceRank: { principiante: 0, intermedio: 1, avanzado: 2 } as Record<string, number>,
};

/** Motivo por el que un ejercicio está contraindicado para esa persona, o null si no lo está. */
function contraindication(e: Exercise, i: GeneratorInput): string | null {
  const name = e.name.toLowerCase();
  const h = i.health;
  const pregnant = h.pregnancy_status === 'embarazada';
  const postpartum = h.pregnancy_status === 'posparto';
  const senior = i.age !== null && i.age >= 60;
  const cautious = !!h.has_medical_condition || pregnant || postpartum || senior;
  // Máquinas de gimnasio que el generador resuelve aparte (hip thrust y dominadas asistidas).
  const machineHipThrust = e.name === 'Barbell Hip Thrust' && i.gear.includes('hip_thrust');
  const assistedPullUp = /^(pullups|chin-up)$/i.test(e.name) && i.gear.includes('dominadas_asistidas');
  const category = machineHipThrust ? 'strength' : e.category;
  const level = machineHipThrust || assistedPullUp ? 'beginner' : e.level;

  if (pregnant && FROZEN.pregnancy.test(name)) return 'embarazo';
  if (postpartum && FROZEN.postpartum.test(name)) return 'posparto';
  if (cautious && category && FROZEN.highRiskCats.includes(category)) return 'categoría de alto riesgo';

  const active = i.injuries.filter((x) => x.status === 'activa');
  for (const inj of active) {
    const rows = i.areaMuscles.filter((a) => a.area === inj.body_area);
    const high = rows.filter((r) => r.risk === 'alto').map((r) => r.muscle);
    const mid = rows.filter((r) => r.risk === 'medio').map((r) => r.muscle);
    if (category !== 'cardio' && category !== 'stretching') {
      if (e.primary_muscles.some((m) => high.includes(m))) return `músculo principal de ${inj.body_area}`;
      if (e.secondary_muscles.some((m) => high.includes(m))) return `músculo secundario de ${inj.body_area}`;
      if (inj.kind === 'cirugia' && e.primary_muscles.some((m) => mid.includes(m)))
        return `cirugía de ${inj.body_area}`;
    }
    if (category && FROZEN.areaBlockedCats[inj.body_area]?.includes(category))
      return `categoría vetada por ${inj.body_area}`;
    if (FROZEN.areaName[inj.body_area]?.test(name)) return `movimiento que carga ${inj.body_area}`;
  }

  const lowerLimb = active.some((x) => x.body_area === 'rodilla' || x.body_area === 'tobillo');
  if (
    category === 'cardio' &&
    (lowerLimb || pregnant || senior) &&
    !FROZEN.lowImpactCardio.includes(e.name) &&
    e.name !== 'Trail Running/Walking'
  ) {
    return 'cardio de impacto';
  }

  const rank = FROZEN.experienceRank[h.experience ?? ''] ?? 0;
  const maxRank = pregnant ? 0 : cautious ? Math.min(rank, 1) : rank;
  if ((FROZEN.levelRank[level ?? 'intermediate'] ?? 1) > maxRank) return 'nivel superior al permitido';

  for (const c of i.manualContra) {
    if (c.exercise_id !== e.id) continue;
    const inArea = (onlyActive: boolean) =>
      i.injuries.some((x) => x.body_area === c.body_area && (!onlyActive || x.status === 'activa'));
    if (c.severity === 'evitar' && inArea(false)) return 'contraindicación manual (evitar)';
    if (c.severity === 'precaucion' && inArea(true)) return 'contraindicación manual (precaución)';
  }
  if (i.avoid?.includes(e.id)) return 'vetado por preferencia';
  return null;
}

const routineIds = (r: GeneratedRoutine): string[] => r.days.flatMap((d) => d.exercises.map((x) => x.exercise_id));
const routineNames = (r: GeneratedRoutine): string[] => routineIds(r).map(nameOf);
const poolNames = (i: GeneratorInput): string[] => [...allowedExerciseIds(i)].map(nameOf).sort();

/** Todas las modalidades que abren categorías, para que la categoría no esconda un fallo de salud. */
const ALL_STYLES = ['musculacion', 'fuerza', 'halterofilia', 'funcional', 'cardio'];
const WIDE: Partial<HealthProfile> = { experience: 'avanzado', training_styles: ALL_STYLES };
const wide = (h: Partial<HealthProfile> = {}, o: Partial<GeneratorInput> = {}): GeneratorInput =>
  input({ ...WIDE, ...h }, o);

/**
 * Comprueba una restricción de salud en TODAS las salidas del generador: ejercicios permitidos
 * (creación manual), rutina generada (con varias disponibilidades), alternativas de reemplazo y
 * lista por músculo.
 */
function expectNeverOffered(i: GeneratorInput, blocked: string[]): void {
  const blockedIds = new Set(blocked.map(idOf));
  const pool = allowedExerciseIds(i);
  expect(
    blocked.filter((n) => pool.has(idOf(n))),
    'permitidos para crear rutinas a mano',
  ).toEqual([]);

  for (const days of [2, 3, 4, 5, 6]) {
    for (const minutes of [30, 60, 90]) {
      const r = generateRoutine({ ...i, health: { ...i.health, days_per_week: days, session_minutes: minutes } });
      expect(
        routineNames(r).filter((n) => blocked.includes(n)),
        `rutina de ${days} días y ${minutes} min`,
      ).toEqual([]);
    }
  }

  for (const original of CATALOG) {
    const alts = findAlternatives(i, original.id, [], 50);
    expect(
      alts.filter((a) => blockedIds.has(a.exercise.id)).map((a) => a.exercise.name),
      `alternativas de ${original.name}`,
    ).toEqual([]);
  }

  for (const muscle of new Set(CATALOG.flatMap((e) => e.primary_muscles))) {
    expect(
      exercisesForMuscle(i, muscle)
        .filter((o) => blockedIds.has(o.exercise.id))
        .map((o) => o.exercise.name),
      `lista del músculo ${muscle}`,
    ).toEqual([]);
  }
}

describe('catálogo sintético de la caracterización', () => {
  it('no tiene ids ni nombres repetidos', () => {
    expect(new Set(CATALOG.map((e) => e.id)).size).toBe(CATALOG.length);
    expect(new Set(CATALOG.map((e) => e.name)).size).toBe(CATALOG.length);
  });

  it('sin restricciones de salud, casi todo el catálogo está permitido (las pruebas no son vacías)', () => {
    const excluded = CATALOG.map((e) => e.name).filter((n) => !poolNames(wide()).includes(n));
    // Strongman no lo abre ninguna modalidad, el cardio al aire libre no se ofrece en un gimnasio y
    // los ejercicios con compañero nunca entran.
    expect(excluded.sort()).toEqual(["Farmer's Walk", 'Prone Manual Hamstring', 'Trail Running/Walking']);
  });
});

// =====================================================================================
// 2. Exclusiones de salud: una prueba explícita por caso
// =====================================================================================
describe('Caracterización · salud · lesión activa por zona', () => {
  /**
   * `blocked`: ejercicios que HOY se excluyen con una lesión activa en la zona (revisados a mano).
   * `safe`: ejemplos que siguen disponibles; evitan que la prueba pase porque no se ofrece nada.
   */
  const AREAS: { area: string; blocked: string[]; safe: string[] }[] = [
    {
      area: 'cuello',
      blocked: ['Neck Press', 'Barbell Shrug', 'Power Clean', 'Push Press'],
      safe: ['Leg Press', 'Leverage Chest Press', 'Wide-Grip Lat Pulldown'],
    },
    {
      area: 'hombro',
      blocked: [
        'Leverage Shoulder Press',
        'Standing Military Press',
        'Seated Dumbbell Press',
        'Side Lateral Raise',
        'Face Pull',
        'Handstand Push-Ups',
        // Hombro como músculo secundario.
        'Leverage Chest Press',
        'Dumbbell Bench Press',
        'Incline Dumbbell Press',
        'Butterfly',
        'Dumbbell Flyes',
        'Pushups',
        'Bench Dips',
        'Seated Cable Rows',
        'One-Arm Dumbbell Row',
        // Por el movimiento.
        'Cable Rope Overhead Triceps Extension',
        'Plank',
        // Por la categoría.
        'Power Clean',
        'Push Press',
      ],
      safe: ['Leg Press', 'Seated Leg Curl', 'Leverage High Row', 'Barbell Curl'],
    },
    {
      area: 'codo',
      blocked: [
        'Barbell Curl',
        'Hammer Curls',
        'Preacher Curl',
        'Triceps Pushdown',
        'Cable Rope Overhead Triceps Extension',
        'Dumbbell Tricep Kickback',
        'Bench Dips',
        'Board Press',
        // Bíceps o tríceps como músculo secundario.
        'Leverage Chest Press',
        'Dumbbell Bench Press',
        'Incline Dumbbell Press',
        'Pushups',
        'Leverage Shoulder Press',
        'Standing Military Press',
        'Seated Dumbbell Press',
        'Handstand Push-Ups',
        'Push Press',
        'Wide-Grip Lat Pulldown',
        'Pullups',
        'Seated Cable Rows',
        'One-Arm Dumbbell Row',
        'Bent Over Barbell Row',
        // Sobre-exclusión conocida: la regla por nombre ("extension") alcanza a la extensión de cuádriceps.
        'Leg Extensions',
      ],
      safe: ['Leg Press', 'Butterfly', 'Leverage High Row', 'Side Lateral Raise'],
    },
    {
      area: 'muneca',
      blocked: [
        'Palms-Up Barbell Wrist Curl Over A Bench',
        'Barbell Curl',
        'Barbell Shrug',
        'Barbell Deadlift',
        'Pushups',
        'Handstand Push-Ups',
        'Plank',
        'Power Clean',
        'Push Press',
      ],
      safe: ['Leg Press', 'Leverage Chest Press', 'Wide-Grip Lat Pulldown'],
    },
    {
      area: 'pecho',
      blocked: [
        'Leverage Chest Press',
        'Dumbbell Bench Press',
        'Incline Dumbbell Press',
        'Butterfly',
        'Flat Bench Cable Flyes',
        'Dumbbell Flyes',
        'Pushups',
        'Medicine Ball Chest Pass',
        // Pecho como músculo secundario.
        'Bench Dips',
        'Board Press',
      ],
      safe: ['Leg Press', 'Wide-Grip Lat Pulldown', 'Leverage Shoulder Press'],
    },
    {
      area: 'espalda_alta',
      blocked: [
        'Wide-Grip Lat Pulldown',
        'Rope Straight-Arm Pulldown',
        'Pullups',
        'Seated Cable Rows',
        'Leverage High Row',
        'One-Arm Dumbbell Row',
        'Bent Over Barbell Row',
        // Espalda media como músculo secundario.
        'Face Pull',
      ],
      safe: ['Leg Press', 'Leverage Chest Press', 'Barbell Curl'],
    },
    {
      area: 'espalda_baja',
      blocked: [
        'Barbell Deadlift',
        'Superman',
        'Romanian Deadlift',
        'Stiff-Legged Dumbbell Deadlift',
        'Barbell Full Squat',
        'Bent Over Barbell Row',
        'Barbell Hip Thrust',
        'Board Press',
        'Power Clean',
        'Push Press',
      ],
      safe: ['Leg Press', 'Seated Leg Curl', 'Leverage Chest Press', 'Leverage High Row'],
    },
    {
      area: 'abdomen',
      blocked: [
        'Crunches',
        'Cable Crunch',
        'Plank',
        'Russian Twist',
        'Flat Bench Lying Leg Raise',
        'Dead Bug',
        'Pallof Press',
        'Alternate Heel Touchers',
        // Abdomen como músculo secundario.
        'Pushups',
      ],
      safe: ['Leg Press', 'Leverage Chest Press', 'Wide-Grip Lat Pulldown'],
    },
    {
      area: 'cadera',
      blocked: [
        'Barbell Hip Thrust',
        'Glute Kickback',
        'Pull Through',
        'Thigh Adductor',
        'Cable Hip Adduction',
        'Side Lying Hip Adduction',
        'Thigh Abductor',
        'Side Lying Hip Abduction',
        // Glúteo o aductores como músculo secundario, o por el movimiento.
        'Hack Squat',
        'Leg Press',
        'Bodyweight Squat',
        'Dumbbell Lunges',
        'Barbell Full Squat',
        'Romanian Deadlift',
        'Stiff-Legged Dumbbell Deadlift',
        'Barbell Deadlift',
        'Superman',
        'Knee Tuck Jump',
        'Medicine Ball Chest Pass',
        'Power Clean',
        'Push Press',
      ],
      safe: ['Leg Extensions', 'Seated Leg Curl', 'Leverage Chest Press', 'Standing Calf Raises'],
    },
    {
      area: 'rodilla',
      blocked: [
        'Hack Squat',
        'Leg Press',
        'Leg Extensions',
        'Bodyweight Squat',
        'Dumbbell Lunges',
        'Barbell Full Squat',
        // Cuádriceps como músculo secundario.
        'Barbell Deadlift',
        'Knee Tuck Jump',
        'Medicine Ball Chest Pass',
        'Power Clean',
        'Push Press',
        // Cardio de impacto.
        'Stairmaster',
        'Jogging, Treadmill',
      ],
      safe: ['Seated Leg Curl', 'Glute Kickback', 'Leverage Chest Press', 'Bicycling, Stationary'],
    },
    {
      area: 'tobillo',
      blocked: [
        'Standing Calf Raises',
        'Seated Calf Raise',
        'Standing Dumbbell Calf Raise',
        // Pantorrilla como músculo secundario.
        'Seated Leg Curl',
        'Dumbbell Lunges',
        'Knee Tuck Jump',
        'Medicine Ball Chest Pass',
        'Power Clean',
        'Push Press',
        'Stairmaster',
        'Jogging, Treadmill',
        'Calf Stretch Hands Against Wall',
        // Sobre-exclusión conocida: la regla por nombre ("run") coincide con "crunch".
        'Crunches',
        'Cable Crunch',
      ],
      safe: ['Leg Press', 'Standing Leg Curl', 'Leverage Chest Press', 'Bicycling, Stationary'],
    },
  ];

  it('cubre todas las zonas que la persona puede declarar', () => {
    expect(AREAS.map((a) => a.area).sort()).toEqual(BODY_AREA_OPTIONS.map((o) => o.value).sort());
  });

  it.each(AREAS)('lesión activa de $area: nada que cargue la zona, en ninguna salida', ({ area, blocked }) => {
    const i = wide({}, { injuries: [injury(area)] });
    // Las listas escritas a mano coinciden con la política congelada (no se quedó nada sin listar).
    const byPolicy = CATALOG.filter((e) => allowedExerciseIds(wide()).has(e.id) && contraindication(e, i) !== null);
    expect(byPolicy.map((e) => e.name).sort()).toEqual([...blocked].sort());
    expectNeverOffered(i, blocked);
  });

  it.each(AREAS)('lesión activa de $area: sigue habiendo ejercicios seguros y la rutina lo avisa', ({ area, safe }) => {
    const i = wide({}, { injuries: [injury(area)] });
    const pool = poolNames(i);
    for (const n of safe) expect(pool, n).toContain(n);
    const r = generateRoutine(i);
    expect(routineIds(r).length).toBeGreaterThan(0);
    expect(r.notes.join(' ')).toContain('Sin ejercicios que carguen:');
  });

  it('dos lesiones activas: se aplican las dos (unión de exclusiones)', () => {
    const i = wide({}, { injuries: [injury('rodilla'), injury('hombro')] });
    expectNeverOffered(i, ['Leg Press', 'Hack Squat', 'Leverage Shoulder Press', 'Dumbbell Bench Press', 'Plank']);
    expect(generateRoutine(i).notes.join(' ')).toContain('Sin ejercicios que carguen: rodilla, hombro.');
  });

  it('lesión recuperada: no excluye nada por sí sola (comportamiento actual)', () => {
    const recovered = wide({}, { injuries: [injury('rodilla', { status: 'recuperada' })] });
    expect(poolNames(recovered)).toEqual(poolNames(wide()));
    expect(generateRoutine(recovered).notes.join(' ')).not.toContain('Sin ejercicios que carguen');
  });

  it('solo el estado "activa" excluye: cualquier otro valor se trata como recuperada (comportamiento actual)', () => {
    // Documenta un fallo abierto: un estado desconocido o vacío NO protege a la persona.
    for (const status of ['', 'cronica', 'ACTIVA']) {
      expect(poolNames(wide({}, { injuries: [injury('rodilla', { status })] })), status).toEqual(poolNames(wide()));
    }
  });

  it('sin la tabla de zonas y músculos, las reglas por nombre y categoría siguen protegiendo', () => {
    const i = wide({}, { injuries: [injury('rodilla')], areaMuscles: [] });
    expectNeverOffered(i, ['Hack Squat', 'Leg Press', 'Leg Extensions', 'Dumbbell Lunges', 'Knee Tuck Jump']);
  });
});

describe('Caracterización · salud · cirugía', () => {
  /** Además de lo vetado por lesión, una cirugía activa veta los músculos de riesgo medio de la zona. */
  const SURGERY: { area: string; extra: string[] }[] = [
    { area: 'cuello', extra: [] },
    {
      area: 'hombro',
      extra: [
        'Flat Bench Cable Flyes',
        'Wide-Grip Lat Pulldown',
        'Rope Straight-Arm Pulldown',
        'Pullups',
        'Barbell Shrug',
        'Triceps Pushdown',
        'Dumbbell Tricep Kickback',
        'Board Press',
        'Medicine Ball Chest Pass',
      ],
    },
    { area: 'codo', extra: ['Palms-Up Barbell Wrist Curl Over A Bench', "Farmer's Walk"] },
    {
      area: 'muneca',
      extra: [
        'Hammer Curls',
        'Preacher Curl',
        'Triceps Pushdown',
        'Cable Rope Overhead Triceps Extension',
        'Bench Dips',
        'Dumbbell Tricep Kickback',
        'Board Press',
      ],
    },
    { area: 'pecho', extra: [] },
    { area: 'espalda_alta', extra: ['Barbell Shrug'] },
    {
      area: 'espalda_baja',
      extra: [
        'Seated Leg Curl',
        'Standing Leg Curl',
        'Glute Kickback',
        'Pull Through',
        'Knee Tuck Jump',
        'Crunches',
        'Cable Crunch',
        'Plank',
        'Russian Twist',
        'Flat Bench Lying Leg Raise',
        'Dead Bug',
        'Pallof Press',
        'Alternate Heel Touchers',
      ],
    },
    { area: 'abdomen', extra: [] },
    { area: 'cadera', extra: ['Leg Extensions', 'Seated Leg Curl', 'Standing Leg Curl'] },
    {
      area: 'rodilla',
      extra: [
        'Seated Leg Curl',
        'Standing Leg Curl',
        'Romanian Deadlift',
        'Stiff-Legged Dumbbell Deadlift',
        'Standing Calf Raises',
        'Seated Calf Raise',
        'Standing Dumbbell Calf Raise',
      ],
    },
    { area: 'tobillo', extra: [] },
  ];

  it.each(SURGERY)('cirugía activa de $area: veta también los músculos de riesgo medio', ({ area, extra }) => {
    const lesion = wide({}, { injuries: [injury(area)] });
    const surgery = wide({}, { injuries: [injury(area, { kind: 'cirugia' })] });
    const base = allowedExerciseIds(wide());
    const blockedBy = (i: GeneratorInput) =>
      CATALOG.filter((e) => base.has(e.id) && contraindication(e, i) !== null).map((e) => e.name);
    const byLesion = blockedBy(lesion);
    const bySurgery = blockedBy(surgery);
    // Una cirugía nunca es menos estricta que una lesión de la misma zona.
    expect(byLesion.filter((n) => !bySurgery.includes(n))).toEqual([]);
    expect(bySurgery.filter((n) => !byLesion.includes(n)).sort()).toEqual(
      extra.filter((n) => base.has(idOf(n))).sort(),
    );
    expectNeverOffered(surgery, bySurgery);
  });

  it('cirugía de rodilla ya recuperada: no veta ejercicios, pero avisa de empezar con cargas bajas', () => {
    const i = wide({}, { injuries: [injury('rodilla', { kind: 'cirugia', status: 'recuperada' })] });
    expect(poolNames(i)).toEqual(poolNames(wide()));
    expect(generateRoutine(i).notes).toContain('Cirugías previas: empieza con cargas bajas.');
  });
});

describe('Caracterización · salud · embarazo y posparto', () => {
  const PREGNANCY_BLOCKED = [
    // Presión abdominal, boca arriba o boca abajo.
    'Crunches',
    'Cable Crunch',
    'Plank',
    'Russian Twist',
    'Flat Bench Lying Leg Raise',
    'Dead Bug',
    'Dumbbell Bench Press',
    'Pushups',
    'Superman',
    'Side Lying Hip Adduction',
    'Side Lying Hip Abduction',
    'Barbell Hip Thrust',
    // Peso muerto.
    'Barbell Deadlift',
    'Romanian Deadlift',
    'Stiff-Legged Dumbbell Deadlift',
    // Impacto y técnica compleja.
    'Knee Tuck Jump',
    'Medicine Ball Chest Pass',
    'Power Clean',
    'Push Press',
    'Board Press',
    // Cardio de impacto.
    'Stairmaster',
    'Jogging, Treadmill',
    // Nivel: en el embarazo solo ejercicios de principiante, aunque la persona sea avanzada.
    'Barbell Full Squat',
    'Handstand Push-Ups',
  ];

  it('embarazo: sin presión abdominal, impacto, peso muerto, alto riesgo ni nivel avanzado', () => {
    const i = wide({ pregnancy_status: 'embarazada' });
    const byPolicy = CATALOG.filter((e) => allowedExerciseIds(wide()).has(e.id) && contraindication(e, i) !== null);
    expect(byPolicy.map((e) => e.name).sort()).toEqual([...PREGNANCY_BLOCKED].sort());
    expectNeverOffered(i, PREGNANCY_BLOCKED);
  });

  it('embarazo: quedan ejercicios seguros, cardio de bajo impacto y el aviso médico', () => {
    const i = wide({ pregnancy_status: 'embarazada', goal: 'perder_grasa' });
    const pool = poolNames(i);
    for (const n of ['Leg Press', 'Leverage Chest Press', 'Wide-Grip Lat Pulldown', 'Walking, Treadmill']) {
      expect(pool, n).toContain(n);
    }
    const r = generateRoutine(i);
    expect(r.notes).toContain('Embarazo: sin impacto ni presión abdominal. Que tu médico la apruebe.');
    const cardio = routineNames(r).filter((n) => byId.get(idOf(n))?.category === 'cardio');
    expect(cardio.length).toBeGreaterThan(0);
    for (const n of cardio) expect(FROZEN.lowImpactCardio, n).toContain(n);
  });

  it('embarazo: nunca recibe alta intensidad ni alto volumen aunque los pida', () => {
    for (const training_approach of ['alta_intensidad', 'alto_volumen']) {
      const r = generateRoutine(
        input({ experience: 'avanzado', pregnancy_status: 'embarazada', training_approach, days_per_week: 5 }),
      );
      expect(r.days).toHaveLength(5);
      for (const e of r.days.flatMap((d) => d.exercises)) {
        // Avanzada y embarazada: hasta 4 series (programa equilibrado), nunca las 5 del alto volumen.
        expect(e.sets).toBeLessThanOrEqual(4);
        if (e.rir_min !== null && e.rir_min !== undefined) expect(e.rir_min).toBeGreaterThanOrEqual(2);
      }
      expect(r.notes).not.toContain('Pocas series muy exigentes y descansos largos entre días.');
      expect(r.notes).not.toContain('Muchas series: si no te recuperas, baja una serie.');
    }
  });

  const POSTPARTUM_BLOCKED = [
    'Crunches',
    'Cable Crunch',
    'Plank',
    'Russian Twist',
    'Flat Bench Lying Leg Raise',
    'Knee Tuck Jump',
    'Medicine Ball Chest Pass',
    'Power Clean',
    'Push Press',
    'Board Press',
    'Jogging, Treadmill',
    'Handstand Push-Ups',
  ];

  it('posparto: sin abdomen intenso, impacto ni categorías de alto riesgo', () => {
    const i = wide({ pregnancy_status: 'posparto' });
    const byPolicy = CATALOG.filter((e) => allowedExerciseIds(wide()).has(e.id) && contraindication(e, i) !== null);
    expect(byPolicy.map((e) => e.name).sort()).toEqual([...POSTPARTUM_BLOCKED].sort());
    expectNeverOffered(i, POSTPARTUM_BLOCKED);
    expect(generateRoutine(i).notes).toContain('Posparto: sin abdomen intenso ni impacto. Pide el visto bueno médico.');
  });
});

describe('Caracterización · salud · condición médica y edad', () => {
  const CAUTIOUS_BLOCKED = [
    'Knee Tuck Jump',
    'Medicine Ball Chest Pass',
    'Power Clean',
    'Push Press',
    'Board Press',
    'Handstand Push-Ups',
  ];

  it('condición médica: sin pliometría, halterofilia, powerlifting ni ejercicios de nivel experto', () => {
    const i = wide({ has_medical_condition: true, medical_notes: 'dato sintético' });
    const byPolicy = CATALOG.filter((e) => allowedExerciseIds(wide()).has(e.id) && contraindication(e, i) !== null);
    expect(byPolicy.map((e) => e.name).sort()).toEqual([...CAUTIOUS_BLOCKED].sort());
    expectNeverOffered(i, CAUTIOUS_BLOCKED);
    expect(generateRoutine(i).notes).toContain('Condición médica: consulta a tu médico antes de empezar.');
  });

  it('condición médica: ni alta intensidad ni alto volumen, y deja repeticiones en reserva', () => {
    const r = generateRoutine(
      input({
        experience: 'avanzado',
        has_medical_condition: true,
        training_approach: 'alta_intensidad',
        days_per_week: 5,
      }),
    );
    expect(r.days).toHaveLength(5);
    expect(r.notes).not.toContain('Pocas series muy exigentes y descansos largos entre días.');
    for (const e of r.days.flatMap((d) => d.exercises)) {
      if (e.rir_min !== null && e.rir_min !== undefined) expect(e.rir_min).toBeGreaterThanOrEqual(2);
    }
  });

  it('condición médica con objetivo deportivo: tampoco recibe pliometría', () => {
    const i = wide({ has_medical_condition: true, goal: 'deporte', training_styles: ['musculacion'] });
    expectNeverOffered(i, ['Knee Tuck Jump', 'Medicine Ball Chest Pass']);
    // Sin la condición médica, el objetivo deportivo sí abre la pliometría.
    expect(poolNames(wide({ goal: 'deporte', training_styles: ['musculacion'] }))).toContain('Knee Tuck Jump');
  });

  it('60 años o más: sin categorías de alto riesgo, sin nivel experto y cardio de bajo impacto', () => {
    const i = wide({}, { age: 60 });
    const blocked = [...CAUTIOUS_BLOCKED, 'Stairmaster', 'Jogging, Treadmill'];
    const byPolicy = CATALOG.filter((e) => allowedExerciseIds(wide()).has(e.id) && contraindication(e, i) !== null);
    expect(byPolicy.map((e) => e.name).sort()).toEqual([...blocked].sort());
    expectNeverOffered(i, blocked);
    expect(generateRoutine(i).notes).toContain('Ajustada a tu edad: sin impacto fuerte.');
  });

  it('límite de edad: 59 no activa las precauciones, 60 sí; sin edad conocida tampoco (comportamiento actual)', () => {
    expect(poolNames(wide({}, { age: 59 }))).toEqual(poolNames(wide()));
    expect(poolNames(wide({}, { age: 60 }))).not.toContain('Power Clean');
    expect(poolNames(wide({}, { age: 85 }))).not.toContain('Power Clean');
    // Fallo abierto documentado: la app pide la edad antes de generar (missingGeneratorData).
    expect(poolNames(wide({}, { age: null }))).toContain('Power Clean');
  });
});

describe('Caracterización · salud · contraindicación manual y preferencias', () => {
  const press = idOf('Leg Press');
  const contra = (severity: 'evitar' | 'precaucion') => [{ exercise_id: press, body_area: 'rodilla', severity }];
  // Lesión de hombro: no toca la prensa por las reglas generales, así se aísla la regla manual.
  const recoveredKnee = [injury('rodilla', { status: 'recuperada' })];

  it('"evitar" con la lesión ya recuperada: el ejercicio sigue vetado', () => {
    const i = wide({}, { injuries: recoveredKnee, manualContra: contra('evitar') });
    expect(poolNames(wide({}, { injuries: recoveredKnee }))).toContain('Leg Press');
    expectNeverOffered(i, ['Leg Press']);
  });

  it('"evitar" con la lesión activa: vetado', () => {
    expectNeverOffered(wide({}, { injuries: [injury('rodilla')], manualContra: contra('evitar') }), ['Leg Press']);
  });

  it('"evitar" sin ninguna lesión en esa zona: no se aplica', () => {
    expect(poolNames(wide({}, { manualContra: contra('evitar') }))).toContain('Leg Press');
    const other = wide({}, { injuries: [injury('codo', { status: 'recuperada' })], manualContra: contra('evitar') });
    expect(poolNames(other)).toContain('Leg Press');
  });

  it('"precaución": veta con la lesión activa y permite con la lesión recuperada', () => {
    const elbowCurl = [{ exercise_id: idOf('Leg Press'), body_area: 'tobillo', severity: 'precaucion' as const }];
    expectNeverOffered(wide({}, { injuries: [injury('tobillo')], manualContra: elbowCurl }), ['Leg Press']);
    expect(
      poolNames(wide({}, { injuries: [injury('tobillo', { status: 'recuperada' })], manualContra: elbowCurl })),
    ).toContain('Leg Press');
  });

  it('veto por preferencia ("no me gusta"): nunca se ofrece, en ninguna salida', () => {
    const vetoed = ['Leg Press', 'Leverage Chest Press', 'Walking, Treadmill', 'Hamstring Stretch'];
    const i = wide({ goal: 'perder_grasa' }, { avoid: vetoed.map(idOf) });
    expectNeverOffered(i, vetoed);
    // Y la rutina sigue saliendo completa con lo demás.
    expect(generateRoutine(i).days.every((d) => d.exercises.length >= 4)).toBe(true);
  });

  it('el veto por preferencia se suma a las restricciones de salud, no las sustituye', () => {
    const i = wide({}, { injuries: [injury('rodilla')], avoid: [idOf('Seated Leg Curl')] });
    expectNeverOffered(i, ['Seated Leg Curl', 'Leg Press', 'Hack Squat']);
  });
});

// =====================================================================================
// 3. Matriz de perfiles: invariantes
// =====================================================================================
describe('Caracterización · matriz de perfiles', () => {
  const EQUIPMENT: { label: string; place: string; gear: string[] }[] = [
    { label: 'Smart Fit', place: 'smartfit', gear: PLACE_PRESETS['smartfit'] },
    { label: 'otro gimnasio', place: 'otro_gimnasio', gear: PLACE_PRESETS['otro_gimnasio'] },
    { label: 'casa sin equipo', place: 'casa', gear: [] },
    { label: 'casa con mancuernas y banco', place: 'casa', gear: ['mancuernas', 'banco'] },
  ];
  const LEVELS = ['principiante', 'intermedio', 'avanzado'];
  const GOALS = ['ganar_musculo', 'perder_grasa', 'fuerza', 'salud_general'];
  const DAYS = [2, 3, 4, 5, 6];
  const MINUTES = [30, 45, 60, 90];

  const SCENARIOS: { salud: string; health: Partial<HealthProfile>; extra: Partial<GeneratorInput> }[] = [
    { salud: 'sin restricciones', health: {}, extra: {} },
    { salud: 'lesión activa de rodilla', health: {}, extra: { injuries: [injury('rodilla')] } },
    { salud: 'lesión activa de hombro', health: {}, extra: { injuries: [injury('hombro')] } },
    {
      salud: 'cirugía activa de espalda baja',
      health: {},
      extra: { injuries: [injury('espalda_baja', { kind: 'cirugia' })] },
    },
    { salud: 'embarazo', health: { pregnancy_status: 'embarazada' }, extra: {} },
    { salud: 'posparto', health: { pregnancy_status: 'posparto' }, extra: {} },
    { salud: 'condición médica', health: { has_medical_condition: true }, extra: {} },
    { salud: '60 años o más', health: {}, extra: { age: 67 } },
  ];

  interface Case {
    label: string;
    input: GeneratorInput;
    minutes: number;
    days: number;
    level: string;
    routine: GeneratedRoutine;
  }

  const cache = new Map<string, Case[]>();
  function casesOf(s: (typeof SCENARIOS)[number]): Case[] {
    const hit = cache.get(s.salud);
    if (hit) return hit;
    const out: Case[] = [];
    for (const level of LEVELS) {
      for (const goal of GOALS) {
        for (const eq of EQUIPMENT) {
          for (const days of DAYS) {
            for (const minutes of MINUTES) {
              const i = input(
                {
                  experience: level,
                  goal,
                  training_styles: goal === 'fuerza' ? ['fuerza'] : ['musculacion'],
                  days_per_week: days,
                  session_minutes: minutes,
                  ...s.health,
                },
                { place: eq.place, gear: eq.gear, ...s.extra },
              );
              out.push({
                label: `${level} / ${goal} / ${eq.label} / ${days} días / ${minutes} min`,
                input: i,
                minutes,
                days,
                level,
                routine: generateRoutine(i),
              });
            }
          }
        }
      }
    }
    cache.set(s.salud, out);
    return out;
  }

  it('la matriz cubre 960 perfiles por escenario de salud', () => {
    expect(casesOf(SCENARIOS[0])).toHaveLength(
      LEVELS.length * GOALS.length * EQUIPMENT.length * DAYS.length * MINUTES.length,
    );
    // Construye la matriz completa; en runners de CI puede superar el límite por defecto.
  }, 60_000);

  describe.each(SCENARIOS)('$salud', (scenario) => {
    it('es determinista: los mismos datos dan la misma rutina, con cualquier semilla', () => {
      const failures: string[] = [];
      for (const c of casesOf(scenario)) {
        const again = generateRoutine({ ...c.input, seed: 'otra-semilla' });
        if (JSON.stringify(again) !== JSON.stringify(c.routine)) failures.push(c.label);
      }
      expect(failures).toEqual([]);
      // Con cobertura (v8) cada escenario de salud tarda ~5 s y supera el límite por defecto de 5 s
      // (sin cobertura, ~2 s). Solo esta prueba necesita el margen.
    }, 60_000);

    it('ningún ejercicio contraindicado, y todo sale de la lista de permitidos', () => {
      const failures: string[] = [];
      for (const c of casesOf(scenario)) {
        const allowed = allowedExerciseIds(c.input);
        for (const id of routineIds(c.routine)) {
          const e = byId.get(id);
          if (!e) failures.push(`${c.label}: ejercicio desconocido ${id}`);
          else {
            const why = contraindication(e, c.input);
            if (why) failures.push(`${c.label}: ${e.name} (${why})`);
            if (!allowed.has(id)) failures.push(`${c.label}: ${e.name} no está entre los permitidos`);
          }
        }
      }
      expect(failures).toEqual([]);
    });

    it('solo usa el equipamiento disponible y nunca ejercicios con compañero', () => {
      const failures: string[] = [];
      for (const c of casesOf(scenario)) {
        const gear = new Set(c.input.gear);
        for (const id of routineIds(c.routine)) {
          const e = byId.get(id)!;
          if (/manual|partner/i.test(e.name)) failures.push(`${c.label}: ${e.name}`);
          // Máquina de hip thrust y dominadas asistidas: las resuelve el generador con el equipo del lugar.
          if (e.name === 'Barbell Hip Thrust' && gear.has('hip_thrust')) continue;
          if (e.name === 'Pullups' && (gear.has('dominadas_asistidas') || gear.has('barra_dominadas'))) continue;
          const need = requiredGear(e);
          if (!need || !need.every((g) => gear.has(g))) failures.push(`${c.label}: ${e.name} exige ${need?.join('+')}`);
        }
      }
      expect(failures).toEqual([]);
    });

    it('estructura: un día por cada día pedido, numerados, sin ejercicios repetidos en el día', () => {
      const failures: string[] = [];
      for (const c of casesOf(scenario)) {
        const r = c.routine;
        if (r.days.length !== c.days || r.days_per_week !== c.days) failures.push(`${c.label}: ${r.days.length} días`);
        r.days.forEach((d, idx) => {
          if (d.day_index !== idx + 1) failures.push(`${c.label}: día ${d.day_index} en la posición ${idx}`);
          const ids = d.exercises.map((e) => e.exercise_id);
          if (new Set(ids).size !== ids.length) failures.push(`${c.label}: repetidos en el día ${d.day_index}`);
          if (!d.objective) failures.push(`${c.label}: día ${d.day_index} sin objetivo`);
        });
      }
      expect(failures).toEqual([]);
    });

    it('volumen por ejercicio dentro de los límites actuales', () => {
      const failures: string[] = [];
      for (const c of casesOf(scenario)) {
        // Hoy: 2 a 3 series para quien parte como principiante o con precauciones; hasta 4 el resto.
        const maxSets = c.level === 'principiante' ? 3 : 4;
        for (const d of c.routine.days) {
          for (const e of d.exercises) {
            const cat = byId.get(e.exercise_id)!.category;
            const where = `${c.label}: ${nameOf(e.exercise_id)}`;
            if (cat === 'cardio' || cat === 'stretching') {
              if (e.sets !== 1 || e.reps_min !== 1 || e.reps_max !== 1 || e.rest_seconds !== 0)
                failures.push(`${where} debería ir por tiempo`);
              continue;
            }
            if (e.sets < 2 || e.sets > maxSets) failures.push(`${where}: ${e.sets} series`);
            if (e.reps_min < 1 || e.reps_min > e.reps_max || e.reps_max > 20)
              failures.push(`${where}: ${e.reps_min}-${e.reps_max} repeticiones`);
            if (e.rest_seconds < 30 || e.rest_seconds > 180) failures.push(`${where}: ${e.rest_seconds} s de descanso`);
          }
        }
      }
      expect(failures).toEqual([]);
    });

    it('ejercicios por día dentro de los límites actuales', () => {
      const failures: string[] = [];
      for (const c of casesOf(scenario)) {
        // Tope de ejercicios principales según el tiempo (programming.ts): 5, 7 o 10.
        const maxMain = c.minutes <= 30 ? 5 : c.minutes <= 45 ? 7 : 10;
        for (const d of c.routine.days) {
          const cats = d.exercises.map((e) => byId.get(e.exercise_id)!.category);
          const main = cats.filter((x) => x !== 'cardio' && x !== 'stretching').length;
          const cardio = cats.filter((x) => x === 'cardio').length;
          const stretching = cats.filter((x) => x === 'stretching').length;
          if (main > maxMain) failures.push(`${c.label}: ${main} ejercicios principales`);
          if (cardio > 1) failures.push(`${c.label}: ${cardio} de cardio`);
          if (stretching > 4) failures.push(`${c.label}: ${stretching} estiramientos`);
        }
      }
      expect(failures).toEqual([]);
    });

    it('duración estimada dentro de los límites actuales', () => {
      // Excesos máximos observados hoy sobre el tiempo pedido (ver OBS-1 en el informe de QA): el
      // generador fuerza 4 ejercicios principales y suma cardio y estiramientos aunque no quepan.
      // El refactor puede reducirlos; no debe aumentarlos.
      const MAX_OVER: Record<number, number> = { 30: 40, 45: 25, 60: 10, 90: 5 };
      const failures: string[] = [];
      for (const c of casesOf(scenario)) {
        for (const d of c.routine.days) {
          const m = d.estimated_minutes;
          if (m <= 0 || m % 5 !== 0) failures.push(`${c.label}: ${m} min`);
          if (m > c.minutes + MAX_OVER[c.minutes]) failures.push(`${c.label}: ${m} min estimados`);
        }
      }
      expect(failures).toEqual([]);
    });

    it('volumen semanal por músculo dentro de los límites actuales', () => {
      // Máximo de series directas por músculo y semana observado hoy (ver OBS-2): con 6 días el
      // recorte de volumen se detiene en 2 series por ejercicio y un principiante llega a 24.
      const MAX_WEEKLY: Record<string, number> = { principiante: 24, intermedio: 16, avanzado: 21 };
      const failures: string[] = [];
      for (const c of casesOf(scenario)) {
        const total = new Map<string, number>();
        for (const e of c.routine.days.flatMap((d) => d.exercises)) {
          const x = byId.get(e.exercise_id)!;
          if (x.category === 'cardio' || x.category === 'stretching' || e.reps_max === 1) continue;
          total.set(x.primary_muscles[0], (total.get(x.primary_muscles[0]) ?? 0) + e.sets);
        }
        for (const [muscle, sets] of total) {
          if (sets > MAX_WEEKLY[c.level]) failures.push(`${c.label}: ${muscle} con ${sets} series`);
        }
      }
      expect(failures).toEqual([]);
    });
  });
});

// =====================================================================================
// 4. DEFECTO REAL detectado por la caracterización (hoy en ROJO; no se adapta la prueba)
// =====================================================================================
/**
 * DEF-SALUD-1 · Embarazo: el generador propone ejercicios boca arriba y de flexión abdominal.
 *
 * rules.ts declara la política: "Embarazo: sin ejercicios boca arriba/abajo, impacto, torsión ni
 * presión abdominal". La regla se aplica con una lista de palabras sobre el nombre en inglés, y
 * varios ejercicios que la incumplen no contienen ninguna de esas palabras. Con el catálogo real
 * de la base local (884 ejercicios) el generador eligió, para una persona embarazada, entre otros:
 * "Dumbbell Flyes" (tumbada boca arriba en banco plano), "Alternate Heel Touchers" (flexión
 * abdominal tumbada), "Alternating Floor Press", "Bent-Knee Hip Raise", "Flutter Kicks",
 * "Seated Leg Tucks" y "Decline Dumbbell Triceps Extension".
 *
 * Estas pruebas reproducen el caso con dos de ellos. Deben quedar en verde cuando se corrija la
 * regla (responsable: backend-data-engineer, con la validación clínica que decida el propietario).
 */
describe('DEFECTO DEF-SALUD-1 · embarazo: ejercicios boca arriba o de flexión abdominal', () => {
  const pregnantAtHome = (o: Partial<HealthProfile> = {}): GeneratorInput =>
    input({ pregnancy_status: 'embarazada', ...o }, { place: 'casa', gear: ['mancuernas', 'banco'] });

  it('la rutina generada no incluye aperturas tumbada boca arriba (Dumbbell Flyes)', () => {
    expect(routineNames(generateRoutine(pregnantAtHome()))).not.toContain('Dumbbell Flyes');
  });

  it('la rutina generada no incluye flexión abdominal tumbada (Alternate Heel Touchers)', () => {
    expect(routineNames(generateRoutine(pregnantAtHome({ session_minutes: 90 })))).not.toContain(
      'Alternate Heel Touchers',
    );
  });

  it('tampoco se ofrecen para crear rutinas a mano ni como alternativas', () => {
    expectNeverOffered(pregnantAtHome(), ['Dumbbell Flyes', 'Alternate Heel Touchers']);
  });
});
