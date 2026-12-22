/** Regla del nombre público al compartir una rutina: la misma que aplica el servidor (migración 034, VULN-006). */
const ALIAS_RE = /^[A-Za-z0-9ÁÀÂÄÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇáàâäãéèêëíìîïóòôöõúùûüñç .-]+$/;

export const ALIAS_MAX = 40;

/** Mensaje corto, el mismo en el cliente y al traducir el error del servidor. */
export const ALIAS_ERROR = 'Usa letras, números, espacio, punto o guion. Hasta 40 caracteres.';

/** Vacío es válido (se publica como Anónimo). */
export function isValidAlias(alias: string): boolean {
  const a = alias.trim();
  return a === '' || (a.length <= ALIAS_MAX && ALIAS_RE.test(a));
}
