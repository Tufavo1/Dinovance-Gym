/**
 * Motor adaptativo (fase 6). TypeScript puro y determinista, sin Angular, sin reloj ni azar.
 * Nunca muta sus argumentos.
 *
 * Prioridad de reglas: seguridad (A1) > fatiga (A5, A4) > progresión (A2, A3) > preferencia (A6).
 * Con A1 o A5 presentes jamás se emite `subir_carga`.
 * Las series de aproximación y los drops no cuentan como series efectivas.
 */
import { ENGINE_VERSION, type SetKind } from '../prescription/set-plan';
import { DEFAULT_LOAD_SETTINGS, nextAvailableLoad } from '../progression/load-units';
import { plural } from '../format-number';

export type DecisionKind =
  | 'subir_carga'
  | 'ajustar_reps'
  | 'mantener'
  | 'bajar_carga'
  | 'reducir_volumen'
  | 'ajustar_descanso'
  | 'cambiar_ejercicio'
  | 'bloquear_progresion'
  | 'recuperacion'
  | 'pedir_info';

export type IncompleteReason = 'fuerza' | 'fatiga' | 'tecnica' | 'dolor' | 'descanso' | 'tiempo';

export interface SetLog {
  load: number | null;
  reps: number;
  rir: number | null;
  kind: SetKind;
}

export interface ExerciseTarget {
  reps: [number, number];
  rir: [number, number];
  sets: number;
  rest_sec: number;
}

export interface ExerciseSessionLog {
  session_id: string;
  date: string;
  exercise_id: string;
  target: ExerciseTarget;
  sets: SetLog[];
  /** Calificación del ejercicio (1-10). */
  rating?: number;
  incomplete_reason?: IncompleteReason;
}

export interface SessionContext {
  pain?: { area: string; score?: number }[];
  readiness?: number;
  fatigue?: number;
}

export interface AdaptCtx {
  /** Salto de carga disponible en el equipo. */
  increment: number;
  /** Condición médica, 60+ años o embarazo/posparto (A8). */
  cautious: boolean;
  /** Nivel declarado: 0 principiante, 1 intermedio, 2 avanzado. */
  level: number;
  /** Áreas corporales que trabaja el ejercicio (para A1). */
  exercise_areas: string[];
  /** 'asistido': más carga = más fácil (máquina asistida). Por defecto 'normal'. */
  load_direction?: 'normal' | 'asistido';
}

export interface Decision {
  kind: DecisionKind;
  rule: string;
  scope: 'proxima' | 'sesion';
  engine_version: string;
  data_used: Record<string, unknown>;
  previous: Record<string, unknown>;
  change: Record<string, unknown>;
  justification: string;
}

// ---------------------------------------------------------------- Umbrales con nombre

const PROGRESSION_KINDS: DecisionKind[] = ['ajustar_reps', 'cambiar_ejercicio'];

/** A1 (R-13): por encima de este puntaje de dolor (0-10) se cambia además el ejercicio. */
const PAIN_CHANGE_SCORE = 5;
/** A1 (R-13): dolor sin puntaje se trata como moderado. */
const PAIN_UNSCORED_DEFAULT = 4;
/** A2 (R-06): margen sobre el RIR máximo que permite subir con una sola sesión (nivel >= 1). */
const ONE_SESSION_RIR_MARGIN = 2;
/** A4: sesiones seguidas bajo el mínimo de reps que activan la regla. */
const BELOW_MIN_SESSIONS = 2;
/** A4: readiness (1-5) igual o inferior = poca preparación. */
const LOW_READINESS = 2;
/** A5 (R-10): fatiga (1-5) igual o superior = fatiga alta. */
const HIGH_FATIGUE = 4;
/** A5 (R-10): sesiones seguidas necesarias (1 con cautela). */
const FATIGUE_SESSIONS = 2;
/** A4: una sesión con RIR objetivo >= el mínimo histórico + este margen se considera semana de descarga y no se juzga por reps. */
const EASY_WEEK_RIR_GAP = 2;
/** A4: segundos añadidos al descanso. */
const REST_STEP_SEC = 30;
/** A4/W1: reducción de carga (punto medio del 5-10 %). */
const LOAD_DROP_PCT = 0.075;
/** A4: serie mínima de un ejercicio; por debajo de este nº de series se recomienda recuperación. */
const MIN_SETS_BEFORE_RECOVERY = 2;
/** A6: calificación igual o inferior = baja; sesiones seguidas necesarias. */
const LOW_RATING = 4;
const LOW_RATING_SESSIONS = 2;
/** A8: con cautela ninguna serie efectiva por debajo de RIR 2 para subir (R-04). */
const CAUTIOUS_MIN_RIR = 2;
/**
 * A2/A3: el RIR es autorreportado y varía +-1 entre series. Se acepta el esfuerzo si el RIR medio es >=
 * rir_min y ninguna serie queda más de este margen por debajo (R-04).
 */
const RIR_SET_TOLERANCE = 1;
/** Asistido: tope del paso de reducción de asistencia, como fracción de la asistencia actual. */
const ASSIST_MAX_STEP_PCT = 0.1;
/** Peso corporal: reps que se suman al rango al progresar y tope del máximo del rango. */
const BODYWEIGHT_REPS_STEP = 2;
const BODYWEIGHT_MAX_REPS = 20;
/** W1: RIR real a rir_min - este margen dispara bajar carga dentro de la sesión. */
const WITHIN_RIR_BELOW = 2;
/** W2: RIR real a rir_max + este margen (con tope de reps) permite subir dentro de la sesión. */
const WITHIN_RIR_ABOVE = 3;

/** Descripción y evidencia de cada regla, para mostrar explicaciones reales en la UI. */
export const RULES: Record<string, { description: string; evidence: string[] }> = {
  A0: { description: 'Sin criterio para cambiar nada: se mantiene lo indicado.', evidence: [] },
  A1: {
    description:
      'Dolor en el área del ejercicio: se bloquea la progresión; con dolor intenso (>5) o repetido en 2 sesiones se cambia el ejercicio y se recomienda evaluación profesional.',
    evidence: ['R-13'],
  },
  A2: {
    description:
      'Doble progresión: tope de reps con suficientes repeticiones en reserva. Nivel 0: 1 sesión; nivel 1 o más: 2 sesiones seguidas o 1 con 2 o más repeticiones en reserva sobre el máximo objetivo.',
    evidence: ['R-06'],
  },
  A3: {
    description: 'Tope de reps alcanzado con menos repeticiones en reserva que el mínimo: se mantiene la carga.',
    evidence: ['R-06'],
  },
  A4: {
    description:
      'Bajo el mínimo de reps 2 sesiones seguidas: según el motivo, más descanso, menos series o menos carga.',
    evidence: ['R-06', 'R-07'],
  },
  A5: {
    description:
      'Fatiga o poca preparación sostenida con pocas repeticiones en reserva reales: se reducen las series o se pide recuperación.',
    evidence: ['R-10'],
  },
  A6: { description: 'Calificación baja en 2 sesiones seguidas: sugerencia de cambio por preferencia.', evidence: [] },
  A7: {
    description: 'Repeticiones en reserva no registradas: sin datos suficientes para ajustar la carga.',
    evidence: [],
  },
  A8: {
    description:
      'Cautela: no se sube la carga si alguna serie efectiva terminó con menos de 2 repeticiones en reserva.',
    evidence: ['R-04'],
  },
  W1: {
    description: 'Dentro de la sesión: repeticiones en reserva muy por debajo del mínimo, se baja la carga.',
    evidence: ['R-06'],
  },
  W2: {
    description: 'Dentro de la sesión: tope de reps con muchas repeticiones de sobra, se sube un incremento.',
    evidence: ['R-06'],
  },
};

// ---------------------------------------------------------------- Utilidades

const COUNTED_KINDS: SetKind[] = ['efectiva', 'top', 'backoff'];
const round2 = (n: number): number => Math.round(n * 100) / 100;
const fmt = (n: number): string => String(round2(n)).replace('.', ',');
const evidenceOf = (rule: string): string[] => RULES[rule]?.evidence ?? [];

function dec(
  kind: DecisionKind,
  rule: string,
  scope: Decision['scope'],
  data_used: Record<string, unknown>,
  previous: Record<string, unknown>,
  change: Record<string, unknown>,
  justification: string,
): Decision {
  return {
    kind,
    rule,
    scope,
    engine_version: ENGINE_VERSION,
    data_used: { ...data_used, evidence: evidenceOf(rule) },
    previous,
    change,
    justification,
  };
}

const effective = (sets: readonly SetLog[]): SetLog[] => sets.filter((s) => COUNTED_KINDS.includes(s.kind));

/**
 * Carga de trabajo de la sesión: la de la primera serie efectiva con carga (la prescrita al empezar).
 * Un ajuste dentro de la sesión (W1/W2) no cambia la base de la que parte la próxima decisión, así un
 * subir_carga nunca encadena dos incrementos (la serie top, la más pesada, va primero).
 */
function workingLoad(sets: readonly SetLog[]): number | null {
  return effective(sets).find((s) => s.load !== null)?.load ?? null;
}

const rirsOf = (sets: readonly SetLog[]): number[] => effective(sets).flatMap((s) => (s.rir === null ? [] : [s.rir]));

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

const settingsFor = (increment: number) => ({
  ...DEFAULT_LOAD_SETTINGS,
  minIncrement: increment > 0 ? increment : 2.5,
});

/** Una subida de un incremento (reutiliza load-units). */
const raiseLoad = (load: number, increment: number): number =>
  nextAvailableLoad(load, settingsFor(increment), false, 1) ?? load;

/** Baja 5-10 % y redondea al incremento; siempre baja al menos un incremento. */
function lowerLoad(load: number, increment: number): number {
  const step = increment > 0 ? increment : 2.5;
  let r = round2(Math.round((load * (1 - LOAD_DROP_PCT)) / step) * step);
  if (r >= load) r = nextAvailableLoad(load, settingsFor(step), false, -1) ?? load;
  return r;
}

const isAssisted = (ctx: AdaptCtx): boolean => ctx.load_direction === 'asistido';

/** Asistido: progresar = menos asistencia (un salto, con tope del 10 % de la actual; llegar a 0 es válido). */
function lessAssistance(load: number, increment: number): number {
  const step = increment > 0 ? increment : 2.5;
  const raw = load - step;
  if (raw <= 0) return 0;
  return round2(Math.max(raw, load * (1 - ASSIST_MAX_STEP_PCT)));
}

/** Asistido: bajar la dificultad = más asistencia (~7,5 % redondeado al salto, mínimo un salto). */
function moreAssistance(load: number, increment: number): number {
  const step = increment > 0 ? increment : 2.5;
  return round2(load + Math.max(step, Math.round((load * LOAD_DROP_PCT) / step) * step));
}

const progressLoad = (load: number, ctx: AdaptCtx): number =>
  isAssisted(ctx) ? lessAssistance(load, ctx.increment) : raiseLoad(load, ctx.increment);
const easeLoad = (load: number, ctx: AdaptCtx): number =>
  isAssisted(ctx) ? moreAssistance(load, ctx.increment) : lowerLoad(load, ctx.increment);

const last = <T>(xs: readonly T[]): T | undefined => xs[xs.length - 1];

const fmtRirs = (rirs: readonly number[]): string => rirs.map(fmt).join(', ');

// ---------------------------------------------------------------- Reglas de la próxima sesión

type PainHit = { area: string; score?: number };

function painIn(c: SessionContext | undefined, areas: readonly string[]): PainHit[] {
  const norm = new Set(areas.map((a) => a.trim().toLowerCase()));
  return (c?.pain ?? []).filter((p) => norm.has(p.area.trim().toLowerCase()));
}

/** A1 (R-13): dolor en el área del ejercicio. */
function a1(hist: ExerciseSessionLog[], sess: SessionContext[], ctx: AdaptCtx): Decision[] {
  const idx = hist.length - 1;
  const lastLog = hist[idx];
  if (!lastLog) return [];
  const ctxHits = painIn(sess[idx], ctx.exercise_areas);
  // Un motivo 'dolor' en la serie incompleta cuenta como dolor del ejercicio (sin puntaje: moderado).
  const hits: PainHit[] =
    ctxHits.length || lastLog.incomplete_reason !== 'dolor'
      ? ctxHits
      : [{ area: ctx.exercise_areas[0] ?? 'el ejercicio' }];
  if (!hits.length) return [];
  const scores = hits.flatMap((h) => (h.score === undefined ? [] : [h.score]));
  const score = scores.length ? Math.max(...scores) : undefined;
  const area = hits[0]!.area;
  const load = workingLoad(lastLog.sets);
  const repeated = idx >= 1 && painIn(sess[idx - 1], ctx.exercise_areas).length > 0;
  const high = (score ?? PAIN_UNSCORED_DEFAULT) > PAIN_CHANGE_SCORE;
  const scoreText = score === undefined ? 'sin puntaje (se trata como moderado)' : `puntaje ${fmt(score)}/10`;
  const data = { pain: hits, session_id: lastLog.session_id, repeated_sessions: repeated ? 2 : 1 };
  const previous = { load, sets: lastLog.target.sets, exercise_id: lastLog.exercise_id };

  const out = [
    dec(
      'bloquear_progresion',
      'A1',
      'proxima',
      data,
      previous,
      { load, blocked: true },
      `Dolor de ${area} (${scoreText}): se mantiene la carga y no se progresa hasta que ceda.`,
    ),
  ];
  if (high || repeated) {
    const why = [
      high ? `dolor intenso de ${area} (${scoreText})` : null,
      repeated ? `dolor de ${area} en 2 sesiones seguidas` : null,
    ]
      .filter(Boolean)
      .join(' y ');
    out.push(
      dec(
        'cambiar_ejercicio',
        'A1',
        'proxima',
        data,
        previous,
        { action: 'sustituir', exercise_id: lastLog.exercise_id },
        `Cambia el ejercicio por ${why}. Conviene una evaluación profesional si el dolor continúa.`,
      ),
    );
  }
  return out;
}

/** A5 (R-10): fatiga sostenida con RIR real bajo. */
function a5(hist: ExerciseSessionLog[], sess: SessionContext[], ctx: AdaptCtx): Decision[] {
  const n = ctx.cautious ? 1 : FATIGUE_SESSIONS;
  if (hist.length < n) return [];
  const off = hist.length - n;
  const window = hist.slice(off).map((h, i) => ({ h, c: sess[off + i] ?? {} }));
  const stats = window.map(({ h, c }) => {
    const rirs = rirsOf(h.sets);
    const tired =
      (c.readiness !== undefined && c.readiness <= LOW_READINESS) ||
      (c.fatigue !== undefined && c.fatigue >= HIGH_FATIGUE);
    return { rirs, avg: rirs.length ? mean(rirs) : null, tired, rirMin: h.target.rir[0], c };
  });
  if (!stats.every((s) => s.tired && s.avg !== null && s.avg <= s.rirMin - 1)) return [];
  const lastLog = hist[hist.length - 1]!;
  const lastStat = stats[stats.length - 1]!;
  const sets = lastLog.target.sets;
  const data = {
    sessions: window.map(({ h }) => h.session_id),
    readiness: stats.map((s) => s.c.readiness ?? null),
    fatigue: stats.map((s) => s.c.fatigue ?? null),
    rir_mean: stats.map((s) => round2(s.avg as number)),
  };
  const why =
    `repeticiones en reserva promedio ${fmt(lastStat.avg as number)} (mínimo objetivo ${lastStat.rirMin}), ` +
    `preparación ${lastStat.c.readiness ?? 'n/d'} y fatiga ${lastStat.c.fatigue ?? 'n/d'} ` +
    `en ${n === 1 ? '1 sesión (con cautela)' : `${n} sesiones seguidas`}`;
  const previous = { sets, load: workingLoad(lastLog.sets) };
  if (sets > MIN_SETS_BEFORE_RECOVERY) {
    return [
      dec(
        'reducir_volumen',
        'A5',
        'proxima',
        data,
        previous,
        { sets: sets - 1 },
        `Fatiga sostenida: ${why}. Se quita 1 serie.`,
      ),
    ];
  }
  return [
    dec(
      'recuperacion',
      'A5',
      'proxima',
      data,
      previous,
      { sets, recovery: true },
      `Fatiga sostenida: ${why}. Ya hay solo ${sets} ${plural(sets, 'serie', 'series')}: toca recuperación en vez de recortar más.`,
    ),
  ];
}

/** Descarga inferida: el RIR objetivo es >= 2 por encima del más exigente visto en el historial. */
const isEasyWeek = (h: ExerciseSessionLog, hist: readonly ExerciseSessionLog[]): boolean =>
  h.target.rir[0] >= Math.min(...hist.map((x) => x.target.rir[0])) + EASY_WEEK_RIR_GAP;

const belowMin = (h: ExerciseSessionLog, hist: readonly ExerciseSessionLog[]): boolean =>
  !isEasyWeek(h, hist) && effective(h.sets).some((s) => s.reps < h.target.reps[0]);

/** A4: bajo el mínimo de reps 2 sesiones seguidas. */
function a4(hist: ExerciseSessionLog[], sess: SessionContext[], ctx: AdaptCtx): Decision[] {
  if (hist.length < BELOW_MIN_SESSIONS) return [];
  const recent = hist.slice(-BELOW_MIN_SESSIONS);
  if (!recent.every((h) => belowMin(h, hist))) return [];
  const lastLog = hist[hist.length - 1]!;
  const reason = lastLog.incomplete_reason ?? recent[0]?.incomplete_reason;
  const readiness = sess[hist.length - 1]?.readiness;
  const repsMin = lastLog.target.reps[0];
  const reps = effective(lastLog.sets).map((s) => s.reps);
  const worst = Math.min(...reps);
  const load = workingLoad(lastLog.sets);
  const sets = lastLog.target.sets;
  const base = {
    sessions: recent.map((h) => h.session_id),
    reps_last: reps,
    reps_min: repsMin,
    reason: reason ?? null,
    readiness: readiness ?? null,
  };
  const head = `Reps ${reps.join('/')} bajo el mínimo de ${repsMin} en 2 sesiones seguidas`;

  if (reason === 'tiempo' || reason === 'dolor') return []; // 'dolor' lo resuelve A1
  if (reason === 'descanso') {
    const rest = lastLog.target.rest_sec;
    return [
      dec(
        'ajustar_descanso',
        'A4',
        'proxima',
        base,
        { rest_sec: rest },
        { rest_sec: rest + REST_STEP_SEC },
        `${head} (peor serie: ${worst}) por descanso corto: +${REST_STEP_SEC} s.`,
      ),
    ];
  }
  if (reason === 'fatiga' || (reason === undefined && readiness !== undefined && readiness <= LOW_READINESS)) {
    const origin = reason === 'fatiga' ? 'por fatiga' : `con preparación ${readiness}`;
    if (sets > MIN_SETS_BEFORE_RECOVERY) {
      return [
        dec(
          'reducir_volumen',
          'A4',
          'proxima',
          base,
          { sets, load },
          { sets: sets - 1 },
          `${head} ${origin}: se quita 1 serie.`,
        ),
      ];
    }
    return [
      dec(
        'recuperacion',
        'A4',
        'proxima',
        base,
        { sets, load },
        { sets, recovery: true },
        `${head} ${origin}, con solo ${sets} ${plural(sets, 'serie', 'series')}: toca recuperación.`,
      ),
    ];
  }
  if (load === null) return [];
  const lowered = easeLoad(load, ctx);
  const assisted = isAssisted(ctx);
  const origin =
    reason === 'tecnica' ? 'por técnica' : reason === 'fuerza' ? 'por falta de fuerza' : 'sin motivo declarado';
  return [
    dec(
      'bajar_carga',
      'A4',
      'proxima',
      base,
      { load },
      { load: lowered },
      `${head} ${origin} (peor serie: ${worst}): ${assisted ? 'más asistencia' : 'baja'} de ${fmt(load)} a ${fmt(lowered)}.`,
    ),
  ];
}

/** ¿El esfuerzo cumple el RIR mínimo? (media >= mínimo y ninguna serie a más de la tolerancia por debajo). */
const effortOk = (rirs: readonly number[], rirMin: number): boolean =>
  rirs.length > 0 && mean(rirs) >= rirMin && Math.min(...rirs) >= rirMin - RIR_SET_TOLERANCE;

const meetsTop = (h: ExerciseSessionLog): boolean => {
  const eff = effective(h.sets);
  return (
    eff.length > 0 &&
    eff.every((s) => s.reps >= h.target.reps[1] && s.rir !== null) &&
    effortOk(rirsOf(eff), h.target.rir[0])
  );
};

interface Candidate {
  window: ExerciseSessionLog[];
  basis: 'una_sesion_principiante' | 'dos_sesiones' | 'una_sesion_rir_alto';
  load: number | null;
  repsMax: number;
  minRir: number;
}

/** Evalúa si la progresión (A2) está justificada; A8 puede vetarla después. */
function progressionCandidate(hist: ExerciseSessionLog[], ctx: AdaptCtx): Candidate | null {
  const lastLog = last(hist);
  if (!lastLog) return null;
  const eff = effective(lastLog.sets);
  const load = workingLoad(lastLog.sets);
  if (!eff.length) return null;
  const [, repsMax] = lastLog.target.reps;
  const rirMax = lastLog.target.rir[1];
  const rirs = rirsOf(eff);
  const allKnown = rirs.length === eff.length;
  const atTop = eff.every((s) => s.reps >= repsMax);
  const minRir = allKnown ? Math.min(...rirs) : 0;
  const mk = (window: ExerciseSessionLog[], basis: Candidate['basis']): Candidate => ({
    window,
    basis,
    load,
    repsMax,
    minRir: Math.min(...window.flatMap((h) => rirsOf(h.sets))),
  });

  const prev = hist.length >= 2 ? hist[hist.length - 2] : undefined;
  if (ctx.level === 0 && meetsTop(lastLog)) return mk([lastLog], 'una_sesion_principiante');
  if (prev && meetsTop(prev) && meetsTop(lastLog) && workingLoad(prev.sets) === load)
    return mk([prev, lastLog], 'dos_sesiones');
  if (atTop && allKnown && minRir >= rirMax + ONE_SESSION_RIR_MARGIN) return mk([lastLog], 'una_sesion_rir_alto');
  return null;
}

/** A2 (doble progresión + R-06): subir carga. */
function a2(c: Candidate, ctx: AdaptCtx): Decision {
  const lastLog = c.window[c.window.length - 1]!;
  const rirMax = lastLog.target.rir[1];
  const basisText =
    c.basis === 'dos_sesiones'
      ? 'en 2 sesiones seguidas'
      : c.basis === 'una_sesion_principiante'
        ? 'en 1 sesión (nivel principiante)'
        : `en 1 sesión, con ${fmt(c.minRir)} repeticiones en reserva (se exigen ${rirMax + ONE_SESSION_RIR_MARGIN} o más)`;
  const data = {
    sessions: c.window.map((h) => h.session_id),
    basis: c.basis,
    rir_min_seen: c.minRir,
    level: ctx.level,
  };
  const reached = `Todas las series efectivas llegaron al tope de ${c.repsMax} reps con ${fmt(c.minRir)} repeticiones en reserva como mínimo ${basisText}`;
  if (c.load === null) {
    const [repsMin] = lastLog.target.reps;
    if (c.repsMax >= BODYWEIGHT_MAX_REPS) {
      return dec(
        'cambiar_ejercicio',
        'A2',
        'proxima',
        data,
        { reps: [repsMin, c.repsMax], exercise_id: lastLog.exercise_id },
        { action: 'sugerir_variante', exercise_id: lastLog.exercise_id },
        `${reached}, y el tope ya está en ${BODYWEIGHT_MAX_REPS} reps de peso corporal: conviene una variante más difícil.`,
      );
    }
    const nextReps = [repsMin + BODYWEIGHT_REPS_STEP, Math.min(BODYWEIGHT_MAX_REPS, c.repsMax + BODYWEIGHT_REPS_STEP)];
    return dec(
      'ajustar_reps',
      'A2',
      'proxima',
      data,
      { reps: [repsMin, c.repsMax] },
      { reps: nextReps },
      `${reached}: sin carga externa, sube el rango de ${repsMin}-${c.repsMax} a ${nextReps[0]}-${nextReps[1]} reps.`,
    );
  }
  const next = progressLoad(c.load, ctx);
  const assisted = isAssisted(ctx);
  return dec(
    'subir_carga',
    'A2',
    'proxima',
    data,
    { load: c.load },
    { load: next },
    assisted
      ? `${reached}: menos asistencia, de ${fmt(c.load)} a ${fmt(next)}.`
      : `${reached}: sube de ${fmt(c.load)} a ${fmt(next)}.`,
  );
}

/** A8: con cautela no se sube si alguna serie efectiva tuvo RIR < 2. */
function a8(c: Candidate, ctx: AdaptCtx): Decision | null {
  if (!ctx.cautious || c.minRir >= CAUTIOUS_MIN_RIR) return null;
  return dec(
    'mantener',
    'A8',
    'proxima',
    { sessions: c.window.map((h) => h.session_id), rir_min_seen: c.minRir, cautious: true },
    { load: c.load },
    { load: c.load },
    `Con cautela no se sube la carga si hubo series con menos de ${CAUTIOUS_MIN_RIR} repeticiones en reserva (mínimo visto: ${fmt(c.minRir)}): se mantiene${c.load === null ? ' el peso corporal' : ` ${fmt(c.load)}`}.`,
  );
}

/** A3: tope de reps con RIR por debajo del mínimo. */
function a3(hist: ExerciseSessionLog[]): Decision[] {
  const lastLog = last(hist);
  if (!lastLog) return [];
  const eff = effective(lastLog.sets);
  const [, repsMax] = lastLog.target.reps;
  const rirMin = lastLog.target.rir[0];
  const rirs = rirsOf(eff);
  if (!eff.length || !eff.every((s) => s.reps >= repsMax) || rirs.length === 0 || effortOk(rirs, rirMin)) return [];
  const load = workingLoad(lastLog.sets);
  return [
    dec(
      'mantener',
      'A3',
      'proxima',
      { session_id: lastLog.session_id, rir: rirs, rir_min: rirMin },
      { load },
      { load },
      `Llegó al tope de ${repsMax} reps pero con ${fmtRirs(rirs)} repeticiones en reserva (mínimo ${rirMin}): se mantiene la carga${load === null ? '' : ` ${fmt(load)}`}.`,
    ),
  ];
}

/** A6: calificación baja sostenida (preferencia, no seguridad). */
function a6(hist: ExerciseSessionLog[]): Decision[] {
  const recent = hist.slice(-LOW_RATING_SESSIONS);
  if (recent.length < LOW_RATING_SESSIONS) return [];
  const ratings = recent.map((h) => h.rating);
  if (!ratings.every((r) => r !== undefined && r <= LOW_RATING)) return [];
  const lastLog = recent[recent.length - 1]!;
  return [
    dec(
      'cambiar_ejercicio',
      'A6',
      'proxima',
      { sessions: recent.map((h) => h.session_id), ratings },
      { exercise_id: lastLog.exercise_id },
      { action: 'sugerir_cambio', exercise_id: lastLog.exercise_id },
      `Calificaciones ${ratings.join(' y ')} en 2 sesiones seguidas: sugerencia de cambio por preferencia, no por seguridad.`,
    ),
  ];
}

/** A7: sin RIR registrado no hay datos para ajustar. */
function a7(hist: ExerciseSessionLog[]): Decision[] {
  const lastLog = last(hist);
  if (!lastLog) return [];
  const eff = effective(lastLog.sets);
  if (!eff.length || eff.some((s) => s.rir !== null)) return [];
  return [
    dec(
      'pedir_info',
      'A7',
      'proxima',
      { session_id: lastLog.session_id, sets_without_rir: eff.length },
      { load: workingLoad(lastLog.sets) },
      { ask: 'rir' },
      `No se registraron las repeticiones en reserva en ${eff.length === 1 ? 'la única serie efectiva' : `ninguna de las ${eff.length} series efectivas`}: sin ese dato no se sube la carga. Anótalo en la próxima sesión.`,
    ),
  ];
}

/**
 * Decisiones para la próxima sesión del ejercicio. `history` en orden cronológico (la última es la
 * más reciente); `sessionCtx[i]` corresponde a `history[i]`. Orden de salida = prioridad.
 */
export function adaptNextSession(
  history: readonly ExerciseSessionLog[],
  sessionCtx: readonly SessionContext[],
  ctx: AdaptCtx,
): Decision[] {
  const hist = [...history];
  const sess = [...sessionCtx];
  if (!hist.length) return [];

  const d1 = a1(hist, sess, ctx);
  const d5 = a5(hist, sess, ctx);
  const d5Kinds = new Set(d5.map((d) => d.kind));
  const d4 = a4(hist, sess, ctx).filter((d) => !d5Kinds.has(d.kind));
  const cand = progressionCandidate(hist, ctx);
  const veto = cand ? a8(cand, ctx) : null;
  const dProg = cand ? [veto ?? a2(cand, ctx)] : [];

  let out = [...d1, ...d5, ...d4, ...a7(hist), ...dProg, ...a3(hist), ...a6(hist)];
  if (d1.length || d5.length)
    out = out.filter((d) => d.kind !== 'subir_carga' && !(d.rule === 'A2' && PROGRESSION_KINDS.includes(d.kind)));
  if (!out.length) {
    const lastLog = hist[hist.length - 1]!;
    const load = workingLoad(lastLog.sets);
    out = [
      dec(
        'mantener',
        'A0',
        'proxima',
        { session_id: lastLog.session_id, sessions_considered: hist.length },
        { load },
        { load },
        `Sin criterio para cambiar lo indicado con ${hist.length === 1 ? 'el único registro disponible' : `los ${hist.length} registros disponibles`}: se mantiene${load === null ? '' : ` la carga ${fmt(load)}`}.`,
      ),
    ];
  }
  return out;
}

// ---------------------------------------------------------------- Dentro de la sesión

/**
 * Ajuste tras la última serie efectiva ya hecha (scope sesión). Devuelve null si no hay que cambiar nada.
 * W1: RIR real <= rir_min - 2 baja la carga 5-10 %. W2: tope de reps y RIR >= rir_max + 3 sube un incremento.
 */
export function adaptWithinSession(
  doneSets: readonly SetLog[],
  target: ExerciseTarget,
  ctx: AdaptCtx,
): Decision | null {
  const lastSet = last(effective(doneSets));
  if (!lastSet || lastSet.rir === null || lastSet.load === null) return null;
  const { load, reps, rir } = lastSet;
  const [, repsMax] = target.reps;
  const [rirMin, rirMax] = target.rir;
  const data = { reps, rir, load, target_reps_max: repsMax, target_rir: target.rir };

  if (rir <= rirMin - WITHIN_RIR_BELOW) {
    const lowered = easeLoad(load, ctx);
    return dec(
      'bajar_carga',
      'W1',
      'sesion',
      data,
      { load },
      { load: lowered },
      `Te quedaban ${fmt(rir)} repeticiones en reserva con ${reps} reps, muy por debajo del mínimo ${rirMin}: ${isAssisted(ctx) ? 'más asistencia' : 'baja'} de ${fmt(load)} a ${fmt(lowered)} para las series siguientes.`,
    );
  }
  if (!ctx.cautious && reps >= repsMax && rir >= rirMax + WITHIN_RIR_ABOVE) {
    const next = progressLoad(load, ctx);
    return dec(
      'subir_carga',
      'W2',
      'sesion',
      data,
      { load },
      { load: next },
      `${reps} reps (tope ${repsMax}) con ${fmt(rir)} repeticiones en reserva, muy holgado: ${isAssisted(ctx) ? 'menos asistencia' : 'sube'} de ${fmt(load)} a ${fmt(next)} para las series siguientes.`,
    );
  }
  return null;
}
