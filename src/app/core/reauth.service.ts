import { Injectable, inject } from '@angular/core';

import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

/**
 * Vuelve a pedir la contraseña antes de una acción irreversible (borrar la cuenta, VULN-004). Se verifica con el
 * mismo cliente de autenticación y el correo de la sesión: si alguien se lleva el teléfono desbloqueado, la sesión
 * abierta no basta para borrar la cuenta.
 */
@Injectable({ providedIn: 'root' })
export class ReauthService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  /**
   * true si la contraseña es la de la sesión; false si es incorrecta. Un fallo de red u otro error del servidor
   * NO es "incorrecta": lanza, para que la persona no crea que se equivocó.
   */
  async verifyPassword(password: string): Promise<boolean> {
    const email = this.auth.user()?.email;
    if (!email) throw new Error('Sin sesión');
    if (!password) return false;
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (!error) return true;
    const e = error as { status?: number; code?: string };
    if (e.code === 'invalid_credentials' || e.status === 400) return false;
    throw new Error(error.message);
  }
}
