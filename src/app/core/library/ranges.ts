/**
 * Rangos de 5 en 5 con los que la biblioteca publica la edad, el peso y la estatura del creador (auditoría M-1): el
 * servidor (`public._band`, migración 031) los arma así y nunca guarda el dato exacto. TypeScript puro y determinista;
 * la vista previa de la pantalla de publicar usa estas mismas funciones para mostrar lo que realmente se publicará.
 */

/** Ancho del rango, igual al de `public._band` (años, kg y cm). */
export const BAND_STEP = 5;

/** Rango que contiene el valor: 32 -> "30-34", 84.9 -> "80-84", 85 -> "85-89". Valores inválidos o negativos: null. */
export function bandOf(value: number | null | undefined, step: number = BAND_STEP): string | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0 || step < 1) return null;
  const low = Math.floor(value / step) * step;
  return `${low}-${low + step - 1}`;
}

/** Punto medio de un rango "80-84" (82). Un número suelto se devuelve igual; cualquier otra cosa, undefined. */
export function bandMidpoint(range: number | string | null | undefined): number | undefined {
  if (typeof range === 'number') return Number.isFinite(range) ? range : undefined;
  if (typeof range !== 'string') return undefined;
  const m = /^(\d+)-(\d+)$/.exec(range.trim());
  if (!m) return undefined;
  const low = Number(m[1]);
  const high = Number(m[2]);
  return high >= low ? (low + high) / 2 : undefined;
}
