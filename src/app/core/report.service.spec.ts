import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import type { Exercise } from './models';
import { ProfileService } from './profile.service';
import { ProgressionService } from './progression.service';
import { ReportService } from './report.service';
import { RoutineService } from './routine.service';
import { SupabaseService } from './supabase.service';
import { fakePostgrest, type FakeCall } from './testing/fake-postgrest';
import { WorkoutService } from './workout.service';

const leg: Exercise = {
  id: 'Leg_Press',
  name: 'Leg Press',
  category: 'strength',
  level: null,
  force_type: null,
  mechanic: 'compound',
  equipment: 'machine',
  primary_muscles: ['quadriceps'],
  secondary_muscles: [],
  instructions: [],
  images: [],
};

function mondayBefore(weeks: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - weeks * 7);
  d.setHours(10, 0, 0, 0);
  return d;
}

describe('ReportService.ensureReports: sin N+1 (regresión P4)', () => {
  function setup(weeksBack: number[]) {
    // Dos entrenamientos terminados por semana pendiente, cada uno con 3 series de Leg_Press.
    const workouts = weeksBack.flatMap((w) =>
      [0, 2].map((day) => {
        const start = new Date(mondayBefore(w).getTime() + day * 86_400_000);
        return {
          id: `w-${w}-${day}`,
          started_at: start.toISOString(),
          finished_at: new Date(start.getTime() + 3_600_000).toISOString(),
          session_rpe: 7,
          paused_s: 0,
          ended_early: false,
          exercises_planned: 1,
          exercises_done: 1,
          readiness: null,
          fatigue: null,
          discomfort_areas: [],
          discomfort_note: null,
        };
      }),
    );
    const sets = workouts.flatMap((w) =>
      [1, 2, 3].map((n) => ({
        workout_id: w.id,
        exercise_id: 'Leg_Press',
        set_number: n,
        reps: 10,
        load_value: 100,
        load_unit: 'kg',
        rir: 2,
        set_kind: 'efectiva',
        shortfall_reason: null,
        workout_logs: { started_at: w.started_at },
      })),
    );
    const client = fakePostgrest({
      workout_logs: (call: FakeCall) =>
        call.select === 'started_at' ? workouts.map((w) => ({ started_at: w.started_at })) : workouts,
      set_logs: sets,
      weekly_reports: [],
    });
    const storeRecommendations = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client } },
        { provide: AuthService, useValue: { user: () => ({ id: 'u1' }) } },
        {
          provide: ExerciseService,
          useValue: {
            ensureLoaded: async () => undefined,
            byId: () => new Map([[leg.id, leg]]),
            areaMuscles: () => [],
          },
        },
        {
          provide: ProfileService,
          useValue: { load: async () => undefined, health: () => null, profile: () => null, injuries: () => [] },
        },
        { provide: RoutineService, useValue: { loadActive: async () => ({ routine: null, offline: false }) } },
        { provide: ProgressionService, useValue: { loadSettings: async () => new Map(), storeRecommendations } },
        { provide: WorkoutService, useValue: { flushPending: async () => ({ pending: 0 }) } },
      ],
    });
    return { service: TestBed.inject(ReportService), client, storeRecommendations };
  }

  it('con 6 semanas pendientes lee una sola vez entrenamientos y series y guarda informes y cargas en lote', async () => {
    const { service, client, storeRecommendations } = setup([1, 2, 3, 4, 5, 6]);
    const generated = await service.ensureReports();

    expect(generated).toBe(6);
    const by = (target: string) => client.calls.filter((c) => c.target === target);
    expect(by('set_logs')).toHaveLength(1);
    expect(by('workout_logs')).toHaveLength(2); // fechas de las semanas pendientes + ventana de datos
    expect(by('weekly_reports').filter((c) => c.method === 'upsert')).toHaveLength(1);
    expect(by('weekly_reports').find((c) => c.method === 'upsert')!.payload).toHaveLength(6);
    expect(storeRecommendations).toHaveBeenCalledTimes(1);
    // Total de peticiones constante (no crece con las semanas): antes eran ≈ 2 por semana más 2 por ejercicio.
    expect(client.calls.length).toBeLessThanOrEqual(5);
  });

  it('cada informe usa solo los entrenamientos de su ventana (6 semanas antes y la propia)', async () => {
    const { service, client } = setup([3, 1]);
    await service.ensureReports();
    const upsert = client.calls.find((c) => c.method === 'upsert')!.payload as {
      week_start: string;
      report: { sessions: { done: number } };
    }[];
    expect(upsert).toHaveLength(2);
    // Dos entrenamientos en la semana de cada informe.
    expect(upsert.map((r) => r.report.sessions.done)).toEqual([2, 2]);
  });
});

describe('ReportService.list: solo columnas resumen (regresión P9)', () => {
  it('pide rutas JSON del informe, no la columna report completa, y devuelve el mismo formato', async () => {
    const client = fakePostgrest({
      weekly_reports: [
        {
          week_start: '2026-01-05',
          generated_at: 'g',
          weekStart: '2026-01-05',
          weekEnd: '2026-01-11',
          hasData: true,
          sessions: { done: 3 },
          muscles: [],
          improved: [],
        },
      ],
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client } },
        { provide: AuthService, useValue: { user: () => ({ id: 'u1' }) } },
        { provide: ExerciseService, useValue: {} },
        { provide: ProfileService, useValue: {} },
        { provide: RoutineService, useValue: {} },
        { provide: ProgressionService, useValue: {} },
        { provide: WorkoutService, useValue: {} },
      ],
    });
    const list = await TestBed.inject(ReportService).list(26);

    const select = client.calls[0].select!;
    expect(select).toContain('report->sessions');
    expect(select).not.toMatch(/(^|,)report($|,)/);
    expect(select).not.toContain('report->exercises');
    expect(list).toEqual([
      {
        week_start: '2026-01-05',
        generated_at: 'g',
        report: {
          weekStart: '2026-01-05',
          weekEnd: '2026-01-11',
          hasData: true,
          sessions: { done: 3 },
          muscles: [],
          improved: [],
        },
      },
    ]);
  });
});
