import { Injectable, inject } from '@angular/core';

import { AuthService } from './auth.service';
import { fetchAllRows } from './paginate';
import { quotaMessage } from './quota-error';
import { SupabaseService } from './supabase.service';

export const CLEARANCE_NOTE_MAX = 200;

export type ClearanceErrorCode = 'sin_sesion' | 'invalido' | 'no_encontrado' | 'tope' | 'desconocido';

export class ClearanceError extends Error {
  constructor(
    readonly errorCode: ClearanceErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ClearanceError';
  }
}

/** Traduce un error de PostgREST (SQLSTATE) a un error con mensaje en español. */
export function toClearanceError(error: unknown): ClearanceError {
  if (error instanceof ClearanceError) return error;
  const quota = quotaMessage(error);
  if (quota) return new ClearanceError('tope', quota, { cause: error });
  switch ((error as { code?: unknown } | null | undefined)?.code) {
    case '42501':
      return new ClearanceError('sin_sesion', 'Inicia sesión para continuar.', { cause: error });
    case 'P0002':
      return new ClearanceError('no_encontrado', 'No se encontró el ejercicio.', { cause: error });
    case '22023':
      return new ClearanceError('invalido', `La nota admite hasta ${CLEARANCE_NOTE_MAX} caracteres.`, { cause: error });
    default:
      return new ClearanceError('desconocido', 'No se pudo guardar. Revisa tu internet.', { cause: error });
  }
}

/**
 * Autorización de un profesional para un ejercicio que la salud de la persona bloquea (migración 031). Con una
 * autorización ACTIVA, el creador manual lo permite (y la base lo acepta) solo para ESTA persona. El generador
 * automático no la usa. Una rutina copiada o compartida se evalúa con las autorizaciones de quien la recibe.
 */
@Injectable({ providedIn: 'root' })
export class ExerciseClearanceService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  /** Ids de los ejercicios con autorización activa. */
  async list(): Promise<Set<string>> {
    this.requireUid();
    const rows = await fetchAllRows<{ exercise_id: string }>((from, to) =>
      this.sb
        .from('exercise_clearances')
        .select('exercise_id')
        .is('revoked_at', null)
        .order('exercise_id')
        .range(from, to),
    );
    return new Set(rows.map((r) => r.exercise_id));
  }

  /** Declara (o actualiza la nota de) la autorización. Idempotente. */
  async grant(exerciseId: string, note?: string | null): Promise<void> {
    this.requireUid();
    const clean = (note ?? '').trim();
    if (clean.length > CLEARANCE_NOTE_MAX) {
      throw new ClearanceError('invalido', `La nota admite hasta ${CLEARANCE_NOTE_MAX} caracteres.`);
    }
    const { error } = await this.sb.rpc('grant_exercise_clearance', {
      p_exercise_id: exerciseId,
      p_note: clean === '' ? null : clean,
    });
    if (error) throw toClearanceError(error);
  }

  /** Quita la autorización activa. Idempotente. */
  async revoke(exerciseId: string): Promise<void> {
    this.requireUid();
    const { error } = await this.sb.rpc('revoke_exercise_clearance', { p_exercise_id: exerciseId });
    if (error) throw toClearanceError(error);
  }

  private requireUid(): void {
    if (!this.auth.user()?.id) throw new ClearanceError('sin_sesion', 'Inicia sesión para continuar.');
  }
}
