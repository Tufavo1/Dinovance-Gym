import { volumeKeyName } from '../anatomy/muscles';
import { formatDecimal, plural } from '../format-number';
import type { Exercise } from '../models';
import { formatLoad, type LoadSettings, type LoadUnit } from '../progression/load-units';
import { adviceFromEngine, type EngineLevel } from '../engine/advice';
import {
  summarize,
  type ExerciseSession,
  type ProgressionAdvice,
  type ProgressionTarget,
  type RecordedSet,
} from '../progression/progression';
import { exerciseName } from '../routine/exercise-names';
import { defaultSettingsFor } from '../progression/session-advice';
import { loadModeOf } from '../training/load-advisor';
import { exerciseEffortMetrics, type ExerciseEffortMetrics } from './effort-metrics';
import { mondayOfWeek, recoveryOverWeek } from './recovery-over-week';

export { mondayOfWeek };

/**
 * Análisis semanal de UNA persona, calculado solo con sus registros reales.
 *
 * Función pura: recibe los entrenamientos y series ya descargados (RLS garantiza que son de quien
 * consulta) y devuelve el informe. Si faltan datos para una parte del análisis, lo dice en
 * `dataNotes` en vez de rellenarla con supuestos.
 */

export interface ReportWorkout {
  id: string;
  started_at: string;
  finished_at: string | null;
  session_rpe: number | null;
  paused_s: number | null;
  ended_early: boolean;
  exercises_planned: number | null;
  exercises_done: number | null;
  readiness: number | null;
  fatigue: number | null;
  discomfort_areas: string[];
  discomfort_note: string | null;
  /** Molestia o dolor general de la sesión (0-10), si se registró. */
  discomfort_score?: number | null;
}

export interface ReportSet {
  workout_id: string;
  exercise_id: string;
  set_number: number;
  reps: number | null;
  load_value: number | null;
  load_unit: LoadUnit;
  rir: number | null;
  /** Tipo de serie (ausente = efectiva) y motivo si quedó corta. */
  set_kind?: RecordedSet['kind'];
  shortfall_reason?: string | null;
}

export interface PlannedExercise extends ProgressionTarget {
  exercise_id: string;
}

export interface WeeklyReportInput {
  /** Lunes de la semana a analizar (00:00 hora local). */
  weekStart: Date;
  /** Entrenamientos terminados de la persona: la semana y al menos las 4 anteriores. */
  workouts: ReportWorkout[];
  sets: ReportSet[];
  exercises: Map<string, Exercise>;
  /** Sesiones por semana de la rutina activa. Null si no hay rutina. */
  plannedSessions: number | null;
  /** Prescripción de la rutina activa por ejercicio. */
  plan: Map<string, PlannedExercise>;
  settings: Map<string, LoadSettings>;
  /** Rango de series semanales recomendado por clave de volumen (o null si no hay referencia). */
  weeklyRange: (volumeKey: string) => [number, number] | null;
  /** RIR objetivo general, para ejercicios hechos fuera de la rutina. */
  defaultRir: [number, number];
  /** Perfil para el motor adaptativo (por defecto nivel 0 sin cautela) y zonas que trabaja cada ejercicio. */
  engine?: { level: EngineLevel; cautious: boolean; areasOf?: (exerciseId: string) => string[] };
}

export type Trend = 'mejoro' | 'igual' | 'empeoro' | 'nuevo';

export interface MuscleVolume {
  key: string;
  name: string;
  /** Series en las que fue músculo principal. */
  directSets: number;
  /** Series en las que fue músculo secundario. */
  indirectSets: number;
  /** Series ponderadas: directas + 0,5 × indirectas. */
  weighted: number;
  /** Promedio ponderado de las semanas anteriores con registros (null si no hay). */
  previousAvg: number | null;
  range: [number, number] | null;
  status: 'bajo' | 'en_rango' | 'alto' | 'sin_referencia';
}

export interface ExerciseReport {
  exercise_id: string;
  name: string;
  sessions: number;
  unit: LoadUnit;
  load: number | null;
  reps: number[];
  trend: Trend;
  /** Comparación con la sesión anterior a la semana, en palabras. */
  detail: string;
  /** Comparación con lo planificado en la rutina (null si el ejercicio no está en ella). */
  planned: string | null;
  advice: ProgressionAdvice;
  /** Ausente en informes guardados antes de incorporar el análisis de esfuerzo. */
  effort?: ExerciseEffortMetrics;
}

export interface RoutineChange {
  exercise_id: string | null;
  change: string;
  reason: string;
}

export interface WeeklyReport {
  version: 1;
  weekStart: string;
  weekEnd: string;
  /** false si no hubo entrenamientos registrados en la semana. */
  hasData: boolean;
  /** Qué partes del análisis no se pudieron hacer y por qué. */
  dataNotes: string[];
  summary: string;
  sessions: {
    done: number;
    planned: number | null;
    adherencePct: number | null;
    minutes: number;
    endedEarly: number;
    effectiveSets: number;
  };
  muscles: MuscleVolume[];
  exercises: ExerciseReport[];
  improved: string[];
  worsened: string[];
  stalled: string[];
  imbalances: string[];
  volumeSpikes: string[];
  recovery: {
    avgReadiness: number | null;
    avgFatigue: number | null;
    avgSessionRpe: number | null;
    avgRir: number | null;
    discomfortAreas: { area: string; times: number }[];
    notes: string[];
  };
  recommendations: string[];
  routineChanges: RoutineChange[];
}

const plusDays = (date: Date, days: number) => {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
};

export function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

function isStrength(ex: Exercise | undefined): ex is Exercise {
  return !!ex && ex.category !== 'stretching' && ex.category !== 'cardio';
}

/** Series ponderadas por clave de volumen: 1 por músculo principal, 0,5 por secundario. */
function volumeOf(sets: ReportSet[], exercises: Map<string, Exercise>) {
  const direct = new Map<string, number>();
  const indirect = new Map<string, number>();
  for (const s of sets) {
    const ex = exercises.get(s.exercise_id);
    if (!isStrength(ex) || !s.reps || s.reps <= 0) continue;
    for (const k of new Set(ex.primary_muscles)) direct.set(k, (direct.get(k) ?? 0) + 1);
    for (const k of new Set(ex.secondary_muscles)) {
      if (!ex.primary_muscles.includes(k)) indirect.set(k, (indirect.get(k) ?? 0) + 1);
    }
  }
  return { direct, indirect };
}

const PUSH = new Set(['empuje_horizontal', 'empuje_vertical']);
const PULL = new Set(['traccion_horizontal', 'traccion_vertical']);
const KNEE = new Set(['dominante_rodilla', 'extension_rodilla']);
const HIP = new Set(['dominante_cadera', 'extension_cadera', 'flexion_rodilla']);

export function buildWeeklyReport(input: WeeklyReportInput): WeeklyReport {
  const start = input.weekStart.getTime();
  const end = plusDays(input.weekStart, 7).getTime();
  const done = input.workouts.filter((w) => w.finished_at);
  const inWeek = (iso: string) => {
    const t = new Date(iso).getTime();
    return t >= start && t < end;
  };
  const weekWorkouts = done.filter((w) => inWeek(w.started_at));
  const weekIds = new Set(weekWorkouts.map((w) => w.id));
  const byWorkout = new Map(done.map((w) => [w.id, w]));
  const weekSets = input.sets.filter((s) => weekIds.has(s.workout_id));
  const readiness = weekWorkouts.map((w) => w.readiness).filter((x): x is number => x !== null);
  const fatigue = weekWorkouts.map((w) => w.fatigue).filter((x): x is number => x !== null);
  const { highFatigue, discomfort } = recoveryOverWeek(weekWorkouts);
  const dataNotes: string[] = [];

  const report: WeeklyReport = {
    version: 1,
    weekStart: isoDate(input.weekStart),
    weekEnd: isoDate(plusDays(input.weekStart, 6)),
    hasData: weekWorkouts.length > 0,
    dataNotes,
    summary: '',
    sessions: {
      done: weekWorkouts.length,
      planned: input.plannedSessions,
      adherencePct:
        input.plannedSessions && input.plannedSessions > 0
          ? Math.min(100, Math.round((weekWorkouts.length / input.plannedSessions) * 100))
          : null,
      minutes: Math.round(
        sum(
          weekWorkouts.map((w) =>
            Math.max(
              0,
              (new Date(w.finished_at!).getTime() - new Date(w.started_at).getTime()) / 60000 - (w.paused_s ?? 0) / 60,
            ),
          ),
        ),
      ),
      endedEarly: weekWorkouts.filter((w) => w.ended_early).length,
      effectiveSets: weekSets.filter((s) => s.rir !== null && s.rir <= 3).length,
    },
    muscles: [],
    exercises: [],
    improved: [],
    worsened: [],
    stalled: [],
    imbalances: [],
    volumeSpikes: [],
    recovery: {
      avgReadiness: null,
      avgFatigue: null,
      avgSessionRpe: null,
      avgRir: null,
      discomfortAreas: [],
      notes: [],
    },
    recommendations: [],
    routineChanges: [],
  };

  if (input.plannedSessions === null) {
    dataNotes.push('No hay una rutina activa: no se puede calcular el cumplimiento de entrenamientos.');
  }

  // ---------- Sin entrenamientos: no hay nada que analizar ----------
  if (weekWorkouts.length === 0) {
    report.summary = 'Sin entrenamientos esta semana: no hay nada que analizar.';
    dataNotes.push('Sin entrenamientos registrados en la semana.');
    report.recommendations.push(
      input.plannedSessions
        ? `Retoma con la primera sesión de tu rutina (${input.plannedSessions} por semana).`
        : 'Crea o activa una rutina y registra tu primera sesión.',
    );
    return report;
  }

  // ---------- Volumen por grupo muscular ----------
  const now = volumeOf(weekSets, input.exercises);
  const prevWeeks: ReturnType<typeof volumeOf>[] = [];
  for (let i = 1; i <= 3; i++) {
    const a = plusDays(input.weekStart, -7 * i).getTime();
    const b = plusDays(input.weekStart, -7 * (i - 1)).getTime();
    const ids = new Set(
      done
        .filter((w) => {
          const t = new Date(w.started_at).getTime();
          return t >= a && t < b;
        })
        .map((w) => w.id),
    );
    if (ids.size > 0)
      prevWeeks.push(
        volumeOf(
          input.sets.filter((s) => ids.has(s.workout_id)),
          input.exercises,
        ),
      );
  }
  if (prevWeeks.length === 0) {
    dataNotes.push('No hay semanas anteriores con registros: no se compara la cantidad de series.');
  }
  const weightedOf = (v: ReturnType<typeof volumeOf>, k: string) =>
    (v.direct.get(k) ?? 0) + 0.5 * (v.indirect.get(k) ?? 0);
  const keys = new Set([...now.direct.keys(), ...now.indirect.keys()]);
  for (const key of keys) {
    const weighted = weightedOf(now, key);
    const previousAvg = prevWeeks.length
      ? round1(sum(prevWeeks.map((v) => weightedOf(v, key))) / prevWeeks.length)
      : null;
    const range = input.weeklyRange(key);
    report.muscles.push({
      key,
      name: volumeKeyName(key),
      directSets: now.direct.get(key) ?? 0,
      indirectSets: now.indirect.get(key) ?? 0,
      weighted,
      previousAvg,
      range,
      status: !range ? 'sin_referencia' : weighted < range[0] ? 'bajo' : weighted > range[1] ? 'alto' : 'en_rango',
    });
    // Aumento brusco: +30 % y al menos 4 series más que el promedio reciente.
    if (previousAvg !== null && previousAvg >= 4 && weighted > previousAvg * 1.3 && weighted - previousAvg >= 4) {
      report.volumeSpikes.push(
        `${volumeKeyName(key)}: ${formatDecimal(weighted, 1)} ${plural(weighted, 'serie', 'series')} esta semana frente a ${formatDecimal(previousAvg, 1)} de promedio (+${Math.round((weighted / previousAvg - 1) * 100)} %).`,
      );
    }
  }
  report.muscles.sort((a, b) => b.weighted - a.weighted);

  // ---------- Desequilibrios ----------
  const patternSets = (group: Set<string>) =>
    weekSets.filter((s) => {
      const ex = input.exercises.get(s.exercise_id);
      return !!s.reps && isStrength(ex) && !!ex.movement_pattern && group.has(ex.movement_pattern);
    }).length;
  const push = patternSets(PUSH);
  const pull = patternSets(PULL);
  const knee = patternSets(KNEE);
  const hip = patternSets(HIP);
  if (push >= 6 && push > pull * 1.5) {
    report.imbalances.push(
      `Empuje vs. tracción: ${push} ${plural(push, 'serie', 'series')} de empuje y ${pull} de tracción. Acércalas a 1:1.`,
    );
  } else if (pull >= 6 && pull > push * 1.5) {
    report.imbalances.push(
      `Tracción vs. empuje: ${pull} ${plural(pull, 'serie', 'series')} de tracción y ${push} de empuje.`,
    );
  }
  if (knee >= 6 && knee > hip * 2) {
    report.imbalances.push(
      `Piernas: ${knee} ${plural(knee, 'serie', 'series')} de rodilla y ${hip} de cadera. Suma trabajo de cadera.`,
    );
  }
  const trainedLower = ['quadriceps', 'hamstrings', 'glutes'].some((k) => (now.direct.get(k) ?? 0) > 0);
  if (trainedLower) {
    for (const k of ['adductors', 'abductors', 'calves']) {
      if ((now.direct.get(k) ?? 0) === 0) {
        const indirect = now.indirect.get(k) ?? 0;
        report.imbalances.push(
          `${volumeKeyName(k)}: sin trabajo directo esta semana${indirect ? ` (solo ${indirect} ${plural(indirect, 'serie indirecta', 'series indirectas')})` : ''}.`,
        );
      }
    }
  }

  // ---------- Rendimiento por ejercicio ----------
  const sessionsOf = new Map<string, ExerciseSession[]>();
  const mixedUnitSessions = new Set<ExerciseSession>();
  const ordered = [...input.sets].sort((a, b) => {
    const wa = byWorkout.get(a.workout_id)?.started_at ?? '';
    const wb = byWorkout.get(b.workout_id)?.started_at ?? '';
    return wa.localeCompare(wb) || a.set_number - b.set_number;
  });
  for (const s of ordered) {
    const w = byWorkout.get(s.workout_id);
    if (!w || new Date(w.started_at).getTime() >= end) continue;
    const list = sessionsOf.get(s.exercise_id) ?? [];
    let session = list.find((x) => x.workoutId === s.workout_id);
    if (!session) {
      session = { workoutId: s.workout_id, date: w.started_at, unit: s.load_unit, sets: [] };
      list.push(session);
      sessionsOf.set(s.exercise_id, list);
    }
    if (s.load_unit !== session.unit) mixedUnitSessions.add(session);
    session.sets.push({
      reps: s.reps,
      load: s.load_value,
      rir: s.rir,
      ...(s.set_kind ? { kind: s.set_kind } : {}),
      ...(s.shortfall_reason ? { shortfall: s.shortfall_reason } : {}),
    });
  }

  let withoutLoad = 0;
  for (const [exerciseId, sessions] of sessionsOf) {
    const ex = input.exercises.get(exerciseId);
    if (!isStrength(ex)) continue;
    const thisWeek = sessions.filter((s) => weekIds.has(s.workoutId));
    if (thisWeek.length === 0) continue;
    const lastSession = thisWeek[thisWeek.length - 1];
    const lastSummary = mixedUnitSessions.has(lastSession) ? null : summarize(lastSession);
    if (!lastSummary) withoutLoad++;
    const reps =
      lastSummary?.reps ??
      lastSession.sets
        .filter((s) => s.kind !== 'aproximacion' && s.kind !== 'drop' && (s.reps ?? 0) > 0)
        .map((s) => s.reps!);
    const unit = lastSession.unit;
    const settings = input.settings.get(exerciseId) ?? defaultSettingsFor(ex, loadModeOf(ex, false, false));
    const planned = input.plan.get(exerciseId);
    const target: ProgressionTarget = planned ?? {
      sets: reps.length,
      repsMin: ex.rep_range_min ?? 8,
      repsMax: ex.rep_range_max ?? 12,
      rirMin: input.defaultRir[0],
      rirMax: input.defaultRir[1],
    };
    const areas = input.engine?.areasOf?.(exerciseId) ?? [];
    const engineAdvice = adviceFromEngine({
      exerciseId,
      sessions: lastSummary ? sessions.filter((session) => !mixedUnitSessions.has(session)) : [],
      target,
      settings,
      isolation: ex.mechanic === 'isolation',
      level: input.engine?.level ?? 0,
      cautious: input.engine?.cautious ?? false,
      exerciseAreas: areas,
      contextOf: (workoutId) => {
        const w = byWorkout.get(workoutId);
        if (!w) return undefined;
        const pain = (w.discomfort_areas ?? [])
          .filter((a) => areas.includes(a))
          .map((area) => ({
            area,
            ...(w.discomfort_score !== null && w.discomfort_score !== undefined ? { score: w.discomfort_score } : {}),
          }));
        return {
          ...(pain.length ? { pain } : {}),
          ...(w.readiness !== null ? { readiness: w.readiness } : {}),
          ...(w.fatigue !== null ? { fatigue: w.fatigue } : {}),
        };
      },
    });

    const previous = sessions.filter((s) => !weekIds.has(s.workoutId));
    const excludedStrengthWorkoutIds = new Set(
      sessions
        .filter((s) => {
          const w = byWorkout.get(s.workoutId);
          const reported = w?.discomfort_areas ?? [];
          return (
            mixedUnitSessions.has(s) ||
            s.sets.some((set) => set.shortfall === 'dolor') ||
            reported.some((area) => areas.includes(area)) ||
            (reported.length === 0 && (w?.discomfort_score ?? 0) > 0)
          );
        })
        .map((s) => s.workoutId),
    );
    const effort = exerciseEffortMetrics(thisWeek, previous, settings.kind, excludedStrengthWorkoutIds);
    const before = previous
      .filter((s) => s.unit === unit && !mixedUnitSessions.has(s))
      .map(summarize)
      .filter((x) => x !== null)
      .at(-1);
    const show = (v: number) => formatLoad(v, unit, settings.unitLabel);
    const reportContext = {
      highFatigue,
      pain: discomfort || thisWeek.some((session) => session.sets.some((s) => s.shortfall === 'dolor')),
      completeEffort: Boolean(
        lastSummary &&
        lastSummary.rir.length >= target.sets &&
        lastSummary.rir.every((rir) => rir !== null && Number.isFinite(rir) && rir >= 0),
      ),
      planned: Boolean(planned),
    };
    const advice = weeklyAdvice(engineAdvice, reportContext);
    const assisted = settings.kind === 'asistido';
    let trend: Trend = 'nuevo';
    let detail = lastSummary
      ? 'Primera semana con registros: aún no hay con qué comparar.'
      : mixedUnitSessions.has(lastSession)
        ? 'La sesión mezcló unidades de carga: no se puede comparar el avance.'
        : 'Sin carga registrada para comparar el avance.';
    if (before && lastSummary) {
      const n = Math.min(before.reps.length, lastSummary.reps.length);
      const diffReps = sum(lastSummary.reps.slice(0, n)) - sum(before.reps.slice(0, n));
      const loadDiff = (lastSummary.load - before.load) * (assisted ? -1 : 1);
      if (loadDiff > 0) {
        trend = 'mejoro';
        detail = `${assisted ? 'Menos asistencia' : 'Más carga'}: de ${show(before.load)} a ${show(lastSummary.load)} (${lastSummary.reps.join(', ')} repeticiones).`;
      } else if (loadDiff < 0) {
        trend = 'empeoro';
        detail = `${assisted ? 'Más asistencia' : 'Menos carga'}: de ${show(before.load)} a ${show(lastSummary.load)}.`;
      } else if (diffReps > 0) {
        trend = 'mejoro';
        detail = `Misma carga (${show(lastSummary.load)}) y ${diffReps} ${plural(diffReps, 'repetición', 'repeticiones')} más: antes ${before.reps.join(', ')} y ahora ${lastSummary.reps.join(', ')}.`;
      } else if (diffReps <= -2) {
        trend = 'empeoro';
        detail = `Misma carga (${show(lastSummary.load)}) y ${-diffReps} ${plural(-diffReps, 'repetición', 'repeticiones')} menos: antes ${before.reps.join(', ')} y ahora ${lastSummary.reps.join(', ')}.`;
      } else {
        trend = 'igual';
        detail = `Sin cambios relevantes con ${show(lastSummary.load)}: antes ${before.reps.join(', ')} y ahora ${lastSummary.reps.join(', ')}.`;
      }
    }

    const name = exerciseName(ex);
    report.exercises.push({
      exercise_id: exerciseId,
      name,
      sessions: thisWeek.length,
      unit,
      load: lastSummary?.load ?? null,
      reps,
      trend,
      detail,
      planned: planned
        ? `Plan: ${planned.sets} ${plural(planned.sets, 'serie', 'series')} de ${planned.repsMin} a ${planned.repsMax} con RIR ${planned.rirMin} a ${planned.rirMax}. Hecho: ${reps.length} ${plural(reps.length, 'serie', 'series')} con ${reps.join(', ')} repeticiones.`
        : null,
      advice,
      effort,
    });
    if (trend === 'mejoro') report.improved.push(`${name}: ${detail}`);
    if (trend === 'empeoro') report.worsened.push(`${name}: ${detail}`);
    if (planned && lastSummary && advice.flags.includes('estancamiento')) {
      report.stalled.push(`${name}: 3 sesiones con ${show(lastSummary.load)} sin sumar repeticiones.`);
      report.routineChanges.push({
        exercise_id: exerciseId,
        change: `Si ${name} no avanza la próxima semana, cámbialo por una variante equivalente.`,
        reason: advice.reason,
      });
    }
  }
  report.exercises.sort((a, b) => a.name.localeCompare(b.name));
  if (withoutLoad > 0) {
    dataNotes.push(
      `${withoutLoad} ${plural(withoutLoad, 'ejercicio', 'ejercicios')} sin carga comparable: no se analizó su avance.`,
    );
  }

  // ---------- Recuperación, fatiga y molestias (solo lo que la persona declaró) ----------
  const rpes = weekWorkouts.map((w) => w.session_rpe).filter((x): x is number => x !== null);
  const rirs = weekSets.map((s) => s.rir).filter((x): x is number => x !== null);
  const areaCount = new Map<string, number>();
  for (const w of weekWorkouts) for (const a of w.discomfort_areas ?? []) areaCount.set(a, (areaCount.get(a) ?? 0) + 1);
  report.recovery = {
    avgReadiness: avg(readiness),
    avgFatigue: avg(fatigue),
    avgSessionRpe: avg(rpes),
    avgRir: avg(rirs),
    discomfortAreas: [...areaCount.entries()]
      .map(([area, times]) => ({ area, times }))
      .sort((a, b) => b.times - a.times),
    notes: weekWorkouts.map((w) => w.discomfort_note).filter((x): x is string => !!x),
  };
  if (readiness.length === 0 && fatigue.length === 0) {
    dataNotes.push('No declaraste recuperación ni fatiga: no se asume que te recuperaste.');
  }
  if (rirs.length === 0) {
    dataNotes.push('No hay repeticiones en reserva registradas: no se sugiere subir cargas.');
  }

  // ---------- Recomendaciones (cada una con el dato que la justifica) ----------
  const rec = report.recommendations;
  const s = report.sessions;
  if (s.adherencePct !== null && s.adherencePct < 100) {
    rec.push(
      `Hiciste ${s.done} de ${s.planned} ${plural(s.planned ?? 0, 'sesión', 'sesiones')} (${s.adherencePct} %): completa el plan antes de sumar series.`,
    );
  }
  if (highFatigue) {
    rec.push(
      `Fatiga alta declarada (fatiga ${report.recovery.avgFatigue ?? '–'}/5, recuperación ${report.recovery.avgReadiness ?? '–'}/5): no subas cargas ni series.`,
    );
    if (report.volumeSpikes.length > 0) {
      report.routineChanges.push({
        exercise_id: null,
        change: 'La próxima semana quita 1 serie por ejercicio en los grupos donde subiste mucho.',
        reason: `Fatiga alta y subida de series. ${report.volumeSpikes.join(' ')}`,
      });
    }
  }
  for (const d of report.recovery.discomfortAreas) {
    rec.push(
      `Molestia en ${d.area.replace('_', ' ')} (${d.times} ${d.times === 1 ? 'sesión' : 'sesiones'}): no subas cargas. Si sigue, consulta a un profesional.`,
    );
  }
  for (const spike of report.volumeSpikes) rec.push(`${spike} No subas más.`);
  for (const mv of report.muscles) {
    if (mv.status === 'bajo' && mv.range) {
      rec.push(
        `${mv.name}: ${formatDecimal(mv.weighted, 1)} ${plural(mv.weighted, 'serie', 'series')}, bajo lo recomendado (${mv.range[0]}-${mv.range[1]}).`,
      );
    } else if (mv.status === 'alto' && mv.range) {
      rec.push(
        `${mv.name}: ${formatDecimal(mv.weighted, 1)} ${plural(mv.weighted, 'serie', 'series')}, sobre lo recomendado (${mv.range[0]}-${mv.range[1]}). Más no es mejor.`,
      );
    }
  }
  for (const i of report.imbalances) rec.push(i);
  for (const e of report.exercises) {
    if (e.advice.action === 'subir' || e.advice.action === 'bajar' || e.advice.evidence.rule.startsWith('semanal_')) {
      rec.push(`${e.name}: ${e.advice.reason}`);
    }
  }
  if (rec.length === 0) rec.push('Semana sin alertas: mantén la rutina y sigue sumando repeticiones dentro del rango.');

  // ---------- Resumen ----------
  const directMuscles = report.muscles.filter((x) => x.directSets > 0).length;
  const parts = [
    `${s.done}${s.planned ? ` de ${s.planned}` : ''} ${plural(s.done, 'entrenamiento', 'entrenamientos')} (${s.minutes} min).`,
    `${directMuscles} ${plural(directMuscles, 'grupo', 'grupos')} con trabajo directo.`,
  ];
  if (report.improved.length)
    parts.push(
      `${report.improved.length} ${report.improved.length === 1 ? 'ejercicio mejoró' : 'ejercicios mejoraron'}.`,
    );
  if (report.worsened.length)
    parts.push(`${report.worsened.length} ${report.worsened.length === 1 ? 'empeoró' : 'empeoraron'}.`);
  if (report.stalled.length) parts.push(`${report.stalled.length} sin avances.`);
  report.summary = parts.join(' ');
  return report;
}

function weeklyAdvice(
  advice: ProgressionAdvice,
  context: { highFatigue: boolean; pain: boolean; completeEffort: boolean; planned: boolean },
): ProgressionAdvice {
  if (!context.planned) {
    return {
      ...advice,
      action: 'sin_datos',
      suggestedLoad: null,
      reason: 'El ejercicio está fuera de tu rutina activa.',
      nextGoal: '',
      evidence: { ...advice.evidence, rule: 'fuera_de_rutina_activa' },
    };
  }
  if (advice.action !== 'subir' && advice.action !== 'progresar_reps') return advice;
  const restriction = context.pain
    ? { rule: 'dolor', reason: 'Hubo molestias en la semana. Evita aumentar el esfuerzo y revisa la zona.' }
    : context.highFatigue
      ? { rule: 'fatiga', reason: 'Con fatiga alta, mantén la carga y las repeticiones hasta recuperarte.' }
      : !context.completeEffort
        ? { rule: 'esfuerzo_incompleto', reason: 'Registra las repeticiones en reserva antes de aumentar el esfuerzo.' }
        : null;
  if (!restriction) return advice;
  return {
    ...advice,
    action: 'mantener',
    suggestedLoad: advice.currentLoad,
    reason: restriction.reason,
    nextGoal: restriction.reason,
    evidence: { ...advice.evidence, rule: `semanal_${restriction.rule}` },
  };
}

/** Semanas ya terminadas (lunes) con entrenamientos y sin informe guardado, de la más antigua a la más reciente. */
export function pendingWeeks(
  workoutDates: string[],
  existing: Set<string>,
  now = new Date(),
  maxWeeks = 8,
  includeLastEmpty = false,
): Date[] {
  const current = mondayOfWeek(now);
  const first = new Date(current);
  first.setDate(first.getDate() - maxWeeks * 7);
  const weeks = new Map<string, Date>();
  for (const iso of workoutDates) {
    const monday = mondayOfWeek(new Date(iso));
    if (!Number.isFinite(monday.getTime()) || monday >= current || monday < first) continue;
    const key = isoDate(monday);
    if (!existing.has(key)) weeks.set(key, monday);
  }
  if (includeLastEmpty) {
    const last = new Date(current);
    last.setDate(last.getDate() - 7);
    const key = isoDate(last);
    if (last >= first && !existing.has(key)) weeks.set(key, last);
  }
  return [...weeks.values()].sort((a, b) => a.getTime() - b.getTime());
}
