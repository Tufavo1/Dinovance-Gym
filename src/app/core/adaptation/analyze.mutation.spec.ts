/**
 * Pruebas dirigidas por mutación (Stryker) del motor adaptativo: límites exactos de cada regla
 * (A1 dolor, A2/A3/A8 progresión, A4 bajo el mínimo, A5 fatiga, A6 preferencia, A7, W1/W2) y el
 * cálculo de cargas (subir, bajar, asistido). Datos 100 % sintéticos; esperados escritos a mano.
 */
import {
  adaptNextSession,
  adaptWithinSession,
  type AdaptCtx,
  type Decision,
  type ExerciseSessionLog,
  type ExerciseTarget,
  type SessionContext,
  type SetLog,
} from './analyze';

const T: ExerciseTarget = { reps: [8, 12], rir: [2, 3], sets: 3, rest_sec: 90 };
const CTX: AdaptCtx = { increment: 2.5, cautious: false, level: 1, exercise_areas: ['hombro'] };

let n = 0;
function lg(
  reps: number[],
  rir: number | null | (number | null)[] = 2,
  o: Partial<ExerciseSessionLog> & { load?: number | null; target?: ExerciseTarget } = {},
): ExerciseSessionLog {
  n++;
  const { load = 30, ...rest } = o;
  return {
    session_id: `m${n}`,
    date: `2026-04-${String(n).padStart(2, '0')}`,
    exercise_id: 'ex1',
    target: T,
    sets: reps.map((r, i) => ({ load, reps: r, rir: Array.isArray(rir) ? rir[i] : rir, kind: 'efectiva' as const })),
    ...rest,
  };
}
const adapt = (h: ExerciseSessionLog[], s: SessionContext[] = [], c: Partial<AdaptCtx> = {}): Decision[] =>
  adaptNextSession(
    h,
    h.map((_, i) => s[i] ?? {}),
    { ...CTX, ...c },
  );
const kinds = (d: Decision[]) => d.map((x) => `${x.rule}:${x.kind}`);
const one = (d: Decision[], kind: string) => d.find((x) => x.kind === kind);

describe('A0: sin criterio', () => {
  it('historial vacío no decide nada', () => expect(adapt([])).toEqual([]));
  it('mantiene y cita la carga y el número de registros', () => {
    const d = adapt([lg([9, 9, 9])]);
    expect(kinds(d)).toEqual(['A0:mantener']);
    expect(d[0].change).toEqual({ load: 30 });
    expect(d[0].justification).toContain('con 1 registro');
    expect(d[0].justification).toContain('la carga 30');
  });
  it('sin carga (peso corporal) no cita carga', () => {
    const d = adapt([lg([9, 9, 9], 2, { load: null })]);
    expect(d[0].justification).not.toContain('la carga');
    expect(d[0].change).toEqual({ load: null });
  });
});

describe('A1: dolor', () => {
  const pain = (area: string, score?: number): SessionContext => ({ pain: [{ area, score }] });
  it('puntaje 5 solo bloquea la progresión; 6 además cambia el ejercicio', () => {
    expect(kinds(adapt([lg([9, 9, 9])], [pain('hombro', 5)]))).toEqual(['A1:bloquear_progresion']);
    const d = adapt([lg([9, 9, 9])], [pain('hombro', 6)]);
    expect(kinds(d)).toEqual(['A1:bloquear_progresion', 'A1:cambiar_ejercicio']);
    expect(d[1].change).toEqual({ action: 'sustituir', exercise_id: 'ex1' });
    expect(d[1].justification).toContain('dolor de hombro 6/10');
  });
  it('sin puntaje se trata como moderado (4): bloquea pero no cambia el ejercicio', () => {
    const d = adapt([lg([9, 9, 9])], [{ pain: [{ area: 'hombro' }] }]);
    expect(kinds(d)).toEqual(['A1:bloquear_progresion']);
    expect(d[0].justification).toContain('sin puntaje');
    expect(d[0].change).toEqual({ load: 30, blocked: true });
    expect(d[0].previous).toEqual({ load: 30, sets: 3, exercise_id: 'ex1' });
  });
  it('con varias áreas toma el puntaje más alto y compara áreas sin importar mayúsculas ni espacios', () => {
    const s: SessionContext = {
      pain: [
        { area: ' HOMBRO ', score: 3 },
        { area: 'Hombro', score: 7 },
      ],
    };
    const d = adapt([lg([9, 9, 9])], [s], { exercise_areas: ['  hombro'] });
    expect(kinds(d)).toContain('A1:cambiar_ejercicio');
    expect(d[0].justification).toContain('puntaje 7/10');
  });
  it('dolor en otra zona no activa A1', () => {
    expect(kinds(adapt([lg([9, 9, 9])], [pain('rodilla', 9)]))).toEqual(['A0:mantener']);
  });
  it('dolor repetido en la sesión anterior (misma zona) cambia el ejercicio aunque sea leve', () => {
    const d = adapt([lg([9, 9, 9]), lg([9, 9, 9])], [pain('hombro', 2), pain('hombro', 2)]);
    expect(kinds(d)).toEqual(['A1:bloquear_progresion', 'A1:cambiar_ejercicio']);
    expect(d[1].justification).toContain('dolor de hombro en 2 sesiones');
    expect(d[0].data_used['repeated_sessions']).toBe(2);
  });
  it('dolor la sesión anterior en OTRA zona, o en la primera sesión, no cuenta como repetido', () => {
    expect(kinds(adapt([lg([9, 9, 9]), lg([9, 9, 9])], [pain('rodilla', 2), pain('hombro', 2)]))).toEqual([
      'A1:bloquear_progresion',
    ]);
    const d = adapt([lg([9, 9, 9])], [pain('hombro', 2)]);
    expect(d[0].data_used['repeated_sessions']).toBe(1);
  });
  it('intenso y repetido a la vez: la razón junta ambas', () => {
    const d = adapt([lg([9, 9, 9]), lg([9, 9, 9])], [pain('hombro', 2), pain('hombro', 8)]);
    expect(d[1].justification).toContain('dolor de hombro 8/10 repetido');
  });
  it('un motivo "dolor" sin registro de zona cuenta como dolor del ejercicio (primera zona, o "el ejercicio")', () => {
    const d1 = adapt([lg([6, 6, 6], 2, { incomplete_reason: 'dolor' })]);
    expect(d1[0].justification).toContain('Dolor de hombro');
    const d2 = adapt([lg([6, 6, 6], 2, { incomplete_reason: 'dolor' })], [], { exercise_areas: [] });
    expect(d2[0].justification).toContain('Dolor de el ejercicio');
    expect(kinds(adapt([lg([6, 6, 6], 2, { incomplete_reason: 'tecnica' })]))).not.toContain('A1:bloquear_progresion');
  });
  it('con dolor jamás se sube la carga aunque se cumpla el tope', () => {
    const d = adapt([lg([12, 12, 12], 5), lg([12, 12, 12], 5)], [{}, pain('hombro', 3)]);
    expect(kinds(d).some((k) => k.endsWith('subir_carga'))).toBe(false);
  });
});

describe('A2 / A3 / A8: progresión de carga', () => {
  it('nivel 0: una sesión en el tope con RIR suficiente sube un incremento', () => {
    const d = adapt([lg([12, 12, 12], 2)], [], { level: 0 });
    expect(kinds(d)).toEqual(['A2:subir_carga']);
    expect(d[0].change).toEqual({ load: 32.5 });
    expect(d[0].previous).toEqual({ load: 30 });
    expect(d[0].data_used).toMatchObject({ basis: 'una_sesion_principiante', level: 0, rir_min_seen: 2 });
    expect(d[0].justification).not.toContain('dos veces');
    expect(d[0].justification).toContain('de 30 a 32,5 kg');
  });
  it('nivel >= 1: una sola sesión en el tope no basta con RIR justo', () => {
    expect(kinds(adapt([lg([12, 12, 12], 2)]))).toEqual(['A0:mantener']);
    expect(kinds(adapt([lg([12, 12, 12], 4)]))).toEqual(['A0:mantener']); // rir_max + 1
  });
  it('nivel >= 1: una sesión con RIR >= rir_max + 2 sube', () => {
    const d = adapt([lg([12, 12, 12], 5)]);
    expect(kinds(d)).toEqual(['A2:subir_carga']);
    expect(d[0].data_used['basis']).toBe('una_sesion_rir_alto');
    expect(d[0].justification).toContain('con 12 te sobraban 5 repeticiones en reserva');
  });
  it('si una serie no llega al tope no hay subida por RIR alto', () => {
    expect(kinds(adapt([lg([12, 12, 11], 5)]))).toEqual(['A0:mantener']);
  });
  it('si falta el RIR de alguna serie no hay subida por RIR alto', () => {
    expect(kinds(adapt([lg([12, 12, 12], [5, 5, null])]))).not.toContain('A2:subir_carga');
  });
  it('dos sesiones seguidas en el tope con la MISMA carga suben; con otra carga, no', () => {
    const d = adapt([lg([12, 12, 12], 2), lg([12, 12, 12], 2)]);
    expect(kinds(d)).toEqual(['A2:subir_carga']);
    expect(d[0].data_used['basis']).toBe('dos_sesiones');
    expect(d[0].data_used['sessions']).toHaveLength(2);
    expect(kinds(adapt([lg([12, 12, 12], 2, { load: 27.5 }), lg([12, 12, 12], 2)]))).toEqual(['A0:mantener']);
  });
  it('tolerancia de RIR: media >= mínimo y ninguna serie a más de 1 por debajo', () => {
    // RIR 3,1,2 => media 2, mínimo 1 (= 2 - 1): se acepta.
    expect(kinds(adapt([lg([12, 12, 12], [3, 1, 2]), lg([12, 12, 12], [3, 1, 2])]))).toEqual(['A2:subir_carga']);
    // RIR 3,0,3 => media 2 pero una serie a 2 por debajo: no.
    expect(kinds(adapt([lg([12, 12, 12], [3, 0, 3]), lg([12, 12, 12], [3, 0, 3])]))).toEqual(['A3:mantener']);
    // RIR 1,2,2 => media 1,67 < 2: no.
    expect(kinds(adapt([lg([12, 12, 12], [1, 2, 2]), lg([12, 12, 12], [1, 2, 2])]))).toEqual(['A3:mantener']);
  });
  it('A3: tope de reps con RIR por debajo del mínimo mantiene y explica', () => {
    const d = adapt([lg([12, 12, 12], 0)]);
    expect(kinds(d)).toEqual(['A3:mantener']);
    expect(d[0].justification).toBe(
      'Hiciste 12, pero te quedaban 0, 0, 0 repeticiones en reserva (mínimo 2). Mantén 30 kg.',
    );
    expect(d[0].data_used).toMatchObject({ rir: [0, 0, 0], rir_min: 2 });
  });
  it('A3 no aplica si falta el RIR o si no están todas las series en el tope', () => {
    expect(kinds(adapt([lg([12, 12, 12], null)]))).not.toContain('A3:mantener');
    expect(kinds(adapt([lg([12, 12, 11], 0)]))).not.toContain('A3:mantener');
  });
  it('A8: con cautela, una serie con RIR 1 veta la subida; con RIR 2 se sube', () => {
    const hist = (r: number) => [lg([12, 12, 12], [r, 3, 3]), lg([12, 12, 12], [r, 3, 3])];
    const veto = adapt(hist(1), [], { cautious: true });
    expect(kinds(veto)).toEqual(['A8:mantener']);
    expect(veto[0].change).toEqual({ load: 30 });
    expect(veto[0].justification).toContain('te quedó 1 repetición en reserva (mínimo 2). Mantén 30 kg');
    expect(kinds(adapt(hist(2), [], { cautious: true }))).toEqual(['A2:subir_carga']);
    expect(kinds(adapt(hist(1), [], { cautious: false }))).toEqual(['A2:subir_carga']);
  });
  it('A8 con peso corporal cita "el peso corporal"', () => {
    const h = [lg([12, 12, 12], [1, 3, 3], { load: null }), lg([12, 12, 12], [1, 3, 3], { load: null })];
    expect(adapt(h, [], { cautious: true })[0].justification).toContain('Mantén el peso corporal');
  });
  it('incrementos: 0 o negativo se tratan como 2,5', () => {
    expect(adapt([lg([12, 12, 12], 2)], [], { level: 0, increment: 0 })[0].change).toEqual({ load: 32.5 });
    expect(adapt([lg([12, 12, 12], 2)], [], { level: 0, increment: -5 })[0].change).toEqual({ load: 32.5 });
    expect(adapt([lg([12, 12, 12], 2)], [], { level: 0, increment: 5 })[0].change).toEqual({ load: 35 });
  });
  it('asistido: menos asistencia, con tope del 10 %', () => {
    const a = (load: number, increment = 2.5) =>
      adapt([lg([12, 12, 12], 2, { load })], [], { level: 0, increment, load_direction: 'asistido' })[0];
    expect(a(30).change).toEqual({ load: 27.5 });
    expect(a(30).justification).toContain('Menos asistencia de 30 a 27,5 kg');
    expect(a(100).change).toEqual({ load: 97.5 });
    expect(a(10, 5).change).toEqual({ load: 9 }); // 10 - 5 = 5, pero no más del 10 %: 9
    expect(a(2.5).change).toEqual({ load: 0 }); // llegar a 0 es válido
    expect(a(2).change).toEqual({ load: 0 });
    expect(a(30, 0).change).toEqual({ load: 27.5 });
  });
  it('peso corporal: sube el rango de reps de a 2 con tope de 20; en 20 propone una variante', () => {
    const bw = (reps: [number, number]) => {
      const t: ExerciseTarget = { ...T, reps };
      return adapt([lg([reps[1], reps[1], reps[1]], 2, { load: null, target: t })], [], { level: 0 })[0];
    };
    const d = bw([8, 12]);
    expect(d.kind).toBe('ajustar_reps');
    expect(d.change).toEqual({ reps: [10, 14] });
    expect(d.previous).toEqual({ reps: [8, 12] });
    expect(bw([15, 19]).change).toEqual({ reps: [17, 20] });
    const v = bw([15, 20]);
    expect(v.kind).toBe('cambiar_ejercicio');
    expect(v.change).toEqual({ action: 'sugerir_variante', exercise_id: 'ex1' });
    expect(v.justification).toContain('tope de 20 repeticiones');
  });
});

describe('A4: bajo el mínimo de repeticiones 2 sesiones seguidas', () => {
  const low = (o: Partial<ExerciseSessionLog> & { load?: number | null } = {}) => lg([7, 7, 7], 2, o);
  it('necesita 2 sesiones; con una sola no actúa', () => {
    expect(kinds(adapt([low()]))).not.toContain('A4:bajar_carga');
  });
  it('sin motivo: baja la carga 5-10 % redondeada al salto y lo explica', () => {
    const d = adapt([low(), low()]);
    const b = one(d, 'bajar_carga')!;
    expect(b.rule).toBe('A4');
    expect(b.change).toEqual({ load: 27.5 });
    expect(b.previous).toEqual({ load: 30 });
    expect(b.justification).toContain('Hiciste 7/7/7 (mín. 8) 2 veces seguidas sin motivo');
    expect(b.justification).toContain('baja de 30 a 27,5 kg');
    expect(b.data_used).toMatchObject({ reps_min: 8, reason: null, reps_last: [7, 7, 7] });
  });
  it('cálculo de la bajada: 100 -> 92,5; paso 5 desde 50 -> 45; paso 0 usa 2,5; nunca queda igual', () => {
    const dec = (load: number, increment: number) =>
      one(adapt([low({ load }), low({ load })], [], { increment }), 'bajar_carga')!.change['load'];
    expect(dec(100, 2.5)).toBe(92.5);
    expect(dec(50, 5)).toBe(45);
    expect(dec(100, 0)).toBe(92.5);
    expect(dec(100, -1)).toBe(92.5);
    expect(dec(2.5, 2.5)).toBeLessThan(2.5);
    expect(dec(20, 2.5)).toBe(17.5); // 20 x 0,925 = 18,5 -> 7,4 saltos -> 7 = 17,5
  });
  it('motivos técnica y fuerza se citan; el de la última sesión manda', () => {
    expect(one(adapt([low(), low({ incomplete_reason: 'tecnica' })]), 'bajar_carga')!.justification).toContain(
      'por técnica',
    );
    expect(one(adapt([low(), low({ incomplete_reason: 'fuerza' })]), 'bajar_carga')!.justification).toContain(
      'por falta de fuerza',
    );
    // motivo solo en la primera de las dos sesiones
    expect(one(adapt([low({ incomplete_reason: 'fuerza' }), low()]), 'bajar_carga')!.justification).toContain(
      'por falta de fuerza',
    );
  });
  it('asistido: sube la asistencia', () => {
    const b = one(adapt([low(), low()], [], { load_direction: 'asistido' }), 'bajar_carga')!;
    expect(b.change).toEqual({ load: 32.5 });
    expect(b.justification).toContain('más asistencia de 30 a 32,5 kg');
  });
  it('sin carga (peso corporal) no baja carga', () => {
    expect(kinds(adapt([low({ load: null }), low({ load: null })]))).not.toContain('A4:bajar_carga');
  });
  it('descanso corto: añade 30 s', () => {
    const d = one(adapt([low(), low({ incomplete_reason: 'descanso' })]), 'ajustar_descanso')!;
    expect(d.previous).toEqual({ rest_sec: 90 });
    expect(d.change).toEqual({ rest_sec: 120 });
    expect(d.justification).toContain('descansa 30 s más');
  });
  it('tiempo o dolor: A4 no actúa', () => {
    expect(kinds(adapt([low(), low({ incomplete_reason: 'tiempo' })])).some((k) => k.startsWith('A4'))).toBe(false);
    expect(kinds(adapt([low(), low({ incomplete_reason: 'dolor' })])).some((k) => k.startsWith('A4'))).toBe(false);
  });
  it('fatiga: con más de 2 series quita 1; con 2 pide recuperación', () => {
    const f = one(adapt([low(), low({ incomplete_reason: 'fatiga' })]), 'reducir_volumen')!;
    expect(f.change).toEqual({ sets: 2 });
    expect(f.previous).toEqual({ sets: 3, load: 30 });
    expect(f.justification).toContain('por fatiga: quita 1 serie.');
    const t2: ExerciseTarget = { ...T, sets: 2 };
    const r = one(adapt([low({ target: t2 }), low({ target: t2, incomplete_reason: 'fatiga' })]), 'recuperacion')!;
    expect(r.change).toEqual({ sets: 2, recovery: true });
    expect(r.justification).toContain('por fatiga. Con 2 series, mejor recuperar.');
  });
  it('sin motivo y con readiness <= 2 se trata como fatiga; con 3 no', () => {
    const d = adapt([low(), low()], [{}, { readiness: 2 }]);
    expect(one(d, 'reducir_volumen')!.justification).toContain('con preparación 2: quita 1 serie.');
    expect(kinds(adapt([low(), low()], [{}, { readiness: 3 }]))).toContain('A4:bajar_carga');
    expect(kinds(adapt([low(), low()], [{}, { readiness: 1 }]))).toContain('A4:reducir_volumen');
    // un motivo explícito (técnica) gana a la preparación baja
    expect(kinds(adapt([low(), low({ incomplete_reason: 'tecnica' })], [{}, { readiness: 1 }]))).toContain(
      'A4:bajar_carga',
    );
  });
  it('una sesión de descarga (RIR objetivo >= 2 por encima del más exigente) no cuenta como "bajo el mínimo"', () => {
    const hard: ExerciseTarget = { ...T, rir: [1, 2] };
    const easy: ExerciseTarget = { ...T, rir: [3, 4] }; // 3 >= 1 + 2
    const mid: ExerciseTarget = { ...T, rir: [2, 3] }; // 2 < 1 + 2
    expect(kinds(adapt([low({ target: hard }), low({ target: easy })]))).not.toContain('A4:bajar_carga');
    expect(kinds(adapt([low({ target: hard }), low({ target: mid })]))).toContain('A4:bajar_carga');
  });
  it('una sola serie bajo el mínimo basta; las aproximaciones y drops no cuentan', () => {
    const with1 = (extra: SetLog[]) => {
      const l = lg([9, 9, 9]);
      return { ...l, sets: [...l.sets, ...extra] };
    };
    const lowSet: SetLog = { load: 30, reps: 7, rir: 2, kind: 'efectiva' };
    const warm: SetLog = { load: 10, reps: 3, rir: null, kind: 'aproximacion' };
    expect(kinds(adapt([with1([lowSet]), with1([lowSet])]))).toContain('A4:bajar_carga');
    expect(kinds(adapt([with1([warm]), with1([warm])]))).not.toContain('A4:bajar_carga');
  });
});

describe('A5: fatiga sostenida', () => {
  const tired = (o: SessionContext = { readiness: 2 }) => o;
  const hist = (rir: number, sets = 3) => {
    const t: ExerciseTarget = { ...T, sets };
    return [lg([10, 10, 10], rir, { target: t }), lg([10, 10, 10], rir, { target: t })];
  };
  it('2 sesiones con preparación <= 2 y RIR medio <= mínimo - 1: quita 1 serie', () => {
    const d = adapt(hist(1), [tired(), tired()]);
    const r = one(d, 'reducir_volumen')!;
    expect(r.rule).toBe('A5');
    expect(r.change).toEqual({ sets: 2 });
    expect(r.previous).toEqual({ sets: 3, load: 30 });
    expect(r.data_used).toMatchObject({ readiness: [2, 2], fatigue: [null, null], rir_mean: [1, 1] });
    expect(r.justification).toContain('Fatiga: te quedaba 1 repetición en reserva (mínimo 2), preparación 2');
    expect(r.justification).toContain('Quita 1 serie.');
  });
  it('RIR medio igual al mínimo (2) no activa', () => {
    expect(kinds(adapt(hist(2), [tired(), tired()])).some((k) => k.startsWith('A5'))).toBe(false);
  });
  it('fatiga >= 4 sola (sin readiness) activa; 3 no; readiness 3 no', () => {
    expect(kinds(adapt(hist(1), [{ fatigue: 4 }, { fatigue: 5 }]))).toContain('A5:reducir_volumen');
    expect(kinds(adapt(hist(1), [{ fatigue: 3 }, { fatigue: 3 }])).some((k) => k.startsWith('A5'))).toBe(false);
    expect(kinds(adapt(hist(1), [{ readiness: 3 }, { readiness: 3 }])).some((k) => k.startsWith('A5'))).toBe(false);
  });
  it('si solo una de las dos sesiones está cansada, o falta el contexto, no activa', () => {
    expect(kinds(adapt(hist(1), [tired(), {}])).some((k) => k.startsWith('A5'))).toBe(false);
    expect(kinds(adapt(hist(1), [{}, tired()])).some((k) => k.startsWith('A5'))).toBe(false);
    expect(kinds(adapt(hist(1), [])).some((k) => k.startsWith('A5'))).toBe(false);
  });
  it('solo cuentan las últimas 2 sesiones', () => {
    const h = [...hist(1), lg([10, 10, 10], 1)];
    expect(kinds(adapt(h, [tired(), tired(), {}])).some((k) => k.startsWith('A5'))).toBe(false);
  });
  it('una sola sesión no basta sin cautela; con cautela basta y lo dice', () => {
    const h = [lg([10, 10, 10], 1)];
    expect(kinds(adapt(h, [tired()])).some((k) => k.startsWith('A5'))).toBe(false);
    const d = adapt(h, [tired()], { cautious: true });
    expect(one(d, 'reducir_volumen')!.justification).toContain('Fatiga: te quedaba 1 repetición en reserva (mínimo 2)');
  });
  it('sin RIR registrado no se puede concluir fatiga', () => {
    expect(
      kinds(
        adapt(
          hist(1).map((h) => ({ ...h, sets: h.sets.map((s) => ({ ...s, rir: null })) })),
          [tired(), tired()],
        ),
      ).some((k) => k.startsWith('A5')),
    ).toBe(false);
  });
  it('con 2 series ya no se recorta: pide recuperación', () => {
    const r = one(adapt(hist(1, 2), [tired(), tired()]), 'recuperacion')!;
    expect(r.change).toEqual({ sets: 2, recovery: true });
    expect(r.justification).toContain('Con 2 series, mejor recuperar.');
    expect(adapt(hist(1, 3), [tired(), tired()]).some((d) => d.kind === 'recuperacion')).toBe(false);
  });
  it('A5 anula A4 del mismo tipo y la progresión', () => {
    const d = adapt([lg([7, 7, 7], 0), lg([7, 7, 7], 0, { incomplete_reason: 'fatiga' })], [tired(), tired()]);
    expect(kinds(d).filter((k) => k === 'A4:reducir_volumen')).toHaveLength(0);
    expect(kinds(d)).toContain('A5:reducir_volumen');
  });
});

describe('A6 / A7', () => {
  it('A6: dos calificaciones <= 4 sugieren cambio; con una de 5, con una sola sesión o sin calificar, no', () => {
    const d = adapt([lg([9, 9, 9], 2, { rating: 4 }), lg([9, 9, 9], 2, { rating: 3 })]);
    const a6 = d.find((x) => x.rule === 'A6')!;
    expect(a6.change).toEqual({ action: 'sugerir_cambio', exercise_id: 'ex1' });
    expect(a6.justification).toContain('Calificaste 4 y 3 en 2 sesiones');
    expect(a6.data_used['ratings']).toEqual([4, 3]);
    const none = (h: ExerciseSessionLog[]) => adapt(h).some((x) => x.rule === 'A6');
    expect(none([lg([9, 9, 9], 2, { rating: 5 }), lg([9, 9, 9], 2, { rating: 3 })])).toBe(false);
    expect(none([lg([9, 9, 9], 2, { rating: 3 })])).toBe(false);
    expect(none([lg([9, 9, 9], 2), lg([9, 9, 9], 2, { rating: 3 })])).toBe(false);
    expect(none([lg([9, 9, 9], 2, { rating: 1 }), lg([9, 9, 9], 2, { rating: 1 })])).toBe(true);
  });
  it('A6 usa solo las 2 últimas sesiones', () => {
    const d = adapt([
      lg([9, 9, 9], 2, { rating: 9 }),
      lg([9, 9, 9], 2, { rating: 2 }),
      lg([9, 9, 9], 2, { rating: 2 }),
    ]);
    expect(d.some((x) => x.rule === 'A6')).toBe(true);
  });
  it('A7: sin RIR en ninguna serie efectiva pide el dato; con RIR en una, no', () => {
    const d = adapt([lg([10, 10, 10], null)]);
    const a7 = d.find((x) => x.rule === 'A7')!;
    expect(a7.kind).toBe('pedir_info');
    expect(a7.change).toEqual({ ask: 'rir' });
    expect(a7.data_used).toMatchObject({ sets_without_rir: 3 });
    expect(a7.justification).toContain('3 series sin dato');
    expect(adapt([lg([10, 10, 10], [null, null, 2])]).some((x) => x.rule === 'A7')).toBe(false);
  });
  it('A7 no actúa si no hay series efectivas', () => {
    const l = lg([10]);
    const only = { ...l, sets: [{ load: 10, reps: 3, rir: null, kind: 'aproximacion' as const }] };
    expect(adapt([only]).some((x) => x.rule === 'A7')).toBe(false);
  });
  it('la carga de trabajo es la de la primera serie efectiva con carga (no la de aproximación ni drop)', () => {
    const l = lg([9, 9, 9]);
    const withWarm = {
      ...l,
      sets: [
        { load: 10, reps: 5, rir: null, kind: 'aproximacion' as const },
        ...l.sets,
        { load: 20, reps: 9, rir: 0, kind: 'drop' as const },
      ],
    };
    expect(adapt([withWarm])[0].change).toEqual({ load: 30 });
  });
  it('cada decisión cita evidencia y versión del motor', () => {
    const d = adapt([lg([12, 12, 12], 2)], [], { level: 0 })[0];
    expect(d.data_used['evidence']).toEqual(['R-06']);
    expect(d.engine_version).toBe('2.0.0');
    expect(d.scope).toBe('proxima');
  });
});

describe('W1 / W2: dentro de la sesión', () => {
  const set = (o: Partial<SetLog> = {}): SetLog => ({ load: 40, reps: 8, rir: 2, kind: 'efectiva', ...o });
  const within = (sets: SetLog[], c: Partial<AdaptCtx> = {}, t: ExerciseTarget = T) =>
    adaptWithinSession(sets, t, { ...CTX, ...c });
  it('W1: RIR <= rir_min - 2 baja la carga; un punto menos de margen no', () => {
    const d = within([set({ rir: 0 })])!;
    expect(d.rule).toBe('W1');
    expect(d.scope).toBe('sesion');
    expect(d.kind).toBe('bajar_carga');
    expect(d.previous).toEqual({ load: 40 });
    expect(d.change).toEqual({ load: 37.5 }); // 40 x 0,925 = 37 -> 37,5
    expect(d.data_used).toMatchObject({ reps: 8, rir: 0, load: 40, target_reps_max: 12, target_rir: [2, 3] });
    expect(d.justification).toContain('Con 8 te quedaban 0 repeticiones en reserva (mínimo 2): baja de 40 a 37,5 kg');
    expect(within([set({ rir: 1 })])).toBeNull();
  });
  it('W1 asistido: más asistencia', () => {
    const d = within([set({ rir: 0 })], { load_direction: 'asistido' })!;
    expect(d.change).toEqual({ load: 42.5 });
    expect(d.justification).toContain('más asistencia de 40 a 42,5 kg');
  });
  it('W2: tope de reps con RIR >= rir_max + 3 sube; con 5 o con reps por debajo del tope, no', () => {
    const d = within([set({ reps: 12, rir: 6 })])!;
    expect(d.rule).toBe('W2');
    expect(d.kind).toBe('subir_carga');
    expect(d.change).toEqual({ load: 42.5 });
    expect(d.justification).toContain('Con 12 te sobraban 6 repeticiones en reserva: sube de 40 a 42,5 kg');
    expect(within([set({ reps: 12, rir: 5 })])).toBeNull();
    expect(within([set({ reps: 11, rir: 6 })])).toBeNull();
    expect(within([set({ reps: 13, rir: 6 })])!.rule).toBe('W2');
  });
  it('W2 no se aplica con cautela, y en asistido da menos asistencia', () => {
    expect(within([set({ reps: 12, rir: 6 })], { cautious: true })).toBeNull();
    const a = within([set({ reps: 12, rir: 6 })], { load_direction: 'asistido' })!;
    expect(a.change).toEqual({ load: 37.5 });
    expect(a.justification).toContain('menos asistencia de 40 a 37,5 kg');
  });
  it('W1 también aplica con cautela', () => {
    expect(within([set({ rir: 0 })], { cautious: true })!.rule).toBe('W1');
  });
  it('sin series efectivas, sin RIR o sin carga no decide; usa la ÚLTIMA serie efectiva e ignora aproximaciones y drops', () => {
    expect(within([])).toBeNull();
    expect(within([set({ rir: null })])).toBeNull();
    expect(within([set({ load: null, rir: 0 })])).toBeNull();
    expect(within([set({ kind: 'aproximacion', rir: 0 })])).toBeNull();
    expect(within([set({ rir: 0 }), set({ kind: 'drop', rir: 3 })])!.rule).toBe('W1');
    expect(within([set({ rir: 0 }), set({ rir: 2 })])).toBeNull();
    expect(within([set({ rir: 2 }), set({ rir: 0 })])!.rule).toBe('W1');
  });
});

describe('concordancia del verbo con la cantidad de repeticiones en reserva', () => {
  const tired: SessionContext = { readiness: 2 };
  const fatigue = (rir: number, target: ExerciseTarget) => {
    const h = [lg([10, 10, 10], rir, { target }), lg([10, 10, 10], rir, { target })];
    return one(adapt(h, [tired, tired]), 'reducir_volumen')!.justification;
  };
  it('A5: con 1 dice "te quedaba 1 repetición" y con 2, "te quedaban 2 repeticiones"', () => {
    expect(fatigue(1, T)).toContain('te quedaba 1 repetición en reserva (mínimo 2)');
    expect(fatigue(2, { ...T, rir: [3, 4] })).toContain('te quedaban 2 repeticiones en reserva (mínimo 3)');
  });
  const veto = (rir: number) => {
    const h = [lg([12, 12, 12], 3), lg([12, 12, 12], 3)];
    h[1]!.sets[0]!.rir = rir;
    return adapt(h, [], { cautious: true }).find((d) => d.rule === 'A8')!.justification;
  };
  it('A8: solo veta con 1 repetición en reserva (con 0 decide A3, con 2 ya se sube) y dice "te quedó"', () => {
    expect(veto(1)).toContain('te quedó 1 repetición en reserva (mínimo 2)');
    expect(adapt([lg([12, 12, 12], 2), lg([12, 12, 12], 2)], [], { cautious: true })[0].rule).toBe('A2');
    const a3 = adapt([lg([12, 12, 12], 0), lg([12, 12, 12], 0)], [], { cautious: true })[0];
    expect(a3.rule).toBe('A3');
    expect(a3.justification).toContain('te quedaban 0, 0, 0 repeticiones en reserva');
  });
  it('W1 y W2 concuerdan también con 1 y con varias', () => {
    const eff = (reps: number, rir: number): SetLog => ({ load: 40, reps, rir, kind: 'efectiva' });
    const t3: ExerciseTarget = { ...T, rir: [3, 3] };
    expect(adaptWithinSession([eff(8, 1)], t3, CTX)!.justification).toContain('te quedaba 1 repetición');
    expect(adaptWithinSession([eff(8, 0)], t3, CTX)!.justification).toContain('te quedaban 0 repeticiones');
    expect(adaptWithinSession([eff(12, 6)], T, CTX)!.justification).toContain('te sobraban 6 repeticiones');
  });
  it('las cargas llevan la unidad del contexto y kg por defecto; sin unidad para nivel o placa', () => {
    const h = [lg([12, 12, 12], 2, { load: 30 }), lg([12, 12, 12], 2, { load: 30 })];
    expect(adapt(h, [], { unit_label: 'lb' })[0].justification).toContain('de 30 a 32,5 lb');
    expect(adapt(h, [], { unit_label: '' })[0].justification).toContain('de 30 a 32,5:');
    expect(adapt(h)[0].justification).toContain('de 30 a 32,5 kg');
  });
});
