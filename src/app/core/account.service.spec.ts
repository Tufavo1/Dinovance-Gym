import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountService } from './account.service';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

const UID = '00000000-0000-4000-a000-0000000000a9';
const OTHER = '00000000-0000-4000-a000-0000000000b9';

describe('AccountService.deleteAccount', () => {
  const calls: string[] = [];
  let listResults: { data: { name: string }[] | null; error: unknown }[];
  let rpcError: { message: string } | null;
  let signOut: ReturnType<typeof vi.fn>;
  let user: { id: string } | null;

  beforeEach(() => {
    calls.length = 0;
    localStorage.clear();
    listResults = [{ data: [{ name: 'a.webp' }, { name: 'b.jpg' }], error: null }];
    rpcError = null;
    user = { id: UID };
    signOut = vi.fn(async () => {
      calls.push('signOut');
      return { revokedOnServer: false };
    });
    const bucket = {
      list: vi.fn(async (prefix: string) => {
        calls.push(`list:${prefix}`);
        return listResults.shift() ?? { data: [], error: null };
      }),
      remove: vi.fn(async (names: string[]) => {
        calls.push(`remove:${names.join(',')}`);
        return { data: [], error: null };
      }),
    };
    const client = {
      storage: { from: (b: string) => (b === 'exercise-images' ? bucket : (undefined as never)) },
      rpc: vi.fn(async (fn: string) => {
        calls.push(`rpc:${fn}`);
        return { error: rpcError };
      }),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client } },
        { provide: AuthService, useValue: { user: () => user, signOut } },
      ],
    });
  });

  const seed = () => {
    localStorage.setItem(`avanza.pending-workouts.${UID}`, '[{"x":1}]');
    localStorage.setItem(`avanza.pending-workouts.${UID}.rejected`, '[]');
    localStorage.setItem(`avanza.pending-workouts.${OTHER}`, '[{"x":2}]');
    localStorage.setItem('avanza.session-owner', JSON.stringify(UID));
  };

  it('borra las fotos, luego la cuenta, luego lo local (en ese orden)', async () => {
    seed();
    await TestBed.inject(AccountService).deleteAccount();
    expect(calls).toEqual([`list:${UID}`, `remove:${UID}/a.webp,${UID}/b.jpg`, 'rpc:delete_my_account', 'signOut']);
    expect(localStorage.getItem(`avanza.pending-workouts.${UID}`)).toBeNull();
    expect(localStorage.getItem(`avanza.pending-workouts.${UID}.rejected`)).toBeNull();
    expect(localStorage.getItem('avanza.session-owner')).toBeNull();
    // La cola de otra persona del mismo teléfono no se toca.
    expect(localStorage.getItem(`avanza.pending-workouts.${OTHER}`)).not.toBeNull();
  });

  it('sin fotos no llama a remove; con un bucket inexistente sigue con la cuenta', async () => {
    listResults = [{ data: null, error: { message: 'Bucket not found', statusCode: '404' } }];
    await TestBed.inject(AccountService).deleteAccount();
    expect(calls).toEqual([`list:${UID}`, 'rpc:delete_my_account', 'signOut']);
  });

  it('si Storage falla de verdad, NO borra la cuenta ni cierra sesión (se puede reintentar)', async () => {
    seed();
    listResults = [{ data: null, error: { message: 'boom', statusCode: '500' } }];
    await expect(TestBed.inject(AccountService).deleteAccount()).rejects.toThrow('boom');
    expect(calls).toEqual([`list:${UID}`]);
    expect(localStorage.getItem(`avanza.pending-workouts.${UID}`)).not.toBeNull();
  });

  it('si la RPC falla, no se limpia nada local ni se cierra sesión', async () => {
    seed();
    rpcError = { message: 'fallo' };
    await expect(TestBed.inject(AccountService).deleteAccount()).rejects.toThrow('fallo');
    expect(signOut).not.toHaveBeenCalled();
    expect(localStorage.getItem(`avanza.pending-workouts.${UID}`)).not.toBeNull();
  });

  it('sin sesión lanza error y no toca nada', async () => {
    user = null;
    await expect(TestBed.inject(AccountService).deleteAccount()).rejects.toThrow('Sin sesión');
    expect(calls).toEqual([]);
  });

  it('un prefijo con más de una página de fotos sigue listando hasta vaciar', async () => {
    const page = Array.from({ length: 100 }, (_, i) => ({ name: `f${i}.webp` }));
    listResults = [
      { data: page, error: null },
      { data: [{ name: 'ultima.webp' }], error: null },
    ];
    await TestBed.inject(AccountService).deleteAccount();
    expect(calls.filter((c) => c.startsWith('list:')).length).toBe(2);
  });
});
