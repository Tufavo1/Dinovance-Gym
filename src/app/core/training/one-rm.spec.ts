import type { Exercise } from '../models';
import { exerciseEffortMetrics } from '../analysis/effort-metrics';
import type { ExerciseSession } from '../progression/progression';
import { adviseLoad, type LoadAthlete } from './load-advisor';
import {
  MANUAL_1RM_MAX_AGE_WEEKS,
  isRecentManualOneRm,
  percentOfOneRm,
  resolveOneRm,
  type ManualOneRm,
} from './one-rm';
import { loadFor } from './strength-math';

const TODAY = '2026-12-20';
const manual = (kg: number, measured_on: string): ManualOneRm => ({ kg, measured_on });

describe('1RM manual', () => {
  it('vale hasta 12 semanas; después, o con fechas futuras o datos inválidos, se ignora', () => {
    expect(MANUAL_1RM_MAX_AGE_WEEKS).toBe(12);
    expect(isRecentManualOneRm(manual(100, '2026-12-20'), TODAY)).toBe(true);
    expect(isRecentManualOneRm(manual(100, '2026-09-27'), TODAY)).toBe(true); // 84 días exactos
    expect(isRecentManualOneRm(manual(100, '2026-09-26'), TODAY)).toBe(false);
    expect(isRecentManualOneRm(manual(100, '2027-01-01'), TODAY)).toBe(false);
    expect(isRecentManualOneRm(manual(0, '2026-12-01'), TODAY)).toBe(false);
    expect(isRecentManualOneRm(manual(Number.NaN, '2026-12-01'), TODAY)).toBe(false);
    expect(isRecentManualOneRm(null, TODAY)).toBe(false);
  });

  it('resolveOneRm: manual reciente gana al estimado; si no, el estimado; si no hay nada, null', () => {
    const map = new Map([
      ['a', manual(120, '2026-12-01')],
      ['old', manual(150, '2026-01-01')],
    ]);
    expect(resolveOneRm('a', map, 100, TODAY)).toEqual({ kg: 120, source: 'manual', measured_on: '2026-12-01' });
    expect(resolveOneRm('old', map, 100, TODAY)).toEqual({ kg: 100, source: 'estimado' });
    expect(resolveOneRm('b', map, 90, TODAY)).toEqual({ kg: 90, source: 'estimado' });
    expect(resolveOneRm('b', undefined, null, TODAY)).toBeNull();
    expect(resolveOneRm('old', map, null, TODAY)).toBeNull();
  });

  it('percentOfOneRm redondea al entero y no inventa con datos faltantes', () => {
    expect(percentOfOneRm(80, 100)).toBe(80);
    expect(percentOfOneRm(77.5, 100)).toBe(78);
    expect(percentOfOneRm(80, null)).toBeNull();
    expect(percentOfOneRm(80, 0)).toBeNull();
  });
});

describe('adviseLoad con 1RM manual', () => {
  const squat = {
    id: 's',
    name: 'Barbell Squat',
    equipment: 'barbell',
    category: 'strength',
    primary_muscles: ['quadriceps'],
    secondary_muscles: [],
  } as unknown as Exercise;
  const athlete: LoadAthlete = {
    bodyweightKg: 80,
    gender: 'masculino',
    rank: 1,
    beginner: false,
    senior: false,
    cautious: false,
  };
  const target = { reps_min: 6, reps_max: 8 };

  it('usa el manual reciente como referencia y lo declara', () => {
    const a = adviseLoad(squat, target, athlete, { manualOneRm: manual(150, '2026-12-10'), today: TODAY });
    expect(a.source).toBe('manual');
    expect(a.basis).toBe('manual');
    const expected = Math.round((loadFor(150, 8, 1) * 0.95) / 2.5) * 2.5;
    expect(a.kg).toBe(expected);
  });

  it('un 1RM manual mayor sugiere más carga que uno menor', () => {
    const lo = adviseLoad(squat, target, athlete, { manualOneRm: manual(100, '2026-12-10'), today: TODAY });
    const hi = adviseLoad(squat, target, athlete, { manualOneRm: manual(160, '2026-12-10'), today: TODAY });
    expect(hi.kg!).toBeGreaterThan(lo.kg!);
  });

  it('vencido o ausente: usa el estimado de siempre', () => {
    const base = adviseLoad(squat, target, athlete);
    const old = adviseLoad(squat, target, athlete, { manualOneRm: manual(200, '2026-01-01'), today: TODAY });
    expect(old.kg).toBe(base.kg);
    expect(old.source).toBe('estimado');
    expect(base.source).toBe('estimado');
  });

  it('no cambia ejercicios con peso corporal', () => {
    const pushup = { ...squat, name: 'Push-Up', equipment: 'body only' } as Exercise;
    const a = adviseLoad(pushup, target, athlete, { manualOneRm: manual(100, '2026-12-10'), today: TODAY });
    expect(a.kg).toBeNull();
  });
});

describe('% de 1RM en el análisis de esfuerzo', () => {
  const session: ExerciseSession = {
    workoutId: '1',
    date: '2026-12-18T12:00:00Z',
    unit: 'kg',
    sets: [{ reps: 5, load: 80, rir: 2 }],
  };

  it('con 1RM manual reciente, el % se calcula contra él', () => {
    const m = new Map([['x', manual(100, '2026-12-01')]]);
    const r = exerciseEffortMetrics([session], [], 'total', new Set(), { exerciseId: 'x', map: m });
    expect(r.strength?.oneRm).toEqual({ kg: 100, source: 'manual', percentOfLoad: 80 });
  });

  it('sin manual usa el estimado; sin mapa no agrega nada', () => {
    const r = exerciseEffortMetrics([session], [], 'total', new Set(), { exerciseId: 'x', map: new Map() });
    expect(r.strength?.oneRm?.source).toBe('estimado');
    expect(exerciseEffortMetrics([session], [], 'total').strength?.oneRm).toBeNull();
  });
});
