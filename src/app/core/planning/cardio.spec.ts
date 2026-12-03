import { planNextRun, type RunLog, type RunPlanInput } from './cardio';

/** Carrera (fase 7). Hoy = 2026-06-30. Datos sintéticos. */
const TODAY = '2026-06-30';
const run = (date: string, minutes: number, distance_km?: number | null, rpe?: number | null): RunLog => ({
  date,
  minutes,
  distance_km,
  rpe,
});
const plan = (history: RunLog[], o: Partial<RunPlanInput> = {}) =>
  planNextRun({ today: TODAY, history, strength_volume_increasing: false, pain_lower_body: false, ...o });

describe('C1 (R-12) tope de +10 % sobre la carrera más larga de 30 días', () => {
  it('1,10 × la carrera más larga reciente, redondeada a 0,1 km', () => {
    const p = plan([run('2026-06-20', 40, 7.3), run('2026-06-25', 30, 5)]);
    expect(p.max_distance_km).toBe(8); // 8,03
    expect(plan([run('2026-06-20', 50, 9.4)]).max_distance_km).toBe(10.3); // 10,34
    expect(p.rule).toBe('C1');
    expect(p.evidence).toContain('R-12');
    expect(p.justification).toMatch(/7[,.]3/);
    expect(p.justification).toMatch(/10 ?%/);
  });

  it('excluye carreras anteriores a 30 días y fechas futuras', () => {
    const p = plan([
      run('2026-05-10', 90, 15), // más antigua: fuera
      run('2026-07-10', 90, 20), // futura: fuera
      run('2026-06-20', 40, 7.3),
    ]);
    expect(p.max_distance_km).toBe(8);
  });

  it('sin distancias usa minutos: 1,10 × la más larga y distancia null', () => {
    const p = plan([run('2026-06-20', 47), run('2026-06-25', 30)]);
    expect(p.max_distance_km).toBeNull();
    expect(p.max_minutes).toBe(52); // 51,7
    expect(p.rule).toBe('C1');
    expect(p.justification).toMatch(/47/);
  });

  it('con distancia también informa max_minutes como entero', () => {
    const p = plan([run('2026-06-20', 47, 7.3)]);
    expect(Number.isInteger(p.max_minutes)).toBe(true);
  });
});

describe('C1 ventana inclusiva [hoy - 30 días, hoy]', () => {
  it('el día -30 entra', () => {
    expect(plan([run('2026-05-31', 50, 7.3)]).max_distance_km).toBe(8);
  });

  it('el día -31 no entra (sin carreras en ventana: C4)', () => {
    const p = plan([run('2026-05-30', 50, 7.3)]);
    expect(p.rule).toBe('C4');
    expect(p.max_minutes).toBe(20);
    expect(p.max_distance_km).toBeNull();
  });

  it('hoy entra', () => {
    expect(plan([run(TODAY, 50, 7.3)]).max_distance_km).toBe(8);
  });

  it('todas fuera de la ventana (antiguas o futuras): C4', () => {
    const p = plan([run('2026-03-01', 90, 15), run('2026-07-05', 60, 10)]);
    expect(p.rule).toBe('C4');
    expect(p.max_minutes).toBe(20);
    expect(p.max_distance_km).toBeNull();
  });
});

describe('C1 historial mixto (con y sin distancia)', () => {
  it('la distancia usa solo carreras con distancia; los minutos usan todas', () => {
    const p = plan([run('2026-06-20', 40), run('2026-06-25', 30, 5)]);
    expect(p.max_distance_km).toBe(5.5); // 1,1 × 5 km
    expect(p.max_minutes).toBe(44); // 1,1 × 40 min (la más larga de todas)
  });
});

describe('C2 (R-11) fuerza en aumento: no se permite aumento de carrera', () => {
  it('max = la carrera más larga previa (x1,0)', () => {
    const p = plan([run('2026-06-20', 47, 7.3)], { strength_volume_increasing: true });
    expect(p.max_distance_km).toBe(7.3);
    expect(p.max_minutes).toBe(47);
    expect(p.rule).toBe('C2');
    expect(p.evidence).toContain('R-11');
    expect(p.justification).toMatch(/fuerza/i);
  });

  it('sin distancias aplica a minutos', () => {
    const p = plan([run('2026-06-20', 47)], { strength_volume_increasing: true });
    expect(p.max_distance_km).toBeNull();
    expect(p.max_minutes).toBe(47);
  });
});

describe('C3 dolor de tren inferior', () => {
  it('max = 0,8 × la más larga y recomienda no progresar', () => {
    const p = plan([run('2026-06-20', 50, 8)], { pain_lower_body: true });
    expect(p.max_distance_km).toBe(6.4);
    expect(p.max_minutes).toBe(40);
    expect(p.rule).toBe('C3');
    expect(p.justification).toMatch(/no progres/i);
  });

  it('el dolor prevalece sobre fuerza en aumento (seguridad primero)', () => {
    const p = plan([run('2026-06-20', 50, 8)], { pain_lower_body: true, strength_volume_increasing: true });
    expect(p.max_distance_km).toBe(6.4);
    expect(p.rule).toBe('C3');
  });
});

describe('C4 sin historial', () => {
  it('inicio conservador de 20 minutos, sin distancia', () => {
    const p = plan([]);
    expect(p.max_minutes).toBe(20);
    expect(p.max_distance_km).toBeNull();
    expect(p.rule).toBe('C4');
    expect(p.justification).toMatch(/20/);
  });
});

describe('determinismo', () => {
  it('misma entrada, misma salida, sin mutar', () => {
    const history = Object.freeze([Object.freeze(run('2026-06-20', 47, 7.3))]) as unknown as RunLog[];
    const input: RunPlanInput = { today: TODAY, history, strength_volume_increasing: false, pain_lower_body: false };
    expect(planNextRun(input)).toEqual(planNextRun(input));
    expect(history).toHaveLength(1);
  });
});
