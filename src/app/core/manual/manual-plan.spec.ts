import type { Exercise, HealthProfile } from '../models';
import { validatePlan, type SafetyContext } from '../safety/validate';
import { buildAthleteProfile } from '../routine/athlete-profile';
import {
  MAX_EXERCISES_PER_DAY,
  analyzePlan,
  canAdd,
  planAuthorized,
  planBlocks,
  minutesWith,
  moveMuscle,
  neighborConflict,
  sortDay,
  suggestDay,
  type PlanDay,
  type PlanItem,
} from './manual-plan';

const ex = (name: string, primary: string[], o: Partial<Exercise> = {}): Exercise => ({
  id: name,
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
});

const item = (e: Exercise, sets = 3, rest = 90): PlanItem => ({
  exercise: e,
  sets,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: rest,
  notes: null,
  recommended: { sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90 },
});

const press = ex('Leverage Chest Press', ['chest']);
const fly = ex('Butterfly', ['chest'], { mechanic: 'isolation' });
const squat = ex('Barbell Squat', ['quadriceps'], { equipment: 'barbell' });
const deadlift = ex('Barbell Deadlift', ['hamstrings'], { equipment: 'barbell' });
const row = ex('Seated Cable Rows', ['middle back'], { force_type: 'pull' });
const curl = ex('Seated Leg Curl', ['hamstrings'], { mechanic: 'isolation' });
const crunch = ex('Crunches', ['abdominals'], { mechanic: 'isolation' });

const profile = (o: Partial<HealthProfile> = {}) =>
  buildAthleteProfile(
    {
      experience: 'principiante',
      days_per_week: 3,
      session_minutes: 60,
      goal: 'ganar_musculo',
      training_styles: ['musculacion'],
      last_trained: 'actualmente',
      ...o,
    } as HealthProfile,
    [],
    30,
    null,
  );

describe('rutina manual', () => {
  it('avisa si un músculo se entrena en días seguidos y propone otro día', () => {
    const days: PlanDay[] = [[item(press)], [item(fly)], []];
    expect(neighborConflict(days, 1, 'chest')).toBe(0);
    const a = analyzePlan(days, profile());
    const w = a.warnings.find((x) => x.id.startsWith('seguido-chest'));
    expect(w?.level).toBe('alto');
    expect(w?.action?.toDay).toBe(2);
  });

  it('el abdomen se puede entrenar días seguidos', () => {
    const a = analyzePlan([[item(crunch)], [item(crunch)]], profile());
    expect(a.warnings.some((x) => x.id.startsWith('seguido'))).toBe(false);
  });

  it('mover un músculo a otro día resuelve el conflicto', () => {
    const days: PlanDay[] = [[item(press)], [item(fly), item(squat)], []];
    const moved = moveMuscle(days, 1, 2, 'chest');
    expect(moved[1].map((i) => i.exercise.name)).toEqual(['Barbell Squat']);
    expect(moved[2].map((i) => i.exercise.name)).toEqual(['Butterfly']);
    expect(analyzePlan(moved, profile()).warnings.some((x) => x.id.startsWith('seguido-chest'))).toBe(false);
  });

  it('sugiere el día con menos carga y sin conflictos', () => {
    const days: PlanDay[] = [[item(press)], [], [item(squat)], []];
    // El Día 2 queda pegado al de pecho; entre el 3 y el 4 gana el que tiene menos carga.
    expect(suggestDay(days, 'chest')).toBe(3);
    expect(suggestDay([[item(press)], [], [item(squat, 6)], [item(row)]], 'chest')).toBe(3);
  });

  it('más de 10 series de un músculo en un día es demasiado', () => {
    const a = analyzePlan([[item(press, 6), item(fly, 6)], [], []], profile());
    expect(a.warnings.some((x) => x.id.startsWith('sesion-chest'))).toBe(true);
  });

  it('ordena primero los ejercicios grandes', () => {
    const day = [item(crunch), item(fly), item(press)];
    expect(sortDay(day).map((i) => i.exercise.name)).toEqual(['Leverage Chest Press', 'Butterfly', 'Crunches']);
    expect(analyzePlan([day], profile()).warnings.find((x) => x.id === 'orden-0')?.action?.kind).toBe('sort');
  });

  it('avisa por exceso de tiempo y por mucha carga lumbar en principiantes', () => {
    const long = Array.from({ length: 12 }, (_, k) => item(ex(`Máquina ${k}`, ['chest']), 4, 180));
    expect(analyzePlan([long], profile({ session_minutes: 45 })).warnings.some((x) => x.id === 'tiempo-0')).toBe(true);
    expect(analyzePlan([[item(squat), item(deadlift)]], profile()).warnings.some((x) => x.id === 'lumbar-0')).toBe(
      true,
    );
  });

  it('detecta desequilibrio empuje/tirón y la falta de piernas', () => {
    const a = analyzePlan([[item(press, 4), item(fly, 4)], [], []], profile());
    expect(a.warnings.some((x) => x.id === 'empuje-tiron')).toBe(true);
    expect(a.warnings.some((x) => x.id === 'sin-piernas')).toBe(true);
  });

  it('no sugiere músculos que la persona no puede entrenar por lesión', () => {
    const days: PlanDay[] = [[item(press), item(row), item(curl)], [], []];
    const blocked = new Set(['quadriceps']);
    const text = analyzePlan(days, profile(), blocked)
      .warnings.map((w) => w.text)
      .join(' ');
    expect(text).not.toContain('cuádriceps');
  });

  it('calcula volumen semanal e intensidad', () => {
    const days: PlanDay[] = [[item(press), item(row), item(squat)], [], [item(fly), item(row), item(curl)]];
    const a = analyzePlan(days, profile());
    expect(a.totalSets).toBe(18);
    expect(a.weekly.find((v) => v.muscle === 'chest')?.sets).toBe(6);
    expect(a.weekly.find((v) => v.muscle === 'chest')?.status).toBe('optimo');
    expect(a.intensity.label).not.toBe('Sin datos');
    expect(a.dayMinutes[0]).toBeGreaterThan(0);
    expect(a.dayMinutes[1]).toBe(0);
  });

  it('limita ejercicios por día y por músculo', () => {
    const chest = Array.from({ length: 4 }, (_, k) => item(ex(`Pecho ${k}`, ['chest'])));
    const r1 = canAdd(chest, ex('Pecho 9', ['chest']));
    expect(r1.ok).toBe(false);
    expect(!r1.ok && r1.reason).toBe('musculo_lleno');
    expect(canAdd(chest, ex('Remo', ['middle back'])).ok).toBe(true);
    expect(canAdd(chest, chest[0].exercise).ok).toBe(false);

    const full = Array.from({ length: MAX_EXERCISES_PER_DAY }, (_, k) => item(ex(`E${k}`, [`m${k}`])));
    const r2 = canAdd(full, ex('Otro', ['calves']));
    expect(!r2.ok && r2.reason).toBe('dia_lleno');
  });

  it('estima los minutos del día al agregar un ejercicio', () => {
    expect(minutesWith([item(press)], item(fly), profile())).toBeGreaterThan(minutesWith([], item(fly), profile()));
  });
});

/**
 * ADR-002: el creador manual muestra los MISMOS bloqueos que validatePlan.
 * AMBIGUEDAD: se asume que `PlanAnalysis` expone `blocks: SafetyFinding[]` (solo nivel 'bloqueo').
 */
describe('rutina manual: bloqueos del núcleo de seguridad', () => {
  const kneeProfile = () =>
    buildAthleteProfile(
      {
        experience: 'principiante',
        days_per_week: 3,
        session_minutes: 60,
        goal: 'ganar_musculo',
        training_styles: ['musculacion'],
        last_trained: 'actualmente',
      } as HealthProfile,
      [{ id: 'i1', body_area: 'rodilla', kind: 'lesion', year: null, status: 'activa', description: null }],
      30,
      null,
    );
  const ctx: SafetyContext = {
    injuries: [{ body_area: 'rodilla', status: 'activa', kind: 'lesion' }],
    pregnancy_status: 'no',
    has_medical_condition: false,
    age: 30,
    equipment: ['maquinas', 'barra', 'mancuernas', 'poleas', 'banco'],
    level: 0,
  };
  const lite = (days: PlanDay[]) =>
    days.map((d, k) => ({
      day: k + 1,
      items: d.map((i) => ({
        exercise_id: i.exercise.id,
        sets: i.sets,
        reps_min: i.reps_min,
        reps_max: i.reps_max,
        rest_seconds: i.rest_seconds,
      })),
    }));
  const catalogOf = (days: PlanDay[]) => new Map(days.flat().map((i) => [i.exercise.id, i.exercise]));
  const blocksOf = (a: unknown) => (a as { blocks?: { code: string; level: string; exercise_id?: string }[] }).blocks;

  it('un ejercicio contraindicado por la lesión sale como bloqueo, igual que en validatePlan', () => {
    const hack = ex('Hack Squat', ['quadriceps']);
    const days: PlanDay[] = [[item(press), item(hack)], [], []];
    const expected = validatePlan(lite(days), ctx, catalogOf(days)).filter((f) => f.level === 'bloqueo');
    expect(expected.map((f) => f.code)).toContain('CONTRA_LESION');
    const blocks = blocksOf(analyzePlan(days, kneeProfile()));
    expect(blocks, 'analyzePlan debe exponer `blocks`').toBeDefined();
    expect(blocks!.map((b) => `${b.code}:${b.exercise_id}`)).toEqual(expected.map((b) => `${b.code}:${b.exercise_id}`));
  });

  it('una rutina manual subóptima pero segura no tiene bloqueos', () => {
    const days: PlanDay[] = [[item(press, 4), item(fly, 4)], [], []];
    expect(validatePlan(lite(days), ctx, catalogOf(days)).filter((f) => f.level === 'bloqueo')).toEqual([]);
    const a = analyzePlan(days, kneeProfile());
    expect(a.warnings.length).toBeGreaterThan(0);
    expect(blocksOf(a), 'analyzePlan debe exponer `blocks`').toEqual([]);
  });
});

describe('rutina manual con autorización de un profesional', () => {
  const rope = ex('Rope Climb', ['lats'], { force_type: 'pull' });
  const days: PlanDay[] = [[item(rope, 3)]];
  const pregnant = profile({ pregnancy_status: 'embarazada' });

  it('sin autorización: bloqueo y nada autorizado', () => {
    const a = analyzePlan(days, pregnant);
    expect(a.blocks.map((b) => b.code)).toContain('CONTRA_EMBARAZO');
    expect(a.authorized).toEqual([]);
  });

  it('con autorización: sin bloqueo y el ejercicio sale en authorized con el motivo original', () => {
    const a = analyzePlan(days, pregnant, new Set(), [], new Set(['Rope Climb']));
    expect(a.blocks).toEqual([]);
    expect(a.authorized).toHaveLength(1);
    expect(a.authorized![0]).toMatchObject({ code: 'AUTORIZADO_PROFESIONAL', exercise_id: 'Rope Climb', day: 1 });
    expect(a.authorized![0].message).toContain('embarazo');
  });

  it('planBlocks y planAuthorized son coherentes con analyzePlan', () => {
    const c = new Set(['Rope Climb']);
    expect(planBlocks(days, pregnant, [], c)).toEqual([]);
    expect(planAuthorized(days, pregnant, [], c)).toHaveLength(1);
    expect(planBlocks(days, pregnant).length).toBeGreaterThan(0);
    expect(planAuthorized(days, pregnant)).toEqual([]);
  });
});
