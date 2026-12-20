/**
 * Mesociclo (fase 7). TypeScript puro y determinista, sin Angular. No muta la entrada.
 *
 * Una descarga planificada cae en la semana W cuando W - (last_deload_week ?? 0) >= mesocycle_weeks.
 * Prioridad: M1 (calibración) > M3 (descarga planificada) > M4 (fatiga) > M2 (acumulación).
 */
import { plural } from '../format-number';

export type WeekPhase = 'calibracion' | 'acumulacion' | 'descarga';

export interface WeekInput {
  /** Semana del plan, empezando en 1. */
  week_index: number;
  has_history: boolean;
  /** Nivel declarado: 0 principiante, 1 intermedio, 2 avanzado. */
  level: number;
  /** Condición médica, 60+ años o embarazo/posparto. */
  cautious: boolean;
  mesocycle_weeks: number;
  /** Semanas seguidas con fatiga alta. */
  fatigue_weeks: number;
  last_deload_week: number | null;
}

export interface WeekPlan {
  week: number;
  phase: WeekPhase;
  rule: string;
  /** Series añadidas por grupo grande respecto a la semana base. */
  volume_delta_sets: number;
  /** Cambio sobre el RIR objetivo (+ = más fácil). */
  rir_offset: number;
  /** Multiplicador del volumen (1 = sin cambio). */
  volume_factor: number;
  justification: string;
  evidence: string[];
}

// ---------------------------------------------------------------- Constantes

/** M1: semanas de calibración sin historial (R-04: RIR conservador mientras se conoce la carga). */
const CALIBRATION_WEEKS = 2;
/** M3/M4 (R-10): factor de volumen de la descarga; punto medio del rango 0,5-0,6. */
const DELOAD_VOLUME_FACTOR = 0.55;
/** M3/M4 (R-10): la descarga sube el RIR objetivo en 2. */
const DELOAD_RIR_OFFSET = 2;
/** M4: semanas seguidas con fatiga alta que fuerzan una descarga reactiva. */
const FATIGUE_WEEKS_FOR_DELOAD = 2;
/** M4: si hubo descarga hace este número de semanas o menos, no se repite: se baja 1 serie. */
const RECENT_DELOAD_WEEKS = 2;
/** M2 (R-01): series por grupo grande que se añaden en cada semana de acumulación. */
const WEEKLY_SET_STEP = 1;
/** M2: primera semana del mesociclo en la que sube el volumen (con historial). */
const FIRST_INCREASE_POS = 2;
/** M2: sin historial la calibración ocupa las semanas 1-2 y el primer aumento llega en la 4. */
const FIRST_INCREASE_POS_NO_HISTORY = CALIBRATION_WEEKS + 2;
/** M2: en la última semana antes de la descarga el RIR objetivo baja 1 (no en cautela). */
const PRE_DELOAD_RIR_OFFSET = -1;

export const PLANNING_RULES: Record<string, { description: string; evidence: string[] }> = {
  M1: {
    description:
      'Calibración: las 2 primeras semanas sin historial no cambian las series ni las repeticiones en reserva.',
    evidence: ['R-04'],
  },
  M2: {
    description:
      '+1 serie por grupo grande desde la segunda semana si no hay fatiga y 1 repetición menos en reserva antes de la semana más suave (salvo cautela).',
    evidence: ['R-01'],
  },
  M3: {
    description:
      'Semana más suave planificada al cumplirse el bloque: 55 % de las series y 2 repeticiones más en reserva por 1 semana.',
    evidence: ['R-10'],
  },
  M4: {
    description:
      'Semana más suave por fatiga alta 2 semanas seguidas. Si hubo una hace 2 semanas o menos, se baja 1 serie.',
    evidence: ['R-10', 'R-01'],
  },
  M5: { description: 'Misma entrada, misma salida. Todo plan trae regla, justificación y evidencia.', evidence: [] },
};

const evidenceOf = (rule: string): string[] => [...(PLANNING_RULES[rule]?.evidence ?? [])];

function plan(
  input: WeekInput,
  phase: WeekPhase,
  rule: string,
  p: Pick<WeekPlan, 'volume_delta_sets' | 'rir_offset' | 'volume_factor' | 'justification'>,
  evidence = evidenceOf(rule),
): WeekPlan {
  return { week: input.week_index, phase, rule, evidence, ...p };
}

const deload = (input: WeekInput, rule: 'M3' | 'M4', justification: string): WeekPlan =>
  plan(input, 'descarga', rule, {
    volume_delta_sets: 0,
    rir_offset: DELOAD_RIR_OFFSET,
    volume_factor: DELOAD_VOLUME_FACTOR,
    justification,
  });

/** Plan de la semana. Pura y determinista. */
export function planWeek(input: WeekInput): WeekPlan {
  const week = input.week_index;
  const meso = input.mesocycle_weeks;

  // M1: calibración, nunca descarga.
  if (!input.has_history && week <= CALIBRATION_WEEKS) {
    return plan(input, 'calibracion', 'M1', {
      volume_delta_sets: 0,
      rir_offset: 0,
      volume_factor: 1,
      justification: `Semana ${week}: calibración. Las series se mantienen mientras se conocen tus cargas.`,
    });
  }

  const sinceDeload = week - (input.last_deload_week ?? 0);

  // M3: descarga planificada.
  if (sinceDeload >= meso) {
    return deload(
      input,
      'M3',
      `Semana ${week}: más suave tras ${meso} ${plural(meso, 'semana', 'semanas')}. ${Math.round(DELOAD_VOLUME_FACTOR * 100)} % de las series, +${DELOAD_RIR_OFFSET} repeticiones en reserva.`,
    );
  }

  // M4: fatiga sostenida.
  if (input.fatigue_weeks >= FATIGUE_WEEKS_FOR_DELOAD) {
    const recent = input.last_deload_week !== null && week - input.last_deload_week <= RECENT_DELOAD_WEEKS;
    if (!recent) {
      return deload(
        input,
        'M4',
        `Semana ${week}: semana más suave por fatiga alta ${input.fatigue_weeks} semanas seguidas. ${Math.round(DELOAD_VOLUME_FACTOR * 100)} % de las series.`,
      );
    }
    return plan(
      input,
      'acumulacion',
      'M4',
      {
        volume_delta_sets: -WEEKLY_SET_STEP,
        rir_offset: 0,
        volume_factor: 1,
        justification: `Semana ${week}: fatiga alta ${input.fatigue_weeks} semanas, y la ${input.last_deload_week} fue más suave. Baja 1 serie por grupo grande.`,
      },
      evidenceOf('M4'),
    );
  }

  // M2: acumulación.
  const noHistoryStart = !input.has_history && input.last_deload_week === null;
  const firstIncrease = noHistoryStart ? FIRST_INCREASE_POS_NO_HISTORY : FIRST_INCREASE_POS;
  const pos = sinceDeload; // semana dentro del mesociclo actual (1-based)
  const wantsIncrease = pos >= firstIncrease;
  const fatigued = input.fatigue_weeks === 1;
  const delta = wantsIncrease && !fatigued ? WEEKLY_SET_STEP : 0;
  const preDeload = pos === meso - 1 && pos >= FIRST_INCREASE_POS && !input.cautious;
  const rir = preDeload ? PRE_DELOAD_RIR_OFFSET : 0;

  const parts = [`Semana ${week}`];
  if (wantsIncrease && fatigued) parts.push('con fatiga de 1 semana las series no suben');
  else if (delta > 0) parts.push(`+${delta} serie por grupo grande`);
  else parts.push('sin aumento de series todavía');
  if (preDeload) parts.push('1 repetición menos en reserva');
  return plan(input, 'acumulacion', 'M2', {
    volume_delta_sets: delta,
    rir_offset: rir,
    volume_factor: 1,
    justification: `${parts[0]}: ${parts.slice(1).join(' y ')}.`,
  });
}
