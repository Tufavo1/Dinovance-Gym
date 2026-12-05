/**
 * Pruebas dirigidas por mutación (Stryker, segunda ronda) de la planificación: mesociclo (M1-M4),
 * estado de semana y progresión de carrera (C1-C4). Datos sintéticos; esperados escritos a mano.
 */
import { planNextRun, type RunLog, type RunPlanInput } from './cardio';
import { planWeek, type WeekInput } from './mesocycle';
import { weekIndexOf, weekState } from './week-state';

const wk = (o: Partial<WeekInput> = {}): WeekInput => ({
  week_index: 2,
  has_history: true,
  level: 1,
  cautious: false,
  mesocycle_weeks: 5,
  fatigue_weeks: 0,
  last_deload_week: null,
  ...o,
});

describe('planWeek: calibración (M1) y descarga planificada (M3)', () => {
  it('sin historial las semanas 1 y 2 son calibración y la 3 ya no', () => {
    for (const week of [1, 2]) {
      const p = planWeek(wk({ has_history: false, week_index: week }));
      expect(p).toMatchObject({
        phase: 'calibracion',
        rule: 'M1',
        volume_delta_sets: 0,
        rir_offset: 0,
        volume_factor: 1,
      });
      expect(p.evidence).toEqual(['R-04']);
      expect(p.justification).toContain(`Semana ${week}: calibración sin historial`);
    }
    expect(planWeek(wk({ has_history: false, week_index: 3 })).phase).toBe('acumulacion');
    expect(planWeek(wk({ has_history: true, week_index: 1 })).phase).toBe('acumulacion');
  });
  it('descarga planificada cuando pasan mesocycle_weeks desde la última (o desde 0)', () => {
    const p = planWeek(wk({ week_index: 5, mesocycle_weeks: 5 }));
    expect(p).toMatchObject({
      phase: 'descarga',
      rule: 'M3',
      volume_delta_sets: 0,
      rir_offset: 2,
      volume_factor: 0.55,
    });
    expect(p.evidence).toEqual(['R-10']);
    expect(p.justification).toContain('semana más suave (descarga) planificada tras 5 semanas');
    expect(planWeek(wk({ week_index: 4 })).phase).toBe('acumulacion');
    expect(planWeek(wk({ week_index: 8, last_deload_week: 3 })).phase).toBe('descarga');
    expect(planWeek(wk({ week_index: 7, last_deload_week: 3 })).phase).toBe('acumulacion');
  });
});

describe('planWeek: fatiga (M4)', () => {
  it('2 semanas de fatiga sin descarga reciente provocan descarga reactiva, incluso sin descarga previa (semana 2)', () => {
    const p = planWeek(wk({ week_index: 2, fatigue_weeks: 2, last_deload_week: null }));
    expect(p).toMatchObject({ phase: 'descarga', rule: 'M4', rir_offset: 2, volume_factor: 0.55 });
    expect(p.evidence).toEqual(['R-10', 'R-01']);
    expect(p.justification).toContain('semana más suave (descarga) reactiva por fatiga alta durante 2 semanas');
    expect(planWeek(wk({ week_index: 1, fatigue_weeks: 3 })).rule).toBe('M4');
  });
  it('1 semana de fatiga no descarga', () => {
    expect(planWeek(wk({ week_index: 3, fatigue_weeks: 1 })).phase).toBe('acumulacion');
  });
  it('con descarga hace <= 2 semanas no se repite: se baja 1 serie; con 3 semanas sí se descarga', () => {
    const recent = planWeek(wk({ week_index: 6, fatigue_weeks: 2, last_deload_week: 4, mesocycle_weeks: 8 }));
    expect(recent).toMatchObject({
      phase: 'acumulacion',
      rule: 'M4',
      volume_delta_sets: -1,
      rir_offset: 0,
      volume_factor: 1,
    });
    expect(recent.evidence).toEqual(['R-10', 'R-01']);
    expect(recent.justification).toContain('hubo una semana más suave (descarga) en la semana 4');
    expect(
      planWeek(wk({ week_index: 5, fatigue_weeks: 2, last_deload_week: 4, mesocycle_weeks: 8 })).volume_delta_sets,
    ).toBe(-1);
    expect(planWeek(wk({ week_index: 7, fatigue_weeks: 2, last_deload_week: 4, mesocycle_weeks: 8 })).phase).toBe(
      'descarga',
    );
  });
  it('la descarga planificada (M3) gana a la fatiga', () => {
    expect(planWeek(wk({ week_index: 5, fatigue_weeks: 2 })).rule).toBe('M3');
  });
});

describe('planWeek: acumulación (M2)', () => {
  it('con historial el volumen sube desde la 2ª semana del mesociclo; la 1ª no', () => {
    const w1 = planWeek(wk({ week_index: 1 }));
    expect(w1).toMatchObject({ phase: 'acumulacion', rule: 'M2', volume_delta_sets: 0, rir_offset: 0 });
    expect(w1.evidence).toEqual(['R-01']);
    expect(w1.justification).toBe('Semana 1 de acumulación; sin aumento de series todavía.');
    const w2 = planWeek(wk({ week_index: 2 }));
    expect(w2.volume_delta_sets).toBe(1);
    expect(w2.justification).toBe('Semana 2 de acumulación; +1 serie por grupo grande.');
  });
  it('sin historial ni descarga previa el primer aumento llega en la semana 4', () => {
    expect(planWeek(wk({ has_history: false, week_index: 3 })).volume_delta_sets).toBe(0);
    expect(planWeek(wk({ has_history: false, week_index: 4 })).volume_delta_sets).toBe(1);
  });
  it('sin historial pero con una descarga previa vale el criterio normal (semana 2 del mesociclo)', () => {
    expect(
      planWeek(wk({ has_history: false, week_index: 6, last_deload_week: 5, mesocycle_weeks: 8 })).volume_delta_sets,
    ).toBe(0);
    expect(
      planWeek(wk({ has_history: false, week_index: 7, last_deload_week: 5, mesocycle_weeks: 8 })).volume_delta_sets,
    ).toBe(1);
  });
  it('con historial y sin descarga previa NO se usa el retraso de la calibración', () => {
    expect(planWeek(wk({ has_history: true, week_index: 2, last_deload_week: null })).volume_delta_sets).toBe(1);
  });
  it('1 semana de fatiga detiene la subida y lo explica; antes de la 2ª semana solo dice "sin incremento"', () => {
    const f = planWeek(wk({ week_index: 3, fatigue_weeks: 1 }));
    expect(f.volume_delta_sets).toBe(0);
    expect(f.justification).toBe('Semana 3 de acumulación; con fatiga de 1 semana la cantidad de series no sube.');
    const early = planWeek(wk({ week_index: 1, fatigue_weeks: 1 }));
    expect(early.justification).toBe('Semana 1 de acumulación; sin aumento de series todavía.');
  });
  it('última semana antes de la descarga: RIR -1, salvo con cautela, y solo desde la 2ª semana del mesociclo', () => {
    const p = planWeek(wk({ week_index: 4 }));
    expect(p.rir_offset).toBe(-1);
    expect(p.justification).toBe(
      'Semana 4 de acumulación; +1 serie por grupo grande; última semana antes de la semana más suave (descarga): una repetición menos en reserva.',
    );
    expect(planWeek(wk({ week_index: 3 })).rir_offset).toBe(0);
    expect(planWeek(wk({ week_index: 4, cautious: true })).rir_offset).toBe(0);
    expect(planWeek(wk({ week_index: 4, cautious: true })).justification).not.toContain('RIR -1');
    // mesociclo de 3 semanas: la semana 2 (posición 2 = primer aumento) ya es la previa
    expect(planWeek(wk({ week_index: 2, mesocycle_weeks: 3 })).rir_offset).toBe(-1);
    // mesociclo de 2: la posición 1 es la previa pero aún no llega a la 2ª semana
    expect(planWeek(wk({ week_index: 1, mesocycle_weeks: 2 })).rir_offset).toBe(0);
  });
  it('no muta la entrada', () => {
    const i = wk({ week_index: 4 });
    const copy = { ...i };
    planWeek(i);
    expect(i).toEqual(copy);
  });
});

describe('weekIndexOf', () => {
  const start = '2026-03-02T00:00:00Z';
  it('la semana 1 es la de inicio; 7 días después empieza la 2', () => {
    expect(weekIndexOf(start, start)).toBe(1);
    expect(weekIndexOf(start, '2026-03-08T23:59:59Z')).toBe(1);
    expect(weekIndexOf(start, '2026-03-09T00:00:00Z')).toBe(2);
    expect(weekIndexOf(start, '2026-03-23T00:00:00Z')).toBe(4);
  });
  it('antes del inicio da 0 o negativo', () => {
    expect(weekIndexOf(start, '2026-03-01T00:00:00Z')).toBe(0);
    expect(weekIndexOf(start, '2026-02-01T00:00:00Z')).toBeLessThan(0);
  });
  it('si cualquiera de las fechas es inválida devuelve 1', () => {
    expect(weekIndexOf('nada', '2026-03-23T00:00:00Z')).toBe(1);
    expect(weekIndexOf(start, 'nada')).toBe(1);
    expect(weekIndexOf('nada', 'nada')).toBe(1);
  });
});

describe('weekState: reproducción del plan', () => {
  const st = (o: Partial<Parameters<typeof weekState>[0]> = {}) =>
    weekState({ week_index: 3, level: 1, cautious: false, a5_weeks: new Set<number>(), workout_weeks: [], ...o });
  it('has_history refleja si hay entrenamientos; la semana se normaliza (>=1, entera)', () => {
    expect(st({ workout_weeks: [] }).has_history).toBe(false);
    expect(st({ workout_weeks: [1] }).has_history).toBe(true);
    expect(st({ week_index: 0 }).week_index).toBe(1);
    expect(st({ week_index: 3.9 }).week_index).toBe(3);
  });
  it('un entrenamiento en la semana w cuenta como historial solo para semanas POSTERIORES', () => {
    // mesociclo de 1: con historial toda semana es descarga; sin historial, la 1 es calibración.
    expect(st({ week_index: 2, mesocycle_weeks: 1, workout_weeks: [1] }).last_deload_week).toBeNull();
    expect(st({ week_index: 2, mesocycle_weeks: 1, workout_weeks: [] }).last_deload_week).toBeNull();
    expect(st({ week_index: 2, mesocycle_weeks: 1, workout_weeks: [0] }).last_deload_week).toBe(1);
  });
  it('basta un entrenamiento anterior a la semana (no hacen falta todos)', () => {
    // meso 2, entrenos en semanas 1 y 3: en la semana 2 hay historial (el de la 1) y toca descarga.
    expect(st({ week_index: 3, mesocycle_weeks: 2, workout_weeks: [1, 3] }).last_deload_week).toBe(2);
  });
  it('las semanas con historial lejano se reproducen con tope de 104 semanas', () => {
    // Con historial desde la semana 0 y mesociclo de 5, solo se reproducen las 104 últimas: la primera
    // semana reproducida (96) cuenta desde 0 y es descarga, y de ahí cada 5 semanas.
    expect(st({ week_index: 200, workout_weeks: [0] }).last_deload_week).toBe(196);
  });
  it('fatiga: semanas seguidas con A5 que terminan en la semana actual o la anterior', () => {
    expect(st({ week_index: 5, a5_weeks: new Set([3, 4]) }).fatigue_weeks).toBe(2);
    expect(st({ week_index: 5, a5_weeks: new Set([5]) }).fatigue_weeks).toBe(1);
    expect(st({ week_index: 5, a5_weeks: new Set([2]) }).fatigue_weeks).toBe(0);
  });
});

describe('planNextRun', () => {
  const run = (date: string, minutes: number, distance_km?: number | null): RunLog => ({ date, minutes, distance_km });
  const plan = (o: Partial<RunPlanInput>) =>
    planNextRun({ today: '2026-03-31', history: [], strength_volume_increasing: false, pain_lower_body: false, ...o });

  it('C4: sin carreras en la ventana empieza con 20 min y sin distancia', () => {
    const p = plan({});
    expect(p).toMatchObject({ rule: 'C4', max_distance_km: null, max_minutes: 20 });
    expect(p.evidence).toEqual(['R-12']);
    expect(p.justification).toContain('Sin carreras en los últimos 30 días: empieza con 20 minutos');
  });
  it('ventana inclusiva de 30 días: 30 entra, 31 no; las fechas futuras no cuentan', () => {
    expect(plan({ history: [run('2026-03-01', 30)] }).rule).toBe('C1'); // 30 días
    expect(plan({ history: [run('2026-02-28', 30)] }).rule).toBe('C4'); // 31 días
    expect(plan({ history: [run('2026-03-31', 30)] }).rule).toBe('C1'); // hoy
    expect(plan({ history: [run('2026-04-01', 30)] }).rule).toBe('C4'); // mañana
  });
  it('las fechas con hora se leen por su día; el calendario real (meses y bisiestos) se respeta', () => {
    expect(plan({ history: [run('2026-03-30T22:10:00Z', 30)] }).rule).toBe('C1');
    // 28 días de febrero 2026: del 1 de febrero al 1 de marzo hay 28 días
    expect(plan({ today: '2026-03-01', history: [run('2026-02-01', 30)] }).rule).toBe('C1');
    // 2024 es bisiesto: del 30 de enero al 1 de marzo hay 31 días (fuera); del 31 de enero hay 30 (dentro)
    expect(plan({ today: '2024-03-01', history: [run('2024-01-30', 30)] }).rule).toBe('C4');
    expect(plan({ today: '2024-03-01', history: [run('2024-01-31', 30)] }).rule).toBe('C1');
    // 31 días de marzo
    expect(plan({ today: '2026-04-01', history: [run('2026-03-01', 30)] }).rule).toBe('C4');
  });
  it('C1: +10 % sobre la más larga de la ventana, con distancia redondeada a 0,1 km y minutos al entero', () => {
    const p = plan({ history: [run('2026-03-20', 30, 10), run('2026-03-25', 25, 5.3)] });
    expect(p).toMatchObject({ rule: 'C1', max_distance_km: 11, max_minutes: 33 });
    expect(p.evidence).toEqual(['R-12']);
    expect(p.justification).toBe('Tu carrera más larga de 30 días fue 10 km (30 min): aumento máximo de 10 %.');
    const q = plan({ history: [run('2026-03-25', 25, 5.3)] });
    expect(q.max_distance_km).toBe(5.8); // 5,83
    expect(q.max_minutes).toBe(28); // 27,5
    expect(q.justification).toContain('5,3 km (25 min)');
  });
  it('las carreras fuera de la ventana no cuentan para "la más larga"', () => {
    const p = plan({ history: [run('2026-01-01', 90, 20), run('2026-03-25', 30, 5)] });
    expect(p.max_minutes).toBe(33);
    expect(p.max_distance_km).toBe(5.5);
  });
  it('sin distancia usable (null, ausente, 0 o negativa) no hay tope de distancia y el texto solo cita minutos', () => {
    for (const d of [null, undefined, 0, -3]) {
      const p = plan({ history: [run('2026-03-25', 30, d)] });
      expect(p.max_distance_km).toBeNull();
      expect(p.justification).toContain('fue 30 min:');
    }
    // una carrera con distancia y otra sin: usa la que tiene
    expect(plan({ history: [run('2026-03-25', 30, 0), run('2026-03-26', 20, 4)] }).max_distance_km).toBe(4.4);
  });
  it('C2: con fuerza en aumento la carrera no crece (100 %)', () => {
    const p = plan({ strength_volume_increasing: true, history: [run('2026-03-25', 30, 10)] });
    expect(p).toMatchObject({ rule: 'C2', max_distance_km: 10, max_minutes: 30 });
    expect(p.evidence).toEqual(['R-11']);
    expect(p.justification).toContain('máximo igual a tu más larga (10 km (30 min))');
  });
  it('C3: con dolor de tren inferior baja al 80 % y manda sobre la fuerza', () => {
    const p = plan({ pain_lower_body: true, strength_volume_increasing: true, history: [run('2026-03-25', 30, 10)] });
    expect(p).toMatchObject({ rule: 'C3', max_distance_km: 8, max_minutes: 24 });
    expect(p.evidence).toEqual(['R-12']);
    expect(p.justification).toContain('máximo 80 % de tu carrera más larga');
  });
  it('C4 manda sobre el dolor cuando no hay carreras', () => {
    expect(plan({ pain_lower_body: true }).rule).toBe('C4');
  });
});
