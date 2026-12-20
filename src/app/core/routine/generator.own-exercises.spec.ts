import { PLACE_PRESETS } from '../equipment';
import type { AreaMuscle, Exercise, HealthProfile, InjuryRecord } from '../models';
import {
  allowedExerciseIds,
  exercisesForMuscle,
  findAlternatives,
  generateRoutine,
  isOwnExercise,
  type GeneratorInput,
} from './generator';

/**
 * Los ejercicios propios (owner_id) NO alimentan el generador automático: solo lo aprobado lo hace.
 * El creador manual y el editor sí pueden usarlos si piden includeOwnExercises.
 */
let seq = 0;
function ex(name: string, primary: string, o: Partial<Exercise> = {}): Exercise {
  return {
    id: `ex${++seq}`,
    name,
    category: 'strength',
    level: 'beginner',
    force_type: 'push',
    mechanic: 'compound',
    equipment: 'machine',
    primary_muscles: [primary],
    secondary_muscles: [],
    instructions: [],
    images: [],
    ...o,
  };
}
const own = (name: string, primary: string, o: Partial<Exercise> = {}) =>
  ex(name, primary, { owner_id: 'u1', visibility: 'personal', review_status: 'pendiente_revision', ...o });

const MUSCLES = ['quadriceps', 'chest', 'lats', 'hamstrings', 'shoulders', 'biceps', 'triceps', 'abdominals', 'calves'];
const CATALOG = MUSCLES.flatMap((m) => [ex(`Catalog ${m} A`, m), ex(`Catalog ${m} B`, m)]);
const OWN = MUSCLES.map((m) => own(`Own ${m}`, m, { movement_pattern: 'empuje_horizontal' }));
const OWN_IDS = new Set(OWN.map((e) => e.id));
const AREAS: AreaMuscle[] = [];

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

function input(o: Partial<GeneratorInput> = {}): GeneratorInput {
  return {
    exercises: [...CATALOG, ...OWN],
    areaMuscles: AREAS,
    manualContra: [],
    health: health(),
    injuries: [],
    place: 'smartfit',
    gear: PLACE_PRESETS['smartfit'],
    age: 30,
    gender: null,
    seed: 'own',
    ...o,
  };
}

describe('ejercicios propios y el generador', () => {
  it('isOwnExercise distingue lo propio del catálogo', () => {
    expect(isOwnExercise(OWN[0])).toBe(true);
    expect(isOwnExercise(CATALOG[0])).toBe(false);
    expect(isOwnExercise({ owner_id: null })).toBe(false);
    expect(isOwnExercise({})).toBe(false);
  });

  it.each([
    { name: 'sin la opción', extra: {} },
    { name: 'aunque se pida includeOwnExercises', extra: { includeOwnExercises: true } },
  ])('generateRoutine nunca elige ejercicios propios ($name)', ({ extra }) => {
    for (const days of [2, 3, 4, 5]) {
      for (const experience of ['principiante', 'intermedio', 'avanzado']) {
        const r = generateRoutine(input({ ...extra, health: health({ days_per_week: days, experience }) }));
        const ids = r.days.flatMap((d) => d.exercises.map((e) => e.exercise_id));
        expect(ids.length).toBeGreaterThan(0);
        for (const id of ids) expect(OWN_IDS.has(id)).toBe(false);
      }
    }
  });

  it('el resultado del generador no cambia por tener ejercicios propios en el catálogo', () => {
    const sin = generateRoutine(input({ exercises: CATALOG }));
    const con = generateRoutine(input({ exercises: [...CATALOG, ...OWN], includeOwnExercises: true }));
    expect(con.days.map((d) => d.exercises.map((e) => e.exercise_id))).toEqual(
      sin.days.map((d) => d.exercises.map((e) => e.exercise_id)),
    );
  });

  it('el creador manual no ve ejercicios propios salvo que se pida', () => {
    expect(exercisesForMuscle(input(), 'chest').map((o) => o.exercise.id)).not.toContain(OWN[1].id);
    const withOwn = exercisesForMuscle(input({ includeOwnExercises: true }), 'chest').map((o) => o.exercise.id);
    expect(withOwn).toContain(OWN[1].id);
    expect(withOwn).toEqual(
      expect.arrayContaining(CATALOG.filter((e) => e.primary_muscles[0] === 'chest').map((e) => e.id)),
    );
  });

  it('allowedExerciseIds y findAlternatives respetan la misma opción', () => {
    expect([...allowedExerciseIds(input())].some((id) => OWN_IDS.has(id))).toBe(false);
    expect([...allowedExerciseIds(input({ includeOwnExercises: true }))]).toEqual(expect.arrayContaining([...OWN_IDS]));

    const original = CATALOG.find((e) => e.primary_muscles[0] === 'chest')!;
    const ids = (o: Partial<GeneratorInput>) => findAlternatives(input(o), original.id, []).map((a) => a.exercise.id);
    expect(ids({}).some((id) => OWN_IDS.has(id))).toBe(false);
    expect(ids({ includeOwnExercises: true })).toContain(OWN[1].id);
  });

  it('un ejercicio propio contraindicado por salud sigue bloqueado en el editor', () => {
    const lesion: InjuryRecord = {
      id: 'i1',
      body_area: 'hombro',
      kind: 'lesion',
      year: null,
      status: 'activa',
      description: null,
    };
    const areas: AreaMuscle[] = [{ area: 'hombro', muscle: 'shoulders', risk: 'alto' }];
    const ids = exercisesForMuscle(
      input({ includeOwnExercises: true, injuries: [lesion], areaMuscles: areas }),
      'shoulders',
    ).map((o) => o.exercise.id);
    expect(ids).not.toContain(OWN[4].id);
  });

  describe('implementos propios (propio:<uuid>)', () => {
    const CODE = 'propio:11111111-aaaa-4bbb-8ccc-222222222222';
    const NEEDS = own('Own aductores en máquina del gym', 'adductors', {
      required_gear: [CODE],
      movement_pattern: 'empuje_horizontal',
    });

    it('el generador tolera códigos propio: en el equipo del lugar sin romperse ni usarlos', () => {
      const gear = [...PLACE_PRESETS['smartfit'], CODE];
      for (const includeOwnExercises of [false, true]) {
        const r = generateRoutine(input({ gear, exercises: [...CATALOG, NEEDS], includeOwnExercises }));
        const ids = r.days.flatMap((d) => d.exercises.map((e) => e.exercise_id));
        expect(ids.length).toBeGreaterThan(0);
        expect(ids).not.toContain(NEEDS.id);
      }
    });

    it('un ejercicio propio que exige un implemento propio solo es elegible donde está marcado', () => {
      const withGear = exercisesForMuscle(
        input({
          gear: [...PLACE_PRESETS['smartfit'], CODE],
          exercises: [...CATALOG, NEEDS],
          includeOwnExercises: true,
        }),
        'adductors',
      ).map((o) => o.exercise.id);
      const without = exercisesForMuscle(
        input({ gear: PLACE_PRESETS['smartfit'], exercises: [...CATALOG, NEEDS], includeOwnExercises: true }),
        'adductors',
      ).map((o) => o.exercise.id);
      expect(withGear).toContain(NEEDS.id);
      expect(without).not.toContain(NEEDS.id);
    });
  });
});
