import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';
import { WorkoutService, type SessionPayload } from './workout.service';

const UID = '00000000-0000-4000-a000-0000000000b9';
const KEY = `avanza.pending-workouts.${UID}`;

const payload = (extra: Partial<SessionPayload> = {}): SessionPayload => ({
  routine_day_id: '00000000-0000-4000-a000-0000000000d1',
  started_at: '2026-11-16T10:00:00.000Z',
  finished_at: '2026-11-16T11:00:00.000Z',
  session_rpe: 7,
  guide_rating: null,
  notes: null,
  inol: null,
  client_id: '11111111-1111-4111-8111-000000000001',
  sets: [{ exercise_id: 'Leg_Press', set_number: 1, reps: 10, weight_kg: 80, rir: 2 }],
  ...extra,
});

describe('movilidad y tiempo disponible viajan por la cola offline (migración 031)', () => {
  const rpc = vi.fn();
  const user = signal<{ id: string } | null>({ id: UID });

  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client: { rpc } } },
        { provide: AuthService, useValue: { user } },
      ],
    });
  });

  it('un entrenamiento encolado sin conexión conserva mobility_status y available_minutes y los envía al vaciar', async () => {
    const svc = TestBed.inject(WorkoutService);
    rpc.mockResolvedValueOnce({ error: { code: '', message: 'x' }, status: 0 });
    expect(await svc.saveSession(payload({ mobility_status: 'omitida', available_minutes: 45 }))).toBe('pending');
    expect(JSON.parse(localStorage.getItem(KEY) ?? '[]')[0]).toMatchObject({
      mobility_status: 'omitida',
      available_minutes: 45,
    });

    rpc.mockResolvedValueOnce({ error: null, status: 200 });
    await svc.flushPending();
    const sent = (rpc.mock.calls.at(-1)?.[1] as { p_workout: Record<string, unknown> }).p_workout;
    expect(sent).toMatchObject({
      mobility_status: 'omitida',
      available_minutes: 45,
      client_id: '11111111-1111-4111-8111-000000000001',
    });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '[]')).toHaveLength(0);
  });

  it('el reintento usa el mismo client_id: no se guarda dos veces', async () => {
    const svc = TestBed.inject(WorkoutService);
    rpc.mockResolvedValue({ error: { code: '', message: 'x' }, status: 0 });
    await svc.saveSession(payload({ mobility_status: 'hecha' }));
    await svc.flushPending();
    const ids = rpc.mock.calls.map((c) => (c[1] as { p_workout: { client_id: string } }).p_workout.client_id);
    expect(new Set(ids).size).toBe(1);
  });
});
