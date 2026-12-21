/**
 * PRUEBAS DE CARACTERIZACIÓN de las guardas de ruta (línea de referencia de la Etapa 0).
 * Documentan el comportamiento de HOY, incluido lo que deja pasar cuando no puede decidir.
 */
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  provideRouter,
  UrlTree,
  type ActivatedRouteSnapshot,
  type CanActivateFn,
  type RouterStateSnapshot,
} from '@angular/router';
import type { Session } from '@supabase/supabase-js';

import { AuthService } from './auth.service';
import { authGuard, guestGuard, onboardedGuard } from './guards';
import type { HealthProfile } from './models';
import { SupabaseService } from './supabase.service';

const UID = '00000000-0000-4000-a000-00000000000a';
const SESSION = { user: { id: UID } } as unknown as Session;

/** Perfil de salud completo (cuestionario terminado). */
const ONBOARDED: Partial<HealthProfile> = {
  user_id: UID,
  consent_health_data: true,
  experience: 'principiante',
  goal: 'ganar_musculo',
  last_trained: 'actualmente',
  training_styles: ['musculacion'],
};

interface Reply {
  data: unknown;
  error: { message: string } | null;
}

/** Cliente mínimo de Supabase: cada tabla responde lo que diga `tables`; cuenta las consultas. */
function fakeClient(tables: Record<string, Reply>) {
  const queries: string[] = [];
  const client = {
    from(table: string) {
      queries.push(table);
      const reply = tables[table] ?? { data: null, error: null };
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: () => Promise.resolve(reply),
        then: (ok: (r: Reply) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(reply).then(ok, ko),
      };
      return builder;
    },
  };
  return { client, queries };
}

interface Setup {
  session?: Session | null;
  initialized?: Promise<void>;
  tables?: Record<string, Reply>;
}

function setup({ session = null, initialized = Promise.resolve(), tables = {} }: Setup = {}) {
  const auth = { initialized, session: signal<Session | null>(session), user: () => auth.session()?.user ?? null };
  const sb = fakeClient(tables);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      { provide: SupabaseService, useValue: { client: sb.client } },
    ],
  });
  return { auth, queries: sb.queries };
}

async function run(guard: CanActivateFn): Promise<string | boolean> {
  const result = await TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
  );
  if (result instanceof UrlTree) return result.toString();
  if (typeof result === 'boolean') return result;
  throw new Error('La guarda devolvió un valor inesperado');
}

/** true si la promesa sigue pendiente tras vaciar la cola de microtareas. */
async function stillPending(p: Promise<unknown>): Promise<boolean> {
  let done = false;
  void p.then(
    () => (done = true),
    () => (done = true),
  );
  for (let i = 0; i < 20; i++) await Promise.resolve();
  return !done;
}

describe('Caracterización · authGuard', () => {
  it('con sesión: deja pasar', async () => {
    setup({ session: SESSION });
    expect(await run(authGuard)).toBe(true);
  });

  it('sin sesión: entra al modo invitado (/invitado)', async () => {
    setup({ session: null });
    expect(await run(authGuard)).toBe('/invitado');
  });

  it('no decide hasta que se recuperó la sesión guardada', async () => {
    let ready!: () => void;
    const { auth } = setup({ session: null, initialized: new Promise<void>((r) => (ready = r)) });
    const pending = run(authGuard);
    expect(await stillPending(pending)).toBe(true);
    // La sesión guardada aparece justo antes de terminar la inicialización.
    auth.session.set(SESSION);
    ready();
    expect(await pending).toBe(true);
  });

  it('no consulta la base: decide solo con la sesión local', async () => {
    const { queries } = setup({ session: SESSION });
    await run(authGuard);
    expect(queries).toEqual([]);
  });
});

describe('Caracterización · guestGuard', () => {
  it('sin sesión: deja pasar a login y registro', async () => {
    setup({ session: null });
    expect(await run(guestGuard)).toBe(true);
  });

  it('con sesión: redirige a /home', async () => {
    setup({ session: SESSION });
    expect(await run(guestGuard)).toBe('/home');
  });

  it('no decide hasta que se recuperó la sesión guardada', async () => {
    let ready!: () => void;
    const { auth } = setup({ session: null, initialized: new Promise<void>((r) => (ready = r)) });
    const pending = run(guestGuard);
    expect(await stillPending(pending)).toBe(true);
    auth.session.set(SESSION);
    ready();
    expect(await pending).toBe('/home');
  });
});

describe('Caracterización · onboardedGuard', () => {
  const ok = (data: unknown): Reply => ({ data, error: null });
  const fail = (message: string): Reply => ({ data: null, error: { message } });

  it('con sesión y cuestionario completo: deja pasar', async () => {
    setup({ session: SESSION, tables: { health_profiles: ok(ONBOARDED) } });
    expect(await run(onboardedGuard)).toBe(true);
  });

  it('con sesión y sin cuestionario: redirige a /onboarding', async () => {
    setup({ session: SESSION, tables: { health_profiles: ok(null) } });
    expect(await run(onboardedGuard)).toBe('/onboarding');
  });

  it.each([
    ['sin consentimiento de datos de salud', { consent_health_data: false }],
    ['sin experiencia', { experience: null }],
    ['sin objetivo', { goal: null }],
    ['sin fecha del último entrenamiento', { last_trained: null }],
    ['sin modalidades', { training_styles: [] }],
  ])('cuestionario incompleto (%s): redirige a /onboarding', async (_label, missing) => {
    setup({ session: SESSION, tables: { health_profiles: ok({ ...ONBOARDED, ...missing }) } });
    expect(await run(onboardedGuard)).toBe('/onboarding');
  });

  it('sin sesión: redirige a /onboarding sin consultar la base (authGuard, que va antes, manda al invitado)', async () => {
    const { queries } = setup({ session: null });
    expect(await run(onboardedGuard)).toBe('/onboarding');
    expect(queries).toEqual([]);
  });

  it.each(['profiles', 'health_profiles', 'injury_records'])(
    'fallo al cargar %s: DEJA PASAR sin saber si completó el cuestionario (comportamiento actual)',
    async (table) => {
      // Fallo abierto documentado: sin conexión la guarda no bloquea. El acceso a los datos lo
      // sigue protegiendo RLS; lo que se pierde es la garantía de "cuestionario completo".
      setup({ session: SESSION, tables: { health_profiles: ok(null), [table]: fail('Failed to fetch') } });
      expect(await run(onboardedGuard)).toBe(true);
    },
  );

  it('tras un fallo de carga, la siguiente navegación vuelve a consultar y aplica la regla', async () => {
    const tables: Record<string, Reply> = { health_profiles: fail('Failed to fetch') };
    setup({ session: SESSION, tables });
    expect(await run(onboardedGuard)).toBe(true);
    tables['health_profiles'] = ok(null);
    expect(await run(onboardedGuard)).toBe('/onboarding');
  });

  it('una vez cargado el perfil, no vuelve a consultarlo en cada navegación', async () => {
    const { queries } = setup({ session: SESSION, tables: { health_profiles: ok(ONBOARDED) } });
    await run(onboardedGuard);
    const first = queries.length;
    expect(first).toBe(3);
    expect(await run(onboardedGuard)).toBe(true);
    expect(queries.length).toBe(first);
  });

  it('si cambia la persona con sesión, vuelve a cargar el perfil y decide con el suyo', async () => {
    const tables: Record<string, Reply> = { health_profiles: ok(ONBOARDED) };
    const { auth } = setup({ session: SESSION, tables });
    expect(await run(onboardedGuard)).toBe(true);
    auth.session.set({ user: { id: '00000000-0000-4000-a000-00000000000b' } } as unknown as Session);
    tables['health_profiles'] = ok(null);
    expect(await run(onboardedGuard)).toBe('/onboarding');
  });

  it('no decide hasta que se recuperó la sesión guardada', async () => {
    let ready!: () => void;
    const { auth } = setup({
      session: null,
      initialized: new Promise<void>((r) => (ready = r)),
      tables: { health_profiles: ok(ONBOARDED) },
    });
    const pending = run(onboardedGuard);
    expect(await stillPending(pending)).toBe(true);
    auth.session.set(SESSION);
    ready();
    expect(await pending).toBe(true);
  });
});
