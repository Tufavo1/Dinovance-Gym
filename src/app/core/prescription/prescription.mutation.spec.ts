/**
 * Pruebas dirigidas por mutación (Stryker) de la prescripción y del volumen. Los valores esperados
 * salen de las reglas documentadas en set-plan.ts (R-04, R-07, R-08), escritos a mano.
 */
import { coverageSets, fractionalSets, setWeight, type VolumeExercise } from './volume';
import { dropEligible, prescribeSets, repsRest, rirTarget, type PrescribeCtx } from './set-plan';

const base: PrescribeCtx = {
  role: 'aislamiento',
  goal: 'hipertrofia',
  rank: 1,
  beginner: false,
  cautious: false,
  calibrating: false,
  highIntensity: false,
  sessionMinutes: 60,
  equipment: 'dumbbell',
  sets: 3,
};
const c = (o: Partial<PrescribeCtx> = {}): PrescribeCtx => ({ ...base, ...o });

describe('repsRest: tabla completa por objetivo, rol y nivel', () => {
  it('cardio y movilidad: una repetición y sin descanso, también para principiantes', () => {
    expect(repsRest('cardio', 'hipertrofia', false)).toEqual({ reps: [1, 1], rest: 0 });
    expect(repsRest('movilidad', 'fuerza', true)).toEqual({ reps: [1, 1], rest: 0 });
  });
  it('core: 12-20 repeticiones y 60 s', () => {
    expect(repsRest('core', 'hipertrofia', false)).toEqual({ reps: [12, 20], rest: 60 });
    expect(repsRest('core', 'fuerza', false)).toEqual({ reps: [12, 20], rest: 60 });
  });
  it.each([
    ['compuesto_principal', false, [3, 6], 180],
    ['compuesto_principal', true, [6, 8], 180],
    ['compuesto_secundario', false, [6, 10], 120],
    ['compuesto_secundario', true, [6, 10], 120],
    ['aislamiento', false, [8, 12], 90 - 15],
    ['aislamiento', true, [8, 12], 90],
  ] as const)('fuerza %s principiante=%s', (role, beginner, reps, rest) => {
    expect(repsRest(role, 'fuerza', beginner)).toEqual({ reps, rest });
  });
  it.each([
    ['compuesto_principal', [12, 15], 90],
    ['compuesto_secundario', [12, 15], 90],
    ['aislamiento', [15, 20], 60],
  ] as const)('resistencia %s', (role, reps, rest) => {
    expect(repsRest(role, 'resistencia', false)).toEqual({ reps, rest });
  });
  it('resistencia principiante: el descanso sube al mínimo de 90 s solo en aislamientos', () => {
    expect(repsRest('aislamiento', 'resistencia', true)).toEqual({ reps: [15, 20], rest: 90 });
    expect(repsRest('compuesto_principal', 'resistencia', true)).toEqual({ reps: [12, 15], rest: 90 });
  });
  it.each([
    ['compuesto_principal', false, [6, 10], 150],
    ['compuesto_principal', true, [8, 12], 120],
    ['compuesto_secundario', false, [8, 12], 120],
    ['compuesto_secundario', true, [8, 12], 120],
    ['aislamiento', false, [10, 15], 75],
    ['aislamiento', true, [8, 15], 90],
  ] as const)('hipertrofia %s principiante=%s', (role, beginner, reps, rest) => {
    expect(repsRest(role, 'hipertrofia', beginner)).toEqual({ reps, rest });
  });
  it('gemelos: 12-20 repeticiones (también principiante, sin perder el piso de descanso)', () => {
    expect(repsRest('aislamiento', 'hipertrofia', false, true)).toEqual({ reps: [12, 20], rest: 75 });
    expect(repsRest('aislamiento', 'hipertrofia', true, true)).toEqual({ reps: [12, 20], rest: 90 });
  });
});

describe('rirTarget (R-04)', () => {
  it('cardio y movilidad: [0, 0]', () => {
    expect(rirTarget(c({ role: 'cardio' }))).toEqual([0, 0]);
    expect(rirTarget(c({ role: 'movilidad', cautious: true }))).toEqual([0, 0]);
  });
  it.each([
    ['resistencia', 'compuesto_principal', false, [1, 3]],
    ['fuerza', 'compuesto_principal', false, [2, 3]],
    ['fuerza', 'compuesto_secundario', false, [1, 2]],
    ['fuerza', 'aislamiento', false, [1, 2]],
    ['hipertrofia', 'compuesto_principal', true, [3, 4]],
    ['hipertrofia', 'compuesto_secundario', true, [2, 3]],
    ['hipertrofia', 'aislamiento', true, [2, 3]],
    ['hipertrofia', 'compuesto_principal', false, [2, 3]],
    ['hipertrofia', 'compuesto_secundario', false, [1, 2]],
    ['hipertrofia', 'core', false, [1, 2]],
  ] as const)('%s %s principiante=%s', (goal, role, beginner, rir) => {
    expect(rirTarget(c({ goal, role, beginner, rank: beginner ? 0 : 1, equipment: 'barbell' }))).toEqual(rir);
  });
  it('aislamiento en máquina o polea de nivel >= intermedio llega a 0-1; barra, nivel 0 u otro rol no', () => {
    expect(rirTarget(c({ equipment: 'machine' }))).toEqual([0, 1]);
    expect(rirTarget(c({ equipment: 'cable' }))).toEqual([0, 1]);
    expect(rirTarget(c({ equipment: 'barbell' }))).toEqual([1, 2]);
    expect(rirTarget(c({ equipment: 'dumbbell' }))).toEqual([1, 2]);
    expect(rirTarget(c({ equipment: 'machine', rank: 0 }))).toEqual([1, 2]);
    expect(rirTarget(c({ equipment: 'machine', role: 'core' }))).toEqual([1, 2]);
    expect(rirTarget(c({ equipment: 'machine', role: 'compuesto_secundario' }))).toEqual([1, 2]);
  });
  it('alta intensidad baja 1 solo en aislamientos de nivel >= 1, sin cautela ni principiante, y no por debajo de 0', () => {
    expect(rirTarget(c({ highIntensity: true }))).toEqual([0, 1]);
    expect(rirTarget(c({ highIntensity: true, equipment: 'machine' }))).toEqual([0, 1]); // ya en 0: no baja más
    expect(rirTarget(c({ highIntensity: true, rank: 0 }))).toEqual([1, 2]);
    expect(rirTarget(c({ highIntensity: true, role: 'compuesto_secundario' }))).toEqual([1, 2]);
    expect(rirTarget(c({ highIntensity: true, cautious: true }))).toEqual([2, 3]);
    expect(rirTarget(c({ highIntensity: true, beginner: true, rank: 1 }))).toEqual([2, 3]);
  });
  it('cautela y calibración suman +1 una sola vez; con cautela el mínimo es 2', () => {
    expect(rirTarget(c({ calibrating: true }))).toEqual([2, 3]);
    expect(rirTarget(c({ cautious: true, calibrating: true }))).toEqual([2, 3]);
    expect(rirTarget(c({ cautious: true, equipment: 'machine' }))).toEqual([2, 3]); // 0-1 +1 = 1-2 -> sube a 2-3
    expect(rirTarget(c({ cautious: true, role: 'compuesto_principal' }))).toEqual([3, 4]);
    expect(rirTarget(c({ calibrating: true, goal: 'fuerza', role: 'compuesto_principal' }))).toEqual([3, 4]);
  });
  it('el RIR nunca pasa de 4', () => {
    expect(rirTarget(c({ calibrating: true, beginner: true, role: 'compuesto_principal', rank: 0 }))).toEqual([4, 4]);
  });
});

describe('dropEligible (R-08): cada condición por separado', () => {
  const ok = c({ sessionMinutes: 45 });
  it('cumple todo', () => expect(dropEligible(ok)).toBe(true));
  it('objetivo distinto de hipertrofia', () => {
    expect(dropEligible({ ...ok, goal: 'fuerza' })).toBe(false);
    expect(dropEligible({ ...ok, goal: 'resistencia' })).toBe(false);
  });
  it('nivel 0 aunque no esté marcado como principiante', () => expect(dropEligible({ ...ok, rank: 0 })).toBe(false));
  it('principiante', () => expect(dropEligible({ ...ok, beginner: true })).toBe(false));
  it('cautela', () => expect(dropEligible({ ...ok, cautious: true })).toBe(false));
  it('solo aislamientos', () => {
    expect(dropEligible({ ...ok, role: 'compuesto_secundario' })).toBe(false);
    expect(dropEligible({ ...ok, role: 'core' })).toBe(false);
  });
  it('solo con máquina, polea o mancuerna', () => {
    for (const e of ['machine', 'cable', 'dumbbell']) expect(dropEligible({ ...ok, equipment: e })).toBe(true);
    for (const e of ['barbell', 'body only', 'kettlebells', null])
      expect(dropEligible({ ...ok, equipment: e })).toBe(false);
  });
  it('sesión de hasta 45 min, o alta intensidad', () => {
    expect(dropEligible({ ...ok, sessionMinutes: 46 })).toBe(false);
    expect(dropEligible({ ...ok, sessionMinutes: 46, highIntensity: true })).toBe(true);
    expect(dropEligible({ ...ok, sessionMinutes: 90, highIntensity: true })).toBe(true);
  });
  it('un ejercicio de 1 repetición fija no admite drop, pero rangos que solo tocan el 1 sí', () => {
    expect(dropEligible({ ...ok, reps: [1, 1] })).toBe(false);
    expect(dropEligible({ ...ok, reps: [1, 2] })).toBe(true);
    expect(dropEligible({ ...ok, reps: [2, 1] })).toBe(true);
    expect(dropEligible({ ...ok, reps: [8, 12] })).toBe(true);
  });
});

describe('prescribeSets', () => {
  it('cardio y movilidad no llevan RIR en ninguna serie', () => {
    for (const role of ['cardio', 'movilidad'] as const) {
      const r = prescribeSets(c({ role }));
      expect(r.set_plan.every((s) => s.rir === null)).toBe(true);
      expect(r.reps_min).toBe(1);
      expect(r.reps_max).toBe(1);
    }
  });
  it('reps explícitas [1,1] no llevan RIR; [1,5] y [5,1] sí', () => {
    expect(prescribeSets(c({ reps: [1, 1] })).set_plan.every((s) => s.rir === null)).toBe(true);
    expect(prescribeSets(c({ reps: [1, 5] })).set_plan[0].rir).toBe(1);
    expect(prescribeSets(c({ reps: [5, 1] })).set_plan[0].rir).toBe(1);
  });
  it('un descanso explícito de 0 se respeta; sin él se usa el de la tabla', () => {
    expect(prescribeSets(c({ rest: 0 })).rest_seconds).toBe(0);
    expect(prescribeSets(c({ rest: 0 })).set_plan[0].rest_sec).toBe(0);
    expect(prescribeSets(c()).rest_seconds).toBe(75);
  });
  it('las series efectivas repiten el rango y el RIR inferior; las series se redondean hacia abajo con mínimo 1', () => {
    const r = prescribeSets(c({ sets: 3.9 }));
    expect(r.set_plan).toHaveLength(3);
    expect(r.set_plan[0]).toEqual({ kind: 'efectiva', reps: [10, 15], rir: 1, rest_sec: 75, counts_as_volume: true });
    expect(prescribeSets(c({ sets: 0 })).set_plan).toHaveLength(1);
  });
  it('aproximaciones: solo compuesto principal con carga externa; principiante 1, resto 2', () => {
    const w = (o: Partial<PrescribeCtx>) =>
      prescribeSets(c({ role: 'compuesto_principal', warmup: true, equipment: 'barbell', ...o })).set_plan.filter(
        (s) => s.kind === 'aproximacion',
      );
    expect(w({})).toEqual([
      { kind: 'aproximacion', reps: [8, 8], rir: null, load_pct: 0.5, rest_sec: 60, counts_as_volume: false },
      { kind: 'aproximacion', reps: [3, 3], rir: null, load_pct: 0.75, rest_sec: 90, counts_as_volume: false },
    ]);
    expect(w({ beginner: true, rank: 0 })).toHaveLength(1);
    expect(w({ equipment: 'body only' })).toHaveLength(0);
    expect(w({ equipment: null })).toHaveLength(0);
    expect(w({ warmup: false })).toHaveLength(0);
    expect(w({ role: 'compuesto_secundario' })).toHaveLength(0);
    expect(w({ reps: [1, 1] })).toHaveLength(0);
  });
  describe('top set + back-off (fuerza, compuesto principal, nivel >= 1)', () => {
    const t = (o: Partial<PrescribeCtx> = {}) =>
      prescribeSets(c({ goal: 'fuerza', role: 'compuesto_principal', equipment: 'barbell', ...o }));
    it('una serie top y el resto back-off al 90 %, todas cuentan como volumen', () => {
      const r = t({ sets: 4 });
      expect(r.set_plan.map((s) => s.kind)).toEqual(['top', 'backoff', 'backoff', 'backoff']);
      expect(r.set_plan[0]).toEqual({ kind: 'top', reps: [3, 5], rir: 2, rest_sec: 240, counts_as_volume: true });
      expect(r.set_plan[1]).toEqual({
        kind: 'backoff',
        reps: [4, 6],
        rir: 3,
        load_pct: 0.9,
        rest_sec: 180,
        counts_as_volume: true,
      });
      expect([r.reps_min, r.reps_max, r.rest_seconds, r.rir_target]).toEqual([3, 6, 180, [2, 3]]);
    });
    it('con una sola serie el máximo de repeticiones es 5; con dos, 6', () => {
      expect(t({ sets: 1 }).reps_max).toBe(5);
      expect(t({ sets: 2 }).reps_max).toBe(6);
    });
    it('no aplica a nivel 0, principiantes, con cautela, rol especial, ni sin RIR', () => {
      const kinds = (o: Partial<PrescribeCtx>) => t(o).set_plan.map((s) => s.kind);
      expect(kinds({ rank: 0 })).not.toContain('top');
      expect(kinds({ beginner: true })).not.toContain('top');
      expect(kinds({ cautious: true })).not.toContain('top');
      expect(kinds({ special: true })).not.toContain('top');
      expect(kinds({ reps: [1, 1] })).not.toContain('top');
      expect(kinds({ goal: 'hipertrofia' })).not.toContain('top');
      expect(kinds({ role: 'compuesto_secundario' })).not.toContain('top');
    });
  });
  describe('drop set', () => {
    const d = (o: Partial<PrescribeCtx>) => prescribeSets(c({ sessionMinutes: 45, ...o }));
    it('se añade al final y suma la regla R-08 solo si se pide y es elegible', () => {
      const r = d({ drop: true });
      expect(r.set_plan.at(-1)).toEqual({
        kind: 'drop',
        reps: [6, 12],
        rir: 1,
        load_pct: 0.75,
        rest_sec: 0,
        counts_as_volume: false,
      });
      expect(r.rule_ids).toEqual(['R-04', 'R-07', 'R-08']);
    });
    it('no se añade si no se pide, o si la persona no es elegible', () => {
      expect(d({ drop: false }).set_plan.some((s) => s.kind === 'drop')).toBe(false);
      expect(d({}).rule_ids).toEqual(['R-04', 'R-07']);
      expect(d({ drop: true, beginner: true }).set_plan.some((s) => s.kind === 'drop')).toBe(false);
      expect(d({ drop: true, beginner: true }).rule_ids).toEqual(['R-04', 'R-07']);
    });
  });
});

describe('volume: pesos y cobertura', () => {
  type Ex = VolumeExercise & { id: string };
  const ex = (id: string, o: Partial<VolumeExercise> = {}): Ex => ({
    id,
    name: `Zeta ${id}`,
    category: 'strength',
    primary_muscles: [],
    secondary_muscles: [],
    ...o,
  });
  const by = (...e: Ex[]) => new Map(e.map((x) => [x.id, x]));

  it('setWeight: 1 principal, 0,5 secundario, 0 si no participa; basta un músculo de varios (some)', () => {
    expect(setWeight(ex('a', { primary_muscles: ['chest', 'triceps'] }), ['chest'])).toBe(1);
    expect(setWeight(ex('a', { secondary_muscles: ['chest', 'triceps'] }), ['chest'])).toBe(0.5);
    expect(setWeight(ex('a', { primary_muscles: ['biceps'], secondary_muscles: ['chest'] }), ['chest'])).toBe(0.5);
    expect(setWeight(ex('a', { primary_muscles: ['biceps'] }), ['chest'])).toBe(0);
  });
  it('setWeight: el cardio y los estiramientos no suman volumen aunque trabajen el músculo', () => {
    expect(setWeight(ex('a', { category: 'cardio', primary_muscles: ['chest'] }), ['chest'])).toBe(0);
    expect(setWeight(ex('a', { category: 'stretching', primary_muscles: ['chest'] }), ['chest'])).toBe(0);
    expect(setWeight(ex('a', { category: null, primary_muscles: ['chest'] }), ['chest'])).toBe(1);
  });
  it('fractionalSets suma, ignora ids desconocidos y no cuenta cardio', () => {
    const m = by(ex('a', { primary_muscles: ['chest'] }), ex('b', { secondary_muscles: ['chest'] }));
    expect(
      fractionalSets(
        [
          { exercise_id: 'a', sets: 3 },
          { exercise_id: 'b', sets: 4 },
          { exercise_id: 'zz', sets: 9 },
        ],
        m,
        ['chest'],
      ),
    ).toBe(5);
  });
  it('coverageSets: directo suma series, indirecto la mitad, resto 0; suma entre ejercicios', () => {
    const m = by(
      ex('d1', { primary_muscles: ['abdominals'] }),
      ex('d2', { primary_muscles: ['abdominals'] }),
      ex('i', { secondary_muscles: ['abdominals'] }),
      ex('n', { primary_muscles: ['biceps'] }),
      ex('s', { category: 'stretching', primary_muscles: ['abdominals'] }),
      ex('c', { category: 'cardio', primary_muscles: ['abdominals'] }),
    );
    const sets = (...x: [string, number][]) => x.map(([exercise_id, s]) => ({ exercise_id, sets: s }));
    expect(coverageSets(sets(['d1', 3]), m, 'abdominals')).toBe(3);
    expect(coverageSets(sets(['d1', 3], ['d2', 2]), m, 'abdominals')).toBe(5);
    expect(coverageSets(sets(['i', 4]), m, 'abdominals')).toBe(2);
    expect(coverageSets(sets(['d1', 3], ['i', 4]), m, 'abdominals')).toBe(5);
    expect(coverageSets(sets(['n', 5], ['zz', 5]), m, 'abdominals')).toBe(0);
    expect(coverageSets(sets(['s', 5], ['c', 5]), m, 'abdominals')).toBe(0);
    expect(coverageSets(sets(['i', 4]), m, 'hamstrings')).toBe(0);
  });
});
