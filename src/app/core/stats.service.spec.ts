import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import type { Exercise } from './models';
import { StatsService } from './stats.service';
import { SupabaseService } from './supabase.service';
import { fakePostgrest } from './testing/fake-postgrest';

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

function setup(sets: unknown[]) {
  const client = fakePostgrest({
    workout_logs: [
      {
        id: 'w1',
        started_at: new Date(Date.now() - 86_400_000).toISOString(),
        finished_at: new Date().toISOString(),
        session_rpe: 7,
        tonnage_kg: 1000,
        effective_sets: 10,
        paused_s: 0,
      },
    ],
    set_logs: sets,
    body_metrics: [],
  });
  TestBed.configureTestingModule({
    providers: [
      { provide: SupabaseService, useValue: { client } },
      { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
      {
        provide: ExerciseService,
        useValue: { ensureLoaded: async () => undefined, byId: () => new Map([[leg.id, leg]]) },
      },
    ],
  });
  return { service: TestBed.inject(StatsService), client };
}

describe('StatsService: historial de series completo (regresión P1)', () => {
  it('con más de 1000 series, las métricas incluyen las MÁS RECIENTES y no solo las más antiguas', async () => {
    const old = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const recent = new Date(Date.now() - 3_600_000).toISOString();
    // Orden ascendente por fecha, como lo pide la consulta: 1200 antiguas y después 1300 de esta semana.
    const sets = [
      ...Array.from({ length: 1200 }, () => ({
        workout_id: 'w0',
        exercise_id: 'Leg_Press',
        reps: 10,
        weight_kg: '100',
        rir: 2,
        created_at: old,
      })),
      ...Array.from({ length: 1300 }, () => ({
        workout_id: 'w1',
        exercise_id: 'Leg_Press',
        reps: 10,
        weight_kg: '100',
        rir: 2,
        created_at: recent,
      })),
    ];
    const { service, client } = setup(sets);
    const stats = await service.load();
    // Con la API cortando en 1000 filas, el código anterior solo veía 1000 series antiguas: 0 de esta semana.
    expect(stats.muscleSets.get('quadriceps')).toBe(1300);
    expect(client.calls.filter((c) => c.target === 'set_logs').length).toBe(3);
    expect(stats.recentAvgRir).toBe(2);
  });

  it('pide las series con orden estable (created_at, id) para que las páginas no se solapen', async () => {
    const { service, client } = setup([]);
    await service.load();
    const call = client.calls.find((c) => c.target === 'set_logs')!;
    expect(call.filters.some((f) => f.startsWith('order(created_at'))).toBe(true);
    expect(call.filters).toContain('order(id)');
  });
});
