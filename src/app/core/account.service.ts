import { Injectable, inject } from '@angular/core';

import { AuthService } from './auth.service';
import { PENDING_PREFIX, localStore } from './local-store';
import { SupabaseService } from './supabase.service';

const BUCKET = 'exercise-images';
const PAGE = 100;
/** Tope de vueltas al listar el prefijo (cada persona tiene como máximo unas decenas de fotos). */
const MAX_PAGES = 20;

/**
 * Derecho de supresión: borra la cuenta y todos sus datos.
 *
 * Orden (cada paso solo corre si el anterior terminó bien, así un fallo se puede reintentar):
 *  1. Fotos de ejercicios propios: se lista y se borra con la API de Storage todo el prefijo `<uid>/` del
 *     bucket `exercise-images` (desde SQL no se pueden borrar de forma fiable).
 *  2. RPC `delete_my_account`: borra la cuenta; la cascada de la base borra el resto.
 *  3. Limpieza local: cierre de sesión (catálogo, caché, borradores, sesión guardada) y también la cola de
 *     entrenamientos pendientes y rechazados de ESA persona, que el cierre de sesión normal conserva.
 */
@Injectable({ providedIn: 'root' })
export class AccountService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  async deleteAccount(): Promise<void> {
    const uid = this.auth.user()?.id;
    if (!uid) throw new Error('Sin sesión');

    await this.removePhotos(uid);

    const { error } = await this.sb.rpc('delete_my_account');
    if (error) throw new Error(error.message);

    // La cuenta ya no existe: lo local se limpia pase lo que pase con la revocación en el servidor.
    try {
      await this.auth.signOut();
    } finally {
      localStore.remove(`${PENDING_PREFIX}${uid}`);
      localStore.remove(`${PENDING_PREFIX}${uid}.rejected`);
      localStore.remove('session-owner');
    }
  }

  /** Borra todas las fotos de `<uid>/`. Un bucket inexistente (Storage sin habilitar) no es un error. */
  private async removePhotos(uid: string): Promise<void> {
    const bucket = this.sb.storage.from(BUCKET);
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, error } = await bucket.list(uid, { limit: PAGE });
      if (error) {
        if (isMissingBucket(error)) return;
        throw new Error(error.message);
      }
      const names = (data ?? []).filter((f) => !!f.name).map((f) => `${uid}/${f.name}`);
      if (names.length === 0) return;
      const { error: removeError } = await bucket.remove(names);
      if (removeError) throw new Error(removeError.message);
      if (names.length < PAGE) return;
    }
  }
}

function isMissingBucket(error: { message?: string; statusCode?: string | number }): boolean {
  return String(error.statusCode) === '404' || /bucket not found/i.test(error.message ?? '');
}
