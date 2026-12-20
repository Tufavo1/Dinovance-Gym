/**
 * Escala de esfuerzo que ve la persona: RIR (repeticiones en reserva) o RPE (esfuerzo percibido, 6-10).
 * Internamente SE GUARDA SIEMPRE el RIR entero (0-4, donde 4 = "4 o más"), así que el análisis de progreso funciona
 * igual con cualquiera de las dos escalas. RPE = 10 - RIR (Zourdos 2016). Los medios puntos de RPE no existen en
 * el modelo (el RIR guardado es entero): al convertir se redondean hacia más reserva.
 */
import type { TrainingMode } from '../models';
import { EFFORT_OPTIONS } from './training-mode';
import { rpeOf } from '../prescription/set-plan';

export type EffortScale = 'rir' | 'rpe';

export const MIN_RIR = 0;
export const MAX_RIR = 4;

const clampRir = (n: number): number => Math.min(MAX_RIR, Math.max(MIN_RIR, n));

/** RIR (0-4) -> RPE (10-6). */
export const rirToRpe = (rir: number): number => rpeOf(clampRir(Math.round(rir)));

/** RPE (6-10; admite medios puntos) -> RIR entero (0-4). Un medio punto sube la reserva: RPE 9,5 -> RIR 1. */
export const rpeToRir = (rpe: number): number => clampRir(Math.round(10 - rpe));

/** Etiqueta corta de un RIR guardado en la escala elegida: "RIR 2" / "RPE 8". 4 = "4 o más" / "RPE 6". */
export function effortScaleLabel(scale: EffortScale, rir: number): string {
  const r = clampRir(Math.round(rir));
  if (scale === 'rir') return r >= MAX_RIR ? 'RIR 4 o más' : `RIR ${r}`;
  return r >= MAX_RIR ? 'RPE 6 o menos' : `RPE ${rirToRpe(r)}`;
}

/** Rango objetivo en la escala: RIR [1,2] -> "RIR 1-2" / "RPE 8-9". */
export function effortRangeLabel(scale: EffortScale, range: readonly [number, number]): string {
  const [lo, hi] = range;
  if (scale === 'rir') return lo === hi ? `RIR ${lo}` : `RIR ${lo}-${hi}`;
  const [a, b] = [rirToRpe(hi), rirToRpe(lo)];
  return a === b ? `RPE ${a}` : `RPE ${a}-${b}`;
}

export interface EffortChoice {
  /** RIR que se guarda. */
  rir: number;
  label: string;
  text: string;
  hint: string;
}

const AVANZADO_TEXT: { rir: number; text: Record<EffortScale, string>; hint: string }[] = [
  { rir: 0, text: { rir: 'No podía ni una más', rpe: 'Máximo esfuerzo' }, hint: 'Al máximo' },
  { rir: 1, text: { rir: 'Me quedaba 1', rpe: 'Muy duro' }, hint: 'Muy duro' },
  { rir: 2, text: { rir: 'Me quedaban 2', rpe: 'Duro' }, hint: 'Duro' },
  { rir: 3, text: { rir: 'Me quedaban 3', rpe: 'Moderado' }, hint: 'Moderado' },
  { rir: 4, text: { rir: 'Me quedaban 4 o más', rpe: 'Liviano' }, hint: 'Fácil' },
];

/**
 * Opciones que muestra la UI al registrar una serie. Modo avanzado: las 5 opciones en la escala elegida (RPE 10 a 6
 * o RIR 0 a 4). Modo básico: las 3 de siempre (Fácil, Justo, Al límite), que guardan RIR 4, 2 y 0.
 */
export function effortScaleOptions(scale: EffortScale, mode: TrainingMode): EffortChoice[] {
  if (mode === 'basico') {
    return EFFORT_OPTIONS.map((o) => ({
      rir: o.rir,
      label: effortScaleLabel(scale, o.rir),
      text: o.label,
      hint: o.label,
    }));
  }
  return AVANZADO_TEXT.map((o) => ({
    rir: o.rir,
    label: effortScaleLabel(scale, o.rir),
    text: o.text[scale],
    hint: o.hint,
  }));
}
