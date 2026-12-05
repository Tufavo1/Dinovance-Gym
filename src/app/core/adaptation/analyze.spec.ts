import { ENGINE_VERSION } from '../prescription/set-plan';
import { DEFAULT_LOAD_SETTINGS } from '../progression/load-units';
import { recommendProgression, type ExerciseSession } from '../progression/progression';
import {
  adaptNextSession,
  adaptWithinSession,
  type AdaptCtx,
  type Decision,
  type DecisionKind,
  type ExerciseSessionLog,
  type SessionContext,
  type SetLog,
} from './analyze';

/**
 * Motor adaptativo (fase 6). Datos 100 % sintéticos.
 * Objetivo base: 3 series de 8-12 reps, RIR 2-3, descanso 90 s, carga 30 kg, salto 2,5.
 * Prioridad de reglas: seguridad > fatiga > progresión.
 */
const TARGET: ExerciseSessionLog['target'] = { reps: [8, 12], rir: [2, 3], sets: 3, rest_sec: 90 };
const CTX: AdaptCtx = { increment: 2.5, cautious: false, level: 1, exercise_areas: ['hombro'] };

let day = 0;
function log(
  reps: number[],
  rir: (number | null)[] | number | null = 2,
  o: Partial<ExerciseSessionLog> & { load?: number; target?: ExerciseSessionLog['target'] } = {},
): ExerciseSessionLog {
  day++;
  const { load = 30, ...rest } = o;
  return {
    session_id: `s${day}`,
    date: `2026-03-${String(day).padStart(2, '0')}`,
    exercise_id: 'press-banca',
    target: TARGET,
    sets: reps.map((r, i) => ({
      load,
      reps: r,
      rir: Array.isArray(rir) ? rir[i] : rir,
      kind: 'efectiva' as const,
    })),
    ...rest,
  };
}
const ctxOf = (o: SessionContext = {}): SessionContext => o;
const adapt = (h: ExerciseSessionLog[], s?: SessionContext[], c: Partial<AdaptCtx> = {}) =>
  adaptNextSession(h, s ?? h.map(() => ctxOf()), { ...CTX, ...c });
const find = (ds: Decision[], kind: DecisionKind) => ds.find((d) => d.kind === kind);
const kinds = (ds: Decision[]) => ds.map((d) => d.kind);

/** Evidencia (id R-xx) que data_used.evidence debe citar, por regla (ADR-003). */
const EVIDENCE: Record<string, string> = { A1: 'R-13', A2: 'R-06', A5: 'R-10', W1: 'R-06', W2: 'R-06' };

/** Comprueba la trazabilidad exigida a toda decisión. */
function expectTraceable(d: Decision | undefined | null, kind: DecisionKind, rule: string, scope: Decision['scope']) {
  expect(d, `decisión ${kind} ausente`).toBeTruthy();
  expect(d!.kind).toBe(kind);
  expect(d!.rule).toBe(rule);
  expect(d!.scope).toBe(scope);
  expect(d!.engine_version).toBe(ENGINE_VERSION);
  expect(Object.keys(d!.data_used).length).toBeGreaterThan(0);
  if (EVIDENCE[rule]) expect(JSON.stringify(d!.data_used['evidence'])).toContain(EVIDENCE[rule]);
  expect(Object.keys(d!.previous).length).toBeGreaterThan(0);
  expect(Object.keys(d!.change).length).toBeGreaterThan(0);
  expect(d!.justification.length).toBeGreaterThan(10);
}

describe('A1 (R-13) dolor en el área del ejercicio: prevalece sobre todo', () => {
  // Scenario: dolor intenso -> bloquear y cambiar ejercicio, con recomendación profesional.
  it('score > 5: bloquear_progresion + cambiar_ejercicio y evaluación profesional', () => {
    const h = [log([12, 12, 12]), log([12, 12, 12])];
    const ds = adapt(h, [ctxOf(), ctxOf({ pain: [{ area: 'hombro', score: 7 }] })]);
    expectTraceable(find(ds, 'bloquear_progresion'), 'bloquear_progresion', 'A1', 'proxima');
    expectTraceable(find(ds, 'cambiar_ejercicio'), 'cambiar_ejercicio', 'A1', 'proxima');
    expect(find(ds, 'cambiar_ejercicio')!.justification).toMatch(/profesional/i);
    expect(find(ds, 'bloquear_progresion')!.justification).toMatch(/hombro/);
    expect(find(ds, 'bloquear_progresion')!.justification).toMatch(/7/);
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });

  it('score 3-5: solo bloquear_progresion y mantener la carga', () => {
    const h = [log([12, 12, 12]), log([12, 12, 12])];
    const ds = adapt(h, [ctxOf(), ctxOf({ pain: [{ area: 'hombro', score: 4 }] })]);
    const b = find(ds, 'bloquear_progresion');
    expectTraceable(b, 'bloquear_progresion', 'A1', 'proxima');
    expect(b!.change['load']).toBe(30);
    expect(b!.justification).toMatch(/4/);
    expect(find(ds, 'cambiar_ejercicio')).toBeUndefined();
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });

  it('sin score = moderado: bloquear_progresion sin cambiar ejercicio', () => {
    const h = [log([12, 12, 12]), log([12, 12, 12])];
    const ds = adapt(h, [ctxOf(), ctxOf({ pain: [{ area: 'hombro' }] })]);
    expectTraceable(find(ds, 'bloquear_progresion'), 'bloquear_progresion', 'A1', 'proxima');
    expect(find(ds, 'cambiar_ejercicio')).toBeUndefined();
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });

  it('dolor en el mismo área 2 sesiones seguidas: además cambiar_ejercicio', () => {
    const h = [log([10, 10, 10]), log([10, 10, 10])];
    const p = { pain: [{ area: 'hombro', score: 3 }] };
    const ds = adapt(h, [ctxOf(p), ctxOf(p)]);
    expect(kinds(ds)).toEqual(expect.arrayContaining(['bloquear_progresion', 'cambiar_ejercicio']));
    expectTraceable(find(ds, 'cambiar_ejercicio'), 'cambiar_ejercicio', 'A1', 'proxima');
    expect(find(ds, 'cambiar_ejercicio')!.justification).toMatch(/2 sesiones|dos sesiones/i);
  });

  it('dolor en un área no relacionada no afecta: sigue la progresión', () => {
    const h = [log([12, 12, 12]), log([12, 12, 12])];
    const ds = adapt(h, [ctxOf(), ctxOf({ pain: [{ area: 'rodilla', score: 8 }] })]);
    expect(find(ds, 'bloquear_progresion')).toBeUndefined();
    expect(find(ds, 'cambiar_ejercicio')).toBeUndefined();
    expect(find(ds, 'subir_carga')).toBeTruthy();
  });

  it('el dolor prevalece aunque las reps y el RIR sean perfectos (nunca subir)', () => {
    const h = [log([12, 12, 12], 4), log([12, 12, 12], 5)];
    const ds = adapt(h, [ctxOf(), ctxOf({ pain: [{ area: 'hombro', score: 2 }] })]);
    expect(find(ds, 'subir_carga')).toBeUndefined();
    expect(find(ds, 'bloquear_progresion')).toBeTruthy();
  });
});

describe('orden de prioridad y exclusiones entre reglas', () => {
  it('A1 y A6 coinciden: la lista las trae con A1 (seguridad) antes que A6 (preferencia)', () => {
    const h = [log([10, 10, 10], 2, { rating: 3 }), log([10, 10, 10], 2, { rating: 4 })];
    const ds = adapt(h, [ctxOf(), ctxOf({ pain: [{ area: 'hombro', score: 7 }] })]);
    const i1 = ds.findIndex((d) => d.rule === 'A1');
    const i6 = ds.findIndex((d) => d.rule === 'A6');
    expect(i1).toBeGreaterThanOrEqual(0);
    expect(i6).toBeGreaterThanOrEqual(0);
    expect(i1).toBeLessThan(i6);
  });

  it('A5 coincide con tope de reps: nunca hay subir_carga (fatiga > progresión)', () => {
    // Tope de reps en las 2 sesiones, pero RIR medio 1 (= rir_min - 1) en otra serie y readiness/fatiga altas.
    const hard = () => log([12, 12, 12], [3, 0, 0]);
    const ds = adapt([hard(), hard()], [ctxOf({ readiness: 2 }), ctxOf({ fatigue: 4 })], { level: 0 });
    expect(find(ds, 'reducir_volumen')).toBeTruthy();
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });
});

describe('A2 (doble progresión + R-06) subir carga', () => {
  it('tope de reps con RIR >= mínimo en las 2 últimas sesiones: subir carga + incremento', () => {
    const ds = adapt([log([12, 12, 12], 2), log([12, 12, 12], 3)]);
    const d = find(ds, 'subir_carga');
    expectTraceable(d, 'subir_carga', 'A2', 'proxima');
    expect(d!.change['load']).toBe(32.5);
    expect(d!.previous['load']).toBe(30);
    expect(d!.justification).toMatch(/12/);
    expect(d!.justification).toMatch(/repeticiones en reserva/);
    expect(d!.justification).toMatch(/2 sesiones|dos sesiones/i);
  });

  it('en 1 sesión solo si el RIR >= rir_max + 2', () => {
    const d = find(adapt([log([12, 12, 12], 5)]), 'subir_carga');
    expectTraceable(d, 'subir_carga', 'A2', 'proxima');
    expect(d!.change['load']).toBe(32.5);
    expect(d!.justification).toMatch(/5/);
  });

  it('nivel 1 (intermedio), 1 sola sesión en el tope con RIR normal: no sube (ADR-003)', () => {
    expect(find(adapt([log([12, 12, 12], 2)]), 'subir_carga')).toBeUndefined();
  });

  it('nivel 2 (avanzado), 1 sola sesión con RIR normal: tampoco sube', () => {
    expect(find(adapt([log([12, 12, 12], 2)], undefined, { level: 2 }), 'subir_carga')).toBeUndefined();
  });

  it('nivel 0 (principiante): basta 1 sesión con todas las efectivas en el tope y RIR >= mínimo (ADR-003)', () => {
    const d = find(adapt([log([12, 12, 12], 2)], undefined, { level: 0 }), 'subir_carga');
    expectTraceable(d, 'subir_carga', 'A2', 'proxima');
    expect(d!.change['load']).toBe(32.5);
  });

  it('nivel 0 con RIR < mínimo en el tope no sube', () => {
    expect(find(adapt([log([12, 12, 12], [2, 1, 2])], undefined, { level: 0 }), 'subir_carga')).toBeUndefined();
  });

  it('nunca sube por solo haber completado la sesión (reps dentro del rango)', () => {
    const ds = adapt([log([10, 9, 8], 3), log([10, 9, 8], 3)]);
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });

  it('una serie fuera del tope en una de las 2 sesiones impide subir', () => {
    const ds = adapt([log([12, 12, 12], 2), log([12, 12, 11], 2)]);
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });

  it('las series de aproximación no cuentan como series efectivas', () => {
    const warm = (s: ExerciseSessionLog): ExerciseSessionLog => ({
      ...s,
      sets: [{ load: 15, reps: 8, rir: null, kind: 'aproximacion' }, ...s.sets],
    });
    const ds = adapt([warm(log([12, 12, 12], 2)), warm(log([12, 12, 12], 2))]);
    expect(find(ds, 'subir_carga')!.change['load']).toBe(32.5);
  });

  it('respeta el incremento del contexto (salto de 5)', () => {
    const d = find(adapt([log([12, 12, 12], 2), log([12, 12, 12], 2)], undefined, { increment: 5 }), 'subir_carga');
    expect(d!.change['load']).toBe(35);
  });
});

describe('A3 tope de reps con RIR < mínimo: mantener', () => {
  it('llegar al tope al límite (RIR 1) no sube', () => {
    const ds = adapt([log([12, 12, 12], [1, 1, 1]), log([12, 12, 12], [1, 0, 1])]);
    const d = find(ds, 'mantener');
    expectTraceable(d, 'mantener', 'A3', 'proxima');
    expect(d!.change['load']).toBe(30);
    expect(d!.justification).toMatch(/12/);
    expect(d!.justification).toMatch(/repeticiones en reserva/);
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });
});

describe('A4 bajo el mínimo de reps 2 sesiones seguidas', () => {
  const bad = (o: Partial<ExerciseSessionLog> = {}) => log([8, 7, 6], 1, o);

  it("motivo 'descanso': ajustar_descanso +30 s", () => {
    const d = find(adapt([bad(), bad({ incomplete_reason: 'descanso' })]), 'ajustar_descanso');
    expectTraceable(d, 'ajustar_descanso', 'A4', 'proxima');
    expect(d!.change['rest_sec']).toBe(120);
    expect(d!.previous['rest_sec']).toBe(90);
    expect(d!.justification).toMatch(/7|6/);
  });

  it("motivo 'fatiga': reducir_volumen -1 serie", () => {
    const d = find(adapt([bad(), bad({ incomplete_reason: 'fatiga' })]), 'reducir_volumen');
    expectTraceable(d, 'reducir_volumen', 'A4', 'proxima');
    expect(d!.change['sets']).toBe(2);
    expect(d!.previous['sets']).toBe(3);
  });

  it('readiness <= 2 (sin motivo declarado): reducir_volumen', () => {
    const ds = adapt([bad(), bad()], [ctxOf(), ctxOf({ readiness: 2 })]);
    expectTraceable(find(ds, 'reducir_volumen'), 'reducir_volumen', 'A4', 'proxima');
  });

  it('con sets ya en 2 no emite reducir_volumen sino recuperacion', () => {
    const t = { ...TARGET, sets: 2 };
    const h = [bad({ target: t }), bad({ target: t, incomplete_reason: 'fatiga' })];
    const ds = adapt(h);
    expect(find(ds, 'reducir_volumen')).toBeUndefined();
    expectTraceable(find(ds, 'recuperacion'), 'recuperacion', 'A4', 'proxima');
  });

  it("motivo 'tecnica': bajar_carga -5 a -10 % redondeado al incremento", () => {
    const d = find(adapt([bad(), bad({ incomplete_reason: 'tecnica' })]), 'bajar_carga');
    expectTraceable(d, 'bajar_carga', 'A4', 'proxima');
    const load = d!.change['load'] as number;
    expect(load).toBeGreaterThanOrEqual(27);
    expect(load).toBeLessThanOrEqual(28.5);
    expect(load % 2.5).toBe(0);
    expect(d!.justification).toMatch(/técnica|tecnica/i);
  });

  it('sin motivo: bajar_carga', () => {
    const d = find(adapt([bad(), bad()]), 'bajar_carga');
    expectTraceable(d, 'bajar_carga', 'A4', 'proxima');
    expect(d!.change['load'] as number).toBeLessThan(30);
    expect(d!.justification).toMatch(/8|7|6/);
  });

  it('una sola sesión mala aislada: mantener, sin sobrerreacción', () => {
    const ds = adapt([log([10, 10, 10], 2), bad()]);
    expect(kinds(ds)).not.toContain('bajar_carga');
    expect(kinds(ds)).not.toContain('reducir_volumen');
    expect(kinds(ds)).not.toContain('ajustar_descanso');
    expect(kinds(ds)).toContain('mantener');
  });
});

describe('A5 fatiga sostenida', () => {
  const hard = () => log([10, 9, 8], [1, 1, 0]); // RIR medio 0,67 <= rir_min - 1

  it('readiness <= 2 en 2 sesiones seguidas con RIR real bajo: reducir_volumen', () => {
    const ds = adapt([hard(), hard()], [ctxOf({ readiness: 2 }), ctxOf({ readiness: 1 })]);
    const d = find(ds, 'reducir_volumen');
    expectTraceable(d, 'reducir_volumen', 'A5', 'proxima');
    expect(d!.change['sets']).toBe(2);
    expect(d!.justification).toMatch(/repeticiones en reserva/);
    expect(d!.justification).toMatch(/readiness|disposición|preparación/i);
  });

  it('fatiga >= 4 en 2 sesiones seguidas con RIR real bajo: reducir_volumen', () => {
    const ds = adapt([hard(), hard()], [ctxOf({ fatigue: 4 }), ctxOf({ fatigue: 5 })]);
    expectTraceable(find(ds, 'reducir_volumen'), 'reducir_volumen', 'A5', 'proxima');
  });

  it('con sets ya en 2 no emite reducir_volumen sino recuperacion', () => {
    const t = { ...TARGET, sets: 2 };
    const h = [log([10, 9, 8], [1, 1, 0], { target: t }), log([10, 9, 8], [1, 1, 0], { target: t })];
    const ds = adapt(h, [ctxOf({ readiness: 2 }), ctxOf({ readiness: 2 })]);
    expect(find(ds, 'reducir_volumen')).toBeUndefined();
    expectTraceable(find(ds, 'recuperacion'), 'recuperacion', 'A5', 'proxima');
  });

  it('con cautela basta 1 sesión', () => {
    const ds = adapt([hard()], [ctxOf({ fatigue: 4 })], { cautious: true });
    expectTraceable(find(ds, 'reducir_volumen'), 'reducir_volumen', 'A5', 'proxima');
  });

  it('sin cautela, 1 sola sesión de fatiga no basta', () => {
    expect(find(adapt([hard()], [ctxOf({ fatigue: 5 })]), 'reducir_volumen')).toBeUndefined();
  });

  it('fatiga alta pero RIR real holgado: no reduce volumen', () => {
    const ds = adapt([log([10, 9, 8], 3), log([10, 9, 8], 3)], [ctxOf({ fatigue: 5 }), ctxOf({ fatigue: 5 })]);
    expect(find(ds, 'reducir_volumen')).toBeUndefined();
  });
});

describe('A6 calificación baja sostenida (preferencia, no seguridad)', () => {
  it('rating <= 4 en 2 sesiones seguidas: cambiar_ejercicio', () => {
    const h = [log([10, 10, 10], 2, { rating: 3 }), log([10, 10, 10], 2, { rating: 4 })];
    const d = find(adapt(h), 'cambiar_ejercicio');
    expectTraceable(d, 'cambiar_ejercicio', 'A6', 'proxima');
    expect(d!.justification).toMatch(/preferencia/i);
    expect(d!.justification).toMatch(/3/);
    expect(d!.justification).toMatch(/4/);
  });

  it('una sola calificación baja, o intercalada, no dispara', () => {
    expect(find(adapt([log([10, 10, 10], 2, { rating: 2 })]), 'cambiar_ejercicio')).toBeUndefined();
    const h = [log([10, 10, 10], 2, { rating: 2 }), log([10, 10, 10], 2, { rating: 8 })];
    expect(find(adapt(h), 'cambiar_ejercicio')).toBeUndefined();
  });
});

describe('A7 datos insuficientes', () => {
  it('RIR ausente en todas las series efectivas: pedir_info y ninguna subida', () => {
    const ds = adapt([log([12, 12, 12], null), log([12, 12, 12], null)]);
    const d = find(ds, 'pedir_info');
    expectTraceable(d, 'pedir_info', 'A7', 'proxima');
    expect(d!.justification).toMatch(/repeticiones en reserva/);
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });
});

describe('A8 cautela', () => {
  const tgt = { ...TARGET, rir: [1, 2] as [number, number] };
  const h = () => [log([12, 12, 12], [1, 2, 2], { target: tgt }), log([12, 12, 12], [2, 2, 2], { target: tgt })];

  it('con cautela nunca sube si el RIR real fue < 2 en alguna serie efectiva', () => {
    const ds = adapt(h(), undefined, { cautious: true });
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });

  it('sin cautela, el mismo historial sí cumple A2 (la restricción es propia de la cautela)', () => {
    expectTraceable(find(adapt(h()), 'subir_carga'), 'subir_carga', 'A2', 'proxima');
  });

  it('con cautela y RIR >= 2 en todas las series, sube con normalidad', () => {
    const ok = [log([12, 12, 12], 2), log([12, 12, 12], 2)];
    expect(find(adapt(ok, undefined, { cautious: true }), 'subir_carga')).toBeTruthy();
  });
});

describe('adaptWithinSession (scope sesión)', () => {
  const eff = (
    reps: number,
    rir: number | null,
    load: number | null = 30,
    kind: SetLog['kind'] = 'efectiva',
  ): SetLog => ({
    load,
    reps,
    rir,
    kind,
  });

  it('RIR real <= rir_min - 2 tras una serie efectiva: bajar_carga 5-10 % para las siguientes', () => {
    const d = adaptWithinSession([eff(8, 0)], TARGET, CTX);
    expectTraceable(d, 'bajar_carga', 'W1', 'sesion');
    const load = d!.change['load'] as number;
    expect(load).toBeGreaterThanOrEqual(27);
    expect(load).toBeLessThanOrEqual(28.5);
    expect(load % 2.5).toBe(0);
    expect(d!.previous['load']).toBe(30);
    expect(d!.justification).toMatch(/repeticiones en reserva/);
    expect(d!.justification).toMatch(/8/);
  });

  it('un RIR solo 1 por debajo del mínimo no reacciona (sin sobrerreacción)', () => {
    expect(adaptWithinSession([eff(10, 1)], TARGET, CTX)).toBeNull();
  });

  it('las series de aproximación no disparan ajustes', () => {
    expect(adaptWithinSession([eff(8, 0, 15, 'aproximacion')], TARGET, CTX)).toBeNull();
  });

  it('reps >= tope y RIR >= rir_max + 3: subir_carga de 1 incremento', () => {
    const d = adaptWithinSession([eff(12, 6)], TARGET, CTX);
    expectTraceable(d, 'subir_carga', 'W2', 'sesion');
    expect(d!.change['load']).toBe(32.5);
    expect(d!.justification).toMatch(/12/);
    expect(d!.justification).toMatch(/6/);
  });

  it('con cautela no sube dentro de la sesión', () => {
    expect(adaptWithinSession([eff(12, 6)], TARGET, { ...CTX, cautious: true })).toBeNull();
  });

  it('RIR a rir_max + 2 con tope de reps no basta para subir', () => {
    expect(adaptWithinSession([eff(12, 5)], TARGET, CTX)).toBeNull();
  });

  it('sin series o en el rango normal devuelve null', () => {
    expect(adaptWithinSession([], TARGET, CTX)).toBeNull();
    expect(adaptWithinSession([eff(10, 2)], TARGET, CTX)).toBeNull();
  });
});

describe('determinismo y no mutación', () => {
  const deepFreeze = <T>(o: T): T => {
    if (o && typeof o === 'object') {
      Object.values(o as object).forEach(deepFreeze);
      Object.freeze(o);
    }
    return o;
  };

  it('misma entrada, misma salida, sin modificar los argumentos', () => {
    const h = [log([12, 12, 12], 2, { rating: 3 }), log([12, 12, 12], 3, { rating: 4 })];
    const s = [ctxOf({ pain: [{ area: 'rodilla', score: 2 }] }), ctxOf({ fatigue: 2 })];
    const snapshot = JSON.stringify([h, s, CTX]);
    deepFreeze(h);
    deepFreeze(s);
    const ctx = deepFreeze({ ...CTX });
    const a = adaptNextSession(h, s, ctx);
    const b = adaptNextSession(h, s, ctx);
    expect(a).toEqual(b);
    expect(JSON.stringify([h, s, CTX])).toBe(snapshot);
  });

  it('adaptWithinSession es determinista y no muta', () => {
    const done = deepFreeze([{ load: 30, reps: 8, rir: 0, kind: 'efectiva' as const }]);
    const t = deepFreeze({ ...TARGET });
    expect(adaptWithinSession(done, t, CTX)).toEqual(adaptWithinSession(done, t, CTX));
  });
});

describe('coherencia con la doble progresión existente (progression.ts)', () => {
  const legacy = (reps: number[][], rir: number | number[], load = 30) => {
    const sessions: ExerciseSession[] = reps.map((r, i) => ({
      workoutId: `w${i}`,
      date: `2026-02-${10 + i}`,
      unit: 'kg',
      sets: r.map((x, j) => ({ reps: x, load, rir: Array.isArray(rir) ? rir[j] : rir })),
    }));
    return recommendProgression({
      target: { sets: 3, repsMin: 8, repsMax: 12, rirMin: 2, rirMax: 3 },
      settings: DEFAULT_LOAD_SETTINGS,
      isolation: false,
      sessions,
    });
  };

  // Diferencia intencional (ADR-003): progression.ts sube con 1 sesión en el tope y RIR >= mínimo
  // para cualquier nivel (salto <= 10 %); el motor adaptativo lo hace así solo en nivel 0. En nivel >= 1
  // exige 2 sesiones o RIR >= rir_max + 2. Por eso no se exige igualdad en el caso de 1 sesión.
  it('tope con margen en 2 sesiones: ambos suben a la misma carga', () => {
    const a = legacy(
      [
        [12, 12, 12],
        [12, 12, 12],
      ],
      2,
    );
    const d = find(adapt([log([12, 12, 12], 2), log([12, 12, 12], 2)]), 'subir_carga');
    expect(a.action).toBe('subir');
    expect(d).toBeTruthy();
    expect(d!.change['load']).toBe(a.suggestedLoad);
  });

  it('tope al límite (RIR 0): ambos mantienen', () => {
    const a = legacy([[12, 12, 12]], [1, 0, 0]);
    const ds = adapt([log([12, 12, 12], [1, 0, 0])]);
    expect(a.action).toBe('mantener');
    expect(find(ds, 'subir_carga')).toBeUndefined();
    expect(kinds(ds)).toContain('mantener');
  });

  it('bajo el mínimo 2 sesiones seguidas: ambos bajan, a la misma carga', () => {
    const a = legacy(
      [
        [8, 7, 6],
        [8, 6, 6],
      ],
      2,
      40,
    );
    const d = find(adapt([log([8, 7, 6], 2, { load: 40 }), log([8, 6, 6], 2, { load: 40 })]), 'bajar_carga');
    expect(a.action).toBe('bajar');
    expect(d).toBeTruthy();
    expect(d!.change['load']).toBe(a.suggestedLoad); // 37,5
  });

  it('dentro del rango sin llegar al tope: ninguno sube', () => {
    const a = legacy(
      [
        [10, 9, 8],
        [11, 10, 9],
      ],
      2,
    );
    const ds = adapt([log([10, 9, 8], 2), log([11, 10, 9], 2)]);
    expect(a.action).not.toBe('subir');
    expect(find(ds, 'subir_carga')).toBeUndefined();
  });
});
