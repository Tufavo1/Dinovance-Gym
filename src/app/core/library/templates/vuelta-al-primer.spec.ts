import { ALL_GEAR } from '../../equipment';
import type { Exercise } from '../../models';
import { buildAthleteProfile } from '../../routine/athlete-profile';
import { validatePlan } from '../../safety/validate';
import { SYNTHETIC_PROFILES } from '../../testing/synthetic-profiles';
import fixture from '../../testing/free-exercise-db.fixture.json';
import { MAX_DROPS_PER_SESSION } from '../../prescription/set-plan';
import { ROUTINE_TEMPLATES, templateById } from './index';
import { CURATED } from '../../catalog/curated';
import { NEW_CATALOG_IDS, VUELTA_AL_PRIMER, dropsPerDay, templateNote, templateToRoutine } from './vuelta-al-primer';

type Row = [level: string, mechanic: string, primary: string[], secondary: string[], force?: string];

/** Datos de anatomía de los ejercicios de la plantilla (sintéticos, a mano; el fixture solo trae nombre y equipo). */
const ANATOMY: Record<string, Row> = {
  'Barbell_Bench_Press_-_Medium_Grip': ['beginner', 'compound', ['chest'], ['shoulders', 'triceps']],
  Weighted_Pull_Ups: ['intermediate', 'compound', ['lats'], ['biceps', 'middle back'], 'pull'],
  Incline_Dumbbell_Press: ['intermediate', 'compound', ['chest'], ['shoulders', 'triceps']],
  Bent_Over_Barbell_Row: ['intermediate', 'compound', ['middle back'], ['lats', 'biceps', 'lower back'], 'pull'],
  Ring_Dips: ['intermediate', 'compound', ['chest'], ['shoulders', 'triceps']],
  'V-Bar_Pulldown': ['intermediate', 'compound', ['lats'], ['biceps', 'middle back'], 'pull'],
  DV_Safety_Bar_Squat: ['intermediate', 'compound', ['quadriceps'], ['glutes', 'hamstrings', 'lower back']],
  DV_Wall_Ball_Thruster: ['intermediate', 'compound', ['quadriceps'], ['glutes', 'shoulders', 'triceps']],
  DV_Football_Bar_Overhead_Press: ['intermediate', 'compound', ['shoulders'], ['triceps']],
  DV_Football_Bar_Row: ['intermediate', 'compound', ['middle back'], ['lats', 'biceps'], 'pull'],
  Front_Barbell_Squat: ['expert', 'compound', ['quadriceps'], ['glutes', 'hamstrings']],
  Dumbbell_Step_Ups: ['intermediate', 'compound', ['quadriceps'], ['glutes', 'hamstrings']],
  Leg_Extensions: ['beginner', 'isolation', ['quadriceps'], []],
  Standing_Barbell_Calf_Raise: ['beginner', 'isolation', ['calves'], []],
  Crunches: ['beginner', 'isolation', ['abdominals'], []],
  Side_Lateral_Raise: ['beginner', 'isolation', ['shoulders'], []],
  Face_Pull: ['intermediate', 'compound', ['shoulders'], ['middle back', 'traps'], 'pull'],
  Preacher_Curl: ['beginner', 'isolation', ['biceps'], ['forearms'], 'pull'],
  'EZ-Bar_Skullcrusher': ['intermediate', 'isolation', ['triceps'], []],
  'Triceps_Pushdown_-_V-Bar_Attachment': ['beginner', 'isolation', ['triceps'], []],
  Standing_Biceps_Cable_Curl: ['beginner', 'isolation', ['biceps'], ['forearms'], 'pull'],
  Hanging_Leg_Raise: ['intermediate', 'isolation', ['abdominals'], []],
  Seated_Cable_Rows: ['beginner', 'compound', ['middle back'], ['lats', 'biceps'], 'pull'],
  Suspended_Row: ['intermediate', 'compound', ['middle back'], ['lats', 'biceps'], 'pull'],
  'Barbell_Incline_Bench_Press_-_Medium_Grip': ['intermediate', 'compound', ['chest'], ['shoulders', 'triceps']],
  Dumbbell_Flyes: ['beginner', 'isolation', ['chest'], []],
  'Bent-Arm_Dumbbell_Pullover': ['intermediate', 'compound', ['chest'], ['lats', 'triceps']],
  Rope_Climb: ['intermediate', 'compound', ['lats'], ['biceps', 'forearms'], 'pull'],
  Romanian_Deadlift: ['intermediate', 'compound', ['hamstrings'], ['glutes', 'lower back']],
  Barbell_Hip_Thrust: ['intermediate', 'compound', ['glutes'], ['hamstrings']],
  Split_Squat_with_Dumbbells: ['intermediate', 'compound', ['quadriceps'], ['glutes', 'hamstrings']],
  Natural_Glute_Ham_Raise: ['intermediate', 'compound', ['hamstrings'], ['glutes', 'calves']],
  'One-Arm_Kettlebell_Swings': ['intermediate', 'compound', ['glutes'], ['hamstrings', 'lower back']],
  Arnold_Dumbbell_Press: ['intermediate', 'compound', ['shoulders'], ['triceps']],
  Hammer_Curls: ['beginner', 'isolation', ['biceps'], ['forearms'], 'pull'],
  Standing_Dumbbell_Triceps_Extension: ['beginner', 'isolation', ['triceps'], []],
  Barbell_Ab_Rollout: ['intermediate', 'isolation', ['abdominals'], ['shoulders']],
};

const fx = new Map(
  (fixture as { id: string; name: string; equipment: string | null; category: string }[]).map((e) => [e.id, e]),
);
const NEW_NAMES: Record<string, Pick<Exercise, 'name' | 'equipment' | 'category'>> = {
  [NEW_CATALOG_IDS.safetyBarSquat]: { name: 'Safety Bar Squat', equipment: 'barbell', category: 'strength' },
  [NEW_CATALOG_IDS.wallBallThruster]: { name: 'Wall Ball Thruster', equipment: 'other', category: 'strength' },
  [NEW_CATALOG_IDS.footballBarPress]: {
    name: 'Football Bar Overhead Press',
    equipment: 'barbell',
    category: 'strength',
  },
  [NEW_CATALOG_IDS.footballBarRow]: { name: 'Football Bar Row', equipment: 'barbell', category: 'strength' },
};

const CATALOG = new Map<string, Exercise>();
for (const [id, [level, mechanic, primary, secondary, force]] of Object.entries(ANATOMY)) {
  const src = fx.get(id) ?? NEW_NAMES[id];
  CATALOG.set(id, {
    id,
    name: src.name,
    category: src.category,
    level,
    force_type: force ?? 'push',
    mechanic,
    equipment: src.equipment,
    primary_muscles: primary,
    secondary_muscles: secondary,
    instructions: [],
    images: [],
  });
}

const advanced = SYNTHETIC_PROFILES.find((p) => p.id === 'synthetic-03-avanzado-hipertrofia')!;
const profile = () => buildAthleteProfile(advanced.health, [], 30, null, 80);
const ALL = ALL_GEAR.map((g) => g.value);

describe('plantilla Vuelta al Primer', () => {
  const all = VUELTA_AL_PRIMER.days.flatMap((d) => d.exercises);

  it('tiene 5 días con 6, 7, 8, 7 y 9 ejercicios, y exige esfuerzo', () => {
    expect(VUELTA_AL_PRIMER.name).toBe('Vuelta al Primer');
    expect(VUELTA_AL_PRIMER.require_effort).toBe(true);
    expect(VUELTA_AL_PRIMER.days.map((d) => d.exercises.length)).toEqual([6, 7, 8, 7, 9]);
    expect(VUELTA_AL_PRIMER.days.map((d) => d.minutes)).toEqual([80, 85, 85, 80, 90]);
    expect(templateById('vuelta-al-primer')).toBe(VUELTA_AL_PRIMER);
    expect(ROUTINE_TEMPLATES).toContain(VUELTA_AL_PRIMER);
  });

  it('los 4 ids nuevos son fichas curadas del catálogo (con "create" y prefijo DV_) y exigen su implemento', () => {
    const gearOf: Record<string, string> = {
      [NEW_CATALOG_IDS.wallBallThruster]: 'balon_medicinal',
      [NEW_CATALOG_IDS.footballBarPress]: 'barra_romana',
      [NEW_CATALOG_IDS.footballBarRow]: 'barra_romana',
    };
    for (const id of Object.values(NEW_CATALOG_IDS)) {
      const c = CURATED.find((x) => x.id === id);
      expect(c, id).toBeDefined();
      expect(c?.create, id).toBeDefined();
      expect(id.startsWith('DV_')).toBe(true);
      if (gearOf[id]) expect(c?.gear).toContain(gearOf[id]);
    }
  });

  it('cada ejercicio de la plantilla está curado (ficha verificada) o es del dataset', () => {
    const curated = new Set(CURATED.map((c) => c.id));
    const uncurated = all.map((e) => e.exercise_id).filter((id) => !curated.has(id));
    expect(uncurated, `Sin ficha curada: ${uncurated.join(', ')}`).toEqual([]);
  });

  it('todos los ids existen en el dataset o son los 4 nuevos del catálogo, sin repetirse en un día', () => {
    const newIds = new Set<string>(Object.values(NEW_CATALOG_IDS));
    for (const e of all) expect(fx.has(e.exercise_id) || newIds.has(e.exercise_id), e.exercise_id).toBe(true);
    for (const d of VUELTA_AL_PRIMER.days) {
      expect(new Set(d.exercises.map((e) => e.exercise_id)).size).toBe(d.exercises.length);
    }
  });

  it('valores clave transcritos: series, reps, descanso y RIR', () => {
    const d1 = VUELTA_AL_PRIMER.days[0].exercises;
    expect(d1[0]).toMatchObject({ sets: 4, reps_min: 8, reps_max: 10, rest_seconds: 150, rir: [2, 2] });
    expect(d1[1]).toMatchObject({ sets: 4, reps_min: 6, reps_max: 10, rest_seconds: 150, rir: [1, 2] });
    const climb = VUELTA_AL_PRIMER.days[3].exercises[6];
    expect(climb).toMatchObject({ exercise_id: 'Rope_Climb', sets: 4, reps_min: 1, reps_max: 1, rest_seconds: 120 });
    expect(VUELTA_AL_PRIMER.days[4].exercises[3]).toMatchObject({ reps_min: 5, reps_max: 8, rest_seconds: 120 });
    expect(VUELTA_AL_PRIMER.days[1].exercises[0].rest_seconds).toBe(180);
  });

  it('RPE convertido a RIR: RPE 10 = 0, RPE 9 = 1, RPE 8 = 2', () => {
    const swing = all.find((e) => e.exercise_id === 'One-Arm_Kettlebell_Swings')!;
    expect(swing.rir).toEqual([2, 2]);
    expect(all.find((e) => e.exercise_id === 'Leg_Extensions')!.rir).toEqual([0, 0]);
    expect(all.find((e) => e.exercise_id === 'Barbell_Ab_Rollout')!.rir).toEqual([1, 1]);
  });

  it('drop sets: 2 por día, el tope del creador manual', () => {
    expect(dropsPerDay(VUELTA_AL_PRIMER)).toEqual([2, 2, 2, 2, 2]);
    expect(Math.max(...dropsPerDay(VUELTA_AL_PRIMER))).toBeLessThanOrEqual(MAX_DROPS_PER_SESSION);
  });

  it('la nota conserva la indicación del drop, "por pierna" y el implemento', () => {
    const dips = all.find((e) => e.exercise_id === 'Ring_Dips')!;
    expect(templateNote(dips)).toContain('Drop: sácate el lastre y sigue hasta RIR 0-1.');
    const stepUp = all.find((e) => e.exercise_id === 'Dumbbell_Step_Ups')!;
    expect(templateNote(stepUp)).toMatch(/^Por pierna\. Empuja solo/);
    const squat = all.find((e) => e.exercise_id === NEW_CATALOG_IDS.safetyBarSquat)!;
    expect(templateNote(squat)).toMatch(/^En la media jaula\./);
    expect(all.find((e) => e.exercise_id === NEW_CATALOG_IDS.wallBallThruster)!.drop).toBe('15 → 10 → 5 kg');
  });

  it('ninguna nota supera el largo que acepta la base (300)', () => {
    for (const e of all) expect(templateNote(e).length, e.exercise_id).toBeLessThanOrEqual(300);
  });
});

describe('templateToRoutine', () => {
  it('convierte la plantilla completa sin ausentes y con set_plan, drop y RIR', () => {
    const { routine, missing } = templateToRoutine(VUELTA_AL_PRIMER, CATALOG, profile());
    expect(missing).toEqual([]);
    expect(routine.require_effort).toBe(true);
    expect(routine.days.map((d) => d.exercises.length)).toEqual([6, 7, 8, 7, 9]);
    const dips = routine.days[0].exercises[4];
    expect(dips.set_plan?.map((s) => s.kind)).toEqual(['efectiva', 'efectiva', 'efectiva', 'drop']);
    expect(dips.rir_target).toEqual([1, 1]);
    const bench = routine.days[0].exercises[0];
    expect(bench.rir_min).toBe(2);
    const pull = routine.days[0].exercises[1];
    expect([pull.rir_min, pull.rir_max, pull.rir_target]).toEqual([1, 2, [1, 2]]);
    const climb = routine.days[3].exercises[6];
    expect([climb.rir_min, climb.rir_max, climb.rir_target]).toEqual([null, null, [2, 2]]);
    for (const d of routine.days) expect(d.estimated_minutes).toBeGreaterThan(0);
  });

  it('omite y reporta los ejercicios que no están en el catálogo (sin inventarlos)', () => {
    const partial = new Map(CATALOG);
    partial.delete(NEW_CATALOG_IDS.wallBallThruster);
    partial.delete('Rope_Climb');
    const { routine, missing } = templateToRoutine(VUELTA_AL_PRIMER, partial, profile());
    expect(missing).toEqual([NEW_CATALOG_IDS.wallBallThruster, 'Rope_Climb']);
    expect(routine.days.map((d) => d.exercises.length)).toEqual(
      [6, 7, 8, 7, 9].map((n, i) => (i === 1 || i === 3 ? n - 1 : n)),
    );
  });

  it('pasa validatePlan para un perfil avanzado sin lesiones con todo el equipo: sin bloqueos', () => {
    const { routine } = templateToRoutine(VUELTA_AL_PRIMER, CATALOG, profile());
    const findings = validatePlan(
      routine.days.map((d) => ({ day: d.day_index, items: d.exercises })),
      { injuries: [], equipment: ALL, level: 2, age: 30, session_minutes: 90 },
      CATALOG,
    );
    expect(findings.filter((f) => f.level === 'bloqueo')).toEqual([]);
  });

  it('es determinista', () => {
    const a = templateToRoutine(VUELTA_AL_PRIMER, CATALOG, profile());
    const b = templateToRoutine(VUELTA_AL_PRIMER, CATALOG, profile());
    expect(a).toEqual(b);
  });
});
