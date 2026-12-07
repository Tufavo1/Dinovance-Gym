import { Injectable, inject } from '@angular/core';

import { adaptNextSession, type Decision } from './adaptation/analyze';
import { mondayOfWeek, recoveryOverWeek } from './analysis/recovery-over-week';
import { areasOfExercise, engineLevel, type EngineLevel } from './engine/advice';
import {
  lastWorkingLoad,
  toExerciseHistory,
  planSessionExercise,
  type DbRatingRow,
  type DbSetRow,
  type DbWorkoutRow,
  type PlannedExercise,
  type RoutineItemRow,
} from './engine/session-plan';
import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import { fetchAllRows } from './paginate';
import { DEFAULT_MESOCYCLE_WEEKS, weekIndexOf, weekState } from './planning/week-state';
import { planWeek } from './planning/mesocycle';
import { ProfileService } from './profile.service';
import { ProgressionService } from './progression.service';
import { DEFAULT_LOAD_SETTINGS, incrementFor, massUnitLabel, type LoadUnit } from './progression/load-units';
import { buildAthleteProfile } from './routine/athlete-profile';
import { RoutineService, ageFrom, type StoredExercise } from './routine.service';
import { SupabaseService } from './supabase.service';

/** Días de historial que se leen para planificar. */
const HISTORY_DAYS = 120;
/** Días hacia atrás en que se buscan entrenamientos sin decisiones registradas. */
const SYNC_DAYS = 7;
const DAY_MS = 86_400_000;
/** Un jsonb de la tabla debe pesar menos de 8000 bytes; con margen. */
const MAX_JSON_CHARS = 6000;

export type DecisionStatus = 'propuesta' | 'aplicada' | 'rechazada' | 'obsoleta';

/** Decisión del motor ligada a un ejercicio, lista para guardarse. */
export type ExerciseDecision = Decision & { exercise_id: string };

export interface StoredDecision extends Omit<Decision, 'scope'> {
  id: string;
  exercise_id: string;
  workout_id: string | null;
  scope: Decision['scope'];
  status: DecisionStatus;
  decided_at: string | null;
  created_at: string;
}

interface WorkoutRow extends DbWorkoutRow {
  routine_day_id: string | null;
}
type SetRowDb = Omit<DbSetRow, 'load_value'> & { load_value: number | string | null; load_unit: LoadUnit | null };

const asObject = (v: unknown): Record<string, unknown> => {
  const s = JSON.stringify(v ?? {});
  return s.length <= MAX_JSON_CHARS && typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : { truncado: true };
};

/**
 * Puente entre la base y el motor adaptativo. Sin reglas de entrenamiento: carga los registros de la persona
 * (RLS: solo los suyos), llama a las funciones puras del motor y guarda las decisiones como propuestas.
 * Nada se aplica solo: la persona acepta o rechaza cada propuesta.
 */
@Injectable({ providedIn: 'root' })
export class AdaptationService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  /** Id del usuario autenticado (filtro explícito, además de RLS). Vacío sin sesión: no coincide con ninguna fila. */
  private ownerId(): string {
    return this.auth.user()?.id ?? '';
  }
  private readonly routines = inject(RoutineService);
  private readonly profiles = inject(ProfileService);
  private readonly catalog = inject(ExerciseService);
  private readonly progression = inject(ProgressionService);

  private syncing: Promise<number> | null = null;

  /** Plan de la próxima sesión de un día de la rutina activa, por ejercicio de fuerza. */
  async planFor(routineDayId: string): Promise<Map<string, PlannedExercise>> {
    const out = new Map<string, PlannedExercise>();
    const owner = this.auth.user()?.id;
    if (!owner) return out;
    const { routine } = await this.routines.loadActive();
    const day = routine?.routine_days.find((d) => d.id === routineDayId);
    if (!routine || !day) return out;
    // Pone al día las decisiones de entrenamientos recientes (p. ej. uno que estaba en la cola sin conexión).
    await this.syncDecisions().catch(() => undefined);
    await Promise.all([this.catalog.ensureLoaded(), this.profiles.load().catch(() => undefined)]);

    const items = day.routine_exercises.filter((e) => this.isStrength(e.exercise_id));
    if (items.length === 0) return out;
    const ids = [...new Set(items.map((e) => e.exercise_id))];
    const profile = this.engineProfile();
    const [data, a5, settings] = await Promise.all([
      this.loadData(ids),
      this.a5Dates(),
      this.progression.loadSettings().catch(() => new Map()),
    ]);
    if (this.auth.user()?.id !== owner) return out;

    const now = new Date().toISOString();
    const currentWeek = mondayOfWeek(new Date(now));
    const previousWeek = new Date(currentWeek);
    previousWeek.setDate(previousWeek.getDate() - 7);
    const previousWorkouts = data.workouts.filter((workout) => {
      const time = new Date(workout.started_at);
      return time >= previousWeek && time < currentWeek;
    });
    const state = weekState({
      week_index: weekIndexOf(routine.created_at, now),
      level: profile.level,
      cautious: profile.cautious,
      mesocycle_weeks: profile.mesocycleWeeks,
      a5_weeks: new Set(a5.map((d) => weekIndexOf(routine.created_at, d))),
      workout_weeks: data.workouts.map((w) => weekIndexOf(routine.created_at, w.started_at)),
    });
    const week = planWeek({
      ...state,
      level: profile.level,
      cautious: profile.cautious,
      mesocycle_weeks: profile.mesocycleWeeks,
    });

    for (const e of items) {
      const ex = this.catalog.byId().get(e.exercise_id);
      const areas = areasOfExercise(ex, this.catalog.areaMuscles());
      const item = this.toItem(e, profile.defaultRir);
      const { history, sessions } = toExerciseHistory(
        item,
        data.workouts,
        data.sets.get(e.exercise_id) ?? [],
        data.ratings,
        areas,
      );
      const inc = incrementFor(settings.get(e.exercise_id) ?? DEFAULT_LOAD_SETTINGS, ex?.mechanic === 'isolation');
      const planned = planSessionExercise({
        item,
        history,
        sessions,
        week,
        ctx: {
          level: profile.level,
          cautious: profile.cautious,
          increment: inc?.step ?? 0,
          exercise_areas: areas,
          load_direction: settings.get(e.exercise_id)?.kind === 'asistido' ? 'asistido' : 'normal',
          unit_label: massUnitLabel((settings.get(e.exercise_id) ?? DEFAULT_LOAD_SETTINGS).unit),
        },
        today: now,
        last_session_date: history.length ? history[history.length - 1]!.date : null,
        weekly_recovery: {
          ...recoveryOverWeek(previousWorkouts, areas),
          current_week_start: currentWeek.toISOString(),
        },
      });
      // Sin salto definido para la unidad no se inventa una carga nueva: se conserva la última.
      if (inc === null && history.length) {
        const last = lastWorkingLoad(history);
        if (last !== null) planned.load = last;
      }
      out.set(e.exercise_id, planned);
    }
    return out;
  }

  /**
   * Calcula y guarda (estado `propuesta`) las decisiones de los entrenamientos recientes que aún no las tienen.
   * Idempotente: un entrenamiento con decisiones no se procesa otra vez. Cubre las dos vías: la sesión guardada
   * al terminar y la que estaba en la cola sin conexión y se sincroniza después. Devuelve cuántas decisiones guardó.
   */
  syncDecisions(): Promise<number> {
    if (!this.syncing) this.syncing = this.syncOnce().finally(() => (this.syncing = null));
    return this.syncing;
  }

  private async syncOnce(): Promise<number> {
    const owner = this.auth.user()?.id;
    if (!owner) return 0;
    const since = new Date(Date.now() - SYNC_DAYS * DAY_MS).toISOString();
    const [recent, done] = await Promise.all([
      this.sb
        .from('workout_logs')
        .select('id,routine_day_id,started_at')
        .eq('user_id', owner)
        .not('finished_at', 'is', null)
        .not('routine_day_id', 'is', null)
        .gte('started_at', since)
        .order('started_at', { ascending: true })
        .limit(50),
      this.sb
        .from('adaptation_decisions')
        .select('workout_id')
        .eq('user_id', owner)
        .not('workout_id', 'is', null)
        .gte('created_at', since),
    ]);
    if (recent.error) throw recent.error;
    if (done.error) throw done.error;
    const processed = new Set((done.data ?? []).map((r) => r.workout_id as string));
    const todo = ((recent.data ?? []) as { id: string; routine_day_id: string; started_at: string }[]).filter(
      (w) => !processed.has(w.id),
    );
    if (todo.length === 0) return 0;

    const { routine } = await this.routines.loadActive();
    if (!routine) return 0;
    await Promise.all([this.catalog.ensureLoaded(), this.profiles.load().catch(() => undefined)]);
    const profile = this.engineProfile();
    const settings = await this.progression.loadSettings().catch(() => new Map());

    let saved = 0;
    for (const w of todo) {
      const day = routine.routine_days.find((d) => d.id === w.routine_day_id);
      if (!day) continue;
      const items = day.routine_exercises.filter((e) => this.isStrength(e.exercise_id));
      const ids = [...new Set(items.map((e) => e.exercise_id))];
      const data = await this.loadData(ids);
      // Con el historial hasta ese entrenamiento (inclusive): así los entrenamientos viejos no ven el futuro.
      const upTo = data.workouts.filter((x) => x.started_at <= w.started_at);
      const decisions: ExerciseDecision[] = [];
      for (const e of items) {
        const sets = data.sets.get(e.exercise_id) ?? [];
        if (!sets.some((s) => s.workout_id === w.id)) continue;
        const ex = this.catalog.byId().get(e.exercise_id);
        const areas = areasOfExercise(ex, this.catalog.areaMuscles());
        const { history, sessions } = toExerciseHistory(
          this.toItem(e, profile.defaultRir),
          upTo,
          sets,
          data.ratings,
          areas,
        );
        const inc = incrementFor(settings.get(e.exercise_id) ?? DEFAULT_LOAD_SETTINGS, ex?.mechanic === 'isolation');
        for (const d of adaptNextSession(history, sessions, {
          increment: inc?.step ?? 0,
          cautious: profile.cautious,
          level: profile.level,
          exercise_areas: areas,
          load_direction: settings.get(e.exercise_id)?.kind === 'asistido' ? 'asistido' : 'normal',
          unit_label: massUnitLabel((settings.get(e.exercise_id) ?? DEFAULT_LOAD_SETTINGS).unit),
        })) {
          decisions.push({ ...d, exercise_id: e.exercise_id });
        }
      }
      if (decisions.length) {
        saved += await this.recordDecisions(w.id, decisions);
      }
    }
    return saved;
  }

  /** Guarda las decisiones de un entrenamiento como propuestas (una sola sentencia: todas o ninguna). Devuelve cuántas guardó (0 si ya estaban). */
  async recordDecisions(workoutId: string, decisions: readonly ExerciseDecision[]): Promise<number> {
    if (decisions.length === 0) return 0;
    const rows = decisions.map((d) => ({
      exercise_id: d.exercise_id,
      workout_id: workoutId,
      kind: d.kind,
      rule: d.rule.slice(0, 10),
      scope: d.scope,
      data_used: asObject(d.data_used),
      previous: asObject(d.previous),
      change: asObject(d.change),
      justification: d.justification.slice(0, 600) || d.kind,
      engine_version: d.engine_version.slice(0, 20),
      status: 'propuesta' as const,
    }));
    const { error } = await this.sb.from('adaptation_decisions').insert(rows);
    if (!error) return rows.length;
    // 23505: otra pestaña o dispositivo ya guardó estas decisiones (índice único): éxito sin contarlas ni reintentar.
    if (error.code === '23505') return 0;
    throw error;
  }

  /** La persona acepta o rechaza una propuesta. Solo cambia su estado: no toca registros ni la rutina. */
  async decide(id: string, status: 'aplicada' | 'rechazada'): Promise<void> {
    const { error } = await this.sb
      .from('adaptation_decisions')
      .update({ status, decided_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'propuesta');
    if (error) throw error;
  }

  /** Propuestas sin decidir, las más recientes primero. */
  async proposals(limit = 50): Promise<StoredDecision[]> {
    const { data, error } = await this.sb
      .from('adaptation_decisions')
      .select(
        'id,exercise_id,workout_id,kind,rule,scope,engine_version,data_used,previous,change,justification,status,decided_at,created_at',
      )
      .eq('user_id', this.ownerId())
      .eq('status', 'propuesta')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as StoredDecision[];
  }

  // ---------------------------------------------------------------- Datos

  private isStrength(exerciseId: string): boolean {
    const ex = this.catalog.byId().get(exerciseId);
    return !!ex && ex.category !== 'stretching' && ex.category !== 'cardio';
  }

  /** Nivel, cautela y RIR por defecto de la persona con sesión. */
  private engineProfile(): {
    level: EngineLevel;
    cautious: boolean;
    defaultRir: [number, number];
    mesocycleWeeks: number;
  } {
    const health = this.profiles.health();
    if (!health) return { level: 0, cautious: false, defaultRir: [2, 3], mesocycleWeeks: DEFAULT_MESOCYCLE_WEEKS };
    const profile = this.profiles.profile();
    const athlete = buildAthleteProfile(
      health,
      this.profiles.injuries(),
      ageFrom(profile?.birth_date ?? null),
      profile?.gender ?? null,
    );
    return {
      level: engineLevel(athlete.rank),
      cautious: athlete.cautious,
      defaultRir: athlete.programme.rir,
      mesocycleWeeks: athlete.programme.mesocycleWeeks ?? DEFAULT_MESOCYCLE_WEEKS,
    };
  }

  private toItem(e: StoredExercise, defaultRir: [number, number]): RoutineItemRow {
    const p = e.prescription ?? null;
    return {
      exercise_id: e.exercise_id,
      sets: e.sets,
      reps_min: e.reps_min,
      reps_max: e.reps_max,
      rest_seconds: e.rest_seconds,
      rir_min: e.rir_min ?? p?.rir_target[0] ?? defaultRir[0],
      rir_max: e.rir_max ?? p?.rir_target[1] ?? defaultRir[1],
      prescription: p,
    };
  }

  /** Fechas de las decisiones A5 (fatiga) recientes de la persona. */
  private async a5Dates(): Promise<string[]> {
    const since = new Date(Date.now() - HISTORY_DAYS * DAY_MS).toISOString();
    const { data, error } = await this.sb
      .from('adaptation_decisions')
      .select('created_at')
      .eq('user_id', this.ownerId())
      .eq('rule', 'A5')
      .gte('created_at', since)
      .limit(500);
    if (error) return []; // base sin la migración 022
    return (data ?? []).map((r) => r.created_at as string);
  }

  /**
   * Historial de la persona para estos ejercicios: entrenamientos terminados, series (solo las de la unidad
   * más reciente de cada ejercicio, porque no se mezclan unidades) y valoraciones.
   */
  private async loadData(exerciseIds: string[]): Promise<{
    workouts: WorkoutRow[];
    sets: Map<string, DbSetRow[]>;
    ratings: DbRatingRow[];
  }> {
    const since = new Date(Date.now() - HISTORY_DAYS * DAY_MS).toISOString();
    const workouts = (
      await fetchAllRows<WorkoutRow>(
        (from, to) =>
          this.sb
            .from('workout_logs')
            .select('id,routine_day_id,started_at,readiness,fatigue,session_rpe,discomfort_areas,discomfort_score')
            .eq('user_id', this.ownerId())
            .not('finished_at', 'is', null)
            .gte('started_at', since)
            .order('started_at', { ascending: false })
            .order('id')
            .range(from, to),
        3000,
      )
    ).map((w) => ({ ...w, discomfort_areas: w.discomfort_areas ?? [], discomfort_score: w.discomfort_score ?? null }));
    const startedAt = new Map(workouts.map((w) => [w.id, w.started_at]));

    const raw = await fetchAllRows<SetRowDb>(
      (from, to) =>
        this.sb
          .from('set_logs')
          .select('workout_id,exercise_id,set_number,reps,rir,load_value,load_unit,set_kind,shortfall_reason')
          .in('exercise_id', exerciseIds)
          .not('reps', 'is', null)
          .gte('created_at', since)
          .order('id')
          .range(from, to),
      6000,
    );
    const byExercise = new Map<string, SetRowDb[]>();
    for (const s of raw) {
      if (!startedAt.has(s.workout_id)) continue;
      const list = byExercise.get(s.exercise_id) ?? [];
      list.push(s);
      byExercise.set(s.exercise_id, list);
    }
    const sets = new Map<string, DbSetRow[]>();
    for (const [id, list] of byExercise) {
      // Unidad de la sesión más reciente con carga.
      const latest = [...list]
        .filter((s) => s.load_value !== null)
        .sort((a, b) => (startedAt.get(b.workout_id) ?? '').localeCompare(startedAt.get(a.workout_id) ?? ''))[0];
      const unit = latest?.load_unit ?? 'kg';
      sets.set(
        id,
        list
          .filter((s) => (s.load_unit ?? 'kg') === unit)
          .map((s) => ({
            workout_id: s.workout_id,
            exercise_id: s.exercise_id,
            set_number: s.set_number,
            reps: s.reps,
            rir: s.rir,
            load_value: s.load_value === null ? null : Number(s.load_value),
            set_kind: s.set_kind ?? 'efectiva',
            shortfall_reason: s.shortfall_reason ?? null,
          })),
      );
    }

    const ratingRows = await this.sb
      .from('exercise_ratings')
      .select('workout_id,exercise_id,rating')
      .eq('user_id', this.ownerId())
      .in('exercise_id', exerciseIds);
    return { workouts, sets, ratings: ratingRows.error ? [] : ((ratingRows.data ?? []) as DbRatingRow[]) };
  }
}
