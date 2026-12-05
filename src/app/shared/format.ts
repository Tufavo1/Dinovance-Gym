/** Formato de números y fechas de la interfaz, al estilo de Chile: coma decimal y meses cortos. */

/** "87,5", "64", "0,33": hasta `decimals` decimales, sin ceros sobrantes y con coma. */
export function formatNumber(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '–';
  const k = 10 ** decimals;
  const rounded = Math.round(n * k) / k;
  return String(Object.is(rounded, -0) ? 0 : rounded).replace('.', ',');
}

/** "87,5 kg" (un entero queda sin ",0"). */
export function formatKg(n: number, decimals = 2): string {
  return `${formatNumber(n, decimals)} kg`;
}

/** Cambio con signo: "+2,5", "−1" (menos tipográfico) o "0". */
export function formatSigned(n: number, decimals = 1): string {
  const t = formatNumber(Math.abs(n), decimals);
  if (t === '0') return '0';
  return `${n > 0 ? '+' : '−'}${t}`;
}

/** Acepta "2026-11-30" (fecha civil, sin desfase de zona horaria) o una marca de tiempo ISO completa. */
function toDate(iso: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso);
}

/** "30 nov" o, con `withYear`, "30 nov 2026". */
export function formatDay(iso: string, withYear = false): string {
  const d = toDate(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}
