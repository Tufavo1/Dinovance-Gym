import type { Exercise } from '../models';
import type { StoredRoutine } from '../routine.service';
import { storedToEditable, storedToPlanDays } from './stored-routine';

const ex = (id: string, o: Partial<Exercise> = {}): Exercise => ({
  id,
  name: id,
  category: 'strength',
  level: 'beginner',
  force_type: 'push',
  mechanic: 'compound',
  equipment: 'machine',
  primary_muscles: ['chest'],
  secondary_muscles: [],
  instructions: [],
  images: [],
  ...o,
});
const CATALOG = new Map(
  [
    ex('press'),
    ex('curl', { primary_muscles: ['biceps'], mechanic: 'isolation' }),
    ex('run', { category: 'cardio' }),
  ].map((e) => [e.id, e]),
);

const STORED: StoredRoutine = {
  id: 'r1',
  name: 'Mi rutina',
  goal: 'ganar_musculo',
  place: 'smartfit',
  notes: 'Rutina creada por ti.\nAviso: algo',
  is_active: false,
  days_per_week: 2,
  created_at: '2026-01-01T00:00:00Z',
  routine_days: [
    {
      id: 'd2',
      day_index: 2,
      name: 'Día 2 · Brazos',
      estimated_minutes: 40,
      objective: null,
      routine_exercises: [
        {
          id: 'e3',
          exercise_id: 'curl',
          position: 1,
          sets: 3,
          reps_min: 10,
          reps_max: 12,
          rest_seconds: 60,
          notes: null,
          rir_min: 2,
          rir_max: 3,
          tempo: null,
          rationale: null,
          prescription: null,
        },
      ],
    },
    {
      id: 'd1',
      day_index: 1,
      name: 'Día 1 · Pecho',
      estimated_minutes: 55,
      objective: 'Fuerza',
      routine_exercises: [
        {
          id: 'e2',
          exercise_id: 'curl',
          position: 2,
          sets: 3,
          reps_min: 8,
          reps_max: 10,
          rest_seconds: 90,
          notes: 'Codos pegados',
          rir_min: 1,
          rir_max: 1,
          tempo: '2-0-1',
          rationale: 'porque sí',
          prescription: {
            role: 'aislamiento',
            set_plan: [
              { kind: 'efectiva', reps: [8, 10], rir: 1, rest_sec: 90, counts_as_volume: true },
              { kind: 'drop', reps: [6, 12], rir: 1, load_pct: 0.75, rest_sec: 0, counts_as_volume: false },
            ],
            rir_target: [1, 1],
            rule_ids: ['R-04', 'R-08'],
            engine_version: '2.0.0',
          },
        },
        {
          id: 'e1',
          exercise_id: 'press',
          position: 1,
          sets: 4,
          reps_min: 5,
          reps_max: 8,
          rest_seconds: 150,
          notes: null,
          rir_min: 2,
          rir_max: 3,
          prescription: null,
        },
      ],
    },
  ],
};

describe('storedToEditable', () => {
  const r = storedToEditable(STORED);

  it('ordena días y ejercicios y conserva el id de cada día', () => {
    expect(r.days.map((d) => [d.dayId, d.day_index])).toEqual([
      ['d1', 1],
      ['d2', 2],
    ]);
    expect(r.days[0].exercises.map((e) => e.exercise_id)).toEqual(['press', 'curl']);
  });

  it('conserva nombre, objetivo, lugar, notas, minutos y el objetivo del día', () => {
    expect(r).toMatchObject({ name: 'Mi rutina', goal: 'ganar_musculo', place: 'smartfit', days_per_week: 2 });
    expect(r.notes).toEqual(['Rutina creada por ti.', 'Aviso: algo']);
    expect(r.days[0]).toMatchObject({ name: 'Día 1 · Pecho', estimated_minutes: 55, objective: 'Fuerza' });
    expect('objective' in r.days[1]).toBe(false);
  });

  it('conserva RIR, notas, tempo, justificación y la prescripción con su drop set', () => {
    const curl = r.days[0].exercises[1];
    expect(curl).toMatchObject({
      notes: 'Codos pegados',
      rir_min: 1,
      rir_max: 1,
      tempo: '2-0-1',
      rationale: 'porque sí',
      role: 'aislamiento',
      rir_target: [1, 1],
      rule_ids: ['R-04', 'R-08'],
    });
    expect(curl.set_plan?.map((s) => s.kind)).toEqual(['efectiva', 'drop']);
    expect(r.days[0].exercises[0].role).toBeUndefined(); // sin prescripción guardada no se inventa una
  });

  it('no comparte referencias con la rutina guardada', () => {
    r.days[0].exercises[1].set_plan![0].reps[0] = 99;
    expect(STORED.routine_days[1].routine_exercises[0].prescription!.set_plan[0].reps[0]).toBe(8);
  });

  it('una rutina sin notas queda con la lista vacía', () => {
    expect(storedToEditable({ ...STORED, notes: null }).notes).toEqual([]);
  });
});

describe('storedToPlanDays', () => {
  const { days, missing } = storedToPlanDays(STORED, CATALOG);

  it('devuelve los días ordenados con su id y los ejercicios como PlanItem', () => {
    expect(days.map((d) => d.dayId)).toEqual(['d1', 'd2']);
    expect(days[0].items.map((i) => i.exercise.id)).toEqual(['press', 'curl']);
    expect(missing).toEqual([]);
  });

  it('el RIR fijo es "elegido" y un rango se deja al generador; el drop set sale del plan de series', () => {
    const [press, curl] = days[0].items;
    expect(curl).toMatchObject({ rir: 1, drop: true, notes: 'Codos pegados', sets: 3, reps_min: 8 });
    expect(press).toMatchObject({ rir: null, drop: false, rest_seconds: 150 });
  });

  it('sin función de recomendación, lo recomendado es lo guardado; con ella, lo que devuelva', () => {
    expect(days[0].items[0].recommended).toEqual({ sets: 4, reps_min: 5, reps_max: 8, rest_seconds: 150 });
    const custom = storedToPlanDays(STORED, CATALOG, () => ({ sets: 2, reps_min: 6, reps_max: 9, rest_seconds: 75 }));
    expect(custom.days[0].items[0].recommended.sets).toBe(2);
  });

  it('un ejercicio que el catálogo no tiene se informa en "missing" (no se pierde en silencio)', () => {
    const partial = storedToPlanDays(STORED, new Map([['press', CATALOG.get('press')!]]));
    expect(partial.missing).toEqual(['curl', 'curl']);
    expect(partial.days[0].items.map((i) => i.exercise.id)).toEqual(['press']);
  });

  it('cardio y trabajo por tiempo no llevan RIR ni drop', () => {
    const cardio: StoredRoutine = {
      ...STORED,
      routine_days: [
        {
          ...STORED.routine_days[0],
          routine_exercises: [
            { ...STORED.routine_days[0].routine_exercises[0], exercise_id: 'run', rir_min: 2, rir_max: 2 },
          ],
        },
      ],
    };
    const item = storedToPlanDays(cardio, CATALOG).days[0].items[0];
    expect(item.rir).toBeNull();
    expect(item.drop).toBe(false);
  });
});
