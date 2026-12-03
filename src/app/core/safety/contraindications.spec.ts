import { safetyRuleRows } from './contraindications';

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

  it('cubre lesión, embarazo, posparto y riesgo alto', () => {
    expect(new Set(rows.map((r) => r.rule))).toEqual(new Set(['lesion', 'embarazo', 'posparto', 'riesgo_alto']));
  });
});

import type { Exercise } from '../models';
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
