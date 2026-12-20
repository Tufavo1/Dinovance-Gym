import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import { SYNTHETIC_PROFILES } from '../testing/synthetic-profiles';
import { generateRoutine, type GeneratedRoutine } from '../routine/generator';
import { validatePlan, type SafetyContext } from '../safety/validate';
import { applyWeeklyPlan, type ApplyContext } from './weekly-apply';
import type { ExerciseRecommendation, MuscleRecommendation, WeeklyRecommendations } from './weekly-plan';
import { exerciseKey, muscleKey, FORBIDDEN_SYMBOLS } from './weekly-summary';

const CATALOG = new Map(SYNTHETIC_CATALOG.map((e) => [e.id, e]));
const profile =
  SYNTHETIC_PROFILES.find((p) => p.level === 1 && p.injuries.length === 0 && p.health.pregnancy_status === 'no') ??
  SYNTHETIC_PROFILES[0];

const routine: GeneratedRoutine = generateRoutine({
  exercises: SYNTHETIC_CATALOG,
  areaMuscles: SYNTHETIC_AREA_MUSCLES,
  manualContra: [],
  health: profile.health,
  injuries: profile.injuries,
  place: profile.place,
  gear: profile.gear,
  age: profile.age,
  gender: profile.gender,
  seed: 'semanal',
  history: profile.history,
});

const safety: SafetyContext = {
  injuries: profile.injuries,
  pregnancy_status: profile.health.pregnancy_status,
  has_medical_condition: profile.health.has_medical_condition,
  age: profile.age,
  equipment: profile.gear,
  level: profile.level,
};
const ctx: ApplyContext = { safety, catalog: CATALOG };

const first = (() => {
  for (const d of routine.days) {
    const e = d.exercises.find(
      (x) =>
        x.sets >= 3 &&
        x.sets < 5 &&
        CATALOG.get(x.exercise_id)?.category !== 'stretching' &&
        CATALOG.get(x.exercise_id)?.category !== 'cardio',
    );
    if (e) return { day: d, ex: e };
  }
  throw new Error('sin ejercicio de prueba');
})();

const base = { evidence: [], confidence: 'media' as const, reason: { code: 'x', text: 'x', detail: 'x' } };
const exRec = (over: Partial<ExerciseRecommendation>): ExerciseRecommendation => ({
  exerciseId: first.ex.exercise_id,
  name: 'Ejercicio de prueba',
  muscle: null,
  action: 'subir_series',
  amount: { sets: 1 },
  effort: 'justo',
  phrase: 'agrega 1 serie',
  dayIndex: first.day.day_index,
  ...base,
  ...over,
});
const wrap = (exercises: ExerciseRecommendation[], muscles: MuscleRecommendation[] = []): WeeklyRecommendations => ({
  weekStart: '2026-03-02',
  deload: false,
  exercises,
  muscles,
});

const setsOf = (r: GeneratedRoutine) =>
  r.days.flatMap((d) => d.exercises).find((e) => e.exercise_id === first.ex.exercise_id)!.sets;

describe('applyWeeklyPlan', () => {
  it('suma una serie, deja un diff legible y no toca la rutina original', () => {
    const before = JSON.stringify(routine);
    const res = applyWeeklyPlan(routine, wrap([exRec({})]), new Set([exerciseKey(first.ex.exercise_id)]), ctx);
    expect(setsOf(res.routine)).toBe(first.ex.sets + 1);
    expect(res.diff).toHaveLength(1);
    expect(res.diff[0].text).toBe(`Ejercicio de prueba: pasa de ${first.ex.sets} a ${first.ex.sets + 1} series`);
    expect(res.diff[0].text).not.toMatch(FORBIDDEN_SYMBOLS);
    expect(JSON.stringify(routine)).toBe(before);
    expect(res.excluded).toEqual([]);
  });

  it('el resultado pasa la validación de seguridad compartida sin bloqueos nuevos', () => {
    const res = applyWeeklyPlan(routine, wrap([exRec({})]), new Set([exerciseKey(first.ex.exercise_id)]), ctx);
    const lite = res.routine.days.map((d) => ({
      day: d.day_index,
      items: d.exercises.map((e) => ({
        exercise_id: e.exercise_id,
        sets: e.sets,
        reps_min: e.reps_min,
        reps_max: e.reps_max,
        rest_seconds: e.rest_seconds,
      })),
    }));
    expect(validatePlan(lite, safety, CATALOG).filter((f) => f.level === 'bloqueo')).toEqual([]);
  });

  it('un cambio de músculo y de ejercicio sobre lo mismo se aplica una sola vez', () => {
    const mu: MuscleRecommendation = {
      muscleKey: 'chest',
      name: 'Pecho',
      action: 'subir_series',
      amount: { sets: 1 },
      exerciseId: first.ex.exercise_id,
      weeklySets: 8,
      range: [6, 16],
      reason: base.reason,
      evidence: [],
      confidence: 'media',
      phrase: 'agrega 1 serie',
    };
    const res = applyWeeklyPlan(
      routine,
      wrap([exRec({})], [mu]),
      new Set([exerciseKey(first.ex.exercise_id), muscleKey('chest')]),
      ctx,
    );
    expect(setsOf(res.routine)).toBe(first.ex.sets + 1);
  });

  it('quita series pero conserva al menos 2 por ejercicio', () => {
    const res = applyWeeklyPlan(
      routine,
      wrap([exRec({ action: 'bajar_series', amount: { sets: 5 }, phrase: 'quita 5 series' })]),
      new Set([exerciseKey(first.ex.exercise_id)]),
      ctx,
    );
    expect(setsOf(res.routine)).toBe(first.ex.sets);
    expect(res.excluded[0].motive).toContain('al menos 2');
  });

  it('no pasa el tope de series por ejercicio ni el rango del músculo', () => {
    const capped = applyWeeklyPlan(routine, wrap([exRec({})]), new Set([exerciseKey(first.ex.exercise_id)]), {
      ...ctx,
      maxSetsPerExercise: first.ex.sets,
    });
    expect(setsOf(capped.routine)).toBe(first.ex.sets);
    expect(capped.excluded[0].motive).toContain('máximo');
    const muscle = CATALOG.get(first.ex.exercise_id)!.primary_muscles[0];
    const ranged = applyWeeklyPlan(routine, wrap([exRec({})]), new Set([exerciseKey(first.ex.exercise_id)]), {
      ...ctx,
      weeklyRange: (k) => (k === muscle ? [1, 1] : null),
    });
    expect(setsOf(ranged.routine)).toBe(first.ex.sets);
    expect(ranged.excluded[0].motive).toContain('máximo de 1 series');
  });

  it('no suma más de 2 series nuevas en una misma sesión', () => {
    const day = routine.days.find((d) => d.exercises.filter((e) => e.sets >= 2 && e.sets < 5).length >= 3)!;
    const picks = day.exercises.filter((e) => e.sets >= 2 && e.sets < 5).slice(0, 3);
    const recs = picks.map((e) => exRec({ exerciseId: e.exercise_id, name: e.exercise_id, dayIndex: day.day_index }));
    const res = applyWeeklyPlan(routine, wrap(recs), new Set(recs.map((r) => exerciseKey(r.exerciseId))), ctx);
    expect(res.diff).toHaveLength(2);
    expect(res.excluded).toHaveLength(1);
    expect(res.excluded[0].motive).toContain('2 series nuevas');
  });

  it('la carga y la descarga se excluyen con su motivo', () => {
    const recs = [
      exRec({ exerciseId: 'a', name: 'A', action: 'subir_peso', amount: { kg: 5 } }),
      exRec({ exerciseId: 'b', name: 'B', action: 'descarga', amount: { sets: 1 } }),
      exRec({ exerciseId: 'c', name: 'C', action: 'mantener', amount: undefined }),
    ];
    const res = applyWeeklyPlan(routine, wrap(recs), new Set(recs.map((r) => exerciseKey(r.exerciseId))), ctx);
    expect(res.diff).toEqual([]);
    expect(res.excluded.map((e) => e.label)).toEqual(['A', 'B', 'C']);
    for (const e of res.excluded) expect(e.motive).not.toMatch(FORBIDDEN_SYMBOLS);
  });

  it('solo aplica lo seleccionado y avisa de un ejercicio que ya no está', () => {
    const res = applyWeeklyPlan(
      routine,
      wrap([exRec({}), exRec({ exerciseId: 'fuera', name: 'Fuera' })]),
      new Set([exerciseKey('fuera')]),
      ctx,
    );
    expect(setsOf(res.routine)).toBe(first.ex.sets);
    expect(res.excluded).toEqual([
      { key: 'ex:fuera', label: 'Fuera', motive: 'El ejercicio ya no está en la rutina.' },
    ]);
  });

  it('un liviano sin carga desplaza el rango de repeticiones', () => {
    const rec = exRec({
      action: 'subir_reps',
      amount: { reps: 2 },
      reason: { code: 'liviano_subir_reps', text: 'x', detail: 'x' },
    });
    const res = applyWeeklyPlan(routine, wrap([rec]), new Set([rec.exerciseId].map(exerciseKey)), ctx);
    const e = res.routine.days.flatMap((d) => d.exercises).find((x) => x.exercise_id === first.ex.exercise_id)!;
    expect(e.reps_min).toBe(first.ex.reps_min + 2);
    expect(e.reps_max).toBe(first.ex.reps_max + 2);
    expect(res.diff[0].text).toContain('repeticiones de');
  });

  it('un bloqueo de seguridad nuevo deshace el cambio con su motivo', () => {
    const big = structuredClone(routine);
    big.days.flatMap((d) => d.exercises).find((e) => e.exercise_id === first.ex.exercise_id)!.sets = 20;
    const res = applyWeeklyPlan(big, wrap([exRec({})]), new Set([exerciseKey(first.ex.exercise_id)]), {
      ...ctx,
      maxSetsPerExercise: 30,
    });
    expect(setsOf(res.routine)).toBe(20);
    expect(res.diff).toEqual([]);
    expect(res.excluded[0].motive).toContain('fuera de rango');
  });

  it('con tiempo configurado, un cambio que excede la sesión se rechaza', () => {
    const key = new Set([exerciseKey(first.ex.exercise_id)]);
    const tight = [...Array(120).keys()]
      .map((m) => m + 10)
      .find((m) => {
        const free = applyWeeklyPlan(routine, wrap([exRec({})]), key, {
          ...ctx,
          safety: { ...safety, session_minutes: m },
        });
        return free.excluded.some((e) => e.motive.includes('min'));
      });
    expect(tight).toBeDefined();
    const without = applyWeeklyPlan(routine, wrap([exRec({})]), key, {
      ...ctx,
      safety: { ...safety, session_minutes: null },
    });
    expect(without.diff).toHaveLength(1);
  });
});
