import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';

import { AuthService } from './auth.service';
import { GUEST_NEEDS_ACCOUNT, GuestModeService } from './guest-mode.service';
import { ProfileService } from './profile.service';

/**
 * Exige sesión iniciada; si no, manda a /login. Un invitado (modo de prueba sin cuenta) que abre una pantalla de
 * cuenta va a su inicio con un aviso corto.
 */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const guest = inject(GuestModeService);
  await auth.initialized;
  if (auth.session()) return true;
  if (guest.active()) {
    guest.notice.set(GUEST_NEEDS_ACCOUNT);
    return router.createUrlTree(['/invitado']);
  }
  return router.createUrlTree(['/login']);
};

/** Solo para el modo invitado (sin sesión). Con sesión va a /home; sin ser invitado, a /login. */
export const guestModeGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const guest = inject(GuestModeService);
  await auth.initialized;
  if (auth.session()) return router.createUrlTree(['/home']);
  return guest.active() ? true : router.createUrlTree(['/login']);
};

/** Dentro del modo invitado: hace falta el cuestionario temporal antes de ver o entrenar rutinas. */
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
