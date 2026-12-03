import type { Exercise } from '../models';
import { scheme } from '../evidence/programming';
import {
  prescribeSets,
  type ExerciseRole,
  type GoalKind,
  type PrescribeCtx,
  type SetSpec,
} from '../prescription/set-plan';
import type { AthleteProfile } from './athlete-profile';
import { MAIN_LIFTS, patternOf } from './rules';

export interface Prescription {
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  notes: string | null;
  role: ExerciseRole;
  set_plan: SetSpec[];
  rir_target: [number, number];
  rule_ids: string[];
}

/** Rol del ejercicio: decide RIR, repeticiones, descanso y estructura de series. */
export function roleOf(ex: Exercise): ExerciseRole {
  const cat = ex.category;
  if (cat === 'stretching') return 'movilidad';
  if (cat === 'cardio') return 'cardio';
  if (cat === 'olympic weightlifting') return 'compuesto_principal';
  if (cat === 'plyometrics') return 'compuesto_secundario';
  if (ex.primary_muscles.includes('abdominals')) return 'core';
  // Face Pull es un accesorio de deltoide posterior, aunque el catálogo lo marque como compuesto.
  if (/face pull/i.test(ex.name)) return 'aislamiento';
  if (ex.mechanic === 'compound') {
    return MAIN_LIFTS.has(patternOf(ex.name, '')) ? 'compuesto_principal' : 'compuesto_secundario';
  }
  return 'aislamiento';
}

export function goalKindOf(p: AthleteProfile): GoalKind {
  if (p.styles.includes('fuerza') || p.goal === 'fuerza') return 'fuerza';
  return p.goal === 'resistencia' ? 'resistencia' : 'hipertrofia';
}

/** Contexto de la tabla de prescripción para un ejercicio y una persona. */
export function ctxFor(
  ex: Exercise,
  p: AthleteProfile,
  fixed: { sets: number; reps_min: number; reps_max: number; rest_seconds: number },
): PrescribeCtx {
  return {
    role: roleOf(ex),
    goal: goalKindOf(p),
    rank: p.rank,
    beginner: p.beginner,
    cautious: p.cautious,
    calibrating: p.calibrating ?? false,
    highIntensity: p.programme.approach === 'alta_intensidad',
    sessionMinutes: p.minutes,
    equipment: ex.equipment,
    calves: ex.primary_muscles.includes('calves'),
    special: ex.category === 'plyometrics' || ex.category === 'olympic weightlifting',
    sets: fixed.sets,
    reps: [fixed.reps_min, fixed.reps_max],
    rest: fixed.rest_seconds,
  };
}

/** Series estructuradas para las series/reps/descanso ya decididos (se reutiliza al ajustar el volumen). */
export function planFor(
  ex: Exercise,
  p: AthleteProfile,
  fixed: { sets: number; reps_min: number; reps_max: number; rest_seconds: number },
  opts: { warmup?: boolean; drop?: boolean } = {},
) {
  return prescribeSets({ ...ctxFor(ex, p, fixed), ...opts });
}

function structured(
  ex: Exercise,
  p: AthleteProfile,
  r: { sets: number; reps_min: number; reps_max: number; rest_seconds: number; notes: string | null },
): Prescription {
  const plan = planFor(ex, p, r);
  return {
    ...r,
    rest_seconds: plan.rest_seconds,
    role: roleOf(ex),
    set_plan: plan.set_plan,
    rir_target: plan.rir_target,
    rule_ids: plan.rule_ids,
  };
}

/** Minutos de cardio al final de la sesión según el objetivo. */
export function cardioMinutes(p: AthleteProfile): number {
  if (p.goals.includes('perder_grasa') || p.goals.includes('resistencia')) {
    return p.beginner ? 15 : 20;
  }
  return 10;
}

function cardioNote(ex: Exercise, p: AthleteProfile): string {
  const min = cardioMinutes(p);
  if (ex.name === 'Walking, Treadmill') {
    return `${min} minutos caminando con inclinación (8 a 12 %) a 5-6 km/h`;
  }
  if (ex.name === 'Stairmaster' || ex.name === 'Step Mill') {
    return `${min} minutos a ritmo constante, sin apoyarte en las barandas`;
  }
  return `${min} minutos a ritmo moderado: puedes hablar, pero no cantar`;
}

/** Series, repeticiones y descanso de un ejercicio según el perfil y el objetivo. */
export function prescribe(ex: Exercise, p: AthleteProfile): Prescription {
  const cat = ex.category;
  if (cat === 'stretching') {
    return structured(ex, p, {
      sets: 1,
      reps_min: 1,
      reps_max: 1,
      rest_seconds: 0,
      notes: 'Mantén 30 segundos por lado, sin rebotes',
    });
  }
  if (cat === 'cardio') {
    return structured(ex, p, { sets: 1, reps_min: 1, reps_max: 1, rest_seconds: 0, notes: cardioNote(ex, p) });
  }
  if (cat === 'plyometrics') {
    return structured(ex, p, {
      sets: 3,
      reps_min: 6,
      reps_max: 8,
      rest_seconds: 90,
      notes: 'Aterriza suave y con control',
    });
  }
  if (cat === 'olympic weightlifting') {
    return structured(ex, p, {
      sets: 5,
      reps_min: 2,
      reps_max: 3,
      rest_seconds: 120,
      notes: 'Cargas ligeras: prioriza la técnica',
    });
  }

  // Series según el programa; repeticiones y descanso según la tabla por rol (prescription/set-plan.ts).
  const role = roleOf(ex);
  let r = {
    ...scheme({
      role,
      goal: p.goal,
      styles: p.styles,
      programme: p.programme,
      beginner: p.beginner,
      rank: p.rank,
      calves: ex.primary_muscles.includes('calves'),
    }),
    notes: null as string | null,
  };

  // Abdomen: máximo 3 series (las repeticiones y el descanso ya vienen del rol «core»).
  if (role === 'core') r = { ...r, sets: Math.min(r.sets, 3) };

  // Primeras semanas con poco hábito: 2 series por ejercicio y vuelven a 3 después (ACSM 2009).
  if (p.starterVolume) r = { ...r, sets: Math.min(r.sets, 2) };
  if (p.poorSleep && r.sets > 3) r = { ...r, sets: 3 };

  // Abdominales estáticos (plancha) se miden en segundos.
  if (/plank|bridge/i.test(ex.name) && ex.primary_muscles.includes('abdominals')) {
    r = { ...r, reps_min: 1, reps_max: 1, notes: p.beginner ? 'Mantén 20 a 30 segundos' : 'Mantén 30 a 45 segundos' };
  }
  return structured(ex, p, r);
}

/** Minutos de un ejercicio de fuerza: trabajo + descanso + cambio de máquina (1,5 min) + extras. */
export function strengthMinutes(
  r: Pick<Prescription, 'sets' | 'reps_min' | 'reps_max' | 'rest_seconds'>,
  extra = 0,
): number {
  const workSeconds = r.reps_min === 1 && r.reps_max === 1 ? 35 : r.reps_max * 3.5;
  return (r.sets * (workSeconds + r.rest_seconds)) / 60 + 1.5 + extra;
}

/** Minutos aproximados que toma un ejercicio (trabajo + descanso + cambio de máquina). */
export function estimateMinutes(
  ex: Exercise,
  r: Pick<Prescription, 'sets' | 'reps_min' | 'reps_max' | 'rest_seconds'> & { set_plan?: SetSpec[] },
  p: AthleteProfile,
): number {
  if (ex.category === 'stretching') return 1;
  if (ex.category === 'cardio') return cardioMinutes(p);
  // Cada aproximación y cada drop set suman ~1 minuto.
  const extra = (r.set_plan ?? []).filter((x) => x.kind === 'aproximacion' || x.kind === 'drop').length;
  return strengthMinutes(r, extra);
}
