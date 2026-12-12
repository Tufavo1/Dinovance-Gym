/**
 * Sesión persistente cifrada en la APK: el cliente REAL de supabase-js usa el adaptador del plugin
 * SecureStore (simulado en memoria) y un `fetch` simulado. Todos los datos son sintéticos.
 */
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from './auth.service';
import { buildAuthOptions, type SecureStorePlugin } from './secure-session-storage';
import { SupabaseService } from './supabase.service';

const URL_BASE = 'http://localhost:54321';
const ANA = { id: '00000000-0000-4000-a000-00000000000a', email: 'ana.prueba@example.test' };
const BETO = { id: '00000000-0000-4000-a000-00000000000b', email: 'beto.prueba@example.test' };

const b64url = (v: unknown) => btoa(JSON.stringify(v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function sessionOf(p: { id: string; email: string }) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = [b64url({ alg: 'HS256', typ: 'JWT' }), b64url({ sub: p.id, exp }), 'firma'].join('.');
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: `refresh-${p.id}`,
    user: {
      id: p.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: p.email,
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-01-01T00:00:00Z',
    },
  };
}

const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  if (url.pathname === '/auth/v1/token') {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, string>;
    const p = [ANA, BETO].find((x) => x.email === body['email']);
    return p ? json(sessionOf(p)) : json({ msg: 'Invalid login credentials' }, 400);
  }
  if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 });
  return json([]);
};

/** Plugin en memoria: lo que contiene es lo que quedaría "en disco" tras matar el proceso. */
function fakePlugin() {
  const data = new Map<string, string>();
  const plugin: SecureStorePlugin = {
    getItem: vi.fn(async ({ key }) => ({ value: data.get(key) ?? null })),
    setItem: vi.fn(async ({ key, value }) => void data.set(key, value)),
    removeItem: vi.fn(async ({ key }) => void data.delete(key)),
  };
  return { data, plugin };
}

const clients: SupabaseClient[] = [];
async function boot(plugin: SecureStorePlugin) {
  TestBed.resetTestingModule();
  const client = createClient(URL_BASE, 'clave-anon-sintetica', {
    auth: { ...buildAuthOptions(true, 'android', plugin), autoRefreshToken: false },
    global: { fetch: fakeFetch },
  });
  clients.push(client);
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: SupabaseService, useValue: { client } }],
  });
  const auth = TestBed.inject(AuthService);
  await auth.initialized;
  return { client, auth };
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

beforeEach(() => localStorage.clear());
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.auth.dispose()));
  TestBed.resetTestingModule();
});

describe('Sesión persistente cifrada (Android)', () => {
  it('la sesión se guarda en el plugin y sobrevive a "matar el proceso" (reinicio con el mismo almacén)', async () => {
    const { data, plugin } = fakePlugin();
    const first = await boot(plugin);
    await first.auth.signIn(ANA.email, 'clave-sintetica-123');
    await settle();
    expect(data.size).toBe(1);
    const [key] = [...data.keys()];
    expect(key.startsWith('sb-')).toBe(true);

    const second = await boot(plugin);
    expect(second.auth.user()?.id).toBe(ANA.id);
    // Sin respaldo en localStorage: ningún token fuera del plugin.
    for (let i = 0; i < localStorage.length; i++) {
      expect(localStorage.getItem(localStorage.key(i)!) ?? '').not.toContain('refresh-');
    }
  });

  it('signOut() borra la entrada del plugin y, tras reiniciar, no hay sesión', async () => {
    const { data, plugin } = fakePlugin();
    const { auth } = await boot(plugin);
    await auth.signIn(ANA.email, 'clave-sintetica-123');
    await settle();
    await auth.signOut();
    await settle();
    expect(plugin.removeItem).toHaveBeenCalled();
    expect(data.size).toBe(0);
    expect((await boot(plugin)).auth.user()).toBeNull();
  });

  it('un cierre de sesión externo (SIGNED_OUT) también borra la entrada del plugin', async () => {
    const { data, plugin } = fakePlugin();
    const { auth, client } = await boot(plugin);
    await auth.signIn(ANA.email, 'clave-sintetica-123');
    await settle();
    vi.mocked(plugin.removeItem).mockClear();
    await client.auth.signOut({ scope: 'local' });
    await settle();
    expect(plugin.removeItem).toHaveBeenCalled();
    expect(data.size).toBe(0);
    expect(auth.user()).toBeNull();
  });

  it('al entrar otra persona, la entrada de la anterior queda sobrescrita (nunca coexisten)', async () => {
    const { data, plugin } = fakePlugin();
    const { auth } = await boot(plugin);
    await auth.signIn(ANA.email, 'clave-sintetica-123');
    await settle();
    await auth.signIn(BETO.email, 'clave-sintetica-123');
    await settle();
    expect(data.size).toBe(1);
    expect([...data.values()].join('')).toContain(BETO.id);
    expect([...data.values()].join('')).not.toContain(ANA.id);
  });

  it.each([
    ['valor corrupto (no es JSON)', 'ñññ-corrupto'],
    ['sin valor (descifrado fallido: el plugin devuelve null)', null],
  ])('%s: la app arranca sin sesión y sin fallar', async (_n, value) => {
    const { data, plugin } = fakePlugin();
    if (value !== null) data.set('sb-localhost-auth-token', value);
    const { auth } = await boot(plugin);
    expect(auth.user()).toBeNull();
  });

  it('si el plugin lanza al leer, la app arranca sin sesión', async () => {
    const { plugin } = fakePlugin();
    plugin.getItem = vi.fn().mockRejectedValue(new Error('x'));
    expect((await boot(plugin)).auth.user()).toBeNull();
  });
});
