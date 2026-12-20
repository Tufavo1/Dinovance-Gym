/**
 * Movilidad previa a cada sesión: arma el protocolo fijo (`mobility-protocol.ts`) para un día y una persona.
 * TypeScript puro y determinista; no depende del catálogo de movilidad.
 *
 *  - Los 6 bloques generales van siempre y en orden.
 *  - El bloque 7 depende del tipo de día: torso/empuje, pierna o ambos si es mixto.
 *  - Con lesión activa de hombro, rodilla o columna se muestra el aviso del kinesiólogo y se MARCAN los pasos que
 *    cargan esa zona ("solo sin dolor y con recorrido reducido"); nunca se quitan en silencio.
 */
import type { Exercise } from '../models';
import {
  APPROACH_SETS,
  KINESIOLOGIST_NOTICE,
  MOBILITY_BLOCKS,
  MOBILITY_CONFIDENCE,
  MOBILITY_INTRO,
  MOBILITY_REFERENCE_IDS,
  MOBILITY_RPE,
  MOBILITY_RULES,
  SPECIFIC_LOWER,
  SPECIFIC_UPPER,
  type MobilityInjuryZone,
  type MobilityStep,
} from './mobility-protocol';

export type MobilityDayType = 'torso' | 'pierna' | 'mixto' | 'otro';

export interface MobilityStepView extends MobilityStep {
  /** Texto si el paso carga una zona con lesión activa; null si no aplica. */
  caution: string | null;
  /** Es un paso repetido del bloque general (bloque 7). */
  repeated: boolean;
}

export interface MobilityBlockView {
  id: string;
  title: string;
  minutes: number;
  minutesLabel: string;
  steps: MobilityStepView[];
}

export interface MobilityPlan {
  dayType: MobilityDayType;
  /** Aviso fijo cuando hay lesión activa de hombro, rodilla o columna. */
  notice: string | null;
  intro: typeof MOBILITY_INTRO;
  rpe: [number, number];
  /** Bloques en orden: los 6 generales y, si corresponde, el bloque 7 específico. */
  blocks: MobilityBlockView[];
  /** Minutos solo de los 6 bloques generales. */
  generalMinutes: number;
  /** Minutos totales (generales + bloque 7). */
  minutes: number;
  approachSets: typeof APPROACH_SETS;
  rules: string[];
  evidence: { confidence: string[]; references: string[] };
}

export interface MobilityViewer {
  injuries: { body_area: string; status: string }[];
}

/** Minutos del protocolo general: lo que se descuenta del tiempo de la sesión cuando no hay detalle del día. */
export const GENERAL_MOBILITY_MINUTES = MOBILITY_BLOCKS.reduce((a, b) => a + b.minutes, 0);

const UPPER = new Set(['chest', 'shoulders', 'triceps', 'lats', 'middle back', 'traps', 'biceps', 'neck']);
const LOWER = new Set(['quadriceps', 'glutes', 'hamstrings', 'calves', 'adductors', 'abductors']);
/** Proporción mínima de cada lado para que el día cuente como mixto. */
const MIXED_SHARE = 0.35;

const ZONE_AREAS: Record<MobilityInjuryZone, string[]> = {
  hombro: ['hombro'],
  rodilla: ['rodilla'],
  columna: ['cuello', 'espalda_alta', 'espalda_baja'],
};
const ZONE_LABEL: Record<MobilityInjuryZone, string> = { hombro: 'hombro', rodilla: 'rodilla', columna: 'columna' };

/** Tipo de día según los músculos principales de los ejercicios de fuerza. */
export function dayTypeOf(
  dayExercises: readonly { exercise_id: string }[],
  catalog: ReadonlyMap<string, Exercise>,
): MobilityDayType {
  let upper = 0;
  let lower = 0;
  for (const it of dayExercises) {
    const ex = catalog.get(it.exercise_id);
    if (!ex || ex.category === 'stretching' || ex.category === 'cardio') continue;
    const m = ex.primary_muscles[0];
    if (UPPER.has(m)) upper++;
    else if (LOWER.has(m)) lower++;
  }
  if (upper + lower === 0) return 'otro';
  const share = upper / (upper + lower);
  if (share >= 1 - MIXED_SHARE) return 'torso';
  if (share <= MIXED_SHARE) return 'pierna';
  return 'mixto';
}

export function mobilityFor(
  dayExercises: readonly { exercise_id: string }[],
  catalog: ReadonlyMap<string, Exercise>,
  viewer: MobilityViewer,
): MobilityPlan {
  const activeAreas = new Set(viewer.injuries.filter((i) => i.status === 'activa').map((i) => i.body_area));
  const injured = (Object.keys(ZONE_AREAS) as MobilityInjuryZone[]).filter((z) =>
    ZONE_AREAS[z].some((a) => activeAreas.has(a)),
  );

  const view = (s: MobilityStep, repeated = false): MobilityStepView => {
    const hit = s.zones.filter((z) => injured.includes(z));
    return {
      ...s,
      repeated,
      caution: hit.length
        ? `Hazlo solo sin dolor y con recorrido reducido (lesión de ${hit.map((z) => ZONE_LABEL[z]).join(' y ')}).`
        : null,
    };
  };

  const blocks: MobilityBlockView[] = MOBILITY_BLOCKS.map((b) => ({
    id: b.id,
    title: b.title,
    minutes: b.minutes,
    minutesLabel: b.minutesLabel,
    steps: b.steps.map((s) => view(s)),
  }));
  const general = [...MOBILITY_BLOCKS].flatMap((b) => b.steps);
  const generalMinutes = GENERAL_MOBILITY_MINUTES;

  const dayType = dayTypeOf(dayExercises, catalog);
  const specifics =
    dayType === 'torso'
      ? [SPECIFIC_UPPER]
      : dayType === 'pierna'
        ? [SPECIFIC_LOWER]
        : dayType === 'mixto'
          ? [SPECIFIC_UPPER, SPECIFIC_LOWER]
          : [];
  let minutes = generalMinutes;
  if (specifics.length) {
    const steps: MobilityStepView[] = [];
    for (const sp of specifics) {
      for (const n of sp.repeat) {
        const base = general.find((s) => s.n === n);
        if (base) steps.push(view(base, true));
      }
      steps.push(view(sp.extra));
    }
    // El bloque 7 dura 1-2 min en total aunque el día sea mixto.
    const block7 = Math.min(2, specifics.length * 1.5 - (specifics.length - 1) * 0.5);
    minutes += block7;
    blocks.push({
      id: 'especifico',
      title: 'Específico del día',
      minutes: block7,
      minutesLabel: '1-2 min',
      steps,
    });
  }

  return {
    dayType,
    notice: injured.length ? KINESIOLOGIST_NOTICE : null,
    intro: MOBILITY_INTRO,
    rpe: MOBILITY_RPE,
    blocks,
    generalMinutes,
    minutes,
    approachSets: APPROACH_SETS,
    rules: MOBILITY_RULES,
    evidence: { confidence: MOBILITY_CONFIDENCE, references: MOBILITY_REFERENCE_IDS },
  };
}
