import { Injectable, computed, inject, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

import { AuthService } from './auth.service';
import { localStore, toRejectedHeader, type RejectedHeader } from './local-store';
import type { StoredRoutine } from './routine.service';
import { postgrestFailure } from './postgrest-failure';
import { SupabaseService } from './supabase.service';
import { quotaMessage } from './quota-error';
import type { IncompleteReason } from './adaptation/analyze';
import type { SetKind } from './prescription/set-plan';
import type { LoadKind, LoadUnit } from './progression/load-units';

export interface WorkoutProgress {
  /** Posición (0..n-1) del día que toca entrenar ahora. */
  nextDay: number;
  /** Entrenamientos registrados desde el lunes de esta semana. */
  doneThisWeek: number;
  /** Fecha del último entrenamiento registrado. */
  lastDoneAt: string | null;
}

export type EndReason =
  'cansancio' | 'sin_tiempo' | 'dolor' | 'sin_equipo' | 'muy_dificil' | 'muy_facil' | 'no_entendi' | 'otro';

export interface SessionSetPayload {
  exercise_id: string;
  set_number: number;
  reps: number | null;
  weight_kg: number | null;
  rir: number | null;
  /** Segundos de trabajo de la serie. */
  duration_s?: number | null;
  /** Segundos de descanso real antes de esta serie. */
  rest_s?: number | null;
  /** Carga tal como la registró la persona, en su unidad (kg, lb, nivel, placas u otra). */
  load_value?: number | null;
  load_unit?: LoadUnit;
  unit_label?: string | null;
  load_kind?: LoadKind;
  /** Peso corporal del día, solo en ejercicios con peso corporal o lastre. */
  bodyweight_kg?: number | null;
  note?: string | null;
  /** Tipo de serie (por defecto, efectiva). Solo efectiva/top/backoff con RIR <= 3 cuentan como series efectivas. */
  set_kind?: SetKind;
  /** Por qué la serie quedó corta (si quedó). */
  shortfall_reason?: IncompleteReason;
}

export type MobilityStatus = 'hecha' | 'omitida';

/** Entrenamiento completo que se guarda de una vez al terminar (función log_workout). */
export interface SessionPayload {
  routine_day_id: string;
  started_at: string;
  finished_at: string;
  /** Esfuerzo percibido de la sesión (sRPE de Foster, 1-10). */
  session_rpe: number | null;
  /** Qué le pareció la guía (1-5). */
  guide_rating: number | null;
  notes: string | null;
  inol: number | null;
  /** Segundos que el entrenamiento estuvo en pausa. */
  paused_s?: number;
  /** Calificación 1-10 de cada ejercicio. */
  ratings?: { exercise_id: string; rating: number }[];
  /** Terminó el día antes de completar todos los ejercicios. */
  ended_early?: boolean;
  /** Motivos de terminar antes (para saber qué mejorar). */
  end_reasons?: EndReason[];
  end_note?: string | null;
  exercises_planned?: number;
  exercises_done?: number;
  /** Ejercicios que pasó sin hacer ninguna serie. */
  skipped_exercises?: string[];
  /** Identificador generado en el teléfono: reenviar el mismo entrenamiento no lo duplica. */
  client_id?: string;
  /** Recuperación declarada antes de entrenar (1 = muy mal, 5 = muy bien). */
  readiness?: number | null;
  /** Fatiga percibida al terminar (1 = nada, 5 = agotamiento). */
  fatigue?: number | null;
  /** Zonas con molestia o dolor durante la sesión (códigos de body_areas). */
  discomfort_areas?: string[];
  discomfort_note?: string | null;
  /** Molestia o dolor general de la sesión (0 = ninguna, 10 = máxima). */
  discomfort_score?: number | null;
  /** Movilidad previa al entrenamiento: hecha u omitida bajo su responsabilidad (migración 031). */
  mobility_status?: MobilityStatus | null;
  /** Minutos que la persona tenía para esta sesión (10-240; migración 031). */
  available_minutes?: number | null;
  sets: SessionSetPayload[];
  /**
   * Solo local: nombre del día, para mostrarlo si el servidor lo rechaza. NO se envía al servidor
   * (se quita antes de llamar a log_workout).
   */
  day_name?: string | null;
  /** Versión del formato en la cola local (ver QUEUE_VERSION). Solo local; no se envía. */
  v?: number;
}

/**
 * Entrenamiento que el servidor rechazó de forma definitiva (no se reintenta). Solo se conserva su
 * cabecera y el motivo: el contenido (datos de salud) no se guarda.
 */
export type RejectedWorkout = RejectedHeader;

/** Versión actual del formato de los entrenamientos encolados. Sin `v` = versión 1 (formato original). */
export const QUEUE_VERSION = 1;

/** Por qué un entrenamiento quedó en cola (para avisar a la persona). */
export type QueuedReason = 'session_expired' | 'offline' | 'server';

export interface FlushResult {
  /** Enviados (o que ya estaban guardados) en este vaciado. */
  sent: number;
  /** Rechazados de forma definitiva en este vaciado (ya no están en la cola). */
  rejected: RejectedWorkout[];
  /** Los que siguen pendientes (error transitorio o encolados durante el envío). */
  pending: number;
  /**
   * Entradas con una versión de formato desconocida (de una app más nueva): NO se envían ni se borran;
   * siguen en la cola hasta que esta app las entienda o la persona las descarte.
   */
  unsupported: number;
}

type SendOutcome = { kind: 'saved' } | { kind: 'transient'; error: unknown } | { kind: 'permanent'; error: RpcFailure };

/** Error de una llamada RPC tal como lo devuelve supabase-js (PostgrestError + estado HTTP). */
export interface RpcFailure {
  status: number;
  code: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

/**
 * El entrenamiento no llegó al servidor y tampoco cupo en la cola del teléfono (almacenamiento lleno o
 * bloqueado). La pantalla conserva el borrador: hay que liberar espacio y volver a guardar.
 */
export class WorkoutNotStoredError extends Error {
  constructor() {
    super('No hay espacio en el teléfono para guardar el entrenamiento pendiente.');
    this.name = 'WorkoutNotStoredError';
  }
}

/** El servidor rechazó el entrenamiento de forma definitiva (no se encola). */
export class WorkoutRejectedError extends Error {
  /** Mensaje en español si el rechazo es el tope de datos por persona (DG010); si no, `null`. */
  readonly quotaMessage: string | null;
  constructor(readonly failure: RpcFailure) {
    const quota = quotaMessage(failure);
    super(quota ?? failure.message);
    this.quotaMessage = quota;
    this.name = 'WorkoutRejectedError';
  }
}

/**
 * ¿Merece la pena reintentar más tarde? Solo los fallos transitorios: sin red (estado 0), sesión
 * caducada (401: se renueva sola), 408, 429, 5xx y errores de conexión, concurrencia o recursos de
 * Postgres. Todo lo demás (validación 22xxx, integridad 23xxx, permiso 42501, otros 4xx) es
 * permanente: reintentar daría siempre el mismo error.
 */
export function isTransientFailure(status: number, code: string | null | undefined): boolean {
  if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) return true;
  const c = code ?? '';
  return c.startsWith('08') || c.startsWith('53') || c.startsWith('PGRST3') || ['40001', '40P01', '57014'].includes(c);
}

/** 23505 sobre el índice de client_id: ese entrenamiento ya está guardado (servidores sin la 019). */
export function isAlreadySaved(f: Pick<RpcFailure, 'code' | 'message' | 'details'>): boolean {
  return f.code === '23505' && /workout_logs_client_idx/.test(`${f.message} ${f.details ?? ''}`);
}

/** Identidad de un entrenamiento en la cola: su client_id (o el contenido, en pendientes antiguos). */
const queueId = (p: SessionPayload): string => p.client_id ?? JSON.stringify({ ...p, v: undefined });

/** ¿La entrada de la cola tiene un formato que esta versión entiende? */
const supportedVersion = (p: SessionPayload): boolean => p.v === undefined || p.v === QUEUE_VERSION;

/** Quita los campos solo locales antes de enviar al servidor. */
function toServerPayload(p: SessionPayload): SessionPayload {
  const rest = { ...p };
  delete rest.day_name;
  delete rest.v;
  return rest;
}

/** Motivo (para la persona) de un fallo transitorio: sesión caducada (401), sin conexión o servidor. */
function queuedReason(error: unknown): QueuedReason {
  const status = (error as Partial<RpcFailure> | undefined)?.status;
  if (status === 401) return 'session_expired';
  if (status === 0 || status === undefined) return 'offline';
  return 'server';
}

const pendingKey = (owner: string) => `pending-workouts.${owner}`;
const rejectedKey = (owner: string) => `pending-workouts.${owner}.rejected`;

/** Registro de entrenamientos (workout_logs / set_logs, protegidos por RLS). */
@Injectable({ providedIn: 'root' })
export class WorkoutService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  /** Se incrementa cada vez que cambia la cola o los rechazados: hace reactivos los contadores. */
  private readonly queueVersion = signal(0);

  /** Entrenamientos de la persona con sesión que esperan enviarse (incluye los de versión desconocida). */
  readonly pendingCount = computed(() => {
    this.queueVersion();
    const owner = this.auth.user()?.id;
    return owner ? (localStore.get<SessionPayload[]>(pendingKey(owner)) ?? []).length : 0;
  });

  /** Entrenamientos rechazados por el servidor que la persona aún no ha visto. */
  readonly rejectedCount = computed(() => {
    this.queueVersion();
    return this.rejectedWorkouts().length;
  });

  /**
   * Por qué quedó en cola el último entrenamiento: 'session_expired' (sesión caducada: hay que volver a entrar),
   * 'offline' (sin conexión) o 'server'. null cuando no hay nada pendiente por este motivo.
   */
  readonly lastQueuedReason = signal<QueuedReason | null>(null);

  /** Hay un vaciado automático en curso (evita lanzar otro en paralelo). */
  private autoFlushing = false;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.autoFlush());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.autoFlush();
      });
    }
    if (Capacitor.isNativePlatform()) {
      // La APK no siempre dispara visibilitychange al volver de segundo plano.
      void App.addListener('resume', () => this.autoFlush()).catch(() => undefined);
    }
  }

  /** Vaciado automático (vuelve la red o la app pasa a primer plano). Nunca dos a la vez; sin pendientes no hace nada. */
  private autoFlush(): void {
    if (this.autoFlushing || this.pendingCount() === 0) return;
    this.autoFlushing = true;
    this.flushPending()
      .catch(() => undefined)
      .finally(() => {
        this.autoFlushing = false;
      });
  }

  /**
   * Descarta TODOS los entrenamientos pendientes de la persona con sesión (incluidos los de versión
   * desconocida). Es irreversible: la confirmación la pide la pantalla. Devuelve cuántos se descartaron.
   */
  discardPending(): number {
    const owner = this.auth.user()?.id;
    if (!owner) return 0;
    const n = (localStore.get<SessionPayload[]>(pendingKey(owner)) ?? []).length;
    localStore.remove(pendingKey(owner));
    this.lastQueuedReason.set(null);
    this.queueVersion.update((v) => v + 1);
    return n;
  }

  /**
   * Retiro del consentimiento de salud: deja sin datos de salud los entrenamientos pendientes de la persona con
   * sesión (zonas, nota y puntaje de molestia), para que no lleguen al servidor después del retiro. Conserva el
   * resto del entrenamiento. Devuelve cuántos pendientes revisó.
   */
  clearHealthDataFromPending(): number {
    const owner = this.auth.user()?.id;
    if (!owner) return 0;
    const list = localStore.get<SessionPayload[]>(pendingKey(owner)) ?? [];
    if (list.length === 0) return 0;
    localStore.set(
      pendingKey(owner),
      list.map((p) => ({ ...p, discomfort_areas: [], discomfort_note: null, discomfort_score: null })),
    );
    this.queueVersion.update((v) => v + 1);
    return list.length;
  }

  /** Vaciados de la cola en curso: se encadenan para que nunca corran dos a la vez. */
  private flushing: Promise<unknown> = Promise.resolve();

  /** client_id de los «marcar día hecho» en curso: un reintento tras un corte de red reutiliza el mismo. */
  private readonly completeDayIds = new Map<string, string>();

  /**
   * Marca un día como completado sin registrar series (atajo). Idempotente: el client_id se genera una vez
   * por intento y se reutiliza en los reintentos; el índice único (user_id, client_id) de la base rechaza el
   * duplicado con 23505, que aquí cuenta como ya guardado.
   */
  async completeDay(routineDayId: string): Promise<void> {
    const now = new Date().toISOString();
    let clientId = this.completeDayIds.get(routineDayId);
    if (!clientId) {
      clientId = crypto.randomUUID();
      this.completeDayIds.set(routineDayId, clientId);
    }
    const { error } = await this.sb
      .from('workout_logs')
      .insert({ routine_day_id: routineDayId, started_at: now, finished_at: now, client_id: clientId });
    if (error && (error as { code?: string }).code !== '23505') throw error;
    this.completeDayIds.delete(routineDayId);
  }

  /**
   * Guarda el entrenamiento. Si falla por un motivo TRANSITORIO (sin red, servidor caído) queda
   * pendiente en el teléfono, ligado a su dueño, y se envía después (flushPending). Si el servidor
   * lo rechaza (datos no válidos, sin permiso), el error llega a quien llama y NO se encola.
   */
  async saveSession(payload: SessionPayload): Promise<'saved' | 'pending'> {
    const owner = this.auth.user()?.id;
    if (!owner) throw new Error('Sin sesión');
    const outcome = await this.send(payload);
    if (outcome.kind === 'saved') return 'saved';
    if (outcome.kind === 'permanent') throw new WorkoutRejectedError(outcome.error);
    if (!this.enqueue(owner, payload)) throw new WorkoutNotStoredError();
    this.lastQueuedReason.set(queuedReason(outcome.error));
    return 'pending';
  }

  /**
   * Envía los entrenamientos pendientes de la persona con sesión (nunca los de otra).
   * - Serializado: dos llamadas simultáneas no envían dos veces el mismo entrenamiento.
   * - Los rechazos definitivos salen de la cola y quedan en `rejectedWorkouts()` con su motivo.
   * - Lo que se encola mientras tanto no se pierde: al terminar se relee la cola y se fusiona por
   *   client_id.
   */
  flushPending(): Promise<FlushResult> {
    const run = this.flushing.then(() => this.flushOnce());
    this.flushing = run.catch(() => undefined);
    return run;
  }

  /** Entrenamientos rechazados por el servidor, para avisar a la persona (solo los suyos). */
  rejectedWorkouts(): RejectedWorkout[] {
    const owner = this.auth.user()?.id;
    localStore.purgeExpiredRejected(); // además migra el formato anterior (descarta el payload guardado)
    const list = owner ? localStore.get<unknown[]>(rejectedKey(owner)) : null;
    return Array.isArray(list) ? list.map(toRejectedHeader) : [];
  }

  /** Olvida los rechazos ya mostrados (por client_id) o todos. */
  dismissRejected(clientIds?: string[]): void {
    const owner = this.auth.user()?.id;
    if (!owner) return;
    const keep = clientIds ? this.rejectedWorkouts().filter((r) => !clientIds.includes(r.client_id ?? '')) : [];
    if (keep.length) localStore.set(rejectedKey(owner), keep);
    else localStore.remove(rejectedKey(owner));
    this.queueVersion.update((v) => v + 1);
  }

  private async flushOnce(): Promise<FlushResult> {
    localStore.purgeExpiredRejected();
    const owner = this.auth.user()?.id;
    const result: FlushResult = { sent: 0, rejected: [], pending: 0, unsupported: 0 };
    if (!owner) return result;
    const snapshot = localStore.get<SessionPayload[]>(pendingKey(owner)) ?? [];
    if (snapshot.length === 0) return result;

    const done = new Set<string>();
    for (const p of snapshot) {
      // Formato de una versión que esta app no conoce: no se envía ni se descarta (se reporta).
      if (!supportedVersion(p)) {
        result.unsupported += 1;
        continue;
      }
      // Si la sesión cambió a mitad del envío, se detiene: nunca se envía bajo otra cuenta.
      if (this.auth.user()?.id !== owner) break;
      const outcome = await this.send(p);
      if (outcome.kind === 'transient') {
        this.lastQueuedReason.set(queuedReason(outcome.error));
        continue;
      }
      done.add(queueId(p));
      if (outcome.kind === 'saved') {
        result.sent += 1;
      } else {
        result.rejected.push({
          client_id: p.client_id ?? null,
          finished_at: p.finished_at,
          day_name: p.day_name ?? null,
          sets_count: Array.isArray(p.sets) ? p.sets.length : 0,
          code: outcome.error.code,
          message: outcome.error.message,
          rejected_at: new Date().toISOString(),
        });
      }
    }

    // Se relee la cola: lo que se encoló durante el envío se conserva.
    const left = (localStore.get<SessionPayload[]>(pendingKey(owner)) ?? []).filter((p) => !done.has(queueId(p)));
    if (left.length) localStore.set(pendingKey(owner), left);
    else localStore.remove(pendingKey(owner));
    if (result.rejected.length) {
      const prev = (localStore.get<unknown[]>(rejectedKey(owner)) ?? []).map(toRejectedHeader);
      localStore.set(rejectedKey(owner), [...prev, ...result.rejected].slice(-50));
    }
    result.pending = left.length;
    if (left.length === 0) this.lastQueuedReason.set(null);
    this.queueVersion.update((v) => v + 1);
    return result;
  }

  /** Deja el entrenamiento en la cola del teléfono. Devuelve false si no cupo (almacenamiento lleno). */
  private enqueue(owner: string, payload: SessionPayload): boolean {
    const list = localStore.get<SessionPayload[]>(pendingKey(owner)) ?? [];
    const id = queueId(payload);
    const stored = localStore.set(pendingKey(owner), [
      ...list.filter((p) => queueId(p) !== id),
      { ...payload, v: QUEUE_VERSION },
    ]);
    if (stored) this.queueVersion.update((v) => v + 1);
    return stored;
  }

  /** Un intento de guardar, clasificado: guardado, fallo transitorio o rechazo definitivo. */
  private async send(payload: SessionPayload): Promise<SendOutcome> {
    try {
      const { error, status } = await this.sb.rpc('log_workout', { p_workout: toServerPayload(payload) });
      if (!error) return { kind: 'saved' };
      const failure: RpcFailure = {
        status,
        code: error.code ?? '',
        message: error.message,
        details: error.details,
        hint: error.hint,
      };
      if (isTransientFailure(status, failure.code)) return { kind: 'transient', error: failure };
      if (isAlreadySaved(failure)) return { kind: 'saved' };
      return { kind: 'permanent', error: failure };
    } catch (error) {
      // La librería no debería lanzar, pero si lo hace no hay respuesta del servidor: se reintenta.
      return { kind: 'transient', error };
    }
  }

  /** Qué día toca y cuántos entrenamientos van esta semana para una rutina. */
  async progress(routine: StoredRoutine): Promise<WorkoutProgress> {
    const days = routine.routine_days;
    const empty: WorkoutProgress = { nextDay: 0, doneThisWeek: 0, lastDoneAt: null };
    if (days.length === 0) return empty;

    const { data, error, status } = await this.sb
      .from('workout_logs')
      .select('routine_day_id,finished_at')
      .in(
        'routine_day_id',
        days.map((d) => d.id),
      )
      .not('finished_at', 'is', null)
      .order('finished_at', { ascending: false })
      .limit(50);
    if (error) throw postgrestFailure(error, status);
    const logs = (data ?? []) as { routine_day_id: string; finished_at: string }[];
    if (logs.length === 0) return empty;

    const lastIndex = days.findIndex((d) => d.id === logs[0].routine_day_id);
    const monday = startOfWeek(new Date());
    return {
      nextDay: lastIndex < 0 ? 0 : (lastIndex + 1) % days.length,
      doneThisWeek: logs.filter((l) => new Date(l.finished_at) >= monday).length,
      lastDoneAt: logs[0].finished_at,
    };
  }
}

function startOfWeek(d: Date): Date {
  const date = new Date(d);
  const diff = (date.getDay() + 6) % 7; // lunes = 0
  date.setDate(date.getDate() - diff);
  date.setHours(0, 0, 0, 0);
  return date;
}
