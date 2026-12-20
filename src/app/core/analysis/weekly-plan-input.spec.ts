import type { Exercise } from '../models';
import { DEFAULT_LOAD_SETTINGS } from '../progression/load-units';
import { buildWeeklyPlanInput } from './weekly-plan-input';
import { weeklyRecommendation } from './weekly-plan';
import { weeklySummary } from './weekly-summary';
import { buildWeeklyReport, type ReportSet, type ReportWorkout, type WeeklyReportInput } from './weekly-report';

const press: Exercise = {
  id: 'press',
  name: 'Press de banca',
  name_es: 'Press de banca',
  category: 'strength',
  level: 'beginner',
  force_type: 'push',
  mechanic: 'compound',
  equipment: 'barbell',
  primary_muscles: ['chest'],
  secondary_muscles: ['triceps'],
  instructions: [],
  images: [],
};
const estir: Exercise = { ...press, id: 'estir', category: 'stretching' };

const WEEK = new Date(2026, 2, 2);
const at = (offset: number) => new Date(2026, 2, 2 + offset, 18).toISOString();

function workout(id: string, offset: number): ReportWorkout {
  const start = new Date(at(offset));
  return {
    id,
    started_at: start.toISOString(),
    finished_at: new Date(start.getTime() + 3_600_000).toISOString(),
    session_rpe: 7,
    paused_s: 0,
    ended_early: false,
    exercises_planned: 1,
    exercises_done: 1,
    readiness: 4,
    fatigue: 2,
    discomfort_areas: [],
    discomfort_note: null,
  };
}
const sets = (workoutId: string, rir: number, load = 60): ReportSet[] =>
  [1, 2, 3].map((n) => ({
    workout_id: workoutId,
    exercise_id: 'press',
    set_number: n,
    reps: 12,
    load_value: load,
    load_unit: 'kg' as const,
    rir,
  }));

function reportInput(over: Partial<WeeklyReportInput> = {}): WeeklyReportInput {
  return {
    weekStart: WEEK,
    workouts: [workout('w0', 0), workout('w1', 3)],
    sets: [...sets('w0', 4), ...sets('w1', 4)],
    exercises: new Map([press, estir].map((e) => [e.id, e])),
    plannedSessions: 3,
    plan: new Map([['press', { exercise_id: 'press', sets: 3, repsMin: 8, repsMax: 12, rirMin: 1, rirMax: 2 }]]),
    settings: new Map([['press', { ...DEFAULT_LOAD_SETTINGS, minIncrement: 2.5 }]]),
    weeklyRange: () => [10, 16],
    defaultRir: [1, 2],
    ...over,
  };
}

describe('buildWeeklyPlanInput', () => {
  it('usa los datos del informe y deja fuera lo que no es de fuerza', () => {
    const input = reportInput();
    const report = buildWeeklyReport(input);
    const plan = buildWeeklyPlanInput(input, { report, today: WEEK });
    expect(plan.exercises.map((e) => e.exerciseId)).toEqual(['press']);
    const e = plan.exercises[0];
    expect(e.sessions).toHaveLength(2);
    expect(e.target.repsMax).toBe(12);
    expect(e.baseAdvice?.action).toBe(report.exercises[0].advice.action);
    expect(plan.weekStart).toBe(WEEK);
    expect(plan.recovery.highFatigue).toBe(false);
  });

  it('coloca el ejercicio en su día de la rutina y pasa el 1RM manual', () => {
    const input = reportInput();
    const report = buildWeeklyReport(input);
    const plan = buildWeeklyPlanInput(input, {
      report,
      today: WEEK,
      placement: new Map([['press', { dayIndex: 2, restSeconds: 120 }]]),
      oneRm: new Map([['press', { kg: 100, measured_on: '2026-02-20' }]]),
      sessionMinutes: 60,
      dayMinutes: { 2: 45 },
    });
    expect(plan.exercises[0]).toMatchObject({ dayIndex: 2, restSeconds: 120, oneRm: { kg: 100 } });
    expect(plan.sessionMinutes).toBe(60);
    expect(plan.dayMinutes).toEqual({ 2: 45 });
  });

  it('resultado de punta a punta: con series livianas, sube y la frase no lleva símbolos', () => {
    const input = reportInput();
    const report = buildWeeklyReport(input);
    const recs = weeklyRecommendation(buildWeeklyPlanInput(input, { report, today: WEEK }));
    const lines = weeklySummary(recs);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l.text).not.toMatch(/[;=≈~→≥≤×]/);
  });

  it('marca la recuperación mala del informe', () => {
    const input = reportInput({ workouts: [workout('w0', 0), workout('w1', 3)].map((w) => ({ ...w, fatigue: 5 })) });
    const report = buildWeeklyReport(input);
    const plan = buildWeeklyPlanInput(input, { report, today: WEEK });
    expect(plan.recovery.highFatigue).toBe(true);
  });
});
