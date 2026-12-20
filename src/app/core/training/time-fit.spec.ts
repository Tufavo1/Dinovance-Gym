import type { Exercise } from '../models';
import { estimateMinutesFor } from '../routine/estimate';
import { SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import { fitToTime, type FitItem } from './time-fit';

const CATALOG = new Map<string, Exercise>(SYNTHETIC_CATALOG.map((e) => [e.id, e]));
const mkItem = (name: string, sets: number, reps = 10, rest = 90): FitItem => ({
  exercise_id: SYNTHETIC_CATALOG.find((e) => e.name === name)!.id,
  sets,
  reps_min: reps,
  reps_max: reps,
  rest_seconds: rest,
  notes: null,
});
const day = () => ({
  exercises: [
    mkItem('Dumbbell Bench Press', 4, 8, 150),
    mkItem('Wide-Grip Lat Pulldown', 4, 10, 120),
    mkItem('Hack Squat', 3, 10, 120),
    mkItem('Leg Extensions', 3, 12, 60),
    mkItem('Barbell Curl', 3, 12, 60),
    mkItem('Crunches', 3, 15, 60),
  ],
});
const total = (d: { exercises: FitItem[] }) => estimateMinutesFor(d.exercises, CATALOG);
const opts = { catalog: CATALOG };

describe('fitToTime', () => {
  it('si cabe, no cambia nada y descuenta la movilidad', () => {
    const d = day();
    const r = fitToTime(d, total(d) + 11, opts);
    expect(r.items).toEqual(d.exercises);
    expect(r.removed).toEqual([]);
    expect(r.reducedSets).toEqual([]);
    expect(r.fits).toBe(true);
    expect(r.explanation[0]).toContain('11 min de movilidad');
  });

  it('sin la movilidad descontada no cabría: el descuento fuerza el recorte', () => {
    const d = day();
    const r = fitToTime(d, total(d), opts);
    expect(r.reducedSets.length + r.removed.length).toBeGreaterThan(0);
    expect(r.estimatedMinutes).toBeLessThanOrEqual(total(d) - 11);
  });

  it('primero baja series de los aislamientos del final (mínimo 2)', () => {
    const d = day();
    const r = fitToTime(d, total(d) + 11 - 5, opts);
    expect(r.removed).toEqual([]);
    for (const x of r.reducedSets) {
      expect(x.to).toBeGreaterThanOrEqual(2);
      expect(['Leg_Extensions', 'Barbell_Curl', 'Crunches']).toContain(x.exercise_id);
    }
    // El del final se recorta antes que el anterior.
    const last = r.items.find((e) => e.exercise_id === 'Crunches')!;
    expect(last.sets).toBeLessThanOrEqual(r.items.find((e) => e.exercise_id === 'Leg_Extensions')!.sets);
  });

  it('nunca quita el primer compuesto principal ni deja un músculo sin trabajo, y baja a 2 series los demás', () => {
    const d = day();
    const r = fitToTime(d, 20, opts);
    const ids = r.items.map((e) => e.exercise_id);
    expect(ids[0]).toBe('Dumbbell_Bench_Press');
    expect(r.items[0].sets).toBe(4);
    const muscles = new Set(r.items.flatMap((e) => CATALOG.get(e.exercise_id)!.primary_muscles));
    for (const m of ['chest', 'lats', 'quadriceps', 'biceps', 'abdominals']) {
      const needed = d.exercises.some((e) => CATALOG.get(e.exercise_id)!.primary_muscles[0] === m);
      if (needed) expect(muscles.has(m), m).toBe(true);
    }
    expect(r.fits).toBe(false);
    expect(r.explanation.at(-1)).toContain('es lo mínimo');
  });

  it('quita un aislamiento solo si otro ejercicio cubre ese músculo', () => {
    const d = {
      exercises: [
        mkItem('Hack Squat', 4, 10, 150),
        mkItem('Leg Extensions', 3, 12, 60),
        mkItem('Barbell Curl', 3, 12, 60),
      ],
    };
    const r = fitToTime(d, 22, opts);
    // Bíceps solo lo trabaja el curl: se conserva. Cuádriceps lo cubre la sentadilla: la extensión puede salir.
    expect(r.items.some((e) => e.exercise_id === 'Barbell_Curl')).toBe(true);
    expect(r.items.some((e) => e.exercise_id === 'Hack_Squat')).toBe(true);
  });

  it('propiedad: nunca aumenta series ni el tiempo, es determinista y no muta la entrada', () => {
    for (const avail of [15, 25, 35, 45, 60, 90, 200]) {
      const d = day();
      const before = JSON.stringify(d);
      const r = fitToTime(d, avail, opts);
      expect(JSON.stringify(d)).toBe(before);
      expect(fitToTime(day(), avail, opts)).toEqual(r);
      expect(r.estimatedMinutes).toBeLessThanOrEqual(total(d));
      for (const e of r.items)
        expect(e.sets).toBeLessThanOrEqual(d.exercises.find((x) => x.exercise_id === e.exercise_id)!.sets);
      if (r.fits) expect(r.estimatedMinutes).toBeLessThanOrEqual(avail - 11);
    }
  });

  it('recorta el set_plan junto con las series', () => {
    const d = day();
    d.exercises[5] = {
      ...d.exercises[5],
      set_plan: [{ kind: 'efectiva' }, { kind: 'efectiva' }, { kind: 'efectiva' }, { kind: 'drop' }],
    };
    const r = fitToTime(d, total(d) + 11 - 5, opts);
    const crunch = r.items.find((e) => e.exercise_id === 'Crunches')!;
    expect(crunch.set_plan?.filter((s) => s.kind === 'efectiva').length).toBe(crunch.sets);
    expect(crunch.set_plan?.some((s) => s.kind === 'drop')).toBe(true);
  });
});
