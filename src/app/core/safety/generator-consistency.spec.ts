/** El generador y validatePlan coinciden: lo que se propone no da bloqueos ni EQUIPO_NO_DISPONIBLE. */
import type { ExerciseContraindication } from '../models';
import { generateRoutine, type GeneratorInput } from '../routine/generator';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import { SYNTHETIC_PROFILES, type SyntheticProfile } from '../testing/synthetic-profiles';
import { validatePlan } from './validate';

const BY_ID = new Map(SYNTHETIC_CATALOG.map((e) => [e.id, e]));

function run(p: SyntheticProfile, manualContra: ExerciseContraindication[]) {
  const input: GeneratorInput = {
    exercises: SYNTHETIC_CATALOG,
    areaMuscles: SYNTHETIC_AREA_MUSCLES,
    manualContra,
    health: p.health,
    injuries: p.injuries,
    place: p.place,
    gear: p.gear,
    age: p.age,
    gender: p.gender,
    seed: 'consistencia',
    history: p.history,
  };
  const r = generateRoutine(input);
  return validatePlan(
    r.days.map((d) => ({ day: d.day_index, items: d.exercises })),
    {
      injuries: p.injuries,
      pregnancy_status: p.health.pregnancy_status,
      has_medical_condition: p.health.has_medical_condition,
      age: p.age,
      equipment: p.gear,
      level: p.level,
      exercise_contraindications: manualContra,
    },
    BY_ID,
  );
}

// Contraindicación manual sobre ejercicios reales del catálogo, para cada zona lesionada del perfil.
const manualFor = (p: SyntheticProfile): ExerciseContraindication[] =>
  p.injuries.flatMap((i, k) => [
    { exercise_id: SYNTHETIC_CATALOG[k * 7 + 3].id, body_area: i.body_area, severity: 'evitar' as const },
    { exercise_id: SYNTHETIC_CATALOG[k * 5 + 11].id, body_area: i.body_area, severity: 'precaucion' as const },
  ]);

describe('generador y validatePlan coinciden', () => {
  it.each(SYNTHETIC_PROFILES.map((p) => [p.id, p] as const))('%s: sin bloqueos ni EQUIPO_NO_DISPONIBLE', (_id, p) => {
    for (const contra of [[], manualFor(p)]) {
      const f = run(p, contra).filter((x) => x.level === 'bloqueo' || x.code === 'EQUIPO_NO_DISPONIBLE');
      expect(f.map((x) => `${x.code} ${x.exercise_id}`)).toEqual([]);
    }
  });
});
