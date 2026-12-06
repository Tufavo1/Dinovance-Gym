import type { PostgrestError } from '@supabase/supabase-js';

/** PostgREST devuelve el estado en la respuesta, separado del detalle de error. */
export function postgrestFailure(error: PostgrestError, status: number) {
  return Object.assign(new Error(error.message, { cause: error }), error, { status });
}

export function requestStatus(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'status' in error && typeof error.status === 'number') {
    return error.status;
  }
  return undefined;
}

export function isAccessDenied(error: unknown): boolean {
  const status = requestStatus(error);
  return status === 401 || status === 403;
}
