import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';
import { WorkoutService } from './workout.service';

const DAY = '00000000-0000-4000-a000-0000000000d1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('WorkoutService.completeDay: idempotente', () => {
  let insert: ReturnType<typeof vi.fn>;
  let results: { error: { code: string; message: string } | null }[];

  beforeEach(() => {
    results = [];
    insert = vi.fn(async () => results.shift() ?? { error: null });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client: { from: () => ({ insert }) } } },
        { provide: AuthService, useValue: { user: () => ({ id: 'u' }) } },
      ],
    });
  });

  it('envía un client_id y lo reutiliza en el reintento tras un fallo de red', async () => {
    const svc = TestBed.inject(WorkoutService);
    results = [{ error: { code: '', message: 'Failed to fetch' } }];
    await expect(svc.completeDay(DAY)).rejects.toBeTruthy();
    await svc.completeDay(DAY);
    const first = insert.mock.calls[0][0].client_id as string;
    expect(first).toMatch(UUID);
    expect(insert.mock.calls[1][0].client_id).toBe(first);
  });

  it('un registro duplicado (23505) cuenta como guardado', async () => {
    const svc = TestBed.inject(WorkoutService);
    results = [{ error: { code: '23505', message: 'duplicate key' } }];
    await expect(svc.completeDay(DAY)).resolves.toBeUndefined();
  });

  it('tras guardar, el siguiente marcado del mismo día usa un client_id nuevo', async () => {
    const svc = TestBed.inject(WorkoutService);
    await svc.completeDay(DAY);
    await svc.completeDay(DAY);
    expect(insert.mock.calls[1][0].client_id).not.toBe(insert.mock.calls[0][0].client_id);
  });
});
