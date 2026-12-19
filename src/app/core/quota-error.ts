/** SQLSTATE que usa la base (migración 028) cuando una persona llega al tope de filas de una tabla. */
export const QUOTA_SQLSTATE = 'DG010';

const FALLBACK =
  'Llegaste al máximo de datos que se pueden guardar en tu cuenta. Borra registros antiguos que ya no necesites.';

/** ¿El error de PostgREST es el tope de cuota por persona (DG010)? */
export function isQuotaError(error: unknown): boolean {
  return (error as { code?: unknown } | null | undefined)?.code === QUOTA_SQLSTATE;
}

/**
 * Mensaje en español para un error de cuota, o `null` si el error es otro. El servidor ya responde en español
 * («Llegaste al máximo de 20000 entrenamientos guardados»); si no viene texto se usa uno genérico.
 */
export function quotaMessage(error: unknown): string | null {
  if (!isQuotaError(error)) return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.trim() ? message.trim() : FALLBACK;
}
