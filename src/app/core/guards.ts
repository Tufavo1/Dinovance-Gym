import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';

import { AuthService } from './auth.service';
import { GUEST_NEEDS_ACCOUNT, GuestModeService } from './guest-mode.service';
import { ProfileService } from './profile.service';

/**
 * Exige sesión iniciada. Sin sesión no hay pantalla de entrada: la persona pasa al modo invitado (el modo se activa
 * solo) con un aviso corto de que eso necesita cuenta.
 */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const guest = inject(GuestModeService);
  await auth.initialized;
  if (auth.session()) return true;
  if (!guest.active()) await guest.start();
  guest.notice.set(GUEST_NEEDS_ACCOUNT);
  return router.createUrlTree(['/invitado']);
};

/** Arranque: con sesión va a /home; sin sesión entra directo al invitado, a la lista de rutinas. */
export const entryGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const guest = inject(GuestModeService);
  await auth.initialized;
  if (auth.session()) return router.createUrlTree(['/home']);
  if (!guest.active()) await guest.start();
  return router.createUrlTree(['/invitado']);
};

/** Dirección desconocida: con sesión se ve la página 404; sin sesión se entra al invitado. */
export const unknownRouteGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const guest = inject(GuestModeService);
  await auth.initialized;
  if (auth.session()) return true;
  if (!guest.active()) await guest.start();
  return router.createUrlTree(['/invitado']);
};

/** Solo para el modo invitado (sin sesión). Con sesión va a /home; sin sesión el modo se activa solo. */
export const guestModeGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const guest = inject(GuestModeService);
  await auth.initialized;
  if (auth.session()) return router.createUrlTree(['/home']);
  if (!guest.active()) await guest.start();
  return true;
};

/** Ruta segura para volver tras el cuestionario: solo dentro de /invitado (nunca una dirección externa). */
export function guestReturnUrl(url: string | null | undefined): string {
  return url && /^\/invitado(\/[\w\-./]*)?$/.test(url) && !url.includes('..') ? url : '/invitado';
}

/** Entrenar exige el cuestionario temporal (se pregunta recién al empezar, no al abrir la app). */
export const guestProfiledGuard: CanActivateFn = () => {
  const guest = inject(GuestModeService);
  const router = inject(Router);
  return guest.profiled() ? true : router.createUrlTree(['/invitado/cuestionario']);
};

/** Solo para quien NO ha iniciado sesión (login y registro). */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialized;
  return auth.session() ? router.createUrlTree(['/home']) : true;
};

/** Exige haber completado el cuestionario de salud; si no, manda a /onboarding. */
export const onboardedGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const profiles = inject(ProfileService);
  const router = inject(Router);
  // Angular ejecuta las guardas en paralelo: hay que esperar a que se recupere la sesión,
  // si no, al recargar la página el perfil se lee sin usuario y se manda al cuestionario.
  await auth.initialized;
  try {
    await profiles.load();
  } catch {
    // Sin conexión no podemos saberlo; dejamos pasar (el modo offline se resuelve más adelante).
    return true;
  }
  return profiles.isOnboarded() ? true : router.createUrlTree(['/onboarding']);
};
