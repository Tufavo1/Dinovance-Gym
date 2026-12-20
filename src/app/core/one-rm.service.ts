import { Injectable, inject } from '@angular/core';

import { AuthService } from './auth.service';
import { fetchAllRows } from './paginate';
import { postgrestFailure } from './postgrest-failure';
import { quotaMessage } from './quota-error';
import { SupabaseService } from './supabase.service';

/** Una marca de 1RM escrita a mano (tabla exercise_one_rm, migración 031). */
export interface OneRm {
  id: string;
  exercise_id: string;
  /** Kilos, en pasos de 0,25 (la base lo exige). */
  kg: number;
  /** Fecha de la medición, AAAA-MM-DD. */
  measured_on: string;
  created_at: string;
}

/** Límites que también impone la base (CHECK de exercise_one_rm). */
export const ONE_RM_LIMITS = { minKg: 1, maxKg: 1000, stepKg: 0.25 } as const;

export type OneRmErrorCode = 'sin_sesion' | 'invalido' | 'tope' | 'desconocido';

export class OneRmError extends Error {
  constructor(
    readonly errorCode: OneRmErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'OneRmError';
  }
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const COLUMNS = 'id,exercise_id,kg,measured_on,created_at';

/**
 * Redondea los kilos al paso de la base (0,25 kg), al valor más cercano. Aritmética en cuartos (x4 y /4) para que el
 * resultado sea exacto en binario: 100,1 -> 100; 100,13 -> 100,25; 100,375 -> 100,5 (los empates suben).
 */
export function roundOneRmKg(kg: number): number {
  return Math.round(kg * 4) / 4;
}

/** Hoy como AAAA-MM-DD en la zona horaria de la persona (no en UTC, para no adelantar el día de noche). */
export function todayLocalIso(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Kilos normalizados (redondeados al paso) o un mensaje en español si el valor no es válido. Función pura. */
export function validateOneRmKg(kg: number): { ok: true; kg: number } | { ok: false; message: string } {
  if (!Number.isFinite(kg)) return { ok: false, message: 'Escribe los kilos de tu 1RM.' };
  const rounded = roundOneRmKg(kg);
  if (rounded < ONE_RM_LIMITS.minKg || rounded > ONE_RM_LIMITS.maxKg) {
    return { ok: false, message: `Tu 1RM debe estar entre ${ONE_RM_LIMITS.minKg} y ${ONE_RM_LIMITS.maxKg} kg.` };
  }
  return { ok: true, kg: rounded };
}

/** Fecha válida (AAAA-MM-DD real) y no futura (con un día de margen por la zona horaria), o un mensaje. */
export function validateMeasuredOn(
  iso: string,
  today: string = todayLocalIso(),
): { ok: true } | { ok: false; message: string } {
  const bad = { ok: false, message: 'La fecha de la medición no es válida.' } as const;
  if (!DATE_ONLY.test(iso)) return bad;
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso || iso < '2000-01-01') return bad;
  const limit = new Date(`${today}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + 1);
  if (d.getTime() > limit.getTime()) return { ok: false, message: 'La fecha de la medición no puede ser futura.' };
  return { ok: true };
}

/** Traduce un error de PostgREST (SQLSTATE) a un error con mensaje en español. */
export function toOneRmError(error: unknown): OneRmError {
  if (error instanceof OneRmError) return error;
  const quota = quotaMessage(error);
  if (quota) return new OneRmError('tope', quota, { cause: error });
  switch ((error as { code?: unknown } | null | undefined)?.code) {
    case '42501':
      return new OneRmError('sin_sesion', 'Inicia sesión para continuar.', { cause: error });
    case '23514':
    case '22023':
    case '23503':
      return new OneRmError('invalido', 'El 1RM o la fecha no son válidos.', { cause: error });
    default:
      return new OneRmError('desconocido', 'No se pudo guardar el 1RM. Revisa tu internet.', { cause: error });
  }
}

/**
 * 1RM manual por ejercicio (migración 031). RLS: cada persona solo ve y escribe las suyas. Es un HISTORIAL: varias
 * marcas por ejercicio; la vigente es la de fecha más reciente (a igual fecha, la última registrada). No se edita una
 * marca: se agrega otra o se borra. El máximo es de 2.000 marcas por persona (DG010).
 */
@Injectable({ providedIn: 'root' })
export class OneRmService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  /** Marca vigente de un ejercicio, o null si nunca anotó una. */
  async latest(exerciseId: string): Promise<OneRm | null> {
    this.requireUid();
    const { data, error, status } = await this.sb
      .from('exercise_one_rm')
      .select(COLUMNS)
      .eq('exercise_id', exerciseId)
      .order('measured_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw postgrestFailure(error, status);
    return data ? toOneRm(data) : null;
  }

  /** La marca vigente de cada ejercicio con 1RM (clave: exercise_id). Pagina: el historial puede pasar de 1.000 filas. */
  async latestMap(): Promise<Map<string, OneRm>> {
    this.requireUid();
    const rows = await fetchAllRows<unknown>((from, to) =>
      this.sb
        .from('exercise_one_rm')
        .select(COLUMNS)
        .order('measured_on', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    );
    const out = new Map<string, OneRm>();
    // Orden descendente: la primera fila de cada ejercicio es la vigente.
    for (const r of rows) {
      const one = toOneRm(r);
      if (!out.has(one.exercise_id)) out.set(one.exercise_id, one);
    }
    return out;
  }

  /** Historial de un ejercicio, de la marca más reciente a la más antigua. */
  async history(exerciseId: string): Promise<OneRm[]> {
    this.requireUid();
    const rows = await fetchAllRows<unknown>((from, to) =>
      this.sb
        .from('exercise_one_rm')
        .select(COLUMNS)
        .eq('exercise_id', exerciseId)
        .order('measured_on', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    );
    return rows.map(toOneRm);
  }

  /** Agrega una marca. Los kilos se redondean a 0,25; `measuredOn` (AAAA-MM-DD) es hoy si no se indica. */
  async add(exerciseId: string, kg: number, measuredOn?: string): Promise<OneRm> {
    this.requireUid();
    const v = validateOneRmKg(kg);
    if (!v.ok) throw new OneRmError('invalido', v.message);
    const on = measuredOn ?? todayLocalIso();
    const d = validateMeasuredOn(on);
    if (!d.ok) throw new OneRmError('invalido', d.message);
    const { data, error } = await this.sb
      .from('exercise_one_rm')
      .insert({ exercise_id: exerciseId, kg: v.kg, measured_on: on })
      .select(COLUMNS)
      .single();
    if (error || !data) throw toOneRmError(error);
    return toOneRm(data);
  }

  /** Borra una marca propia (RLS: la de otra persona no existe para quien llama). */
  async remove(id: string): Promise<void> {
    this.requireUid();
    const { error } = await this.sb.from('exercise_one_rm').delete().eq('id', id);
    if (error) throw toOneRmError(error);
  }

  private requireUid(): void {
    if (!this.auth.user()?.id) throw new OneRmError('sin_sesion', 'Inicia sesión para continuar.');
  }
}

/** PostgREST devuelve `numeric` como número en JSON; se normaliza por si llegara como texto. */
function toOneRm(r: unknown): OneRm {
  const row = r as OneRm;
  return {
    id: row.id,
    exercise_id: row.exercise_id,
    kg: Number(row.kg),
    measured_on: row.measured_on,
    created_at: row.created_at,
  };
}
