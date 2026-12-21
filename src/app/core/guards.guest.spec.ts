/** Modo invitado y guardas de ruta: el invitado no llega a pantallas de cuenta; el registrado no nota nada. */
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

import { routes } from '../app.routes';
import { AuthService } from './auth.service';
import { authGuard, entryGuard, guestGuard, guestModeGuard, guestProfiledGuard, unknownRouteGuard } from './guards';
import { GUEST_NEEDS_ACCOUNT, GuestModeService } from './guest-mode.service';
import { GUEST_ANSWERS_DEFAULT } from './guest/guest-profile';

const SESSION = { user: { id: 'u1' } } as unknown as Session;

function setup(session: Session | null = null) {
  const auth = { initialized: Promise.resolve(), session: signal<Session | null>(session) };
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: auth }] });
  return { auth, guest: TestBed.inject(GuestModeService) };
}

async function run(guard: CanActivateFn): Promise<string | boolean> {
  const r = await TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
  return r instanceof UrlTree ? r.toString() : (r as boolean);
}

/** Rutas que exigen cuenta: todas las que usan authGuard. */
const ACCOUNT_ROUTES = routes.filter((r) => (r.canActivate ?? []).includes(authGuard));

describe('invitado y authGuard', () => {
  it('hay rutas de cuenta que revisar (perfil, plan, progreso, informe, pareja, datos, mensajes...)', () => {
    const paths = ACCOUNT_ROUTES.map((r) => r.path);
    for (const p of [
      'perfil',
      'rutina',
      'crear-rutina',
      'progreso',
      'informe',
      'evolucion',
      'pareja',
      'mis-datos',
      'ejercicios-propios',
      'mensajes',
      'tu',
      'comunidad',
      'entrenar/:dayId',
    ]) {
      expect(paths).toContain(p);
    }
  });

  it.each(ACCOUNT_ROUTES.map((r) => [r.path]))('invitado en /%s: va a su inicio con un aviso corto', async (path) => {
    expect(path).toBeTruthy();
    const { guest } = setup();
    await guest.start();
    expect(await run(authGuard)).toBe('/invitado');
    expect(guest.notice()).toBe(GUEST_NEEDS_ACCOUNT);
    expect(GUEST_NEEDS_ACCOUNT.length).toBeLessThan(30);
  });

  it('sin sesión y sin haber entrado: el modo invitado se activa solo, con el aviso corto', async () => {
    const { guest } = setup();
    expect(guest.active()).toBe(false);
    expect(await run(authGuard)).toBe('/invitado');
    expect(guest.active()).toBe(true);
    expect(guest.notice()).toBe(GUEST_NEEDS_ACCOUNT);
  });

  it('con sesión: pasa, aunque el modo invitado hubiera quedado activo', async () => {
    const { guest } = setup(SESSION);
    guest.active.set(true);
    expect(await run(authGuard)).toBe(true);
  });

  it('el login y el registro siguen abiertos para el invitado', async () => {
    const { guest } = setup();
    await guest.start();
    expect(await run(guestGuard)).toBe(true);
  });
});

describe('guardas propias del modo invitado', () => {
  it('guestModeGuard: solo con el modo activo y sin sesión', async () => {
    const { guest, auth } = setup();
    expect(guest.active()).toBe(false);
    expect(await run(guestModeGuard)).toBe(true);
    expect(guest.active()).toBe(true);
    auth.session.set(SESSION);
    expect(await run(guestModeGuard)).toBe('/home');
  });

  it('guestProfiledGuard: pide el cuestionario antes de entrenar', async () => {
    const { guest } = setup();
    await guest.start();
    expect(await run(guestProfiledGuard)).toBe('/invitado/cuestionario');
    guest.setAnswers(GUEST_ANSWERS_DEFAULT);
    expect(await run(guestProfiledGuard)).toBe(true);
  });

  it('ninguna ruta de cuenta queda bajo /invitado', () => {
    const inv = routes.find((r) => r.path === 'invitado');
    const paths = (inv?.children ?? []).map((c) => c.path);
    expect(paths).toEqual(['cuestionario', '', 'plantilla/:id', 'comunidad/:id', 'entrenar/:dayId', 'tu', 'glosario']);
    // Solo entrenar exige el cuestionario: la lista y el detalle se ven sin preguntar nada.
    const guarded = (inv?.children ?? []).filter((c) => (c.canActivate ?? []).includes(guestProfiledGuard));
    expect(guarded.map((c) => c.path)).toEqual(['entrenar/:dayId']);
    expect(inv?.children?.some((c) => (c.canActivate ?? []).includes(authGuard))).toBe(false);
  });
});

describe('arranque sin pantalla de entrada', () => {
  it('sin sesión: la ruta vacía entra directo al invitado y lo activa', async () => {
    const { guest } = setup();
    expect(await run(entryGuard)).toBe('/invitado');
    expect(guest.active()).toBe(true);
    expect(guest.notice()).toBeNull();
  });

  it('con sesión: la ruta vacía va a /home y no activa el invitado', async () => {
    const { guest } = setup(SESSION);
    expect(await run(entryGuard)).toBe('/home');
    expect(guest.active()).toBe(false);
  });

  it('dirección desconocida: sin sesión al invitado; con sesión se ve la página 404', async () => {
    setup();
    expect(await run(unknownRouteGuard)).toBe('/invitado');
    TestBed.resetTestingModule();
    setup(SESSION);
    expect(await run(unknownRouteGuard)).toBe(true);
  });

  it('/login, /registro, /recuperar y /restablecer siguen existiendo y /restablecer conserva su guarda', () => {
    const byPath = (p: string) => routes.find((r) => r.path === p);
    for (const p of ['login', 'registro', 'recuperar']) expect(byPath(p)?.canActivate).toContain(guestGuard);
    expect(byPath('restablecer')?.canActivate?.length).toBe(1);
    expect(byPath('restablecer')?.canActivate).not.toContain(entryGuard);
  });

  it('la ruta vacía y el ** usan las guardas de arranque', () => {
    expect(routes.find((r) => r.path === '')?.canActivate).toEqual([entryGuard]);
    expect(routes.find((r) => r.path === '**')?.canActivate).toEqual([unknownRouteGuard]);
  });
});
