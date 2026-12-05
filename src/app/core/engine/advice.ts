/**
 * Puente entre las sesiones registradas (`ExerciseSession`) y el motor adaptativo (fase 6b).
 * TypeScript puro y determinista, sin Angular ni reloj. No contiene reglas de entrenamiento: las reglas
 * viven en `adaptation/analyze.ts` (decisiones) y `engine/next-session.ts` (plan semanal). Aquí solo se
 * traducen datos y se da forma de `ProgressionAdvice` (el contrato que ya consumen el informe semanal y
 * la pantalla de entrenamiento) a lo que el motor decidió.
 *
 * Particularidades de unidad que el motor no conoce y se resuelven aquí, a la salida:
 *  - Cargas asistidas: el motor ya resuelve el sentido (`load_direction`): menos asistencia es más difícil.
 *  - Sin salto definido (unidad "otro" sin salto configurado) o fuera de la escala del equipo: se mantiene la carga.
 */
import {
  adaptNextSession,
  type Decision,
  type ExerciseSessionLog,
  type IncompleteReason,
  type SessionContext,
} from '../adaptation/analyze';
import { formatLoad, incrementFor, type LoadSettings, type LoadUnit } from '../progression/load-units';
import {
  isStalled,
  summarize,
  type ExerciseSession,
  type ProgressionAction,
  type ProgressionAdvice,
  type ProgressionFlag,
  type ProgressionTarget,
  type SessionSummary,
} from '../progression/progression';
import type { AreaMuscle, Exercise } from '../models';
import { toIncompleteReason } from './session-plan';

/** Descanso asumido cuando se desconoce el de la rutina (solo lo usa la regla A4 de ajustar descanso). */
const DEFAULT_REST_SEC = 90;
/** Sesiones que se guardan como evidencia de la recomendación. */
const EVIDENCE_SESSIONS = 3;

export type EngineLevel = 0 | 1 | 2;

/** Nivel declarado (rank de AthleteProfile) -> nivel del motor. */
export const engineLevel = (rank: number): EngineLevel => (rank >= 2 ? 2 : rank === 1 ? 1 : 0);

/** Áreas corporales que trabaja un ejercicio, según la tabla de zonas (para la regla A1 de dolor). */
export function areasOfExercise(
  ex: Pick<Exercise, 'primary_muscles'> | undefined,
  areaMuscles: AreaMuscle[],
): string[] {
  const muscles = ex?.primary_muscles ?? [];
  return [...new Set(areaMuscles.filter((a) => muscles.includes(a.muscle)).map((a) => a.area))].sort();
}

export interface AdviceInput {
  exerciseId: string;
  /** Sesiones de este ejercicio, de la más antigua a la más reciente. */
  sessions: readonly ExerciseSession[];
  target: ProgressionTarget;
  settings: LoadSettings;
  isolation: boolean;
  level: EngineLevel;
  cautious: boolean;
  exerciseAreas?: readonly string[];
  restSec?: number;
  /** Contexto declarado de cada sesión (readiness, fatiga, molestias), si se conoce. */
  contextOf?: (workoutId: string) => SessionContext | undefined;
}

/** Sesiones con carga usable y en la unidad de la última (no se mezclan unidades). */
function usableSessions(sessions: readonly ExerciseSession[]): { unit: LoadUnit; list: ExerciseSession[] } | null {
  const withLoad = sessions.filter((s) => summarize(s) !== null);
  const last = withLoad[withLoad.length - 1];
  if (!last) return null;
  return { unit: last.unit, list: withLoad.filter((s) => s.unit === last.unit) };
}

/** Sesiones -> historial del motor (solo series con repeticiones; el tipo por defecto es efectiva). */
export function sessionsToLogs(
  list: readonly ExerciseSession[],
  input: Pick<AdviceInput, 'exerciseId' | 'target' | 'restSec' | 'contextOf'>,
): { history: ExerciseSessionLog[]; sessionCtx: SessionContext[] } {
  const { target } = input;
  const history: ExerciseSessionLog[] = [];
  const sessionCtx: SessionContext[] = [];
  for (const s of list) {
    const rows = s.sets.filter((x) => x.reps !== null && x.reps > 0);
    if (!rows.length) continue;
    const firstShort = rows.find(
      (x) => (x.kind ?? 'efectiva') !== 'aproximacion' && (x.kind ?? 'efectiva') !== 'drop' && x.reps! < target.repsMin,
    );
    const reason: IncompleteReason | undefined = firstShort ? toIncompleteReason(firstShort.shortfall) : undefined;
    history.push({
      session_id: s.workoutId,
      date: s.date,
      exercise_id: input.exerciseId,
      target: {
        reps: [target.repsMin, target.repsMax],
        rir: [target.rirMin, target.rirMax],
        sets: target.sets,
        rest_sec: input.restSec ?? DEFAULT_REST_SEC,
      },
      sets: rows.map((x) => ({ load: x.load, reps: x.reps!, rir: x.rir, kind: x.kind ?? 'efectiva' })),
      ...(reason !== undefined ? { incomplete_reason: reason } : {}),
    });
    sessionCtx.push(input.contextOf?.(s.workoutId) ?? {});
  }
  return { history, sessionCtx };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Carga que proponen las decisiones (subir/bajar), o null si ninguna cambia la carga. */
function loadFromDecisions(decisions: readonly Decision[]): number | null {
  for (const d of decisions) {
    if (d.kind === 'subir_carga' || d.kind === 'bajar_carga') {
      const v = num(d.change['load']);
      if (v !== null) return v;
    }
  }
  return null;
}

export interface PlanLike {
  load: number | null;
  decisions: readonly Decision[];
  explanation: readonly string[];
}

/**
 * Propuesta de carga para la próxima sesión como `ProgressionAdvice`.
 * - Sin `planned`: decisiones de `adaptNextSession` sobre las sesiones (informe semanal).
 * - Con `planned` (plan de `planSessionExercise`, con semana del mesociclo): su carga y decisiones.
 */
export function adviceFromEngine(input: AdviceInput, planned: PlanLike | null = null): ProgressionAdvice {
  const { target, settings, isolation } = input;
  const usable = usableSessions(input.sessions);

  if (!usable) {
    const start = settings.startLoad;
    return {
      action: 'sin_datos',
      unit: settings.unit,
      currentLoad: null,
      suggestedLoad: start,
      reason:
        start !== null
          ? `Aún no hay registros tuyos de este ejercicio. Parte de la carga inicial que configuraste (${formatLoad(start, settings.unit, settings.unitLabel)}).`
          : 'Aún no hay registros tuyos de este ejercicio, así que no hay base para recomendar una carga.',
      nextGoal: `Elige una carga con la que completes ${target.repsMin}-${target.repsMax} repeticiones dejando ${target.rirMin} o ${target.rirMax} repeticiones en reserva y regístrala: con eso se calculará la siguiente.`,
      flags: [],
      evidence: { rule: 'sin_registros', target, sessions: [] },
    };
  }

  const { unit, list } = usable;
  const cfg: LoadSettings = { ...settings, unit };
  const inc = incrementFor(cfg, isolation);
  const summaries = list.map((s) => summarize(s)).filter((s): s is SessionSummary => s !== null);
  const lastSummary = summaries[summaries.length - 1]!;
  const current = lastSummary.load;
  const show = (v: number | null) => formatLoad(v, unit, settings.unitLabel);

  const { history, sessionCtx } = sessionsToLogs(list, input);
  const decisions: readonly Decision[] =
    planned?.decisions ??
    adaptNextSession(history, sessionCtx, {
      increment: inc?.step ?? 0,
      cautious: input.cautious,
      level: input.level,
      exercise_areas: [...(input.exerciseAreas ?? [])],
      load_direction: cfg.kind === 'asistido' ? 'asistido' : 'normal',
    });

  // Carga propuesta por el motor y ajustes de unidad.
  let suggested = planned ? planned.load : (loadFromDecisions(decisions) ?? current);
  if (suggested === null) suggested = current;
  const min = cfg.scaleMin ?? 0;
  const outOfScale = suggested < min || (cfg.scaleMax !== null && suggested > cfg.scaleMax);
  if (suggested !== current && (inc === null || outOfScale)) suggested = current;

  const lowers = decisions.some((d) => d.kind === 'bajar_carga');
  const action: ProgressionAction =
    suggested !== current
      ? lowers
        ? 'bajar'
        : 'subir'
      : decisions.length > 0 && decisions.every((d) => d.rule === 'A0')
        ? 'progresar_reps'
        : 'mantener';

  const reasons = planned?.explanation.length
    ? [...planned.explanation]
    : [...new Set(decisions.map((d) => d.justification))];
  if (action === 'subir' || action === 'bajar') reasons.push(`Carga propuesta: ${show(suggested)}.`);
  const flags: ProgressionFlag[] = [];
  if (isStalled(summaries, target)) flags.push('estancamiento');
  if (lastSummary.reps.length < target.sets) flags.push('series_incompletas');
  if (unitsDiffer(input.sessions, unit)) flags.push('unidades_distintas');

  const nextGoal =
    action === 'subir'
      ? `Con ${show(suggested)} parte desde ${target.repsMin} repeticiones y vuelve a subir hasta ${target.repsMax}.`
      : action === 'bajar'
        ? `Con ${show(suggested)} busca ${target.sets} × ${target.repsMin}-${target.repsMax} con buena técnica.`
        : `Mantén ${show(current)}: ${target.sets} × ${target.repsMin}-${target.repsMax} cuando te queden ${target.rirMin} o ${target.rirMax} repeticiones en reserva; suma repeticiones antes de subir.`;

  return {
    action,
    unit,
    currentLoad: current,
    suggestedLoad: suggested,
    reason: reasons.join(' ') || `Se mantiene ${show(current)}.`,
    nextGoal,
    flags,
    evidence: {
      rule: decisions[0]?.rule ?? 'A0',
      target,
      sessions: summaries.slice(-EVIDENCE_SESSIONS),
    },
  };
}

function unitsDiffer(sessions: readonly ExerciseSession[], unit: LoadUnit): boolean {
  return sessions.some((s) => summarize(s) !== null && s.unit !== unit);
}
