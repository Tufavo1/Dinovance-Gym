/**
 * Tabla de prescripción por ejercicio (motor 2.0). TypeScript puro y determinista, sin Angular.
 *
 * Fuente única de reps, descanso, RIR objetivo (R-04), descanso (R-07), series de aproximación,
 * top set / back-off y drop sets (R-08). `routine/prescription.ts` y `evidence/programming.ts`
 * la usan; no se duplican constantes en otro lugar.
 *
 * RPE (R-05) es solo derivado: RPE = 10 - RIR (ver `rpeOf`). No se almacena aparte.
 */

export const ENGINE_VERSION = '2.0.0';

export type SetKind = 'aproximacion' | 'efectiva' | 'top' | 'backoff' | 'drop';

export interface SetSpec {
  kind: SetKind;
  reps: [number, number];
  /** RIR objetivo de la serie; null en aproximaciones y en trabajo sin RIR (cardio, movilidad). */
  rir: number | null;
  /** Fracción de la carga de trabajo (0,5 = 50 %). Ausente en las series efectivas. */
  load_pct?: number;
  rest_sec: number;
  counts_as_volume: boolean;
}

export type ExerciseRole =
  'compuesto_principal' | 'compuesto_secundario' | 'aislamiento' | 'core' | 'cardio' | 'movilidad';

export type GoalKind = 'hipertrofia' | 'fuerza' | 'resistencia';

/** RPE derivado del RIR (R-05). */
export const rpeOf = (rir: number): number => 10 - rir;

const LOADED_EQUIPMENT = new Set(['barbell', 'dumbbell', 'machine', 'cable', 'kettlebells', 'e-z curl bar']);
const DROP_EQUIPMENT = new Set(['machine', 'cable', 'dumbbell']);

/** Máximo de drop sets por sesión (R-08). */
export const MAX_DROPS_PER_SESSION = 2;

export const isLoadedEquipment = (equipment: string | null | undefined): boolean =>
  !!equipment && LOADED_EQUIPMENT.has(equipment);

export interface PrescribeCtx {
  role: ExerciseRole;
  goal: GoalKind;
  /** Nivel declarado: 0 principiante, 1 intermedio, 2 avanzado. */
  rank: number;
  beginner: boolean;
  /** Condición médica, 60+ años o embarazo/posparto. */
  cautious: boolean;
  /** Sin historial de registros de la persona. */
  calibrating: boolean;
  /** Enfoque de alta intensidad (ya degradado a equilibrado para principiantes y cautela). */
  highIntensity: boolean;
  sessionMinutes: number;
  equipment: string | null;
  calves?: boolean;
  /** Series efectivas (las que cuentan como volumen). */
  sets: number;
  /** Excepciones ya resueltas (planchas en segundos, etc.): tienen prioridad sobre la tabla. */
  reps?: [number, number];
  rest?: number;
  /** Pliométricos y olímpicos: no usan top set / back-off. */
  special?: boolean;
  /** Añade las series de aproximación (primer compuesto principal con carga externa del día). */
  warmup?: boolean;
  /** Añade un drop set tras la última efectiva (la sesión decide el cupo máximo). */
  drop?: boolean;
}

export interface SetPlanResult {
  set_plan: SetSpec[];
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  rir_target: [number, number];
  rule_ids: string[];
}

/** Repeticiones y descanso base según rol y objetivo (Schoenfeld 2016, 2017, 2021; ACSM 2009). */
export function repsRest(
  role: ExerciseRole,
  goal: GoalKind,
  beginner: boolean,
  calves = false,
): { reps: [number, number]; rest: number } {
  if (role === 'cardio' || role === 'movilidad') return { reps: [1, 1], rest: 0 };
  if (role === 'core') return { reps: [12, 20], rest: 60 };

  let reps: [number, number];
  let rest: number;
  if (goal === 'fuerza') {
    if (role === 'compuesto_principal') {
      reps = beginner ? [6, 8] : [3, 6];
      rest = 180;
    } else if (role === 'compuesto_secundario') {
      reps = [6, 10];
      rest = 120;
    } else {
      reps = [8, 12];
      rest = 75;
    }
  } else if (goal === 'resistencia') {
    // Resistencia: compuestos 12-15 repeticiones y 90 s; aislamientos 15-20 y 60 s.
    const comp = role === 'compuesto_principal' || role === 'compuesto_secundario';
    reps = comp ? [12, 15] : [15, 20];
    rest = comp ? 90 : 60;
  } else {
    if (role === 'compuesto_principal') {
      reps = [6, 10];
      rest = beginner ? 120 : 150;
    } else if (role === 'compuesto_secundario') {
      reps = [8, 12];
      rest = 120;
    } else {
      reps = [10, 15];
      rest = 75;
    }
    // Principiantes: técnica primero (ACSM 2009: 8 a 12 repeticiones para empezar).
    if (beginner) reps = [8, Math.max(reps[1], 12)];
  }
  if (calves) reps = [12, 20];
  // Principiantes: descanso mínimo de 90 s (R-07).
  if (beginner) rest = Math.max(rest, 90);
  return { reps, rest };
}

const clampRir = (lo: number, hi: number, max = 4): [number, number] => {
  const a = Math.min(max, Math.max(0, lo));
  return [a, Math.min(max, Math.max(a, hi))];
};

/** RIR objetivo (R-04) según rol, objetivo, nivel, cautela, calibración y enfoque. */
export function rirTarget(ctx: PrescribeCtx): [number, number] {
  const { role, goal, beginner, cautious, calibrating, highIntensity, rank, equipment } = ctx;
  if (role === 'cardio' || role === 'movilidad') return [0, 0];

  let r: [number, number];
  if (goal === 'resistencia') r = [1, 3];
  else if (goal === 'fuerza') r = role === 'compuesto_principal' ? [2, 3] : [1, 2];
  else if (beginner) r = role === 'compuesto_principal' ? [3, 4] : [2, 3];
  else if (role === 'compuesto_principal') r = [2, 3];
  else if (role === 'compuesto_secundario') r = [1, 2];
  else if (role === 'aislamiento' && rank >= 1 && (equipment === 'machine' || equipment === 'cable')) r = [0, 1];
  else r = [1, 2];

  // Alta intensidad: baja 1 solo en aislamientos de nivel >= intermedio y sin cautela.
  if (highIntensity && role === 'aislamiento' && rank >= 1 && !cautious && !beginner && r[0] > 0) {
    r = [r[0] - 1, r[1] - 1];
  }
  // Cautela o calibración: un único +1 (no se suman); con cautela el mínimo es 2; máximo 4.
  if (cautious || calibrating) r = [r[0] + 1, r[1] + 1];
  r = clampRir(r[0], r[1]);
  // Cautela: ninguna serie efectiva por debajo de RIR 2 (R-04).
  if (cautious && r[0] < 2) r = [2, Math.max(3, r[1])];
  return r;
}

/** ¿Este ejercicio admite un drop set en esta persona? (R-08; el cupo por sesión lo aplica quien arma el día). */
export function dropEligible(ctx: Omit<PrescribeCtx, 'sets'>): boolean {
  return (
    ctx.goal === 'hipertrofia' &&
    ctx.rank >= 1 &&
    !ctx.beginner &&
    !ctx.cautious &&
    ctx.role === 'aislamiento' &&
    !!ctx.equipment &&
    DROP_EQUIPMENT.has(ctx.equipment) &&
    (ctx.sessionMinutes <= 45 || ctx.highIntensity) &&
    !(ctx.reps && ctx.reps[0] === 1 && ctx.reps[1] === 1)
  );
}

/** Series estructuradas de un ejercicio. Pura y determinista. */
export function prescribeSets(ctx: PrescribeCtx): SetPlanResult {
  const sets = Math.max(1, Math.floor(ctx.sets));
  const base = repsRest(ctx.role, ctx.goal, ctx.beginner, ctx.calves);
  const reps = ctx.reps ?? base.reps;
  const rest = ctx.rest ?? base.rest;
  const rir = rirTarget(ctx);
  const noRir = ctx.role === 'cardio' || ctx.role === 'movilidad' || (reps[0] === 1 && reps[1] === 1);
  const plan: SetSpec[] = [];
  const ids = new Set<string>(['R-04', 'R-07']);

  const loaded = isLoadedEquipment(ctx.equipment);
  if (ctx.warmup && ctx.role === 'compuesto_principal' && loaded && !noRir) {
    plan.push({ kind: 'aproximacion', reps: [8, 8], rir: null, load_pct: 0.5, rest_sec: 60, counts_as_volume: false });
    if (!ctx.beginner)
      plan.push({
        kind: 'aproximacion',
        reps: [3, 3],
        rir: null,
        load_pct: 0.75,
        rest_sec: 90,
        counts_as_volume: false,
      });
  }

  const topBackoff =
    ctx.goal === 'fuerza' &&
    ctx.role === 'compuesto_principal' &&
    ctx.rank >= 1 &&
    !ctx.beginner &&
    !ctx.cautious &&
    !ctx.special &&
    !noRir;

  let repsMin = reps[0];
  let repsMax = reps[1];
  let restOut = rest;
  let rirOut = rir;
  if (topBackoff) {
    plan.push({ kind: 'top', reps: [3, 5], rir: 2, rest_sec: 240, counts_as_volume: true });
    for (let i = 1; i < sets; i++) {
      plan.push({ kind: 'backoff', reps: [4, 6], rir: 3, load_pct: 0.9, rest_sec: 180, counts_as_volume: true });
    }
    repsMin = 3;
    repsMax = sets > 1 ? 6 : 5;
    restOut = 180;
    rirOut = [2, 3];
  } else {
    for (let i = 0; i < sets; i++) {
      plan.push({
        kind: 'efectiva',
        reps: [reps[0], reps[1]],
        rir: noRir ? null : rir[0],
        rest_sec: rest,
        counts_as_volume: true,
      });
    }
  }

  if (ctx.drop && dropEligible(ctx)) {
    plan.push({ kind: 'drop', reps: [6, 12], rir: 1, load_pct: 0.75, rest_sec: 0, counts_as_volume: false });
    ids.add('R-08');
  }

  return {
    set_plan: plan,
    reps_min: repsMin,
    reps_max: repsMax,
    rest_seconds: restOut,
    rir_target: rirOut,
    rule_ids: [...ids],
  };
}
