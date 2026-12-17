/** Supervivientes de mutación de validate.ts: umbral de 60 años, plan sin razones y sets no finitos. */
import type { Exercise } from '../models';
import { exerciseBlockReasons, validatePlan, type SafetyContext } from './validate';

const mk = (id: string, o: Partial<Exercise> = {}): Exercise => ({
  id,
  name: `Zeta ${id}`,
  category: 'strength',
  level: 'beginner',
  force_type: 'push',
  mechanic: 'compound',
  equipment: 'machine',
  primary_muscles: ['biceps'],
  secondary_muscles: [],
  instructions: [],
  images: [],
  ...o,
});
const ctx = (o: Partial<SafetyContext> = {}): SafetyContext => ({
  injuries: [],
  pregnancy_status: 'no',
  has_medical_condition: false,
  age: 30,
  equipment: ['maquinas'],
  level: 1,
  ...o,
});
const risky = mk('risky', { category: 'powerlifting' });
const safe = mk('safe');
const catalog = new Map([risky, safe].map((e) => [e.id, e]));
const item = (id: string, o: Record<string, number> = {}) => ({
  exercise_id: id,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  ...o,
});

describe('umbral de edad (60+) para ejercicios de alto riesgo', () => {
  it.each([18, 30, 45, 59])('un adulto de %i años NO se trata como senior', (age) => {
    expect(exerciseBlockReasons(risky, ctx({ age }))).toEqual([]);
  });
  it.each([60, 61, 75, 90])('con %i años el alto riesgo queda bloqueado (CONTRA_CONDICION)', (age) => {
    expect(exerciseBlockReasons(risky, ctx({ age })).map((r) => r.code)).toEqual(['CONTRA_CONDICION']);
  });
  it('un ejercicio seguro nunca se bloquea por edad', () => {
    expect(exerciseBlockReasons(safe, ctx({ age: 80 }))).toEqual([]);
  });
});

describe('validatePlan: sin razones no se marca', () => {
  it('un plan seguro y razonable no produce ningún bloqueo', () => {
    const f = validatePlan([{ day: 1, items: [item('safe')] }], ctx(), catalog);
    expect(f.filter((x) => x.level === 'bloqueo')).toEqual([]);
  });
  it('con razones, cada bloqueo apunta a su ejercicio y día', () => {
    const f = validatePlan([{ day: 2, items: [item('safe'), item('risky')] }], ctx({ age: 70 }), catalog);
    const b = f.filter((x) => x.level === 'bloqueo');
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ code: 'CONTRA_CONDICION', day: 2, exercise_id: 'risky' });
    expect(Array.isArray(b[0].alternatives)).toBe(true);
  });
});

describe('validatePlan: sets no finitos', () => {
  it('sets NaN es RANGO_INVALIDO y no contamina tiempo, recuperación ni volumen', () => {
    const f = validatePlan([{ day: 1, items: [item('safe', { sets: NaN })] }], ctx(), catalog);
    expect(f.map((x) => x.code)).toContain('RANGO_INVALIDO');
    expect(f.some((x) => x.code === 'TIEMPO')).toBe(false);
    expect(f.some((x) => /NaN/.test(x.message))).toBe(false);
    expect(f.some((x) => x.code === 'VOLUMEN_ALTO' || x.code === 'VOLUMEN_BAJO')).toBe(false);
  });
  it('un set NaN no anula las series válidas del resto del plan', () => {
    const f = validatePlan(
      [
        { day: 1, items: [item('safe', { sets: NaN })] },
        { day: 3, items: [item('safe', { sets: 30 })] },
      ],
      ctx(),
      catalog,
    );
    expect(f.filter((x) => x.code === 'RANGO_INVALIDO')).toHaveLength(2);
    expect(f.every((x) => !/NaN/.test(x.message))).toBe(true);
  });
});
