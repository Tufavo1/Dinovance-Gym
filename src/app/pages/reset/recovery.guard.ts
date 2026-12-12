import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';

import { AuthService } from '../../core/auth.service';

/**
 * /restablecer solo se abre desde el enlace de recuperación (`recoveryMode`).
 * Sin enlace válido manda a pedir uno nuevo, con un mensaje claro.
 */
export const recoveryGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialized;
  return auth.recoveryMode() ? true : router.createUrlTree(['/recuperar'], { queryParams: { enlace: 'invalido' } });
};
