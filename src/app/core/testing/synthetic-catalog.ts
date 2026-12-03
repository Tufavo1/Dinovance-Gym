/**
 * Catálogo de ejercicios 100 % sintético para pruebas: nombres y atributos imitan al dataset real
 * (las reglas de salud trabajan sobre nombre, categoría y músculos) pero no contiene datos de nadie.
 * Solo para specs; no lo importa código de producción.
 */
import { ALL_GEAR } from '../equipment';
import type { AreaMuscle, Exercise } from '../models';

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

export const SYNTHETIC_CATALOG: Exercise[] = [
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
  // ---- Deltoide posterior ----
  ex('Reverse Flyes', ['shoulders'], {
    ...iso,
    equipment: 'dumbbell',
    force_type: 'pull',
    secondary_muscles: ['middle back'],
  }),
  ex('Cable Rear Delt Fly', ['shoulders'], {
    ...iso,
    equipment: 'cable',
    force_type: 'pull',
    secondary_muscles: ['middle back'],
  }),
];

/** Copia de la tabla `public.area_muscles` de supabase/schema.sql (zona, músculo, riesgo). */
export const SYNTHETIC_AREA_MUSCLES: AreaMuscle[] = (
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
export const FULL_GEAR: string[] = ALL_GEAR.map((g) => g.value);
