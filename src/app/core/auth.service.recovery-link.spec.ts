/**
 * Enlace de recuperación (flujo PKCE): con el cliente REAL de supabase-js y un `fetch` simulado, tras
 * canjear el `?code=` de /restablecer se emite PASSWORD_RECOVERY y `recoveryMode` ya es true cuando se
 * resuelve `initialized` (el guard de /restablecer espera `initialized` y luego lee recoveryMode).
 */
import { TestBed } from '@angular/core/testing';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it } from 'vitest';

import { AuthService } from './auth.service';
import { buildAuthOptions } from './secure-session-storage';
import { SupabaseService } from './supabase.service';

const UID = '00000000-0000-4000-a000-0000000000a9';
const b64url = (v: unknown) => btoa(JSON.stringify(v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const exchanges: string[] = [];
const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const json = (b: unknown, status = 200) =>
    new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
    exchanges.push(String(init?.body));
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = [b64url({ alg: 'HS256', typ: 'JWT' }), b64url({ sub: UID, exp }), 'firma'].join('.');
    return json({
      access_token: token,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: exp,
      refresh_token: 'r',
      user: {
        id: UID,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'ana@example.test',
        app_metadata: {},
        user_metadata: {},
        created_at: '2026-01-01T00:00:00Z',
      },
    });
  }
  return json({});
};

const clients: SupabaseClient[] = [];
const newClient = () => {
  const c = createClient('http://localhost:54321', 'clave-anon-sintetica', {
    auth: { ...buildAuthOptions(false, 'web'), autoRefreshToken: false },
    global: { fetch: fakeFetch },
  });
  clients.push(c);
  return c;
};

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.auth.dispose()));
  history.replaceState(null, '', '/');
  localStorage.clear();
  exchanges.length = 0;
  TestBed.resetTestingModule();
});

async function boot(path: string, requestFirst: boolean) {
  localStorage.clear();
  history.replaceState(null, '', '/recuperar');
  if (requestFirst) {
    // La persona pidió el enlace en ESTE navegador: se guarda el verificador PKCE.
    await newClient().auth.resetPasswordForEmail('ana@example.test');
  }
  history.replaceState(null, '', path);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: { client: newClient() } }] });
  const auth = TestBed.inject(AuthService);
  let atInitialized: boolean | undefined;
  await auth.initialized.then(() => (atInitialized = auth.recoveryMode()));
  return { auth, atInitialized };
}

describe('Enlace de recuperación de contraseña (PKCE)', () => {
  it('web usa flujo PKCE; la APK no lo necesita', () => {
    expect(buildAuthOptions(false, 'web').flowType).toBe('pkce');
    expect(buildAuthOptions(true, 'android').flowType).toBeUndefined();
  });

  it('/restablecer?code=… en el mismo navegador: canjea el código y recoveryMode es true al resolverse initialized', async () => {
    const { atInitialized, auth } = await boot('/restablecer?code=abc123', true);
    expect(exchanges).toHaveLength(1);
    expect(exchanges[0]).toContain('abc123');
    expect(atInitialized).toBe(true);
    expect(auth.recoveryMode()).toBe(true);
  });

  it('un enlace con tokens en el hash (flujo implícito, posible fijación de sesión) no inicia sesión ni activa recoveryMode', async () => {
    const { atInitialized, auth } = await boot('/restablecer#access_token=x&refresh_token=y&type=recovery', false);
    expect(atInitialized).toBe(false);
    expect(auth.user()).toBeNull();
  });

  it('abierto en otro navegador (sin verificador PKCE): no hay sesión de recuperación', async () => {
    const { atInitialized, auth } = await boot('/restablecer?code=abc123', false);
    expect(exchanges).toHaveLength(0);
    expect(atInitialized).toBe(false);
    expect(auth.user()).toBeNull();
  });

  it('sin enlace, recoveryMode queda en false', async () => {
    const { atInitialized } = await boot('/', false);
    expect(atInitialized).toBe(false);
  });
});
