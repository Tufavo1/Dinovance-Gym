/**
 * Estado del mesociclo a partir de datos reales (fase 6b). TypeScript puro y determinista, sin Angular ni reloj
 * (las fechas llegan como argumento). Alimenta a `planWeek` con la semana del plan, las semanas de fatiga
 * y la última descarga.
 *
 * No hay un registro aparte de "descargas hechas": la última descarga es la que el propio plan prescribió
 * (se reproduce `planWeek` semana a semana con los mismos datos), de modo que el resultado es determinista y
 * coherente con lo que la persona vio.
 */
import { planWeek } from './mesocycle';

/**
 * Semanas de un mesociclo por defecto, solo si el programa del perfil no la trae (`programme.mesocycleWeeks`,
 * evidence/programming.ts). Tras tantas semanas desde la última descarga toca otra (R-10).
 */
export const DEFAULT_MESOCYCLE_WEEKS = 5;
/** Tope de semanas que se reproducen (dos años): evita bucles largos con fechas absurdas. */
const MAX_REPLAY_WEEKS = 104;
const WEEK_MS = 7 * 86_400_000;

/** Semana del plan (1 = la semana en que empezó la rutina) en la que cae `dateIso`. Puede ser <= 0 antes del inicio. */
export function weekIndexOf(startIso: string, dateIso: string): number {
  const start = Date.parse(startIso);
  const date = Date.parse(dateIso);
  if (!Number.isFinite(start) || !Number.isFinite(date)) return 1;
  return Math.floor((date - start) / WEEK_MS) + 1;
}

/** Semanas seguidas con fatiga alta (alguna decisión A5) que terminan en `week` (o en la anterior si `week` aún no tiene). */
export function fatigueWeeksAt(week: number, a5Weeks: ReadonlySet<number>): number {
  let w = a5Weeks.has(week) ? week : week - 1;
  let n = 0;
  while (a5Weeks.has(w)) {
    n++;
    w--;
  }
  return n;
}

export interface WeekStateInput {
  /** Semana actual del plan (>= 1). */
  week_index: number;
  level: number;
  cautious: boolean;
  /** Semanas (índice del plan) con alguna decisión A5. */
  a5_weeks: ReadonlySet<number>;
  /** Semanas (índice del plan) de cada entrenamiento terminado de la persona. */
  workout_weeks: readonly number[];
  /** Duración del mesociclo del perfil; por defecto DEFAULT_MESOCYCLE_WEEKS. */
  mesocycle_weeks?: number;
}

export interface WeekState {
  week_index: number;
  has_history: boolean;
  fatigue_weeks: number;
  last_deload_week: number | null;
}

/** Entrada completa de `planWeek` para la semana actual. */
export function weekState(input: WeekStateInput): WeekState {
  const meso = input.mesocycle_weeks ?? DEFAULT_MESOCYCLE_WEEKS;
  const current = Math.max(1, Math.floor(input.week_index));
  const hasHistoryAt = (w: number): boolean => input.workout_weeks.some((x) => x < w);
  let last: number | null = null;
  for (let w = Math.max(1, current - MAX_REPLAY_WEEKS); w < current; w++) {
    const plan = planWeek({
      week_index: w,
      has_history: hasHistoryAt(w),
      level: input.level,
      cautious: input.cautious,
      mesocycle_weeks: meso,
      fatigue_weeks: fatigueWeeksAt(w, input.a5_weeks),
      last_deload_week: last,
    });
    if (plan.phase === 'descarga') last = w;
  }
  return {
    week_index: current,
    has_history: input.workout_weeks.length > 0,
    fatigue_weeks: fatigueWeeksAt(current, input.a5_weeks),
    last_deload_week: last,
  };
}
