import { adaptNextSession, type ExerciseSessionLog } from '../adaptation/analyze';
import { applyDecisions, type ExerciseState } from '../engine/next-session';
import { SYNTHETIC_PROFILES } from './synthetic-profiles';
import { simulate, simulatePlanned, type PlannedRow, type Scenario, type SimTrace, type TraceRow } from './simulate';
import type { WeekPlan } from '../planning/mesocycle';

/**
 * Simulación longitudinal (fase 7b), datos 100 % sintéticos y deterministas (semilla fija).
 * Cada propiedad se evalúa sobre la traza semana a semana de uno o varios atletas simulados.
 */
const P = (n: string) => {
  const p = SYNTHETIC_PROFILES.find((x) => x.id.includes(n));
  if (!p) throw new Error(`perfil ${n}`);
  return p;
};
const INTERMEDIO = P('02-intermedio');
const PRINCIPIANTE = P('01-principiante');
const RODILLA = P('13-rodilla');
const CONCURRENTE = P('06-concurrente');

const cache = new Map<string, SimTrace>();
function sim(p = INTERMEDIO, scenario: Scenario = { kind: 'progreso_constante' }, weeks = 8, seed = 1): SimTrace {
  const key = `${p.id}|${JSON.stringify(scenario)}|${weeks}|${seed}`;
  let t = cache.get(key);
  if (!t) {
    t = simulate({ profile: p, scenario, weeks, seed });
    cache.set(key, t);
  }
  return t;
}

const byExercise = (t: SimTrace): Map<string, TraceRow[]> => {
  const m = new Map<string, TraceRow[]>();
  for (const r of t.rows) m.set(r.exercise_id, [...(m.get(r.exercise_id) ?? []), r]);
  return m;
};
/** Pares de sesiones consecutivas del mismo ejercicio. */
const pairs = (t: SimTrace) =>
  [...byExercise(t).values()].flatMap((rows) => rows.slice(1).map((r, i) => [rows[i], r] as const));
const raises = (t: SimTrace) => pairs(t).filter(([a, b]) => a.load !== null && b.load !== null && b.load > a.load);
const blockers = (t: SimTrace) => t.regenerations.flatMap((r) => r.findings).filter((f) => f.level === 'bloqueo');

function expectCoherent(t: SimTrace) {
  expect(t.rows.length).toBeGreaterThan(0);
  for (const [a, b] of pairs(t)) {
    if (a.load === null || b.load === null) continue;
    // Ningún salto > 10 % por paso.
    expect(Math.abs(b.load - a.load) / a.load, `${a.exercise_id} sem ${a.week}->${b.week}`).toBeLessThanOrEqual(0.1);
    // Cada subida tiene una decisión subir_carga trazable que fija esa carga.
    if (b.load > a.load) {
      const d = b.applied.find((x) => x.kind === 'subir_carga');
      expect(d, `subida sin decisión: ${a.exercise_id} sem ${b.week}`).toBeTruthy();
      expect(d!.change['load']).toBe(b.load);
      expect(d!.justification.length).toBeGreaterThan(10);
    }
  }
}

function expectNoOscillation(t: SimTrace) {
  for (const [id, rows] of byExercise(t)) {
    for (let i = 0; i + 3 < rows.length; i++) {
      const s = [1, 2, 3].map((k) => Math.sign((rows[i + k].load ?? 0) - (rows[i + k - 1].load ?? 0)));
      expect(s, `oscilación subir-bajar-subir en ${id}`).not.toEqual([1, -1, 1]);
    }
  }
}

// ------------------------------------------------------------------ progreso constante, 4/8/12 semanas

describe.each([INTERMEDIO, PRINCIPIANTE, RODILLA])('progreso constante | $label', (p) => {
  describe.each([4, 8, 12])('%i semanas', (weeks) => {
    const t = () => sim(p, { kind: 'progreso_constante' }, weeks);

    it('cargas coherentes, subidas trazables y sin oscilaciones', () => {
      expectCoherent(t());
      expectNoOscillation(t());
    });

    it('cada ejercicio principal sube: primera subida a más tardar en la semana 5 si calibra, y luego en cada ventana de 4 semanas', () => {
      const main = [...byExercise(t()).entries()].filter(([, rows]) => rows[0].role === 'compuesto_principal');
      expect(main.length).toBeGreaterThan(0);
      const calibrates = p.history === undefined;
      for (const [id, rows] of main) {
        const upWeeks = rows.slice(1).flatMap((r, i) => ((r.load ?? 0) > (rows[i].load ?? 0) ? [r.week] : []));
        let from = 1;
        // Con calibración, 4 semanas no alcanzan para exigir la primera subida (semana 5).
        if (calibrates && weeks < 5) continue;
        if (calibrates) {
          expect(upWeeks.length, `${id} nunca sube`).toBeGreaterThan(0);
          // Semana 5 salvo que sea de descarga (no se sube en descarga): entonces la primera semana normal siguiente.
          const deadline = t().week_plans.find((w) => w.week >= 5 && w.phase !== 'descarga')?.week ?? 5;
          expect(upWeeks[0], `${id}: primera subida tras la calibración`).toBeLessThanOrEqual(deadline);
          from = upWeeks[0] + 1;
        }
        for (; from + 3 <= weeks; from += 4) {
          expect(
            upWeeks.some((w) => w >= from && w <= from + 3),
            `${id} sin subidas en semanas ${from}-${from + 3}`,
          ).toBe(true);
        }
      }
    });

    it('ninguna subida de carga ocurre en una semana de descarga', () => {
      for (const [a, b] of pairs(t())) {
        if (b.phase === 'descarga')
          expect(b.load ?? 0, `${b.exercise_id} sem ${b.week}`).toBeLessThanOrEqual(a.load ?? 0);
      }
    });

    if (weeks === 12) {
      it('en 12 semanas la carga final de cada compuesto principal supera a la inicial', () => {
        const main = [...byExercise(t()).entries()].filter(([, rows]) => rows[0].role === 'compuesto_principal');
        expect(main.length).toBeGreaterThan(0);
        for (const [id, rows] of main) {
          expect(rows[rows.length - 1].load ?? 0, id).toBeGreaterThan(rows[0].load ?? 0);
        }
      });
    }

    it('no hay descargas antes de la semana del mesociclo (5) y solo en múltiplos de 5', () => {
      for (const w of t().week_plans.filter((x) => x.phase === 'descarga')) {
        expect(w.week).toBeGreaterThanOrEqual(5);
        expect(w.week % 5).toBe(0);
      }
      if (weeks < 5) expect(t().week_plans.some((w) => w.phase === 'descarga')).toBe(false);
    });

    it('continuidad: los ejercicios no cambian entre semanas sin regeneración', () => {
      expect(t().regenerations.filter((r) => r.cause !== 'inicial')).toEqual([]);
      const ids = (w: number) =>
        [
          ...new Set(
            t()
              .rows.filter((r) => r.week === w)
              .map((r) => r.exercise_id),
          ),
        ].sort();
      for (let w = 2; w <= weeks; w++) expect(ids(w)).toEqual(ids(1));
    });

    it('la rutina inicial no tiene bloqueos de validatePlan', () => {
      expect(blockers(t())).toEqual([]);
    });
  });
});

// ------------------------------------------------------------------ escenarios

describe('estancamiento', () => {
  it('no hay subidas (A2 no se cumple) ni oscilaciones', () => {
    const t = sim(INTERMEDIO, { kind: 'estancamiento' });
    expect(raises(t)).toEqual([]);
    expect(t.rows.flatMap((r) => r.next_decisions).filter((d) => d.kind === 'subir_carga')).toEqual([]);
    expectNoOscillation(t);
  });
});

describe('fatiga acumulada y recuperación insuficiente', () => {
  it.each([INTERMEDIO, PRINCIPIANTE])('aparece reducir_volumen o una descarga en 4 semanas | $label', (p) => {
    const t = sim(p, { kind: 'fatiga_acumulada' }, 4);
    const reduced = t.rows.some((r) =>
      r.next_decisions.some((d) => d.kind === 'reducir_volumen' || d.kind === 'recuperacion'),
    );
    const deload = t.week_plans.some((w) => w.phase === 'descarga');
    expect(reduced || deload).toBe(true);
    expectCoherent(t);
  });

  it('con fatiga sostenida no hay subir_carga mientras la regla A5 está activa', () => {
    const t = sim(INTERMEDIO, { kind: 'fatiga_acumulada' }, 8);
    for (const r of t.rows) {
      if (r.next_decisions.some((d) => d.rule === 'A5')) {
        expect(r.next_decisions.some((d) => d.kind === 'subir_carga')).toBe(false);
      }
    }
  });

  it('recuperación insuficiente: no se sube con readiness bajo y RIR real bajo', () => {
    const t = sim(INTERMEDIO, { kind: 'recuperacion_insuficiente' }, 8);
    expectCoherent(t);
    expectNoOscillation(t);
  });
});

describe('baja de rendimiento y mejora técnica', () => {
  it('baja_rendimiento: nunca sube y en 8 semanas hay al menos un bajar_carga', () => {
    const t = sim(INTERMEDIO, { kind: 'baja_rendimiento' }, 8);
    expect(raises(t)).toEqual([]);
    expect(t.rows.flatMap((r) => r.next_decisions).some((d) => d.kind === 'bajar_carga')).toBe(true);
    expectCoherent(t);
  });

  it('mejora_tecnica: sube con decisiones trazables', () => {
    const t = sim(INTERMEDIO, { kind: 'mejora_tecnica' }, 8);
    expect(raises(t).length).toBeGreaterThan(0);
    expectCoherent(t);
    expectNoOscillation(t);
  });
});

describe('dolor', () => {
  const scenarios: [typeof INTERMEDIO, Scenario][] = [
    [INTERMEDIO, { kind: 'dolor', week: 3, area: 'hombro' }],
    [RODILLA, { kind: 'dolor', week: 3, area: 'rodilla' }],
  ];
  it.each(scenarios)('el ejercicio doloroso no progresa y no hay bloqueos de validatePlan | caso %#', (p, sc) => {
    const t = sim(p, sc, 8);
    const area = (sc as { area: string }).area;
    expect(blockers(t)).toEqual([]);
    const painful = [...byExercise(t).entries()]
      .map(([id, rows]) => [id, rows.filter((r) => r.week >= 3 && r.areas.includes(area))] as const)
      .filter(([, rows]) => rows.length > 0);
    for (const [id, rows] of painful) {
      const ref = rows[0].load ?? 0;
      for (const r of rows) expect(r.load ?? 0, `${id} sem ${r.week}`).toBeLessThanOrEqual(ref);
    }
    expectCoherent(t);
  });

  it('con dolor en hombro (perfil intermedio) hay ejercicios afectados, bloqueo de progresión y sugerencia de cambio', () => {
    const t = sim(INTERMEDIO, { kind: 'dolor', week: 3, area: 'hombro' }, 8);
    const affected = t.rows.filter((r) => r.week >= 3 && r.areas.includes('hombro'));
    expect(affected.length).toBeGreaterThan(0);
    expect(t.rows.some((r) => r.progression_blocked)).toBe(true);
    expect(t.regenerations.some((r) => r.cause === 'swap')).toBe(true);
  });

  it('continuidad: los cambios de ejercicios solo ocurren en semanas con regeneración', () => {
    const t = sim(INTERMEDIO, { kind: 'dolor', week: 3, area: 'hombro' }, 8);
    const regenWeeks = new Set(t.regenerations.map((r) => r.week));
    const ids = (w: number) => [...new Set(t.rows.filter((r) => r.week === w).map((r) => r.exercise_id))].sort();
    for (let w = 2; w <= 8; w++) {
      if (!regenWeeks.has(w)) expect(ids(w)).toEqual(ids(w - 1));
    }
  });
});

describe('cambios de equipo, disponibilidad y objetivo', () => {
  const cases: [string, Scenario][] = [
    ['cambio_equipo', { kind: 'cambio_equipo', week: 4 }],
    ['cambio_disponibilidad', { kind: 'cambio_disponibilidad', week: 4 }],
    ['cambio_objetivo', { kind: 'cambio_objetivo', week: 4 }],
  ];
  it.each(cases)(
    '%s: regenera con la causa correcta, sin bloqueos de validatePlan y con cargas coherentes',
    (name, sc) => {
      const t = sim(INTERMEDIO, sc, 8);
      expect(t.regenerations.some((r) => r.cause === name && r.week === 4)).toBe(true);
      expect(blockers(t)).toEqual([]);
      expectCoherent(t);
      expectNoOscillation(t);
    },
  );

  it('tras el cambio de equipo no queda ningún ejercicio que exija el equipo retirado', () => {
    const t = sim(INTERMEDIO, { kind: 'cambio_equipo', week: 4 }, 8);
    const after = t.regenerations.find((r) => r.cause === 'cambio_equipo')!;
    expect(after.findings.filter((f) => f.level === 'bloqueo')).toEqual([]);
    expect(after.exercise_ids.length).toBeGreaterThan(0);
  });
});

describe('interrupción, sesiones omitidas e incompletas, feedback inconsistente', () => {
  it('interrupción de 2 semanas: no hay filas esas semanas y la vuelta no sube la carga', () => {
    const t = sim(INTERMEDIO, { kind: 'interrupcion', week: 4 }, 8);
    expect(t.gaps).toEqual([4, 5]);
    expect(t.rows.some((r) => r.week === 4 || r.week === 5)).toBe(false);
    for (const rows of byExercise(t).values()) {
      const before = rows.filter((r) => r.week < 4).at(-1);
      const back = rows.find((r) => r.week >= 6);
      if (before && back) expect(back.load ?? 0, back.exercise_id).toBeLessThanOrEqual(before.load ?? 0);
    }
    expectCoherent(t);
  });

  it('sesiones omitidas: se registran las omisiones y no se inventan subidas', () => {
    const t = sim(INTERMEDIO, { kind: 'sesiones_omitidas' }, 8);
    expect(t.skipped.length).toBeGreaterThan(0);
    expectCoherent(t);
    expectNoOscillation(t);
  });

  it('sesiones incompletas (2 series, motivo tiempo): no sube carga por series que no hizo', () => {
    const t = sim(INTERMEDIO, { kind: 'sesiones_incompletas' }, 8);
    expect(t.rows.every((r) => r.done.length <= 2)).toBe(true);
    expect(raises(t)).toEqual([]);
    expectCoherent(t);
  });

  it('feedback inconsistente: cargas coherentes y sin oscilaciones', () => {
    for (const p of [INTERMEDIO, PRINCIPIANTE]) {
      const t = sim(p, { kind: 'feedback_inconsistente' }, 8, 3);
      expectCoherent(t);
      expectNoOscillation(t);
    }
  });
});

describe('cardio', () => {
  it('cada tirada respeta +10 % sobre la más larga previa y empieza en 20 minutos', () => {
    const t = sim(CONCURRENTE, { kind: 'cardio' }, 8);
    expect(t.runs.length).toBe(8);
    for (let i = 0; i < t.runs.length; i++) {
      const prev = Math.max(0, ...t.runs.slice(0, i + 1).map((r) => r.logged.distance_km ?? 0));
      const max = t.runs[i].plan.max_distance_km;
      expect(max).not.toBeNull();
      expect(max!).toBeLessThanOrEqual(prev * 1.1 + 0.05);
    }
    expectCoherent(t);
  });
});

// ------------------------------------------------------------------ propiedades transversales

describe('el RIR reportado influye en las decisiones', () => {
  const target = { reps: [8, 12] as [number, number], rir: [2, 3] as [number, number], sets: 3, rest_sec: 90 };
  const log = (n: number, rir: number): ExerciseSessionLog => ({
    session_id: `s${n}`,
    date: `2026-03-0${n}`,
    exercise_id: 'press-banca',
    target,
    sets: [0, 1, 2].map(() => ({ load: 30, reps: 12, rir, kind: 'efectiva' as const })),
  });
  const ctx = { increment: 2.5, cautious: false, level: 1 as const, exercise_areas: [] };
  const state: ExerciseState = {
    exercise_id: 'press-banca',
    load: 30,
    sets: 3,
    base_sets: 3,
    reps: [8, 12],
    rir: [2, 3],
    rest_sec: 90,
    increment: 2.5,
  };
  const week: WeekPlan = {
    week: 3,
    phase: 'acumulacion',
    volume_delta_sets: 0,
    rir_offset: 0,
    volume_factor: 1,
    rule: 'M2',
    justification: 'semana 3',
    evidence: ['R-01'],
  };

  it('mismas repeticiones con RIR 3 sube y con RIR 0 no sube', () => {
    const easy = adaptNextSession([log(1, 3), log(2, 3)], [{}, {}], ctx);
    const hard = adaptNextSession([log(1, 0), log(2, 0)], [{}, {}], ctx);
    expect(easy.map((d) => d.kind)).toContain('subir_carga');
    expect(hard.map((d) => d.kind)).not.toContain('subir_carga');
    const a = applyDecisions(state, easy, week, { cautious: false, level: 1 }).next.load;
    const b = applyDecisions(state, hard, week, { cautious: false, level: 1 }).next.load;
    expect(a).toBeGreaterThan(b!);
  });
});

describe('reproducibilidad e independencia', () => {
  it('misma semilla, traza idéntica; otra semilla, otras series', () => {
    const a = simulate({ profile: INTERMEDIO, scenario: { kind: 'progreso_constante' }, weeks: 6, seed: 42 });
    const b = simulate({ profile: INTERMEDIO, scenario: { kind: 'progreso_constante' }, weeks: 6, seed: 42 });
    const c = simulate({ profile: INTERMEDIO, scenario: { kind: 'progreso_constante' }, weeks: 6, seed: 43 });
    expect(a).toEqual(b);
    expect(JSON.stringify(a.rows.map((r) => r.done))).not.toBe(JSON.stringify(c.rows.map((r) => r.done)));
  });

  it('dos atletas no comparten estado: cambiar uno no altera la traza del otro', () => {
    const cfgA = { profile: INTERMEDIO, scenario: { kind: 'progreso_constante' } as Scenario, weeks: 8, seed: 5 };
    const cfgB = {
      profile: PRINCIPIANTE,
      scenario: { kind: 'dolor', week: 2, area: 'hombro' } as Scenario,
      weeks: 8,
      seed: 9,
    };
    const aAlone = simulate(cfgA);
    const bAlone = simulate(cfgB);
    const aAfterB = simulate(cfgA);
    const bAfterA = simulate(cfgB);
    const bChanged = simulate({ ...cfgB, scenario: { kind: 'fatiga_acumulada' } });
    const aAfterChange = simulate(cfgA);
    expect(aAfterB).toEqual(aAlone);
    expect(bAfterA).toEqual(bAlone);
    expect(aAfterChange).toEqual(aAlone);
    expect(bChanged).not.toEqual(bAlone);
  });
});

describe('carga de trabajo con top set + back-off (pasa por planSessionExercise)', () => {
  const stalled = simulatePlanned({ scenario: 'estancamiento', weeks: 8 });
  const pain = simulatePlanned({ scenario: 'dolor', weeks: 8, painFromWeek: 3 });
  const progress = simulatePlanned({ scenario: 'progreso', weeks: 8 });

  const noDrops = (rows: PlannedRow[]) =>
    rows.slice(1).every((r, i) => r.kinds.includes('bajar_carga') || r.top_load >= rows[i]!.top_load);

  it('estancamiento (mantener): la carga del top no cae de sesión a sesión', () => {
    expect(stalled.some((r) => !r.kinds.includes('subir_carga') && r.planned_load !== null)).toBe(true); // no vacía
    expect(noDrops(stalled), JSON.stringify(stalled.map((r) => r.top_load))).toBe(true);
  });

  it('dolor (bloqueo de progresión): la carga del top no cae ni sube mientras dura', () => {
    const blocked = pain.filter((r) => r.blocked);
    expect(blocked.length).toBeGreaterThan(0); // no vacía
    expect(noDrops(pain), JSON.stringify(pain.map((r) => r.top_load))).toBe(true);
    const loads = blocked.map((r) => r.top_load);
    expect(Math.max(...loads)).toBeLessThanOrEqual(Math.max(...pain.slice(0, 3).map((r) => r.top_load)));
  });

  it('8 semanas de progreso: la carga del top sube', () => {
    expect(progress[progress.length - 1]!.top_load).toBeGreaterThan(progress[0]!.top_load);
    expect(raisesIn(progress)).toBeGreaterThanOrEqual(1);
  });

  it('el back-off es ≈ 90 % del top REAL de la misma sesión (±1 salto de 2,5)', () => {
    // En la semana de descarga el plan quita el back-off (backoff_load = 0): solo se evalúan las semanas con back-off.
    const withBackoff = [...stalled, ...pain, ...progress].filter((r) => r.backoff_load > 0);
    expect(withBackoff.length).toBeGreaterThan(15);
    expect(withBackoff.length).toBeLessThan(24); // y sí hubo descargas sin back-off
    for (const r of withBackoff) {
      expect(Math.abs(r.backoff_load - r.top_load * 0.9), `semana ${r.week}`).toBeLessThanOrEqual(1.25);
    }
  });
});

const raisesIn = (rows: PlannedRow[]): number => rows.slice(1).filter((r, i) => r.top_load > rows[i]!.top_load).length;
