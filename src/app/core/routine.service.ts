import { Injectable, inject, signal } from '@angular/core';

import { AuthService } from './auth.service';
import { PLACE_PRESETS } from './equipment';
import { ExerciseService } from './exercise.service';
import { ExerciseClearanceService } from './exercise-clearance.service';
import { localStore } from './local-store';
import type { Exercise } from './models';
import { fetchAllRows } from './paginate';
import { ProfileService } from './profile.service';
import { adviceFromEngine, engineLevel } from './engine/advice';
import { parseStoredPrescription, withPrescription } from './engine/prescription-io';
import type { StoredPrescription } from './engine/session-plan';
import { ProgressionService } from './progression.service';
import { DEFAULT_LOAD_SETTINGS } from './progression/load-units';
import {
  allowedExerciseIds,
  findAlternatives,
  generateRoutine,
  missingGeneratorData,
  prescriptionFor,
  type Alternative,
  type GeneratedExercise,
  type GeneratedRoutine,
  type GeneratorInput,
  type TrainingHistory,
} from './routine/generator';
import { LEVEL_RANK } from './routine/rules';
import { storedToEditable } from './manual/stored-routine';
import { validatePlan, type SafetyContext, type SafetyFinding } from './safety/validate';
import { isAccessDenied, postgrestFailure, requestStatus } from './postgrest-failure';
import { SupabaseService } from './supabase.service';

export interface StoredExercise {
  id: string;
  exercise_id: string;
  position: number;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  notes: string | null;
  rir_min?: number | null;
  rir_max?: number | null;
  tempo?: string | null;
  /** Por qué se eligió este ejercicio. */
  rationale?: string | null;
  /** Prescripción estructurada del motor (rol, plan de series, RIR objetivo, reglas). Null en rutinas antiguas o manuales. */
  prescription?: StoredPrescription | null;
}

export interface StoredDay {
  id: string;
  day_index: number;
  name: string;
  estimated_minutes: number | null;
  /** Objetivo de la sesión. */
  objective?: string | null;
  routine_exercises: StoredExercise[];
}

export interface StoredRoutine {
  id: string;
  name: string;
  goal: string | null;
  place: string | null;
  notes: string | null;
  is_active: boolean;
  days_per_week: number | null;
  created_at: string;
  /** Nombre de quien compartió esta rutina (si llegó desde la pareja). */
  shared_by_name?: string | null;
  /** Exige registrar el esfuerzo en cada serie. Ausente en copias locales anteriores a la migración 031 (= no). */
  require_effort?: boolean;
  routine_days: StoredDay[];
}

/** Por qué se cambia un ejercicio (se guarda para no volver a proponerlo). */
export type SwapReason = 'no_me_gusta' | 'molestia' | 'no_hay_maquina' | 'muy_dificil';

export type RoutineSummary = Omit<StoredRoutine, 'routine_days' | 'notes'>;

export class EmptyExerciseCatalogError extends Error {
  constructor() {
    super('La base de ejercicios está vacía');
  }
}

/** El plan contiene ejercicios que el núcleo de seguridad bloquea: no se guarda. */
export class SafetyBlockError extends Error {
  constructor(readonly findings: SafetyFinding[]) {
    super(findings.map((f) => `${f.code}: ${f.message}`).join(' | '));
  }
}

/** Faltan datos para generar una rutina segura: se piden, no se suponen. */
export class MissingRoutineDataError extends Error {
  constructor(readonly missing: string[]) {
    super(`Faltan datos para generar una rutina segura: ${missing.join('; ')}.`);
  }
}

/** Copia local de la rutina activa para poder verla sin internet (PWA). */
interface RoutineSnapshot {
  routine: StoredRoutine;
  exercises: Exercise[];
}

const SELECT_FULL =
  'id,name,goal,place,notes,is_active,days_per_week,created_at,shared_by_name,require_effort,' +
  'routine_days(id,day_index,name,estimated_minutes,objective,' +
  'routine_exercises(id,exercise_id,position,sets,reps_min,reps_max,rest_seconds,notes,rir_min,rir_max,tempo,rationale,prescription))';

/**
 * Rutinas del usuario. Todas las consultas pasan por RLS: cada persona solo ve, activa o
 * borra sus propias rutinas. El guardado es atómico mediante la función save_routine.
 */
@Injectable({ providedIn: 'root' })
export class RoutineService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly profiles = inject(ProfileService);
  private readonly catalog = inject(ExerciseService);
  private readonly clearanceService = inject(ExerciseClearanceService);
  private readonly progression = inject(ProgressionService);

  /** Verdadero si un guardado salió bien pero no se pudo refrescar la copia local: se reintenta al volver. */
  readonly snapshotStale = signal(false);

  /**
   * Rutina activa. Ante una falla transitoria usa la copia guardada, si está disponible.
   * Un rechazo de acceso invalida la copia de esa cuenta.
   */
  async loadActive(): Promise<{ routine: StoredRoutine | null; offline: boolean }> {
    const snapshotKey = this.snapshotKey();
    try {
      // Sin red, Supabase puede quedar esperando (por ejemplo, renovando la sesión):
      // se usa la copia local de inmediato o tras unos segundos.
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new RoutineReadConnectionError();
      const { data, error, status } = await withTimeout(
        this.sb.from('routines').select(SELECT_FULL).eq('is_active', true).maybeSingle(),
        8000,
      );
      if (snapshotKey !== this.snapshotKey()) throw new RoutineReadAccountChangedError();
      if (error) throw postgrestFailure(error, status);
      const routine = data ? normalize(data as unknown as StoredRoutine) : null;
      this.saveSnapshot(routine);
      this.snapshotStale.set(false);
      return { routine, offline: false };
    } catch (error) {
      if (snapshotKey !== this.snapshotKey()) throw new RoutineReadAccountChangedError();
      if (isAccessDenied(error) && snapshotKey) localStore.remove(snapshotKey);
      const status = requestStatus(error);
      if (status === undefined || !TRANSIENT_ROUTINE_STATUSES.has(status)) throw error;

      const snap = snapshotKey ? localStore.get<RoutineSnapshot>(snapshotKey) : null;
      if (!snap) throw error;
      this.catalog.seed(snap.exercises);
      return { routine: snap.routine, offline: true };
    }
  }

  async loadById(id: string): Promise<StoredRoutine | null> {
    const { data, error, status } = await this.sb.from('routines').select(SELECT_FULL).eq('id', id).maybeSingle();
    if (error) throw postgrestFailure(error, status);
    return data ? normalize(data as unknown as StoredRoutine) : null;
  }

  /** Todas las rutinas guardadas del usuario, la más reciente primero. */
  async list(): Promise<RoutineSummary[]> {
    const { data, error, status } = await this.sb
      .from('routines')
      .select('id,name,goal,place,is_active,days_per_week,created_at,require_effort')
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw postgrestFailure(error, status);
    return (data ?? []) as RoutineSummary[];
  }

  async activate(id: string): Promise<void> {
    const { error, status } = await this.sb.rpc('activate_routine', { p_routine_id: id });
    if (error) throw postgrestFailure(error, status);
  }

  async remove(id: string): Promise<void> {
    const { error, status } = await this.sb.from('routines').delete().eq('id', id);
    if (error) throw postgrestFailure(error, status);
    if (this.readSnapshot()?.routine.id === id) this.saveSnapshot(null);
  }

  /** Genera una rutina nueva para el lugar indicado y la deja como rutina activa. */
  async generateAndSave(place: string): Promise<void> {
    const input = await this.generatorInput(place);
    const missing = missingGeneratorData({
      ...input,
      gearConfirmed:
        this.profiles.health()?.place_equipment?.[place] !== undefined || (PLACE_PRESETS[place]?.length ?? 0) > 0,
    });
    if (missing.length > 0) throw new MissingRoutineDataError(missing);

    // La rutina tiene en cuenta el historial real de ESTA persona y lo que ya trae su rutina actual.
    // Auxiliar: sin historial la rutina se arma igual con el perfil.
    input.history = await this.trainingHistory().catch(() => undefined);
    // Auxiliar: sin la rutina actual solo se pierde evitar repetir sus ejercicios.
    const active = await this.loadActive().catch(() => null);
    input.previous = active?.routine?.routine_days.flatMap((d) => d.routine_exercises.map((e) => e.exercise_id)) ?? [];
    const generated = generateRoutine(input);

    if (generated.days.every((d) => d.exercises.length === 0)) {
      throw new Error('No se pudo armar la rutina con los datos actuales');
    }

    const { error } = await this.sb.rpc('save_routine', { p_routine: persistable(generated) });
    if (error) throw error;
  }

  /** Guarda una rutina armada a mano y la deja como rutina actual. */
  async saveManual(routine: GeneratedRoutine): Promise<void> {
    await this.assertSafe(routine);
    const { error } = await this.sb.rpc('save_routine', { p_routine: persistable(routine) });
    if (error) throw error;
  }

  /**
   * Reemplaza el contenido de una rutina guardada (activa o no; no cambia cuál está activa) en UNA transacción
   * (RPC update_routine). Valida con la misma seguridad compartida que `saveManual`. Los días con `dayId` se
   * actualizan en su sitio (el historial de entrenamientos se conserva); los sin `dayId` se crean; solo se borran
   * los días que ya no vienen. Precárgala con `toEditable`.
   */
  async updateRoutine(id: string, routine: GeneratedRoutine): Promise<void> {
    await this.assertSafe(routine);
    const { error } = await this.sb.rpc('update_routine', {
      p_routine_id: id,
      p_routine: persistableForUpdate(routine),
    });
    if (error) throw error;
    if (this.readSnapshot()?.routine.id === id) await this.refreshSnapshot();
  }

  /**
   * Tras guardar en el servidor, trae la rutina de nuevo. Si falla, la copia local ya es vieja: se descarta (no se
   * ofrece sin conexión como si estuviera al día) y se marca para que la próxima carga la reintente.
   */
  private async refreshSnapshot(): Promise<void> {
    try {
      await this.loadActive();
    } catch {
      const key = this.snapshotKey();
      if (key) localStore.remove(key);
      this.snapshotStale.set(true);
    }
  }

  /** La rutina guardada como `GeneratedRoutine` editable (con el id de cada día). Ver `storedToEditable`. */
  toEditable(stored: StoredRoutine): GeneratedRoutine {
    return storedToEditable(stored);
  }

  /** Contexto de seguridad de esta persona (el mismo de `assertSafe`). Null si aún no hay perfil de salud. */
  safetyContext(): SafetyContext | null {
    const health = this.profiles.health();
    if (!health) return null;
    const rank = LEVEL_RANK[health.experience ?? ''] ?? 0;
    return {
      injuries: this.profiles.injuries(),
      pregnancy_status: health.pregnancy_status,
      has_medical_condition: health.has_medical_condition,
      age: ageFrom(this.profiles.profile()?.birth_date ?? null),
      equipment: [],
      level: (rank >= 2 ? 2 : rank === 1 ? 1 : 0) as 0 | 1 | 2,
      exercise_contraindications: this.catalog.contraindications(),
    };
  }

  /** Rechaza el plan si algún ejercicio está bloqueado para esta persona (la base lo vuelve a comprobar). */
  private async assertSafe(routine: GeneratedRoutine): Promise<void> {
    const ctx = this.safetyContext();
    if (!ctx) return;
    await this.catalog.ensureLoaded();
    const catalog = new Map(this.catalog.exercises().map((e) => [e.id, e]));
    const days = routine.days.map((d) => ({ day: d.day_index, items: d.exercises }));
    let blocks = validatePlan(days, ctx, catalog).filter((f) => f.level === 'bloqueo');
    if (blocks.length === 0) return;
    // Solo si algo se bloquea se consultan las autorizaciones de un profesional (la base aplica las mismas). Sin
    // conexión o con error se queda con el bloqueo: es lo más seguro y la base decide al guardar.
    const clearances = await this.clearanceService.list().catch(() => new Set<string>());
    if (clearances.size > 0)
      blocks = validatePlan(days, { ...ctx, clearances }, catalog).filter((f) => f.level === 'bloqueo');
    if (blocks.length > 0) throw new SafetyBlockError(blocks);
  }

  /**
   * Ejercicios que pueden reemplazar a otro en esta rutina: mismo músculo, seguros para la
   * persona, sin repetir los que ya tiene la rutina ni los que marcó como "no me gusta".
   */
  async alternatives(routine: StoredRoutine, exerciseId: string): Promise<Alternative[]> {
    const input = await this.generatorInput(routine.place ?? this.profiles.health()?.places?.[0] ?? 'smartfit', true);
    const inRoutine = routine.routine_days.flatMap((d) => d.routine_exercises.map((e) => e.exercise_id));
    return findAlternatives(input, exerciseId, inRoutine);
  }

  /** Cambia un ejercicio por otro en la misma posición de todos los días de la rutina. */
  async swapExercise(routineId: string, oldExerciseId: string, next: GeneratedExercise, reason: SwapReason) {
    const { error } = await this.sb.rpc('swap_exercise', {
      p_routine_id: routineId,
      p_old_exercise: oldExerciseId,
      p_new: withPrescription(next),
      p_reason: reason,
    });
    if (error) throw error;
    this.avoidCache = null;
    // Refresca la copia local para que el cambio se vea también sin conexión.
    await this.refreshSnapshot();
  }

  /** Reemplaza todos los ejercicios de un día (agregar, quitar, reordenar o cambiar series). */
  async saveDay(dayId: string, items: GeneratedExercise[], minutes: number | null): Promise<void> {
    const { error } = await this.sb.rpc('replace_day_exercises', {
      p_day_id: dayId,
      p_exercises: items.map(withPrescription),
      p_minutes: minutes,
    });
    if (error) throw error;
    await this.refreshSnapshot();
  }

  /** Ejercicios que sirven a la persona en este lugar y prescripción recomendada para uno nuevo. */
  async pickerContext(routine: StoredRoutine) {
    const input = await this.generatorInput(routine.place ?? this.profiles.health()?.places?.[0] ?? 'smartfit', true);
    return {
      allowed: allowedExerciseIds(input),
      prescribe: (ex: Exercise) => prescriptionFor(input, ex),
    };
  }

  /**
   * Resumen del historial de la persona con sesión (últimos 60 días): qué ejercicios registró,
   * cuáles están estancados, hace cuántas horas trabajó cada grupo y cuántas series lleva esta
   * semana. Devuelve undefined si aún no hay registros: el generador no supone ninguno.
   */
  async trainingHistory(): Promise<TrainingHistory | undefined> {
    await this.catalog.ensureLoaded();
    const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
    // Por páginas: la API corta en 1000 filas y, en orden descendente, se perdían las series más antiguas de
    // los 60 días (semanas con más de 1000 series daban un historial incompleto).
    const rows = await fetchAllRows<{ exercise_id: string; reps: number; started_at: string }>((from, to) =>
      this.sb
        .from('set_history')
        .select('exercise_id,reps,started_at')
        .gte('started_at', since)
        .not('reps', 'is', null)
        .order('started_at', { ascending: false })
        .order('id')
        .range(from, to),
    );
    if (rows.length === 0) return undefined;

    const byId = this.catalog.byId();
    const now = Date.now();
    const hoursSince: Record<string, number> = {};
    const weeklySets: Record<string, number> = {};
    const performed = new Set<string>();
    for (const r of rows) {
      const ex = byId.get(r.exercise_id);
      if (!ex || ex.category === 'stretching' || ex.category === 'cardio') continue;
      performed.add(r.exercise_id);
      const hours = (now - new Date(r.started_at).getTime()) / 3_600_000;
      for (const key of new Set(ex.primary_muscles)) {
        hoursSince[key] = Math.min(hoursSince[key] ?? Infinity, Math.round(hours));
        if (hours <= 168) weeklySets[key] = (weeklySets[key] ?? 0) + 1;
      }
    }

    const ids = [...performed];
    const [sessions, settings] = await Promise.all([this.progression.sessions(ids), this.progression.loadSettings()]);
    const rir = [2, 3];
    const level = engineLevel(LEVEL_RANK[this.profiles.health()?.experience ?? ''] ?? 0);
    const stalled = ids.filter((id) => {
      const ex = byId.get(id)!;
      const list = sessions.get(id) ?? [];
      if (list.length < 3) return false;
      const lastSets = list[list.length - 1].sets.length;
      const advice = adviceFromEngine({
        exerciseId: id,
        sessions: list,
        target: {
          sets: Math.max(1, lastSets),
          repsMin: ex.rep_range_min ?? 8,
          repsMax: ex.rep_range_max ?? 12,
          rirMin: rir[0],
          rirMax: rir[1],
        },
        settings: settings.get(id) ?? DEFAULT_LOAD_SETTINGS,
        isolation: ex.mechanic === 'isolation',
        level,
        cautious: false,
      });
      return advice.flags.includes('estancamiento');
    });
    return { performed: ids, stalled, hoursSince, weeklySets };
  }

  private avoidCache: string[] | null = null;

  /** Ejercicios que la persona marcó como "no me gusta". */
  private async avoidList(): Promise<string[]> {
    if (this.avoidCache) return this.avoidCache;
    const { data, error } = await this.sb.from('exercise_preferences').select('exercise_id');
    if (error) return [];
    this.avoidCache = (data ?? []).map((r) => r.exercise_id as string);
    return this.avoidCache;
  }

  /**
   * Datos para el generador (perfil, equipo del lugar, lesiones, preferencias y catálogo). Los
   * ejercicios propios solo se incluyen con `includeOwn` (creador manual y editor); el generador
   * automático nunca los usa.
   */
  async generatorInput(place: string, includeOwn = false): Promise<GeneratorInput> {
    const uid = this.auth.user()?.id;
    const health = this.profiles.health();
    if (!uid || !health) throw new Error('Faltan datos del perfil');

    await this.catalog.ensureLoaded();
    if (this.catalog.exercises().length === 0) throw new EmptyExerciseCatalogError();

    const profile = this.profiles.profile();
    return {
      exercises: includeOwn ? this.catalog.exercises() : this.catalog.exercises().filter((e) => !e.owner_id),
      includeOwnExercises: includeOwn,
      areaMuscles: this.catalog.areaMuscles(),
      manualContra: this.catalog.contraindications(),
      health,
      injuries: this.profiles.injuries(),
      place,
      gear: health.place_equipment?.[place] ?? PLACE_PRESETS[place] ?? [],
      age: ageFrom(profile?.birth_date ?? null),
      gender: profile?.gender ?? null,
      avoid: await this.avoidList(),
      weightKg: profile?.weight_kg ?? null,
      seed: `${uid}:${Date.now()}`,
    };
  }

  private snapshotKey(): string | null {
    const uid = this.auth.user()?.id;
    return uid ? `routine.${uid}` : null;
  }

  private saveSnapshot(routine: StoredRoutine | null) {
    const key = this.snapshotKey();
    if (!key) return;
    if (!routine) {
      localStore.remove(key);
      return;
    }
    // Sin catálogo cargado (por ejemplo desde Inicio) no se pisa la copia anterior.
    if (this.catalog.exercises().length === 0) return;
    const ids = new Set(routine.routine_days.flatMap((d) => d.routine_exercises.map((e) => e.exercise_id)));
    const exercises = this.catalog.exercises().filter((e) => ids.has(e.id));
    localStore.set(key, { routine, exercises } satisfies RoutineSnapshot);
  }

  private readSnapshot(): RoutineSnapshot | null {
    const key = this.snapshotKey();
    return key ? localStore.get<RoutineSnapshot>(key) : null;
  }
}

const TRANSIENT_ROUTINE_STATUSES = new Set([0, 408, 429, 500, 502, 503, 504]);

class RoutineReadAccountChangedError extends Error {
  readonly status = 401;
}

class RoutineReadConnectionError extends Error {
  readonly status = 0;
}

/** Rechaza la promesa si no responde a tiempo (red lenta o sin conexión). */
function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new RoutineReadConnectionError()), ms);
    Promise.resolve(promise).then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** Rutina lista para save_routine: notas en texto y la prescripción del motor en cada ejercicio. */
function persistable(routine: GeneratedRoutine) {
  return {
    ...routine,
    notes: routine.notes.join('\n'),
    days: routine.days.map((d) => ({ ...d, exercises: d.exercises.map(withPrescription) })),
  };
}

/** Rutina lista para update_routine: igual que `persistable`, con el id de cada día ya guardado (`dayId` -> `id`). */
function persistableForUpdate(routine: GeneratedRoutine) {
  const { days, ...rest } = persistable(routine);
  return { ...rest, days: days.map(({ dayId, ...d }) => (dayId ? { ...d, id: dayId } : d)) };
}

function normalize(routine: StoredRoutine): StoredRoutine {
  routine.routine_days.sort((a, b) => a.day_index - b.day_index);
  for (const day of routine.routine_days) {
    day.routine_exercises.sort((a, b) => a.position - b.position);
    // La columna admite cualquier objeto: el motor solo recibe una prescripción con la forma esperada.
    for (const e of day.routine_exercises) e.prescription = parseStoredPrescription(e.prescription);
  }
  return routine;
}

export function ageFrom(birthDate: string | null): number | null {
  if (!birthDate) return null;
  const born = new Date(birthDate + 'T00:00:00');
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const had =
    now.getMonth() > born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() >= born.getDate());
  if (!had) age--;
  return age;
}
