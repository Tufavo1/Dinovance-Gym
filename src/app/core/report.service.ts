import { Injectable, inject } from '@angular/core';

import {
  buildWeeklyReport,
  isoDate,
  mondayOfWeek,
  pendingWeeks,
  type PlannedExercise,
  type ReportSet,
  type ReportWorkout,
  type WeeklyReport,
  type WeeklyReportInput,
} from './analysis/weekly-report';
import { applyWeeklyPlan, type ApplyContext, type ApplyResult } from './analysis/weekly-apply';
import { weeklyRecommendation, type WeeklyRecommendations } from './analysis/weekly-plan';
import { buildWeeklyPlanInput } from './analysis/weekly-plan-input';
import { AuthService } from './auth.service';
import { OneRmService } from './one-rm.service';
import { weeklyRange } from './evidence/programming';
import { ExerciseService } from './exercise.service';
import { fetchAllRows } from './paginate';
import { ProfileService } from './profile.service';
import { ProgressionService, type RecommendationInput } from './progression.service';
import type { LoadUnit } from './progression/load-units';
import { RoutineService, ageFrom } from './routine.service';
import { areasOfExercise, engineLevel } from './engine/advice';
import { buildAthleteProfile } from './routine/athlete-profile';
import { SupabaseService } from './supabase.service';
import { WorkoutService } from './workout.service';

const WEEK = 7 * 86_400_000;
const WORKOUT_COLUMNS =
  'id,started_at,finished_at,session_rpe,paused_s,ended_early,exercises_planned,exercises_done,readiness,fatigue,discomfort_areas,discomfort_note,discomfort_score';

export interface StoredReport {
  week_start: string;
  generated_at: string;
  report: WeeklyReport;
}

/** Lo que usan las listas y la comparación de semanas: sin el detalle por ejercicio (≈26 KB por informe completo). */
export type ReportSummary = Pick<
  WeeklyReport,
  'weekStart' | 'weekEnd' | 'hasData' | 'sessions' | 'muscles' | 'improved'
>;

export interface StoredReportSummary {
  week_start: string;
  generated_at: string;
  report: ReportSummary;
}

/** Columnas de weekly_reports para las listas: rutas JSON de PostgREST, el informe completo no viaja. */
const SUMMARY_COLUMNS =
  'week_start,generated_at,weekStart:report->weekStart,weekEnd:report->weekEnd,hasData:report->hasData,sessions:report->sessions,muscles:report->muscles,improved:report->improved';

/** Datos de entrada compartidos por todas las semanas que se calculan juntas (se piden una sola vez). */
interface ReportContext {
  workouts: ReportWorkout[];
  sets: ReportSet[];
  routine: Awaited<ReturnType<RoutineService['loadActive']>>['routine'];
  settings: Awaited<ReturnType<ProgressionService['loadSettings']>>;
  athlete: ReturnType<typeof buildAthleteProfile> | null;
  defaultRir: [number, number];
  plan: Map<string, PlannedExercise>;
}

/** Ventana de datos de un informe: 6 semanas anteriores y la semana misma (7 días). */
function windowOf(weekStart: Date): { from: Date; to: Date } {
  const from = new Date(weekStart);
  const to = new Date(weekStart);
  from.setDate(from.getDate() - 42);
  to.setDate(to.getDate() + 7);
  return { from, to };
}

/**
 * Informes semanales de la persona con sesión. Se calculan con sus registros (RLS impide leer los
 * de otra persona) y se guardan una vez por semana terminada. No hay tarea programada en el
 * servidor: al abrir la app se generan los informes de las semanas ya cerradas que falten.
 */
@Injectable({ providedIn: 'root' })
export class ReportService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly catalog = inject(ExerciseService);
  private readonly profiles = inject(ProfileService);
  private readonly routines = inject(RoutineService);
  private readonly progression = inject(ProgressionService);
  private readonly workouts = inject(WorkoutService);
  private readonly oneRms = inject(OneRmService);

  private running: { owner: string; task: Promise<number> } | null = null;

  /** Genera y guarda los informes de las semanas terminadas que aún no lo tienen. Devuelve cuántos. */
  ensureReports(): Promise<number> {
    const owner = this.auth.user()?.id;
    if (!owner) return Promise.resolve(0);
    if (this.running?.owner !== owner) {
      const task = this.generateMissing(owner).finally(() => {
        if (this.running?.task === task) this.running = null;
      });
      this.running = { owner, task };
    }
    return this.running.task;
  }

  private async generateMissing(owner: string): Promise<number> {
    const sync = await this.workouts.flushPending();
    if (this.auth.user()?.id !== owner || sync.pending > 0) return 0;
    const now = new Date();
    const current = mondayOfWeek(now);
    const since = new Date(now.getTime() - 9 * WEEK).toISOString();
    const [dates, existing] = await Promise.all([
      this.sb
        .from('workout_logs')
        .select('started_at')
        .eq('user_id', owner)
        .not('finished_at', 'is', null)
        .gte('started_at', since)
        .limit(500),
      this.sb.from('weekly_reports').select('week_start').eq('user_id', owner).gte('week_start', since.slice(0, 10)),
    ]);
    if (this.auth.user()?.id !== owner) return 0;
    if (dates.error) throw dates.error;
    if (existing.error) throw existing.error;
    const workoutDates = (dates.data ?? []).map((r) => r.started_at as string);
    const hasPriorActivity = workoutDates.some((date) => new Date(date) < current);
    // Auxiliar: sin la rutina solo se decide si se incluye la última semana vacía.
    const active = hasPriorActivity ? null : await this.routines.loadActive().catch(() => null);
    if (this.auth.user()?.id !== owner) return 0;
    const createdAt = active?.routine?.created_at;
    const includeLastEmpty = hasPriorActivity || (createdAt !== undefined && new Date(createdAt) < current);
    const weeks = pendingWeeks(
      workoutDates,
      new Set((existing.data ?? []).map((r) => r.week_start as string)),
      now,
      8,
      includeLastEmpty,
    );
    if (weeks.length === 0) return 0;
    // Una sola lectura de entrenamientos y series para todas las semanas pendientes (antes, 2 consultas por
    // semana), y un solo guardado en lote de recomendaciones e informes (antes, 2 peticiones por ejercicio).
    const ctx = await this.context(weeks, owner);
    if (this.auth.user()?.id !== owner) return 0;
    const reports = weeks.map((week) => this.buildFrom(week, ctx));
    const recommendations: RecommendationInput[] = reports.flatMap((report) =>
      report.exercises
        .filter((e) => e.advice.action === 'subir' || e.advice.action === 'bajar')
        .map((e) => ({ exerciseId: e.exercise_id, weekStart: report.weekStart, advice: e.advice })),
    );
    // El informe marca el cierre de la semana: solo se guarda después de guardar todos los cambios de carga.
    await this.progression.storeRecommendations(recommendations, owner);
    if (this.auth.user()?.id !== owner) return 0;
    const { error } = await this.sb.from('weekly_reports').upsert(
      reports.map((report) => ({ user_id: owner, week_start: report.weekStart, report })),
      { onConflict: 'user_id,week_start' },
    );
    if (error) throw error;
    return reports.length;
  }

  /** Informe de la semana en curso (no se guarda: la semana aún no termina). */
  current(): Promise<WeeklyReport> {
    const owner = this.auth.user()?.id;
    if (!owner) return Promise.reject(new Error('Vuelve a iniciar sesión para ver el informe.'));
    return this.build(mondayOfWeek(new Date()), owner);
  }

  /** Informes guardados, sin el detalle por ejercicio. El informe completo de una semana: `get`. */
  async list(limit = 12): Promise<StoredReportSummary[]> {
    const { data, error } = await this.sb
      .from('weekly_reports')
      .select(SUMMARY_COLUMNS)
      .order('week_start', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return ((data ?? []) as unknown as (ReportSummary & { week_start: string; generated_at: string })[]).map(
      ({ week_start, generated_at, ...report }) => ({ week_start, generated_at, report }),
    );
  }

  /** Informe completo guardado de una semana (lunes, YYYY-MM-DD), o null si no existe. */
  async get(weekStart: string): Promise<WeeklyReport | null> {
    const { data, error } = await this.sb
      .from('weekly_reports')
      .select('report')
      .eq('week_start', weekStart)
      .maybeSingle();
    if (error) throw error;
    return (data?.report as WeeklyReport | undefined) ?? null;
  }

  /** Vuelve a calcular el informe de una semana (por ejemplo, tras importar entrenamientos). */
  async regenerate(weekStart: string): Promise<WeeklyReport> {
    const owner = this.auth.user()?.id;
    if (!owner) throw new Error('Vuelve a iniciar sesión para recalcular el informe.');
    const report = await this.build(new Date(weekStart + 'T00:00:00'), owner);
    if (this.auth.user()?.id !== owner) throw new Error('La sesión cambió al recalcular el informe.');
    const { error } = await this.sb
      .from('weekly_reports')
      .upsert(
        { user_id: owner, week_start: report.weekStart, report, generated_at: new Date().toISOString() },
        { onConflict: 'user_id,week_start' },
      );
    if (error) throw error;
    return report;
  }

  private async build(weekStart: Date, owner: string): Promise<WeeklyReport> {
    return this.buildFrom(weekStart, await this.context([weekStart], owner));
  }

  /**
   * Lee lo necesario para calcular uno o varios informes: entrenamientos y series de toda la ventana que
   * cubren las semanas pedidas (con paginación y orden estable), rutina activa, ajustes de carga y perfil.
   */
  private async context(weekStarts: Date[], owner: string): Promise<ReportContext> {
    await Promise.all([this.catalog.ensureLoaded(), this.profiles.load()]);
    const windows = weekStarts.map(windowOf);
    const from = new Date(Math.min(...windows.map((w) => w.from.getTime())));
    const to = new Date(Math.max(...windows.map((w) => w.to.getTime())));
    const workouts = await fetchAllRows<ReportWorkout>((a, b) =>
      this.sb
        .from('workout_logs')
        .select(WORKOUT_COLUMNS)
        .eq('user_id', owner)
        .gte('started_at', from.toISOString())
        .lt('started_at', to.toISOString())
        .order('started_at', { ascending: true })
        .order('id')
        .range(a, b),
    );
    let sets: ReportSet[] = [];
    if (workouts.length > 0) {
      type Row = Omit<ReportSet, 'load_unit'> & { load_unit: LoadUnit | null };
      // Las series se filtran por la fecha del entrenamiento (unión en el servidor): sin lista de ids en la URL.
      const rows = await fetchAllRows<Row & { workout_logs?: unknown }>((a, b) =>
        this.sb
          .from('set_logs')
          .select(
            'workout_id,exercise_id,set_number,reps,load_value,load_unit,rir,set_kind,shortfall_reason,workout_logs!inner(started_at)',
          )
          .eq('workout_logs.user_id', owner)
          .gte('workout_logs.started_at', from.toISOString())
          .lt('workout_logs.started_at', to.toISOString())
          .order('id')
          .range(a, b),
      );
      sets = rows.map(({ workout_logs: _join, ...r }) => ({
        ...r,
        load_value: r.load_value === null ? null : Number(r.load_value),
        load_unit: r.load_unit ?? 'kg',
      }));
    }

    const [{ routine }, settings] = await Promise.all([
      this.routines.loadActive().catch(() => ({ routine: null })),
      this.progression.loadSettings(),
    ]);
    const health = this.profiles.health();
    const profile = this.profiles.profile();
    const athlete = health
      ? buildAthleteProfile(
          health,
          this.profiles.injuries(),
          ageFrom(profile?.birth_date ?? null),
          profile?.gender ?? null,
        )
      : null;
    const defaultRir: [number, number] = athlete?.programme.rir ?? [2, 3];

    const plan = new Map<string, PlannedExercise>();
    for (const d of routine?.routine_days ?? []) {
      for (const e of d.routine_exercises) {
        if (e.reps_min === 1 && e.reps_max === 1) continue;
        plan.set(e.exercise_id, {
          exercise_id: e.exercise_id,
          sets: e.sets,
          repsMin: e.reps_min,
          repsMax: e.reps_max,
          rirMin: e.rir_min ?? defaultRir[0],
          rirMax: e.rir_max ?? defaultRir[1],
        });
      }
    }
    return { workouts, sets, routine, settings, athlete, defaultRir, plan };
  }

  /** Calcula el informe de una semana con los datos ya leídos (solo los de su ventana). */
  private buildFrom(weekStart: Date, ctx: ReportContext): WeeklyReport {
    return buildWeeklyReport(this.inputFor(weekStart, ctx));
  }

  private inputFor(weekStart: Date, ctx: ReportContext): WeeklyReportInput {
    const { from, to } = windowOf(weekStart);
    const workouts = ctx.workouts.filter((w) => {
      const t = new Date(w.started_at).getTime();
      return t >= from.getTime() && t < to.getTime();
    });
    const ids = new Set(workouts.map((w) => w.id));
    const { routine, athlete } = ctx;
    return {
      weekStart,
      workouts,
      sets: ctx.sets.filter((s) => ids.has(s.workout_id)),
      exercises: this.catalog.byId(),
      plannedSessions: routine ? (routine.days_per_week ?? routine.routine_days.length) : null,
      plan: ctx.plan,
      settings: ctx.settings,
      weeklyRange: (key) => (athlete ? weeklyRange(key, athlete.programme) : null),
      defaultRir: ctx.defaultRir,
      engine: {
        level: engineLevel(athlete?.rank ?? 0),
        cautious: athlete?.cautious ?? false,
        areasOf: (id) => areasOfExercise(this.catalog.byId().get(id), this.catalog.areaMuscles()),
      },
    };
  }

  /**
   * Decisión semanal («Esta semana») de una semana: qué subir, mantener o bajar, con la rutina activa y el
   * contexto para aplicar los cambios elegidos. No guarda nada.
   */
  async weeklyPlan(weekStart: Date): Promise<WeeklyPlan> {
    const owner = this.auth.user()?.id;
    if (!owner) throw new Error('Vuelve a iniciar sesión para ver tu semana.');
    const ctx = await this.context([weekStart], owner);
    const input = this.inputFor(weekStart, ctx);
    const report = buildWeeklyReport(input);
    const oneRm = await this.oneRms.latestMap().catch(() => new Map());
    const placement = new Map<string, { dayIndex: number; restSeconds?: number }>();
    const dayMinutes: Record<number, number> = {};
    for (const d of ctx.routine?.routine_days ?? []) {
      if (d.estimated_minutes) dayMinutes[d.day_index] = d.estimated_minutes;
      for (const e of d.routine_exercises) {
        if (!placement.has(e.exercise_id)) {
          placement.set(e.exercise_id, {
            dayIndex: d.day_index,
            ...(e.rest_seconds ? { restSeconds: e.rest_seconds } : {}),
          });
        }
      }
    }
    const sessionMinutes = this.profiles.health()?.session_minutes ?? null;
    const recs = weeklyRecommendation(
      buildWeeklyPlanInput(input, {
        report,
        today: new Date(),
        oneRm,
        placement,
        dayMinutes,
        sessionMinutes,
      }),
    );
    const safety = this.routines.safetyContext();
    const routine = ctx.routine;
    const apply =
      routine && safety
        ? (selected: ReadonlySet<string>): ApplyResult => {
            const catalog = this.catalog.byId();
            return applyWeeklyPlan(this.routines.toEditable(routine), recs, selected, {
              safety: { ...safety, session_minutes: sessionMinutes },
              catalog,
              weeklyRange: input.weeklyRange,
            } satisfies ApplyContext);
          }
        : null;
    return { recs, routineId: routine?.id ?? null, apply, hasData: report.hasData };
  }
}

/** Decisión semanal lista para mostrar y, si hay rutina activa, para aplicar. */
export interface WeeklyPlan {
  recs: WeeklyRecommendations;
  routineId: string | null;
  /** Prueba los cambios elegidos sobre la rutina activa (no guarda). Null si no hay rutina o perfil de salud. */
  apply: ((selected: ReadonlySet<string>) => ApplyResult) | null;
  hasData: boolean;
}

export { isoDate };
