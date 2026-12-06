import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import { localStore } from './local-store';
import { ProfileService } from './profile.service';
import { ProgressionService } from './progression.service';
import { RoutineService } from './routine.service';
import { SupabaseService } from './supabase.service';

describe('Copia local de la rutina activa', () => {
  const snapshotKey = 'routine.test-owner';
  const otherSnapshotKey = 'routine.other-owner';
  let uid: string;
  const snapshot = { routine: { id: 'test-routine', routine_days: [] }, exercises: [] };
  const seed = vi.fn();
  const maybeSingle = vi.fn();

  beforeEach(() => {
    seed.mockClear();
    uid = 'test-owner';
    localStore.set(snapshotKey, snapshot);
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user: () => ({ id: uid }) } },
        { provide: ExerciseService, useValue: { seed, exercises: () => [{ id: 'synthetic-exercise' }] } },
        { provide: ProfileService, useValue: {} },
        { provide: ProgressionService, useValue: {} },
        {
          provide: SupabaseService,
          useValue: { client: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }) } },
        },
      ],
    });
  });

  afterEach(() => {
    localStore.remove(snapshotKey);
    localStore.remove(otherSnapshotKey);
  });

  it('descarta una respuesta que llega después de cambiar de cuenta', async () => {
    maybeSingle.mockImplementationOnce(async () => {
      uid = 'other-owner';
      return { data: snapshot.routine, error: null, status: 200 };
    });

    await expect(TestBed.inject(RoutineService).loadActive()).rejects.toMatchObject({ status: 401 });
    expect(localStore.get(otherSnapshotKey)).toBeNull();
    expect(seed).not.toHaveBeenCalled();
  });

  it.each([401, 403])('propaga el %i e invalida la copia local de la rutina', async (status) => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'rechazo' }, status });

    await expect(TestBed.inject(RoutineService).loadActive()).rejects.toMatchObject({ status });
    expect(seed).not.toHaveBeenCalled();
    expect(localStore.get(snapshotKey)).toBeNull();
  });

  it.each([400, 404, 501])('propaga el %i sin usar la copia local', async (status) => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'fallo definitivo' }, status });

    await expect(TestBed.inject(RoutineService).loadActive()).rejects.toMatchObject({ status });
    expect(seed).not.toHaveBeenCalled();
  });

  it.each([0, 503])('conserva la rutina guardada ante una falla transitoria %i', async (status) => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'fallo transitorio' }, status });

    await expect(TestBed.inject(RoutineService).loadActive()).resolves.toEqual({
      routine: snapshot.routine,
      offline: true,
    });
    expect(seed).toHaveBeenCalledWith(snapshot.exercises);
  });
});
