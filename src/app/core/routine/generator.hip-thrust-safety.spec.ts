/**
 * El generador adapta "Barbell Hip Thrust" a la máquina de hip thrust, pero la seguridad se evalúa con la
 * categoría REAL del catálogo (powerlifting): un perfil cauteloso nunca debe recibirlo, porque el guardado
 * lo bloquearía. Sin relajar ninguna regla: el generador filtra con la categoría real.
 */
import type { Exercise } from '../models';
import { validatePlan } from '../safety/validate';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import { SYNTHETIC_PROFILES, type SyntheticProfile } from '../testing/synthetic-profiles';
import { generateRoutine } from './generator';

const BY_ID = new Map<string, Exercise>(SYNTHETIC_CATALOG.map((e) => [e.id, e]));
const profileById = (prefix: string) => SYNTHETIC_PROFILES.find((p) => p.id.startsWith(`synthetic-${prefix}`))!;

const medica = profileById('18-');
const embarazo = profileById('19-');
const base = profileById('02-');
const CASES: { label: string; p: SyntheticProfile }[] = [
  { label: 'condición médica', p: medica },
  { label: 'embarazo', p: embarazo },
  { label: '60+ años', p: { ...base, age: 64 } },
  { label: 'posparto', p: { ...base, health: { ...base.health, pregnancy_status: 'posparto' } } },
  { label: 'adulto de 30 años (no cauteloso)', p: base },
];

describe('hip thrust en máquina y perfiles cautelosos', () => {
  for (const { label, p } of CASES) {
    it(`${label}: con máquina de hip thrust, validatePlan no encuentra bloqueos`, () => {
      const gear = [...p.gear, 'hip_thrust'];
      for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
        const r = generateRoutine({
          exercises: SYNTHETIC_CATALOG,
          areaMuscles: SYNTHETIC_AREA_MUSCLES,
          manualContra: [],
          health: p.health,
          injuries: p.injuries,
          place: p.place,
          gear,
          age: p.age,
          gender: p.gender,
          seed,
          history: p.history,
        });
        const findings = validatePlan(
          r.days.map((d) => ({
            day: d.day_index,
            items: d.exercises.map((i) => ({
              exercise_id: i.exercise_id,
              sets: i.sets,
              reps_min: i.reps_min,
              reps_max: i.reps_max,
              rest_seconds: i.rest_seconds,
            })),
          })),
          {
            injuries: p.injuries,
            pregnancy_status: p.health.pregnancy_status,
            has_medical_condition: p.health.has_medical_condition,
            age: p.age,
            equipment: gear,
            level: p.level,
          },
          BY_ID,
        );
        expect(findings.filter((f) => f.level === 'bloqueo').map((f) => `${f.code} ${f.exercise_id}`)).toEqual([]);
      }
    });
  }

  it('un adulto no cauteloso sigue pudiendo recibir el hip thrust en máquina (no se relaja ni se endurece de más)', () => {
    const p = base;
    const names = new Set<string>();
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      const r = generateRoutine({
        exercises: SYNTHETIC_CATALOG,
        areaMuscles: SYNTHETIC_AREA_MUSCLES,
        manualContra: [],
        health: p.health,
        injuries: p.injuries,
        place: p.place,
        gear: [...p.gear, 'hip_thrust'],
        age: p.age,
        gender: p.gender,
        seed,
        history: p.history,
      });
      for (const d of r.days) for (const e of d.exercises) names.add(BY_ID.get(e.exercise_id)!.name);
    }
    expect(names.has('Barbell Hip Thrust')).toBe(true);
  });
});
