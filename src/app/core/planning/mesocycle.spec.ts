import { planWeek, type WeekInput } from './mesocycle';

/**
 * Mesociclo (fase 7). Datos sintéticos. Interpretación asumida: una descarga planificada cae en la
 * semana W cuando W - (last_deload_week ?? 0) = mesocycle_weeks (con 5: semanas 5, 10, 15...).
 */
const base: WeekInput = {
  week_index: 1,
  has_history: true,
  level: 1,
  cautious: false,
  mesocycle_weeks: 5,
  fatigue_weeks: 0,
  last_deload_week: null,
};
const w = (o: Partial<WeekInput>) => planWeek({ ...base, ...o });

describe('M1 calibración (sin historial)', () => {
  it.each([1, 2])('semana %i: calibracion, sin cambios de volumen ni de RIR', (week) => {
    const p = w({ week_index: week, has_history: false });
    expect(p.phase).toBe('calibracion');
    expect(p.rule).toBe('M1');
    expect(p.week).toBe(week);
    expect(p.volume_delta_sets).toBe(0);
    expect(p.rir_offset).toBe(0);
    expect(p.volume_factor).toBe(1);
    expect(p.justification).toMatch(new RegExp(`semana ${week}`, 'i'));
    expect(p.justification).toMatch(/calibraci/i);
  });

  it('nunca descarga en calibración, ni con fatiga ni con mesociclo corto', () => {
    const p = w({ week_index: 2, has_history: false, fatigue_weeks: 3, mesocycle_weeks: 2 });
    expect(p.phase).toBe('calibracion');
    expect(p.volume_factor).toBe(1);
  });
});

describe('M1/M2 sin historial: la calibración cuenta dentro del primer mesociclo', () => {
  const nh = (o: Partial<WeekInput>) => w({ has_history: false, ...o });

  it('semana 3: acumulación con delta 0', () => {
    const p = nh({ week_index: 3 });
    expect(p.phase).toBe('acumulacion');
    expect(p.volume_delta_sets).toBe(0);
    expect(p.rir_offset).toBe(0);
  });

  it('semana 4: +1 serie y última semana antes de la descarga (RIR -1)', () => {
    const p = nh({ week_index: 4 });
    expect(p.phase).toBe('acumulacion');
    expect(p.volume_delta_sets).toBe(1);
    expect(p.rir_offset).toBe(-1);
  });

  it('semana 4 en cautela: RIR sin cambio', () => {
    expect(nh({ week_index: 4, cautious: true }).rir_offset).toBe(0);
  });

  it('semana 5: descarga planificada', () => {
    expect(nh({ week_index: 5 }).phase).toBe('descarga');
  });
});

describe('M2 acumulación', () => {
  it('semana 1 de acumulación: sin incremento todavía', () => {
    const p = w({ week_index: 1 });
    expect(p.phase).toBe('acumulacion');
    expect(p.rule).toBe('M2');
    expect(p.volume_delta_sets).toBe(0);
    expect(p.rir_offset).toBe(0);
    expect(p.volume_factor).toBe(1);
  });

  it.each([2, 3])('semana %i: +1 serie por grupo grande con fatiga 0', (week) => {
    const p = w({ week_index: week });
    expect(p.phase).toBe('acumulacion');
    expect(p.volume_delta_sets).toBe(1);
    expect(p.rir_offset).toBe(0);
    expect(p.justification).toMatch(new RegExp(`semana ${week}`, 'i'));
    expect(p.evidence).toContain('R-01');
  });

  it('con fatigue_weeks = 1 el volumen no sube', () => {
    const p = w({ week_index: 3, fatigue_weeks: 1 });
    expect(p.phase).toBe('acumulacion');
    expect(p.volume_delta_sets).toBe(0);
    expect(p.justification).toMatch(/fatiga/i);
  });

  it('última semana antes de la descarga planificada: RIR -1', () => {
    const p = w({ week_index: 4 });
    expect(p.phase).toBe('acumulacion');
    expect(p.rir_offset).toBe(-1);
  });

  it('en cautela esa semana no baja el RIR', () => {
    expect(w({ week_index: 4, cautious: true }).rir_offset).toBe(0);
  });

  it('tras una descarga (semana 5), la semana 9 es la última antes de la siguiente: RIR -1', () => {
    expect(w({ week_index: 9, last_deload_week: 5 }).rir_offset).toBe(-1);
  });
});

describe('M3 descarga planificada (R-10)', () => {
  it('al cumplirse mesocycle_weeks desde el inicio: descarga', () => {
    const p = w({ week_index: 5 });
    expect(p.phase).toBe('descarga');
    expect(p.rule).toBe('M3');
    expect(p.volume_factor).toBeGreaterThanOrEqual(0.5);
    expect(p.volume_factor).toBeLessThanOrEqual(0.6);
    expect(p.rir_offset).toBe(2);
    expect(p.volume_delta_sets).toBe(0);
    expect(p.evidence).toContain('R-10');
    expect(p.justification).toMatch(/semana 5/i);
    expect(p.justification).toMatch(/descarga/i);
  });

  it('también se cuenta desde la última descarga', () => {
    const p = w({ week_index: 10, last_deload_week: 5 });
    expect(p.phase).toBe('descarga');
    expect(p.rule).toBe('M3');
  });

  it('dura 1 semana: la siguiente vuelve a acumulación con delta 0', () => {
    const p = w({ week_index: 6, last_deload_week: 5 });
    expect(p.phase).toBe('acumulacion');
    expect(p.volume_delta_sets).toBe(0);
    expect(p.volume_factor).toBe(1);
    expect(p.rir_offset).toBe(0);
  });

  it('la descarga planificada también aplica a nivel 0 y a cautela', () => {
    expect(w({ week_index: 5, level: 0, cautious: true }).phase).toBe('descarga');
  });
});

describe('M4 descarga reactiva', () => {
  it('fatigue_weeks >= 2 fuerza descarga aunque no toque', () => {
    const p = w({ week_index: 3, fatigue_weeks: 2 });
    expect(p.phase).toBe('descarga');
    expect(p.rule).toBe('M4');
    expect(p.volume_factor).toBeGreaterThanOrEqual(0.5);
    expect(p.volume_factor).toBeLessThanOrEqual(0.6);
    expect(p.volume_delta_sets).toBe(0);
    expect(p.rir_offset).toBe(2);
    expect(p.evidence).toContain('R-10');
    expect(p.justification).toMatch(/fatiga/i);
    expect(p.justification).toMatch(/semana 3/i);
  });

  it('si hubo descarga hace 1 semana: acumulación con delta -1 y justificación', () => {
    const p = w({ week_index: 3, fatigue_weeks: 2, last_deload_week: 2 });
    expect(p.phase).toBe('acumulacion');
    expect(p.rule).toBe('M4');
    expect(p.volume_delta_sets).toBe(-1);
    expect(p.rir_offset).toBe(0);
    expect(p.evidence).toContain('R-01');
    expect(p.justification).toMatch(/semana más suave/i);
    expect(p.justification).toMatch(/fatiga/i);
  });

  it('si la descarga fue hace 2 semanas (límite): también acumulación con delta -1', () => {
    const p = w({ week_index: 4, fatigue_weeks: 3, last_deload_week: 2 });
    expect(p.phase).toBe('acumulacion');
    expect(p.volume_delta_sets).toBe(-1);
  });

  it('si la descarga fue hace 3 semanas: descarga reactiva', () => {
    expect(w({ week_index: 5, fatigue_weeks: 2, last_deload_week: 2 }).phase).toBe('descarga');
  });
});

describe('M5 determinismo', () => {
  it('misma entrada, misma salida, sin mutar la entrada', () => {
    const input = Object.freeze({ ...base, week_index: 4, fatigue_weeks: 1 });
    expect(planWeek(input)).toEqual(planWeek(input));
    expect(input).toEqual({ ...base, week_index: 4, fatigue_weeks: 1 });
  });

  it('todo plan trae semana, regla, justificación y evidencia', () => {
    for (const o of [{}, { week_index: 5 }, { has_history: false }, { fatigue_weeks: 2, week_index: 3 }]) {
      const p = w(o);
      expect(p.rule.length).toBeGreaterThan(0);
      expect(p.justification.length).toBeGreaterThan(10);
      expect(p.evidence.length).toBeGreaterThan(0);
    }
  });
});
