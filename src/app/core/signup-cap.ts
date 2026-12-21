/** SQLSTATE y mensaje que usa la base (migración 032) al superar el tope diario de cuentas nuevas. */
export const SIGNUP_CAP_SQLSTATE = 'DG020';
export const SIGNUP_CAP_MESSAGE = 'Límite diario de cuentas nuevas alcanzado';

/**
 * ¿El error del registro (supabase-js `signUp`) es el tope diario de cuentas nuevas? GoTrue no reenvía el mensaje del
 * trigger: responde HTTP 500 `unexpected_failure` «Database error saving new user» (verificado contra el Auth local).
 * También se reconoce el mensaje propio por si un Auth Hook «Before User Created» lo devolviera tal cual.
 * Un 500 igual puede tener otra causa, así que la app debe mostrar un mensaje que sirva en ambos casos.
 */
export function isSignupCapError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: unknown; status?: unknown; message?: unknown };
  const message = typeof e.message === 'string' ? e.message : '';
  if (e.code === SIGNUP_CAP_SQLSTATE || message.includes(SIGNUP_CAP_MESSAGE)) return true;
  return (e.status === 500 || e.code === 'unexpected_failure') && /database error saving new user/i.test(message);
}

/** Mensaje en español para mostrar cuando `isSignupCapError` es verdadero. */
export const SIGNUP_CAP_USER_MESSAGE =
  'El registro no está disponible por hoy. Inténtalo mañana o entra como invitado.';
