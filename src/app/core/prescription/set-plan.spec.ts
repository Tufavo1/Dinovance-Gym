import {
  ENGINE_VERSION,
  MAX_DROPS_PER_SESSION,
  dropEligible,
  prescribeSets,
  repsRest,
  rirTarget,
  rpeOf,
  type PrescribeCtx,
} from './set-plan';

const base: PrescribeCtx = {
  role: 'aislamiento',
  goal: 'hipertrofia',
  rank: 1,
  beginner: false,
  cautious: false,
  calibrating: false,
  highIntensity: false,
  sessionMinutes: 60,
  equipment: 'machine',
  sets: 3,
};
const ctx = (over: Partial<PrescribeCtx>): PrescribeCtx => ({ ...base, ...over });

describe('prescription/set-plan', () => {
  it('expone la versión del motor y deriva el RPE del RIR', () => {
    expect(ENGINE_VERSION).toBe('2.0.0');
    expect(rpeOf(2)).toBe(8);
    expect(MAX_DROPS_PER_SESSION).toBe(2);
  });

  describe('RIR objetivo por rol (R-04)', () => {
    it('hipertrofia intermedia: principal [2,3], secundario [1,2], aislamiento libre [1,2], máquina [0,1]', () => {
      expect(rirTarget(ctx({ role: 'compuesto_principal' }))).toEqual([2, 3]);
      expect(rirTarget(ctx({ role: 'compuesto_secundario' }))).toEqual([1, 2]);
      expect(rirTarget(ctx({ role: 'aislamiento', equipment: 'dumbbell' }))).toEqual([1, 2]);
      expect(rirTarget(ctx({ role: 'aislamiento', equipment: 'machine' }))).toEqual([0, 1]);
      expect(rirTarget(ctx({ role: 'aislamiento', equipment: 'cable' }))).toEqual([0, 1]);
    });
    it('principiante: principal [3,4], resto [2,3], sin [0,1] en máquina', () => {
      const b = { rank: 0, beginner: true };
      expect(rirTarget(ctx({ ...b, role: 'compuesto_principal' }))).toEqual([3, 4]);
      expect(rirTarget(ctx({ ...b, role: 'aislamiento', equipment: 'machine' }))).toEqual([2, 3]);
    });
    it('fuerza: básicos [2,3], accesorios [1,2]; resistencia [1,3]', () => {
      expect(rirTarget(ctx({ goal: 'fuerza', role: 'compuesto_principal' }))).toEqual([2, 3]);
      expect(rirTarget(ctx({ goal: 'fuerza', role: 'aislamiento' }))).toEqual([1, 2]);
      expect(rirTarget(ctx({ goal: 'resistencia', role: 'aislamiento' }))).toEqual([1, 3]);
    });
    it('cautela o calibración suman un único +1 (no 2); con cautela el RIR mínimo es 2; máximo 4', () => {
      expect(rirTarget(ctx({ cautious: true, role: 'aislamiento', equipment: 'machine' }))).toEqual([2, 3]);
      expect(rirTarget(ctx({ calibrating: true, role: 'compuesto_principal' }))).toEqual([3, 4]);
      expect(rirTarget(ctx({ calibrating: true, cautious: true, role: 'compuesto_principal' }))).toEqual([3, 4]);
      for (const role of ['compuesto_principal', 'aislamiento', 'core'] as const) {
        const [lo, hi] = rirTarget(ctx({ role, cautious: true, calibrating: true, beginner: true, rank: 0 }));
        expect(lo).toBeGreaterThanOrEqual(2);
        expect(hi).toBeLessThanOrEqual(4);
      }
    });
    it('alta intensidad baja 1 solo en aislamientos de nivel >= intermedio sin cautela', () => {
      expect(rirTarget(ctx({ highIntensity: true, role: 'aislamiento', equipment: 'dumbbell' }))).toEqual([0, 1]);
      expect(rirTarget(ctx({ highIntensity: true, role: 'compuesto_principal' }))).toEqual([2, 3]);
      expect(
        rirTarget(ctx({ highIntensity: true, cautious: true, role: 'aislamiento', equipment: 'dumbbell' })),
      ).toEqual([2, 3]);
      expect(rirTarget(ctx({ highIntensity: true, rank: 0, beginner: true, role: 'aislamiento' }))).toEqual([2, 3]);
    });
  });

  describe('repeticiones y descanso (R-07)', () => {
    it('hipertrofia', () => {
      expect(repsRest('compuesto_principal', 'hipertrofia', false)).toEqual({ reps: [6, 10], rest: 150 });
      expect(repsRest('compuesto_secundario', 'hipertrofia', false)).toEqual({ reps: [8, 12], rest: 120 });
      expect(repsRest('aislamiento', 'hipertrofia', false)).toEqual({ reps: [10, 15], rest: 75 });
      expect(repsRest('aislamiento', 'hipertrofia', false, true).reps).toEqual([12, 20]);
      expect(repsRest('core', 'hipertrofia', false)).toEqual({ reps: [12, 20], rest: 60 });
    });
    it('fuerza y resistencia', () => {
      expect(repsRest('compuesto_principal', 'fuerza', false)).toEqual({ reps: [3, 6], rest: 180 });
      expect(repsRest('compuesto_secundario', 'fuerza', false).reps).toEqual([6, 10]);
      expect(repsRest('aislamiento', 'fuerza', false).reps).toEqual([8, 12]);
      expect(repsRest('compuesto_principal', 'resistencia', false)).toEqual({ reps: [12, 15], rest: 90 });
      expect(repsRest('aislamiento', 'resistencia', false)).toEqual({ reps: [15, 20], rest: 60 });
    });
    it('principiante: al menos 90 s y 8 a 12 repeticiones', () => {
      const r = repsRest('compuesto_secundario', 'hipertrofia', true);
      expect(r.rest).toBeGreaterThanOrEqual(90);
      expect(r.reps).toEqual([8, 12]);
    });
  });

  describe('series de aproximación', () => {
    it('el primer principal con carga externa lleva 2 aproximaciones (1 si es principiante)', () => {
      const p = prescribeSets(ctx({ role: 'compuesto_principal', equipment: 'barbell', warmup: true }));
      const w = p.set_plan.filter((s) => s.kind === 'aproximacion');
      expect(w.map((s) => [s.load_pct, s.reps])).toEqual([
        [0.5, [8, 8]],
        [0.75, [3, 3]],
      ]);
      expect(w.every((s) => s.rir === null && !s.counts_as_volume)).toBe(true);
      expect(p.set_plan.slice(0, 2)).toEqual(w);
      const b = prescribeSets(
        ctx({ role: 'compuesto_principal', equipment: 'barbell', warmup: true, rank: 0, beginner: true }),
      );
      expect(b.set_plan.filter((s) => s.kind === 'aproximacion').map((s) => s.load_pct)).toEqual([0.5]);
    });
    it('no se añaden a peso corporal ni a aislamientos', () => {
      expect(
        prescribeSets(ctx({ role: 'compuesto_principal', equipment: 'body only', warmup: true })).set_plan.some(
          (s) => s.kind === 'aproximacion',
        ),
      ).toBe(false);
      expect(
        prescribeSets(ctx({ role: 'aislamiento', equipment: 'dumbbell', warmup: true })).set_plan.some(
          (s) => s.kind === 'aproximacion',
        ),
      ).toBe(false);
    });
    it('las series de volumen siguen siendo `sets`', () => {
      const p = prescribeSets(ctx({ role: 'compuesto_principal', equipment: 'barbell', warmup: true, sets: 4 }));
      expect(p.set_plan.filter((s) => s.counts_as_volume).length).toBe(4);
    });
  });

  describe('top set y back-off', () => {
    const strong = ctx({ role: 'compuesto_principal', goal: 'fuerza', equipment: 'barbell', sets: 4 });
    it('fuerza intermedia: 1 top + (sets-1) back-off al 90 %', () => {
      const p = prescribeSets(strong);
      expect(p.set_plan.map((s) => s.kind)).toEqual(['top', 'backoff', 'backoff', 'backoff']);
      expect(p.set_plan[0]).toMatchObject({ reps: [3, 5], rir: 2 });
      expect(p.set_plan[1]).toMatchObject({ reps: [4, 6], rir: 3, load_pct: 0.9 });
      expect([p.reps_min, p.reps_max]).toEqual([3, 6]);
    });
    it('no en principiantes, cautela, hipertrofia, accesorios ni especiales', () => {
      for (const over of [
        { beginner: true, rank: 0 },
        { cautious: true },
        { goal: 'hipertrofia' as const },
        { role: 'compuesto_secundario' as const },
        { special: true },
      ]) {
        expect(prescribeSets({ ...strong, ...over }).set_plan.some((s) => s.kind === 'top')).toBe(false);
      }
    });
  });

  describe('drop set (R-08)', () => {
    const ok = ctx({ sessionMinutes: 45, equipment: 'cable', drop: true });
    it('se añade tras la última efectiva sin contar como volumen', () => {
      const p = prescribeSets(ok);
      const last = p.set_plan[p.set_plan.length - 1];
      expect(last).toEqual({
        kind: 'drop',
        reps: [6, 12],
        rir: 1,
        load_pct: 0.75,
        rest_sec: 0,
        counts_as_volume: false,
      });
      expect(p.set_plan[p.set_plan.length - 2].kind).toBe('efectiva');
      expect(p.rule_ids).toContain('R-08');
    });
    it('también con sesión larga si el enfoque es de alta intensidad', () => {
      expect(dropEligible({ ...ok, sessionMinutes: 90, highIntensity: true })).toBe(true);
      expect(dropEligible({ ...ok, sessionMinutes: 90 })).toBe(false);
    });
    it('nunca en principiantes, cautela, fuerza, compuestos ni peso corporal', () => {
      expect(dropEligible({ ...ok, beginner: true, rank: 0 })).toBe(false);
      expect(dropEligible({ ...ok, cautious: true })).toBe(false);
      expect(dropEligible({ ...ok, goal: 'fuerza' })).toBe(false);
      expect(dropEligible({ ...ok, role: 'compuesto_secundario' })).toBe(false);
      expect(dropEligible({ ...ok, equipment: 'body only' })).toBe(false);
      expect(dropEligible({ ...ok, equipment: 'barbell' })).toBe(false);
    });
  });

  it('es determinista y respeta las excepciones de repeticiones (segundos)', () => {
    const c = ctx({ role: 'core', equipment: 'body only', reps: [1, 1], rest: 60 });
    expect(prescribeSets(c)).toEqual(prescribeSets(c));
    expect(prescribeSets(c).set_plan.every((s) => s.rir === null)).toBe(true);
  });
});
