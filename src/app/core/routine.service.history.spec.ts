import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import type { Exercise } from './models';
import { ProfileService } from './profile.service';
import { ProgressionService } from './progression.service';
import { RoutineService } from './routine.service';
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

describe('RoutineService.trainingHistory: más de 1000 series en 60 días (regresión P1)', () => {
  it('cuenta todas las series de la semana aunque la API corte las páginas en 1000 filas', async () => {
    const hour = 3_600_000;
    // Orden descendente por fecha: 1100 series de la última semana y luego 400 más antiguas.
    const rows = [
      ...Array.from({ length: 1100 }, (_, i) => ({
        exercise_id: 'Leg_Press',
        reps: 10,
        started_at: new Date(Date.now() - (1 + (i % 100)) * hour).toISOString(),
      })),
      ...Array.from({ length: 400 }, () => ({
        exercise_id: 'Leg_Press',
        reps: 10,
        started_at: new Date(Date.now() - 20 * 24 * hour).toISOString(),
      })),
    ];
    const client = fakePostgrest({ set_history: rows });
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client } },
        { provide: AuthService, useValue: { user: () => ({ id: 'u1' }) } },
        {
          provide: ExerciseService,
          useValue: { ensureLoaded: async () => undefined, byId: () => new Map([[leg.id, leg]]) },
        },
        { provide: ProfileService, useValue: { health: () => null } },
        {
          provide: ProgressionService,
          useValue: { sessions: async () => new Map(), loadSettings: async () => new Map() },
        },
      ],
    });

    const history = await TestBed.inject(RoutineService).trainingHistory();

    expect(history?.weeklySets['quadriceps']).toBe(1100);
    expect(client.calls.filter((c) => c.target === 'set_history')).toHaveLength(2);
  });
});
