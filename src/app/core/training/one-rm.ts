/**
 * 1RM manual: la persona anota su máximo de una repetición y la app lo usa como referencia mientras sea reciente.
 * TypeScript puro; recibe el mapa por parámetro (no llama a ningún servicio).
 */
export interface ManualOneRm {
  kg: number;
  /** Fecha de la medición (AAAA-MM-DD o ISO). */
  measured_on: string;
}

export type OneRmSource = 'manual' | 'estimado';

export interface ResolvedOneRm {
  kg: number;
  source: OneRmSource;
  /** Solo si es manual. */
  measured_on?: string;
}

/** Un 1RM manual vale como referencia hasta 12 semanas después de medirlo. */
export const MANUAL_1RM_MAX_AGE_WEEKS = 12;
const WEEK_MS = 7 * 86_400_000;

const timeOf = (d: Date | string): number => (d instanceof Date ? d.getTime() : new Date(d).getTime());

/** ¿El 1RM manual es válido y reciente (<= 12 semanas) respecto de `today`? */
export function isRecentManualOneRm(
  manual: ManualOneRm | null | undefined,
  today: Date | string,
): manual is ManualOneRm {
  if (!manual || !Number.isFinite(manual.kg) || manual.kg <= 0) return false;
  const age = timeOf(today) - timeOf(manual.measured_on);
  return Number.isFinite(age) && age >= 0 && age <= MANUAL_1RM_MAX_AGE_WEEKS * WEEK_MS;
}

/**
 * Referencia de 1RM de un ejercicio: el manual reciente si existe; si no, el estimado (null si tampoco hay).
 * Un manual vencido o inválido se ignora.
 */
export function resolveOneRm(
  exerciseId: string,
  manual: ReadonlyMap<string, ManualOneRm> | null | undefined,
  estimatedKg: number | null,
  today: Date | string,
): ResolvedOneRm | null {
  const m = manual?.get(exerciseId);
  if (isRecentManualOneRm(m, today)) return { kg: m.kg, source: 'manual', measured_on: m.measured_on };
  if (estimatedKg !== null && Number.isFinite(estimatedKg) && estimatedKg > 0) {
    return { kg: estimatedKg, source: 'estimado' };
  }
  return null;
}

/** Porcentaje del 1RM que es una carga (entero redondeado), o null si no hay referencia. */
export function percentOfOneRm(loadKg: number, oneRmKg: number | null | undefined): number | null {
  if (!oneRmKg || oneRmKg <= 0 || !Number.isFinite(loadKg) || loadKg < 0) return null;
  return Math.round((loadKg / oneRmKg) * 100);
}
