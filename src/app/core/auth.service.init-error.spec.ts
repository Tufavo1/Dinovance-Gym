import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import { SupabaseService } from './supabase.service';

describe('ERR-001 AuthService.initialized no rechaza si getSession falla', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup(getSession: () => Promise<unknown>) {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        { provide: ExerciseService, useValue: { reset: vi.fn() } },
        {
          provide: SupabaseService,
          useValue: { client: { auth: { getSession, onAuthStateChange: () => undefined } } },
        },
      ],
    });
    return TestBed.inject(AuthService);
  }

  it('se resuelve con sesión null (la app arranca en modo invitado)', async () => {
    const auth = setup(async () => {
      throw new Error('SecureStore ilegible');
    });
    await expect(auth.initialized).resolves.toBeUndefined();
    expect(auth.session()).toBeNull();
  });

  it('no registra el mensaje del error (puede traer datos de la sesión)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const auth = setup(async () => {
      throw new Error('token-secreto-abc');
    });
    await auth.initialized;
    const logged = JSON.stringify([...warn.mock.calls, ...err.mock.calls]);
    expect(logged).not.toContain('token-secreto-abc');
  });
});
