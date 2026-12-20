import type { Exercise } from '../models';
import {
  postpartumBlocks,
  pregnancyBlocks,
  safetyRuleRows,
  safetyRuleRowsAdded031,
  safetyRuleRowsBase,
} from './contraindications';

describe('safetyRuleRows (fuente de public.safety_rules)', () => {
  const rows = safetyRuleRows();

  it('no tiene filas repetidas', () => {
    expect(new Set(rows.map((r) => `${r.rule}|${r.area}|${r.kind}|${r.value}`)).size).toBe(rows.length);
  });

  it('es determinista', () => {
    expect(safetyRuleRows()).toEqual(rows);
  });

  it('las regex salen en sintaxis de Postgres (sin \\b de JS)', () => {
    for (const r of rows.filter((x) => x.kind.endsWith('_regex'))) expect(r.value).not.toContain('\\b');
  });

  it('es la base de la 020 más las 2 reglas de la 031, sin repetir ninguna', () => {
    expect(rows).toEqual([...safetyRuleRowsBase(), ...safetyRuleRowsAdded031()]);
    expect(safetyRuleRowsAdded031().map((r) => r.rule)).toEqual(['embarazo', 'posparto']);
    const base = new Set(safetyRuleRowsBase().map((r) => `${r.rule}|${r.kind}|${r.value}`));
    for (const r of safetyRuleRowsAdded031()) expect(base.has(`${r.rule}|${r.kind}|${r.value}`)).toBe(false);
  });

  it('cubre lesión, embarazo, posparto y riesgo alto', () => {
    expect(new Set(rows.map((r) => r.rule))).toEqual(new Set(['lesion', 'embarazo', 'posparto', 'riesgo_alto']));
  });
});

import { exerciseBlockReasons, validatePlan, type SafetyContext } from './validate';

describe('contraindicaciones manuales por ejercicio en el núcleo', () => {
  const ex = (id: string): Exercise => ({
    id,
    name: id,
    category: 'strength',
    level: 'beginner',
    force_type: 'push',
    mechanic: 'compound',
    equipment: 'machine',
    primary_muscles: ['chest'],
    secondary_muscles: [],
    instructions: [],
    images: [],
  });
  const ctx = (status: string, severity: 'evitar' | 'precaucion'): SafetyContext => ({
    injuries: [{ body_area: 'tobillo', status, kind: 'lesion' }],
    equipment: ['maquinas'],
    level: 1,
    exercise_contraindications: [{ exercise_id: 'a', body_area: 'tobillo', severity }],
  });

  it.each(['evitar', 'precaucion'] as const)('lesión activa + regla manual (%s): CONTRA_LESION', (sev) => {
    expect(exerciseBlockReasons(ex('a'), ctx('activa', sev)).map((r) => r.code)).toEqual(['CONTRA_LESION']);
  });

  it('lesión curada, otra zona u otro ejercicio: no bloquea', () => {
    expect(exerciseBlockReasons(ex('a'), ctx('recuperada', 'evitar'))).toEqual([]);
    expect(exerciseBlockReasons(ex('b'), ctx('activa', 'evitar'))).toEqual([]);
  });

  it('validatePlan lo informa como bloqueo con día y ejercicio', () => {
    const f = validatePlan(
      [{ day: 1, items: [{ exercise_id: 'a', sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90 }] }],
      ctx('activa', 'evitar'),
      new Map([['a', ex('a')]]),
    );
    expect(f.find((x) => x.code === 'CONTRA_LESION')).toMatchObject({ level: 'bloqueo', day: 1, exercise_id: 'a' });
  });
});

describe('embarazo y posparto: carga colgada, balísticos, cuerda y lanzamientos (031, M-3)', () => {
  const named = (name: string): Exercise => ({
    id: name,
    name,
    category: 'strength',
    level: 'intermediate',
    force_type: 'pull',
    mechanic: 'compound',
    equipment: 'body only',
    primary_muscles: ['lats'],
    secondary_muscles: [],
    instructions: [],
    images: [],
  });
  const pregnancy = [
    'Rope Climb',
    'Weighted Pull Ups',
    'Ring Dips',
    'Natural Glute Ham Raise',
    'One-Arm Kettlebell Swings',
    'Wall Ball Thruster',
    'Kettlebell Thruster',
  ];

  it.each(pregnancy)('embarazo evita %s', (name) => {
    expect(pregnancyBlocks(named(name))).toBe(true);
  });

  it.each(['Rope Climb', 'One-Arm Kettlebell Swings', 'Wall Ball Thruster', 'Kettlebell Thruster'])(
    'posparto evita %s',
    (name) => {
      expect(postpartumBlocks(named(name))).toBe(true);
    },
  );

  it.each(['Weighted Pull Ups', 'Ring Dips', 'Natural Glute Ham Raise'])(
    'posparto no evita %s (no carga el abdomen ni el suelo pélvico más que otro ejercicio de fuerza)',
    (name) => {
      expect(postpartumBlocks(named(name))).toBe(false);
    },
  );

  it('no bloquea ejercicios parecidos que no son de este grupo', () => {
    for (const name of ['Pullups', 'Bar Dips Assisted', 'Leg Curl', 'Dumbbell Rear Lunge']) {
      expect(pregnancyBlocks(named(name))).toBe(false);
    }
  });
});
