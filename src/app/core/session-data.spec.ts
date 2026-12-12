/**
 * Datos locales, cola offline y cierre de sesión (línea de referencia de la Etapa 0).
 *
 * Dos grupos:
 *  - "Caracterización · …": comportamiento de HOY que debe conservarse (verde).
 *  - "Etapa 0 — …": defectos diagnosticados que backend va a corregir (ROJO hoy, a propósito).
 *
 * Las pruebas usan la API pública de los servicios y el cliente REAL de supabase-js con un `fetch`
 * simulado, de modo que la semántica de sesión (qué borra `signOut`, qué persiste en el teléfono)
 * es la de la librería y no una suposición de la prueba. Todos los datos son sintéticos.
 */
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { Router } from '@angular/router';

import { OnboardingPage } from '../pages/onboarding/onboarding.page';
import { AuthService } from './auth.service';
import { ProfileService } from './profile.service';
import { SupabaseService } from './supabase.service';
import { WorkoutService, type SessionPayload } from './workout.service';

// ---------------------------------------------------------------------------------------
// Servidor simulado
// ---------------------------------------------------------------------------------------
const URL_BASE = 'http://localhost:54321';

interface Person {
  id: string;
  email: string;
}
const ANA: Person = { id: '00000000-0000-4000-a000-00000000000a', email: 'ana.prueba@example.test' };
const BETO: Person = { id: '00000000-0000-4000-a000-00000000000b', email: 'beto.prueba@example.test' };
const PASSWORD = 'clave-sintetica-123';

/** Respuesta del servidor a `log_workout`: guardado, corte de red o un error HTTP de PostgREST. */
type RpcReply = 'ok' | 'network' | { status: number; code: string; message: string };
type RpcHandler = (payload: SessionPayload, uid: string | null, attempt: number) => RpcReply | Promise<RpcReply>;

const VALIDATION: RpcReply = { status: 400, code: '22023', message: 'Fechas no válidas' };
const FORBIDDEN: RpcReply = { status: 403, code: '42501', message: 'Sin sesión' };
const UNAVAILABLE: RpcReply = { status: 503, code: '', message: 'Service Unavailable' };

interface Attempt {
  uid: string | null;
  clientId: string | undefined;
}

class Backend {
  online = true;
  rpc: RpcHandler = () => 'ok';
  /** Cada intento de enviar un entrenamiento, llegue o no. */
  readonly attempts: Attempt[] = [];
  /** Entrenamientos que el servidor aceptó. */
  readonly saved: Attempt[] = [];
  readonly logouts: string[] = [];

  attemptsOf(clientId: string): number {
    return this.attempts.filter((a) => a.clientId === clientId).length;
  }
  savedOf(clientId: string): Attempt[] {
    return this.saved.filter((a) => a.clientId === clientId);
  }

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!this.online) throw new TypeError('Failed to fetch');
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const body = typeof init?.body === 'string' && init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};

    if (url.pathname === '/auth/v1/token') {
      const person = [ANA, BETO].find((p) => p.email === body['email']);
      if (!person || body['password'] !== PASSWORD) {
        return json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
      }
      return json(sessionOf(person));
    }
    if (url.pathname === '/auth/v1/logout') {
      this.logouts.push(url.searchParams.get('scope') ?? 'global');
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/rest/v1/rpc/log_workout') {
      const payload = body['p_workout'] as SessionPayload;
      const uid = uidOf(new Headers(init?.headers).get('authorization'));
      const attempt: Attempt = { uid, clientId: payload.client_id };
      this.attempts.push(attempt);
      const reply = await this.rpc(payload, uid, this.attemptsOf(payload.client_id ?? ''));
      if (reply === 'network') throw new TypeError('Failed to fetch');
      if (reply === 'ok') {
        this.saved.push(attempt);
        return json('99999999-9999-4999-8999-999999999999');
      }
      return json({ code: reply.code, message: reply.message, details: null, hint: null }, reply.status);
    }
    // Cualquier otra lectura (perfil, salud, lesiones): sin filas.
    return json([]);
  };
}

const b64url = (value: unknown): string =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function sessionOf(p: Person) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = [
    b64url({ alg: 'HS256', typ: 'JWT' }),
    b64url({ sub: p.id, role: 'authenticated', aud: 'authenticated', exp }),
    'firma-sintetica',
  ].join('.');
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

function uidOf(authorization: string | null): string | null {
  const payload = authorization?.split(' ')[1]?.split('.')[1];
  if (!payload) return null;
  try {
    return (JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------
// Arranque de la app (y "reinicio": mismo teléfono, mismo almacenamiento, servicios nuevos)
// ---------------------------------------------------------------------------------------
const clients: SupabaseClient[] = [];

async function boot(backend: Backend) {
  TestBed.resetTestingModule();
  const client = createClient(URL_BASE, 'clave-anon-sintetica', {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: backend.fetch },
  });
  clients.push(client);
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: SupabaseService, useValue: { client } }],
  });
  const auth = TestBed.inject(AuthService);
  const workouts = TestBed.inject(WorkoutService);
  await auth.initialized;
  return { client, auth, workouts };
}

async function signIn(auth: AuthService, p: Person): Promise<void> {
  const { error } = await auth.signIn(p.email, PASSWORD);
  if (error) throw error;
  expect(auth.user()?.id).toBe(p.id);
}

/** Deja que terminen las tareas encadenadas (notificaciones de la librería, efectos). */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

let seq = 0;
function workout(note: string): SessionPayload & { client_id: string } {
  seq += 1;
  return {
    routine_day_id: '00000000-0000-4000-a000-0000000000d1',
    started_at: '2026-11-16T10:00:00.000Z',
    finished_at: '2026-11-16T11:00:00.000Z',
    session_rpe: 7,
    guide_rating: null,
    notes: note,
    inol: null,
    client_id: `11111111-1111-4111-8111-${String(seq).padStart(12, '0')}`,
    sets: [{ exercise_id: 'Leg_Press', set_number: 1, reps: 10, weight_kg: 80, rir: 2 }],
  };
}

/** Datos personales que la app deja en el teléfono, con las claves que usa HOY. */
const SECRET = 'SECRETO-SINTETICO';
function seedLocalData(p: Person): void {
  const put = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));
  put(`avanza.routine.${p.id}`, { routine: { name: `${SECRET}-rutina` }, exercises: [] });
  put('avanza.onboarding.draft', { hasMedical: true, medicalNotes: `${SECRET}-salud` });
  put('avanza.session.00000000-0000-4000-a000-0000000000d1', { note: `${SECRET}-sesion` });
  put('avanza.manual.draft', { name: `${SECRET}-manual` });
  put(`avanza.messages.read.${p.id}`, [`${SECRET}-mensaje`]);
}

/** Claves del teléfono que todavía guardan datos personales sembrados por `seedLocalData`. */
function leftovers(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    if ((localStorage.getItem(key) ?? '').includes(SECRET)) keys.push(key);
  }
  return keys.sort();
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.auth.dispose()));
  TestBed.resetTestingModule();
  localStorage.clear();
});

// =====================================================================================
// CARACTERIZACIÓN (verde hoy)
// =====================================================================================
describe('Caracterización · WorkoutService: cola offline', () => {
  it('con conexión: guarda y no deja nada pendiente', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const w = workout('normal');

    expect(await workouts.saveSession(w)).toBe('saved');
    expect(backend.savedOf(w.client_id)).toEqual([{ uid: ANA.id, clientId: w.client_id }]);

    await workouts.flushPending();
    expect(backend.attemptsOf(w.client_id)).toBe(1);
  });

  it('sin red: queda pendiente y se envía una sola vez al volver la conexión, con el mismo client_id', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const w = workout('sin red');

    backend.online = false;
    expect(await workouts.saveSession(w)).toBe('pending');
    expect(backend.saved).toEqual([]);

    backend.online = true;
    await workouts.flushPending();
    expect(backend.savedOf(w.client_id)).toEqual([{ uid: ANA.id, clientId: w.client_id }]);

    await workouts.flushPending();
    expect(backend.savedOf(w.client_id)).toHaveLength(1);
  });

  it('servidor caído (503): queda pendiente y se reintenta', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const w = workout('503');

    backend.rpc = () => UNAVAILABLE;
    expect(await workouts.saveSession(w)).toBe('pending');
    await workouts.flushPending();
    expect(backend.saved).toEqual([]);

    backend.rpc = () => 'ok';
    await workouts.flushPending();
    expect(backend.savedOf(w.client_id)).toHaveLength(1);
  });

  it('un pendiente sobrevive al reinicio de la app', async () => {
    const backend = new Backend();
    let app = await boot(backend);
    await signIn(app.auth, ANA);
    const w = workout('reinicio');
    backend.online = false;
    expect(await app.workouts.saveSession(w)).toBe('pending');

    backend.online = true;
    app = await boot(backend);
    expect(app.auth.user()?.id).toBe(ANA.id);
    await app.workouts.flushPending();
    expect(backend.savedOf(w.client_id)).toEqual([{ uid: ANA.id, clientId: w.client_id }]);
  });

  it('varios pendientes: si la red vuelve a caer a mitad, no se pierde ni se repite ninguno', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const [w1, w2, w3] = [workout('uno'), workout('dos'), workout('tres')];
    backend.online = false;
    for (const w of [w1, w2, w3]) expect(await workouts.saveSession(w)).toBe('pending');

    backend.online = true;
    backend.rpc = (p) => (p.client_id === w2.client_id ? 'network' : 'ok');
    await workouts.flushPending();
    expect(backend.saved.map((s) => s.clientId)).toEqual([w1.client_id, w3.client_id]);

    backend.rpc = () => 'ok';
    await workouts.flushPending();
    await workouts.flushPending();
    for (const w of [w1, w2, w3]) expect(backend.savedOf(w.client_id), w.notes ?? '').toHaveLength(1);
  });

  it('sin sesión: no encola ni envía nada', async () => {
    const backend = new Backend();
    const { workouts } = await boot(backend);
    backend.online = false;
    await expect(workouts.saveSession(workout('anónimo'))).rejects.toThrow('Sin sesión');
    backend.online = true;
    await workouts.flushPending();
    expect(backend.attempts).toEqual([]);
  });

  it('los pendientes de una persona no se envían bajo la sesión de otra', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const w = workout('de Ana');
    backend.online = false;
    expect(await workouts.saveSession(w)).toBe('pending');

    // Beto entra en el mismo teléfono sin que Ana haya cerrado sesión (la sesión se reemplaza).
    backend.online = true;
    await signIn(auth, BETO);
    await workouts.flushPending();
    expect(backend.attempts).toEqual([]);

    // Cuando vuelve Ana, su entrenamiento sale con SU sesión.
    await signIn(auth, ANA);
    await workouts.flushPending();
    expect(backend.savedOf(w.client_id)).toEqual([{ uid: ANA.id, clientId: w.client_id }]);
  });
});

describe('Caracterización · AuthService.signOut', () => {
  it('con conexión: cierra la sesión en el servidor y en el teléfono, y no vuelve al reiniciar', async () => {
    const backend = new Backend();
    let app = await boot(backend);
    await signIn(app.auth, ANA);

    await app.auth.signOut();
    expect(app.auth.session()).toBeNull();
    expect(backend.logouts).toHaveLength(1);

    app = await boot(backend);
    expect(app.auth.session()).toBeNull();
  });

  it('borra del teléfono la rutina en caché, los borradores y los mensajes leídos', async () => {
    const backend = new Backend();
    const { auth } = await boot(backend);
    await signIn(auth, ANA);
    seedLocalData(ANA);
    expect(leftovers()).toHaveLength(5);

    await auth.signOut();
    expect(leftovers()).toEqual([]);
  });

  it('sin red: igualmente borra los datos locales y deja la app sin sesión en memoria', async () => {
    const backend = new Backend();
    const { auth } = await boot(backend);
    await signIn(auth, ANA);
    seedLocalData(ANA);

    backend.online = false;
    await auth.signOut().catch(() => undefined);
    expect(auth.session()).toBeNull();
    expect(leftovers()).toEqual([]);
  });
});

describe('Caracterización · borrador del cuestionario', () => {
  // Contrato desde la ronda 2 de la Etapa 0 (N-05): el borrador conserva el avance ESTRUCTURADO
  // (zonas, tipos, estados, embarazo, nivel…) pero nunca el texto libre médico ni la descripción
  // libre de las lesiones, que la persona vuelve a escribir si hace falta.
  it('la misma persona recupera su avance estructurado al volver a abrir el cuestionario', async () => {
    const backend = new Backend();
    const { auth } = await boot(backend);
    await signIn(auth, ANA);

    const first = TestBed.createComponent(OnboardingPage);
    const page1 = first.componentInstance;
    page1.experience.set('intermedio');
    page1.pregnancy.set('embarazada');
    page1.hasMedical.set(true);
    page1.medicalNotes.set(`${SECRET}-salud`);
    page1.hasInjuries.set(true);
    page1.injuries.set([
      { body_area: 'rodilla', kind: 'lesion', status: 'activa', year: 2024, description: `${SECRET}-lesion` },
      { body_area: 'hombro', kind: 'cirugia', status: 'recuperada', year: 2019, description: '' },
    ]);
    first.detectChanges();
    await settle();
    first.destroy();

    const second = TestBed.createComponent(OnboardingPage);
    second.detectChanges();
    await settle();
    const page2 = second.componentInstance;
    expect(page2.experience()).toBe('intermedio');
    expect(page2.pregnancy()).toBe('embarazada');
    expect(page2.hasMedical()).toBe(true);
    expect(page2.hasInjuries()).toBe(true);
    expect(page2.injuries().map(({ body_area, kind, status, year }) => ({ body_area, kind, status, year }))).toEqual([
      { body_area: 'rodilla', kind: 'lesion', status: 'activa', year: 2024 },
      { body_area: 'hombro', kind: 'cirugia', status: 'recuperada', year: 2019 },
    ]);
    // Los textos libres no se restauran (no se guardaron).
    expect(page2.medicalNotes()).toBe('');
    expect(page2.injuries().map((i) => i.description ?? '')).toEqual(['', '']);
  });
});

// =====================================================================================
// ETAPA 0 — DEFECTOS A CORREGIR (rojo hoy)
// =====================================================================================
describe('Etapa 0 — WorkoutService: errores permanentes y cola offline', () => {
  it.each([
    ['de validación (22023)', VALIDATION],
    ['de permiso (42501)', FORBIDDEN],
  ])('E0-W1 · un error %s llega a la persona y no queda en cola', async (_label, reply) => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const w = workout('inválido');
    backend.rpc = () => reply;

    // Hoy responde 'pending', como si fuera un corte de red.
    await expect(workouts.saveSession(w)).rejects.toBeDefined();

    // Y no se reintenta más adelante.
    await workouts.flushPending();
    await workouts.flushPending();
    expect(backend.attemptsOf(w.client_id)).toBe(1);
  });

  it('E0-W2 · flushPending no reintenta para siempre un entrenamiento que el servidor rechaza', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const [bad, good] = [workout('rechazado'), workout('válido')];
    backend.online = false;
    expect(await workouts.saveSession(bad)).toBe('pending');
    expect(await workouts.saveSession(good)).toBe('pending');

    backend.online = true;
    backend.rpc = (p) => (p.client_id === bad.client_id ? VALIDATION : 'ok');
    // El rechazo de uno no puede impedir el envío del resto, sea cual sea la forma de avisar.
    for (let i = 0; i < 3; i++) await workouts.flushPending().catch(() => undefined);

    expect(backend.savedOf(good.client_id)).toHaveLength(1);
    expect(backend.attemptsOf(good.client_id)).toBe(1);
    expect(backend.attemptsOf(bad.client_id)).toBe(1);
  });

  it('E0-W3 · dos flushPending simultáneos no envían dos veces el mismo entrenamiento', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const w = workout('concurrente');
    backend.online = false;
    expect(await workouts.saveSession(w)).toBe('pending');

    backend.online = true;
    await Promise.all([workouts.flushPending(), workouts.flushPending()]);
    expect(backend.attemptsOf(w.client_id)).toBe(1);
    expect(backend.savedOf(w.client_id)).toHaveLength(1);
  });

  it('E0-W4 · un entrenamiento que se encola mientras se vacía la cola no se pierde', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const [first, second] = [workout('primero'), workout('segundo')];
    backend.online = false;
    expect(await workouts.saveSession(first)).toBe('pending');
    backend.online = true;

    // El envío del primero queda en vuelo; mientras tanto termina otro entrenamiento sin red.
    let release!: () => void;
    const inFlight = new Promise<void>((r) => (release = r));
    backend.rpc = async (p) => {
      if (p.client_id === second.client_id) return 'network';
      await inFlight;
      return 'ok';
    };
    const flushing = workouts.flushPending();
    await settle();
    expect(backend.attemptsOf(first.client_id)).toBe(1);
    expect(await workouts.saveSession(second)).toBe('pending');
    release();
    await flushing;

    backend.rpc = () => 'ok';
    await workouts.flushPending();
    expect(backend.savedOf(first.client_id)).toHaveLength(1);
    expect(backend.savedOf(second.client_id)).toEqual([{ uid: ANA.id, clientId: second.client_id }]);
  });
});

describe('Etapa 0 — AuthService.signOut y datos locales', () => {
  it('E0-A1 · sin red, la sesión local queda invalidada: no se recupera al reiniciar la app', async () => {
    const backend = new Backend();
    let app = await boot(backend);
    await signIn(app.auth, ANA);

    backend.online = false;
    await app.auth.signOut().catch(() => undefined);
    expect(app.auth.session()).toBeNull();

    // La persona cierra la app; otra la abre después, con o sin conexión.
    app = await boot(backend);
    expect(app.auth.session()).toBeNull();
    backend.online = true;
    app = await boot(backend);
    expect(app.auth.session()).toBeNull();
  });

  it.each([
    ['con conexión', true],
    ['sin red', false],
  ])('E0-A2 · cerrar sesión %s no pierde los entrenamientos pendientes de sincronizar', async (_label, online) => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const w = workout('pendiente al salir');
    backend.online = false;
    expect(await workouts.saveSession(w)).toBe('pending');

    backend.online = online;
    await auth.signOut().catch(() => undefined);
    expect(auth.session()).toBeNull();

    backend.online = true;
    await signIn(auth, ANA);
    await workouts.flushPending();
    expect(backend.savedOf(w.client_id)).toEqual([{ uid: ANA.id, clientId: w.client_id }]);
  });

  it('E0-A3 · tras cerrar sesión, los pendientes siguen ligados a su dueña: no salen con la sesión de otra persona', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const w = workout('de Ana');
    backend.online = false;
    expect(await workouts.saveSession(w)).toBe('pending');
    backend.online = true;
    await auth.signOut();

    await signIn(auth, BETO);
    await workouts.flushPending();
    expect(backend.attempts).toEqual([]);
    await auth.signOut();

    await signIn(auth, ANA);
    await workouts.flushPending();
    expect(backend.savedOf(w.client_id)).toEqual([{ uid: ANA.id, clientId: w.client_id }]);
  });

  it('E0-A4 · cerrar sesión conserva los pendientes pero borra el resto de datos locales', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    seedLocalData(ANA);
    const w = workout('pendiente');
    backend.online = false;
    expect(await workouts.saveSession(w)).toBe('pending');
    backend.online = true;

    await auth.signOut();
    expect(leftovers()).toEqual([]);

    await signIn(auth, ANA);
    await workouts.flushPending();
    expect(backend.savedOf(w.client_id)).toHaveLength(1);
  });

  it('E0-A5 · una sesión que termina sin signOut() CONSERVA los borradores y datos de su dueña; si entra otra persona, se limpian', async () => {
    const backend = new Backend();
    const { auth, client } = await boot(backend);
    await signIn(auth, ANA);
    const draft = `avanza.draft.${ANA.id}.workout`;
    localStorage.setItem(draft, JSON.stringify({ note: `${SECRET}-en-curso` }));
    seedLocalData(ANA);

    // La librería emite SIGNED_OUT (refresco fallido, revocada…): nadie llamó a AuthService.signOut().
    await client.auth.signOut({ scope: 'local' });
    await settle();
    expect(auth.session()).toBeNull();
    expect(localStorage.getItem(draft)).toContain('en-curso');

    // Vuelve la MISMA persona: el borrador sigue ahí.
    await signIn(auth, ANA);
    expect(localStorage.getItem(draft)).toContain('en-curso');

    // Otra sesión involuntaria y entra OTRA persona: se limpia todo lo de Ana.
    await client.auth.signOut({ scope: 'local' });
    await settle();
    await signIn(auth, BETO);
    expect(localStorage.getItem(draft)).toBeNull();
    expect(leftovers()).toEqual([]);
  });

  it('E0-A5b · el cierre de sesión explícito sí borra los datos al instante', async () => {
    const backend = new Backend();
    const { auth } = await boot(backend);
    await signIn(auth, ANA);
    seedLocalData(ANA);
    localStorage.setItem(`avanza.draft.${ANA.id}.workout`, JSON.stringify({ note: SECRET }));
    await auth.signOut();
    expect(leftovers()).toEqual([]);
  });
});

describe('Etapa 0 — Borradores con datos de salud', () => {
  it('E0-D1 · el borrador del cuestionario de una persona no se restaura para otra', async () => {
    const backend = new Backend();
    const { auth } = await boot(backend);
    await signIn(auth, ANA);

    const ana = TestBed.createComponent(OnboardingPage);
    ana.componentInstance.hasMedical.set(true);
    ana.componentInstance.medicalNotes.set(`${SECRET}-salud`);
    ana.componentInstance.hasInjuries.set(true);
    ana.componentInstance.injuries.set([
      { body_area: 'rodilla', kind: 'lesion', status: 'activa', year: null, description: `${SECRET}-lesion` },
    ]);
    ana.componentInstance.pregnancy.set('embarazada');
    ana.detectChanges();
    await settle();
    ana.destroy();

    // La sesión pasa a ser la de Beto sin un cierre de sesión explícito de Ana.
    await signIn(auth, BETO);

    const beto = TestBed.createComponent(OnboardingPage);
    beto.detectChanges();
    await settle();
    const page = beto.componentInstance;
    expect(page.medicalNotes()).toBe('');
    expect(page.hasMedical()).toBe(false);
    expect(page.injuries()).toEqual([]);
    expect(page.pregnancy()).toBe('no');
  });
});

// =====================================================================================
// ETAPA 0, RONDA 2 — hallazgos de la revisión de seguridad (rojo hasta que se corrijan)
// =====================================================================================
describe('Etapa 0 — N-05: el borrador del cuestionario no guarda texto médico libre', () => {
  it('E0-D2 · la nota médica y la descripción de las lesiones nunca llegan a localStorage', async () => {
    const backend = new Backend();
    const { auth } = await boot(backend);
    await signIn(auth, ANA);

    const fixture = TestBed.createComponent(OnboardingPage);
    const page = fixture.componentInstance;
    page.hasMedical.set(true);
    page.medicalNotes.set('NOTA-MEDICA-LIBRE-SINTETICA');
    page.hasInjuries.set(true);
    page.injuries.set([
      { body_area: 'rodilla', kind: 'lesion', status: 'activa', year: null, description: 'DESCRIPCION-LESION-LIBRE' },
    ]);
    fixture.detectChanges();
    await settle();
    // Sigue editando: cada guardado automático tampoco puede llevarlos.
    page.medicalNotes.set('NOTA-MEDICA-LIBRE-SINTETICA-2');
    fixture.detectChanges();
    await settle();
    fixture.destroy();

    const stored: string[] = [];
    for (let i = 0; i < localStorage.length; i++) stored.push(localStorage.getItem(localStorage.key(i)!) ?? '');
    const all = stored.join('\n');
    expect(all).not.toContain('NOTA-MEDICA-LIBRE');
    expect(all).not.toContain('DESCRIPCION-LESION-LIBRE');
    // Lo estructurado sí se guardó (la prueba no pasa porque no se guarde nada).
    expect(all).toContain('rodilla');
  });
});

describe('Etapa 0 — N-04: retención de los entrenamientos rechazados', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const rejectedKey = (p: Person) => `avanza.pending-workouts.${p.id}.rejected`;

  /** Rechazado en el formato ANTERIOR (con el payload completo y datos de salud): debe migrarse al leer. */
  function rejected(label: string, ageMs: number): unknown {
    const payload = { ...workout(`${label}-SALUD`), day_name: label };
    return {
      client_id: payload.client_id,
      finished_at: payload.finished_at,
      code: '22023',
      message: 'Fechas no válidas',
      rejected_at: new Date(Date.now() - ageMs).toISOString(),
      payload,
    };
  }

  function seedRejected(p: Person, list: unknown[]): void {
    localStorage.setItem(rejectedKey(p), JSON.stringify(list));
  }

  it('E0-R1 · los rechazados de más de 30 días se purgan del teléfono; los recientes se conservan', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    seedRejected(ANA, [
      rejected('RECHAZADO-VIEJO', 30 * DAY + 60 * 60 * 1000),
      rejected('RECHAZADO-RECIENTE', 29 * DAY),
    ]);

    expect(workouts.rejectedWorkouts().map((r) => r.day_name)).toEqual(['RECHAZADO-RECIENTE']);
    await workouts.flushPending();
    // Purgado de verdad, no solo oculto.
    const raw = localStorage.getItem(rejectedKey(ANA)) ?? '';
    expect(raw).not.toContain('RECHAZADO-VIEJO');
    expect(raw).toContain('RECHAZADO-RECIENTE');
    // Migración del formato anterior: el payload (datos de salud) ya no queda en el teléfono.
    expect(raw).not.toContain('SALUD');
    expect(raw).not.toContain('payload');
  });

  it('E0-R2 · si todos caducaron, no queda nada del rechazado en el teléfono', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    seedRejected(ANA, [rejected('RECHAZADO-VIEJO', 45 * DAY)]);

    expect(workouts.rejectedWorkouts()).toEqual([]);
    await workouts.flushPending();
    expect(localStorage.getItem(rejectedKey(ANA)) ?? '').not.toContain('RECHAZADO-VIEJO');
  });

  it('REG-R3 · los rechazados siguen ligados a su dueña mientras dura su sesión: otra persona no los ve', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    seedRejected(ANA, [rejected('RECHAZADO-DE-ANA', 2 * DAY)]);
    expect(workouts.rejectedWorkouts().map((r) => r.day_name)).toEqual(['RECHAZADO-DE-ANA']);
    await auth.signOut();

    await signIn(auth, BETO);
    expect(workouts.rejectedWorkouts()).toEqual([]);
    await workouts.flushPending();
    expect(backend.attempts).toEqual([]);
  });

  // M2 (auditoría): los rechazados ya no se pueden enviar y no deben quedar en el teléfono al cerrar sesión.
  it('M2 · cerrar sesión borra los rechazados de la persona y conserva sus pendientes de envío', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    seedRejected(ANA, [rejected('RECHAZADO-DE-ANA', 2 * DAY)]);
    const pending = workout('PENDIENTE-DE-ANA');
    backend.online = false;
    expect(await workouts.saveSession(pending)).toBe('pending');
    backend.online = true;

    await auth.signOut();
    expect(localStorage.getItem(rejectedKey(ANA))).toBeNull();
    expect(localStorage.getItem(`avanza.pending-workouts.${ANA.id}`) ?? '').toContain('PENDIENTE-DE-ANA');

    await signIn(auth, ANA);
    expect(workouts.rejectedWorkouts()).toEqual([]);
    await workouts.flushPending();
    expect(backend.savedOf(pending.client_id)).toHaveLength(1);
  });

  it('M2 · una sesión que termina sin signOut() conserva los rechazados de su dueña; otra persona no los ve ni los hereda', async () => {
    const backend = new Backend();
    const { auth, client, workouts } = await boot(backend);
    await signIn(auth, ANA);
    seedRejected(ANA, [rejected('RECHAZADO-DE-ANA', 2 * DAY)]);

    await client.auth.signOut({ scope: 'local' });
    await settle();
    expect(localStorage.getItem(rejectedKey(ANA))).not.toBeNull();
    await signIn(auth, BETO);
    expect(workouts.rejectedWorkouts()).toEqual([]);
    expect(localStorage.getItem(rejectedKey(ANA))).toBeNull();
  });

  it('M2 · no se borran los rechazados de otra persona del teléfono', async () => {
    const backend = new Backend();
    const { auth } = await boot(backend);
    await signIn(auth, ANA);
    seedRejected(BETO, [rejected('RECHAZADO-DE-BETO', 2 * DAY)]);

    await auth.signOut();
    expect(localStorage.getItem(rejectedKey(BETO)) ?? '').toContain('RECHAZADO-DE-BETO');
  });

  it('REG-R4 · un rechazo nuevo conserva solo la cabecera y el motivo, nunca el contenido del entrenamiento', async () => {
    const backend = new Backend();
    const { auth, workouts } = await boot(backend);
    await signIn(auth, ANA);
    const w = { ...workout('rechazado ahora-SALUD'), day_name: 'Día de pierna' };
    backend.online = false;
    expect(await workouts.saveSession(w)).toBe('pending');
    backend.online = true;
    backend.rpc = () => VALIDATION;
    await workouts.flushPending();

    const [r] = workouts.rejectedWorkouts();
    expect(r).toEqual({
      client_id: w.client_id,
      finished_at: w.finished_at,
      day_name: 'Día de pierna',
      sets_count: 1,
      code: '22023',
      message: 'Fechas no válidas',
      rejected_at: r.rejected_at,
    });
    expect(localStorage.getItem(rejectedKey(ANA)) ?? '').not.toContain('SALUD');
    expect(Date.now() - Date.parse(r.rejected_at)).toBeLessThan(60_000);
  });
});

describe('M4 · borrador del cuestionario tras guardarlo', () => {
  const draftKey = (p: Person) => `avanza.draft.${p.id}.onboarding`;

  async function filledPage(backend: Backend) {
    const { auth } = await boot(backend);
    await signIn(auth, ANA);
    const fixture = TestBed.createComponent(OnboardingPage);
    const page = fixture.componentInstance;
    page.experience.set('intermedio');
    page.places.set(['gimnasio']);
    page.goal.set('ganar_musculo');
    page.styles.set(['musculacion']);
    page.lastTrained.set('actualmente');
    page.activityLevel.set('moderado');
    page.sleepHours.set('7_8');
    page.consent.set(true);
    fixture.detectChanges();
    await settle();
    return { fixture, page };
  }

  it('M4 · con el guardado correcto el borrador se borra y no se reescribe', async () => {
    const backend = new Backend();
    const { fixture, page } = await filledPage(backend);
    expect(localStorage.getItem(draftKey(ANA))).not.toBeNull();
    vi.spyOn(TestBed.inject(ProfileService), 'saveOnboarding').mockResolvedValue(undefined);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    await page.finish();
    fixture.detectChanges();
    await settle();
    expect(localStorage.getItem(draftKey(ANA))).toBeNull();

    page.goal.set('perder_grasa'); // un cambio posterior no debe resucitar el borrador
    fixture.detectChanges();
    await settle();
    expect(localStorage.getItem(draftKey(ANA))).toBeNull();
  });

  it('M4 · si el guardado falla, el borrador se conserva', async () => {
    const backend = new Backend();
    const { page } = await filledPage(backend);
    vi.spyOn(TestBed.inject(ProfileService), 'saveOnboarding').mockRejectedValue(new Error('sin red'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await page.finish();
    expect(localStorage.getItem(draftKey(ANA))).not.toBeNull();
  });
});
