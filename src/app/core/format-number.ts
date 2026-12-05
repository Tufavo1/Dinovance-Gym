/** Número con coma decimal y como máximo `maxDecimals` decimales, sin ceros sobrantes ("12,5", "8"). */
export function formatDecimal(n: number, maxDecimals = 2): string {
  const f = 10 ** maxDecimals;
  return String(Math.round(n * f) / f).replace('.', ',');
}

/** Concordancia de número: singular solo cuando la cantidad es exactamente 1. */
export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}
