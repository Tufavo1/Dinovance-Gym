import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import { localStore } from './local-store';
import { SupabaseService } from './supabase.service';

describe('AuthService vacía el catálogo en memoria al cerrar sesión', () => {
  const reset = vi.fn();
  let authEvent: (event: string, session: unknown) => void;
  const signOut = vi.fn();

  afterEach(() => localStore.remove('session-owner'));

  beforeEach(() => {
    reset.mockClear();
    signOut.mockResolvedValue({ error: null });
    TestBed.configureTestingModule({
      providers: [
        { provide: ExerciseService, useValue: { reset } },
        {
          provide: SupabaseService,
          useValue: {
            client: {
              auth: {
                getSession: async () => ({ data: { session: null } }),
                onAuthStateChange: (cb: typeof authEvent) => (authEvent = cb),
                signOut,
              },
            },
          },
        },
      ],
    });
  });

  it('signOut() lo vacía', async () => {
    await TestBed.inject(AuthService).signOut();
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('SIGNED_OUT (sesión caducada u otra pestaña) lo vacía', () => {
    TestBed.inject(AuthService);
    authEvent('SIGNED_OUT', null);
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('otro evento no lo vacía', () => {
    TestBed.inject(AuthService);
    authEvent('TOKEN_REFRESHED', null);
    expect(reset).not.toHaveBeenCalled();
  });

  it('entrar otra cuenta en la misma pestaña lo vacía', () => {
    localStore.set('session-owner', 'otra-persona');
    TestBed.inject(AuthService);
    authEvent('SIGNED_IN', { user: { id: 'nueva-persona' } });
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
