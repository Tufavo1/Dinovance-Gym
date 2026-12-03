import { adaptNextSession, type AdaptCtx, type ExerciseSessionLog, type SetLog } from './analyze';

/** Defectos hallados por la simulación longitudinal (fase 7b). Datos sintéticos. */
const CTX: AdaptCtx = { increment: 2.5, cautious: false, level: 1, exercise_areas: [] };
const T = (rir: [number, number], sets = 3) => ({ reps: [6, 10] as [number, number], rir, sets, rest_sec: 90 });
let n = 0;
const session = (sets: [number, number, number][], target = T([3, 4])): ExerciseSessionLog => {
  n++;
  return {
    session_id: `r${n}`,
    date: `2026-04-${String(n).padStart(2, '0')}`,
    exercise_id: 'remo',
    target,
    sets: sets.map(([load, reps, rir]): SetLog => ({ load, reps, rir, kind: 'efectiva' })),
  };
};
const ds = (h: ExerciseSessionLog[]) =>
  adaptNextSession(
    h,
    h.map(() => ({})),
    CTX,
  );

describe('carga de trabajo = la prescrita al empezar la sesión', () => {
  it('un ajuste a mitad de sesión no encadena dos incrementos (salto <= 1 incremento sobre la carga prescrita)', () => {
    const mid = (): ExerciseSessionLog =>
      session(
        [
          [45, 12, 5],
          [47.5, 12, 4],
        ],
        { reps: [8, 12], rir: [3, 3], sets: 2, rest_sec: 90 },
      );
    const up = ds([mid(), mid()]).find((d) => d.kind === 'subir_carga');
    expect(up!.previous['load']).toBe(45);
    expect(up!.change['load']).toBe(47.5);
  });
});

describe('A4 no juzga una semana de descarga (RIR objetivo >= 2 por encima del histórico)', () => {
  it('reps bajo el mínimo con RIR objetivo de descarga: no baja la carga', () => {
    const normal = session(
      [
        [60, 8, 3],
        [60, 8, 3],
        [60, 8, 3],
      ],
      T([2, 3]),
    );
    const deload = () =>
      session(
        [
          [60, 6, 4],
          [60, 5, 5],
        ],
        T([5, 6], 2),
      );
    const out = ds([normal, deload(), deload()]).map((d) => d.kind);
    expect(out).not.toContain('bajar_carga');
  });

  it('el mismo patrón con RIR objetivo normal sí baja la carga', () => {
    const bad = () =>
      session(
        [
          [60, 6, 1],
          [60, 5, 1],
          [60, 5, 1],
        ],
        T([2, 3]),
      );
    expect(ds([bad(), bad()]).map((d) => d.kind)).toContain('bajar_carga');
  });
});

describe('RIR autorreportado: tolerancia de 1 por serie con media >= mínimo', () => {
  const top = (rirs: number[]) =>
    session(
      rirs.map((r): [number, number, number] => [60, 10, r]),
      T([3, 4], rirs.length),
    );

  it('media >= mínimo y ninguna serie a más de 1 por debajo: sube', () => {
    expect(ds([top([2, 3, 4]), top([4, 2, 3])]).map((d) => d.kind)).toContain('subir_carga');
  });

  it('una serie 2 por debajo del mínimo impide subir', () => {
    expect(ds([top([1, 4, 5]), top([1, 4, 5])]).map((d) => d.kind)).not.toContain('subir_carga');
  });

  it('media por debajo del mínimo impide subir y mantiene (A3)', () => {
    const k = ds([top([2, 2, 3]), top([2, 2, 3])]).map((d) => d.kind);
    expect(k).not.toContain('subir_carga');
    expect(k).toContain('mantener');
  });
});

describe("motivos de serie incompleta 'fuerza' y 'dolor'", () => {
  const weak = (): ExerciseSessionLog =>
    session(
      [
        [40, 4, 2],
        [40, 4, 2],
        [40, 4, 2],
      ],
      T([2, 3]),
    );
  const withReason = (reason: ExerciseSessionLog['incomplete_reason']) => {
    const a = weak();
    const b = { ...weak(), ...(reason ? { incomplete_reason: reason } : {}) };
    return ds([a, b]);
  };

  it("'fuerza' sigue la ruta sin motivo: baja la carga", () => {
    const d = withReason('fuerza').find((x) => x.kind === 'bajar_carga');
    expect(d?.rule).toBe('A4');
    expect(d?.justification).toContain('falta de fuerza');
    expect((d?.change['load'] as number) < 40).toBe(true);
  });

  it("'dolor' en la última sesión bloquea la progresión (A1 moderado) y no baja carga por A4", () => {
    const out = adaptNextSession([weak(), { ...weak(), incomplete_reason: 'dolor' }], [{}, {}], {
      ...CTX,
      exercise_areas: ['hombro'],
    });
    const blk = out.find((x) => x.kind === 'bloquear_progresion');
    expect(blk?.rule).toBe('A1');
    expect(out.some((x) => x.kind === 'bajar_carga')).toBe(false);
    expect(out.some((x) => x.kind === 'subir_carga')).toBe(false);
  });
});
