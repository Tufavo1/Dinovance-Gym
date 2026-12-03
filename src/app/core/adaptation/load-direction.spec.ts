import type { AdaptCtx, Decision, ExerciseSessionLog, SessionContext } from './analyze';
import { adaptNextSession, adaptWithinSession } from './analyze';

/**
 * Carga asistida (más carga = más fácil) y peso corporal (load null). Datos sintéticos.
 * Contrato: AdaptCtx.load_direction?: 'normal' | 'asistido' (por defecto 'normal').
 * Interpretación a confirmar: el tope de 10 % por paso se mide sobre la asistencia actual.
 */
type Dir = 'normal' | 'asistido';
type Ctx = AdaptCtx & { load_direction?: Dir };
const TARGET: ExerciseSessionLog['target'] = { reps: [8, 12], rir: [2, 3], sets: 3, rest_sec: 90 };
const CTX: Ctx = { increment: 2.5, cautious: false, level: 0, exercise_areas: ['hombro'] };

let day = 0;
function log(
  reps: number[],
  rir: number | null = 2,
  o: { load?: number | null; target?: ExerciseSessionLog['target'] } & Partial<ExerciseSessionLog> = {},
): ExerciseSessionLog {
  day++;
  const { load = 40, target = TARGET, ...rest } = o;
  return {
    session_id: `s${day}`,
    date: `2026-04-${String(day).padStart(2, '0')}`,
    exercise_id: 'dominadas',
    target,
    sets: reps.map((r) => ({ load, reps: r, rir, kind: 'efectiva' as const })),
    ...rest,
  };
}
const adapt = (h: ExerciseSessionLog[], c: Partial<Ctx> = {}, s?: SessionContext[]) =>
  adaptNextSession(h, s ?? h.map(() => ({})), { ...CTX, ...c });
const find = (ds: Decision[], kind: string) => ds.find((d) => (d.kind as string) === kind);
const kinds = (ds: Decision[]) => ds.map((d) => d.kind as string);
const top = (o: Parameters<typeof log>[2] = {}) => log([12, 12, 12], 2, o);
const bad = (o: Parameters<typeof log>[2] = {}) => log([6, 6, 6], 2, o);

describe('no regresión: load_direction ausente o normal', () => {
  it('ausente y "normal" producen decisiones idénticas (sube carga +2,5)', () => {
    const a = adapt([top()]);
    day = 0;
    const b = adapt([top()], { load_direction: 'normal' });
    expect(find(a, 'subir_carga')!.change['load']).toBe(42.5);
    expect(b.map((d) => d.change)).toEqual(a.map((d) => d.change));
    expect(kinds(b)).toEqual(kinds(a));
  });
  it('A4 en normal baja la carga', () => {
    const d = find(adapt([bad({ incomplete_reason: 'fuerza' }), bad({ incomplete_reason: 'fuerza' })]), 'bajar_carga');
    expect(d!.change['load'] as number).toBeLessThan(40);
  });
  it('W1 en normal baja la carga', () => {
    const d = adaptWithinSession([{ load: 40, reps: 8, rir: 0, kind: 'efectiva' }], TARGET, CTX);
    expect(d!.kind).toBe('bajar_carga');
    expect(d!.change['load'] as number).toBeLessThan(40);
  });
});

describe("load_direction 'asistido'", () => {
  const A: Partial<Ctx> = { load_direction: 'asistido' };

  it('A2: progresar REDUCE la asistencia en un incremento y lo explica', () => {
    const d = find(adapt([top()], A), 'subir_carga');
    expect(d, 'A2 debe seguir como subir_carga').toBeTruthy();
    expect(d!.rule).toBe('A2');
    expect(d!.change['load']).toBe(37.5);
    expect(d!.previous['load']).toBe(40);
    expect(d!.justification.toLowerCase()).toContain('menos asistencia');
  });
  it('A2: la asistencia nunca baja de 0', () => {
    const d = find(adapt([top({ load: 2.5 })], { ...A, increment: 5 }), 'subir_carga');
    expect(d!.change['load']).toBe(0);
  });
  it('A2: el paso se limita al 10 % de la asistencia (40 con salto 10 -> 36)', () => {
    const d = find(adapt([top()], { ...A, increment: 10 }), 'subir_carga');
    expect(d!.change['load'] as number).toBeGreaterThanOrEqual(36);
    expect(d!.change['load'] as number).toBeLessThan(40);
  });
  it('A4: bajar dificultad AUMENTA la asistencia', () => {
    const h = [bad({ incomplete_reason: 'fuerza' }), bad({ incomplete_reason: 'fuerza' })];
    const d = find(adapt(h, A), 'bajar_carga');
    expect(d!.rule).toBe('A4');
    expect(d!.change['load'] as number).toBeGreaterThan(40);
    expect(d!.change['load'] as number).toBeLessThanOrEqual(44);
  });
  it('W1: RIR muy bajo AUMENTA la asistencia', () => {
    const d = adaptWithinSession([{ load: 40, reps: 8, rir: 0, kind: 'efectiva' }], TARGET, {
      ...CTX,
      ...A,
    });
    expect(d!.kind).toBe('bajar_carga');
    expect(d!.rule).toBe('W1');
    expect(d!.change['load'] as number).toBeGreaterThan(40);
  });
  it('W2: tope con RIR holgado REDUCE la asistencia', () => {
    const d = adaptWithinSession([{ load: 40, reps: 12, rir: 6, kind: 'efectiva' }], TARGET, {
      ...CTX,
      ...A,
    });
    expect(d!.rule).toBe('W2');
    expect(d!.change['load'] as number).toBeLessThan(40);
  });
  it('A1 (dolor) bloquea la progresión también en asistido', () => {
    const ds = adapt([top()], A, [{ pain: [{ area: 'hombro', score: 3 }] }]);
    expect(kinds(ds)).toContain('bloquear_progresion');
    expect(kinds(ds)).not.toContain('subir_carga');
  });
  it('A5 (fatiga) bloquea la progresión también en asistido', () => {
    const h = [log([12, 12, 12], 0), log([12, 12, 12], 0)];
    const ds = adapt(h, { ...A, level: 1 }, [{ fatigue: 5 }, { fatigue: 5 }]);
    expect(kinds(ds)).not.toContain('subir_carga');
  });
  it('cautela (A8) con RIR < 2 mantiene la asistencia', () => {
    const ds = adapt([log([12, 12, 12], 1)], { ...A, cautious: true });
    expect(kinds(ds)).not.toContain('subir_carga');
  });
});

describe('peso corporal (load null)', () => {
  const BW = (reps: [number, number], rir = 2) =>
    log([reps[1], reps[1], reps[1]], rir, { load: null, target: { ...TARGET, reps } });

  it('al cumplir A2 emite ajustar_reps [min+2, max+2], no subir_carga', () => {
    const ds = adapt([BW([8, 12])]);
    const d = find(ds, 'ajustar_reps');
    expect(d, 'ajustar_reps ausente').toBeTruthy();
    expect(d!.rule).toBe('A2');
    expect(d!.scope).toBe('proxima');
    expect(d!.change['reps']).toEqual([10, 14]);
    expect((d!.data_used['evidence'] as string[]) ?? []).toContain('R-06');
    expect(d!.justification).toContain('12');
    expect(kinds(ds)).not.toContain('subir_carga');
  });
  it('el máximo se limita a 20 reps', () => {
    const d = find(adapt([BW([10, 18])]), 'ajustar_reps');
    expect(d!.change['reps']).toEqual([12, 20]);
  });
  it('con el tope ya en 20 sugiere cambiar_ejercicio (variante más difícil)', () => {
    const ds = adapt([BW([15, 20])]);
    const d = find(ds, 'cambiar_ejercicio');
    expect(d, 'cambiar_ejercicio ausente').toBeTruthy();
    expect(d!.rule).toBe('A2');
    expect(d!.justification.length).toBeGreaterThan(0);
    expect(kinds(ds)).not.toContain('ajustar_reps');
    expect(kinds(ds)).not.toContain('subir_carga');
  });
  it('nivel intermedio exige 2 sesiones (o RIR alto): una sola no progresa', () => {
    expect(kinds(adapt([BW([8, 12])], { level: 1 }))).not.toContain('ajustar_reps');
    day = 0;
    const two = adapt([BW([8, 12]), BW([8, 12])], { level: 1 });
    expect(kinds(two)).toContain('ajustar_reps');
  });
  it('con RIR insuficiente no progresa', () => {
    expect(kinds(adapt([BW([8, 12], 0)]))).not.toContain('ajustar_reps');
  });
  it('dolor (A1) bloquea ajustar_reps y cambiar_ejercicio de A2', () => {
    const ds = adapt([BW([8, 12])], {}, [{ pain: [{ area: 'hombro', score: 3 }] }]);
    expect(kinds(ds)).toContain('bloquear_progresion');
    expect(kinds(ds)).not.toContain('ajustar_reps');
  });
  it('fatiga (A5) bloquea ajustar_reps', () => {
    const h = [BW([8, 12], 0), BW([8, 12], 0)];
    const ds = adapt(h, { level: 1 }, [{ fatigue: 5 }, { fatigue: 5 }]);
    expect(kinds(ds)).not.toContain('ajustar_reps');
  });
  it('cautela con RIR < 2 no progresa', () => {
    expect(kinds(adapt([BW([8, 12], 1)], { cautious: true }))).not.toContain('ajustar_reps');
  });
});
