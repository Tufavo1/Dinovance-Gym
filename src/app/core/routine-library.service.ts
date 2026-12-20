import { Injectable, inject } from '@angular/core';

import { AuthService } from './auth.service';
import type { CompatRoutine, CreatorSnapshot } from './library/compatibility';
import { quotaMessage } from './quota-error';
import { SupabaseService } from './supabase.service';

/**
 * Datos del creador que se pueden mostrar junto a una rutina publicada (lista blanca, la misma que valida la base en
 * `publish_routine`). Todo es opcional y lo elige quien publica; las notas de lesiones y condiciones nunca salen.
 */
export const PUBLISH_FIELDS = [
  'edad',
  'sexo',
  'peso',
  'estatura',
  'nivel',
  'objetivo',
  'dias',
  'lesiones',
  'condiciones',
  'embarazo',
] as const;
export type PublishField = (typeof PUBLISH_FIELDS)[number];

export const LIBRARY_LIMITS = {
  descriptionMax: 500,
  aliasMax: 40,
  perUserMax: 20,
  /** Filas por página de `list` (por defecto y máximo; coincide con `list_routine_publications`). */
  pageDefault: 50,
  pageMax: 100,
} as const;
export const DEFAULT_ALIAS = 'Anónimo';

/** Estructura de la rutina publicada: sin cargas ni ids de rutina o de día (formato de las ofertas a la pareja). */
export interface PublishedPayload extends CompatRoutine {
  goal: string | null;
  days_per_week: number | null;
  place: string | null;
  require_effort?: boolean;
  days: (CompatRoutine['days'][number] & { estimated_minutes?: number | null; objective?: string | null })[];
}

export interface PublishedRoutine {
  id: string;
  name: string;
  description: string;
  /** "Creada por": el nombre público que eligió quien la publicó ("Anónimo" si no puso ninguno). */
  alias: string;
  payload: PublishedPayload;
  /** Datos del creador que decidió mostrar (ver `PUBLISH_FIELDS`). */
  creator: CreatorSnapshot;
  require_effort: boolean;
  published_at: string;
  /** Es una publicación de la persona con sesión (puede despublicarla). */
  mine: boolean;
}

/** Resultado de copiar una publicación a las rutinas propias (nunca queda activa). */
export interface CopyResult {
  routineId: string;
  /** Ejercicios que no se copiaron porque la salud, el embarazo o la condición de quien copia lo desaconsejan. */
  omitted: string[];
  omittedCodes: { exercise_id: string; code: string }[];
}

export type LibraryErrorCode =
  | 'sin_sesion'
  | 'invalido'
  | 'no_encontrada'
  | 'tope'
  | 'ejercicios_propios'
  | 'rutinas_llenas'
  /** Publicar exige aceptar el consentimiento de datos de salud (DG012). */
  | 'sin_consentimiento'
  | 'desconocido';

export class LibraryError extends Error {
  constructor(
    readonly errorCode: LibraryErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'LibraryError';
  }
}

/** Páginas máximas que recorre `mine()`: 50 × 100 filas, muy por encima de lo que dos cuentas publican. */
const MINE_MAX_PAGES = 50;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/** Caracteres Unicode de formato (invisibles y de dirección) que el servidor rechaza en alias y descripción. */
const FORMAT_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;
/** Nombres públicos que se harían pasar por la app (sin distinguir mayúsculas ni tildes). */
const IMPERSONATION = /dinovance|oficial|admin|soporte/;
const plain = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const CONTROL_EXCEPT_NEWLINE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

/** Traduce un error de PostgREST (SQLSTATE) a un error con mensaje en español. */
export function toLibraryError(error: unknown): LibraryError {
  if (error instanceof LibraryError) return error;
  const quota = quotaMessage(error);
  if (quota) return new LibraryError('tope', quota, { cause: error });
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  switch (e.code) {
    case '42501':
      return new LibraryError('sin_sesion', 'Inicia sesión para continuar.', { cause: error });
    case 'P0002':
      return new LibraryError('no_encontrada', 'No se encontró la rutina o la publicación.', { cause: error });
    case 'DG012':
      return new LibraryError(
        'sin_consentimiento',
        'Para publicar una rutina debes aceptar el consentimiento de datos de salud en tu perfil.',
        { cause: error },
      );
    case 'DG001':
      return new LibraryError(
        'ejercicios_propios',
        'La rutina tiene ejercicios propios: solo se pueden publicar rutinas con ejercicios del catálogo.',
        { cause: error },
      );
    case '22023':
      // Mensajes del servidor, ya en español ("Ya tienes demasiadas rutinas guardadas", "La rutina no tiene ejercicios").
      return typeof e.message === 'string' && /demasiadas rutinas/i.test(e.message)
        ? new LibraryError('rutinas_llenas', e.message, { cause: error })
        : new LibraryError('invalido', typeof e.message === 'string' ? e.message : 'Los datos no son válidos.', {
            cause: error,
          });
    default:
      return new LibraryError('desconocido', 'No se pudo completar la operación. Revisa tu internet.', {
        cause: error,
      });
  }
}

/** Valida y normaliza lo que se envía a `publish_routine`. Función pura; lanza `LibraryError('invalido')`. */
export function normalizePublishInput(
  fields: readonly string[],
  description: string,
  alias: string | null | undefined,
): { fields: PublishField[]; description: string; alias: string | null } {
  const allowed = new Set<string>(PUBLISH_FIELDS);
  const unknown = fields.filter((f) => !allowed.has(f));
  if (unknown.length > 0) throw new LibraryError('invalido', `Dato del creador no permitido: ${unknown.join(', ')}.`);
  // Los caracteres de formato se buscan ANTES de recortar: trim() de JS también quita el BOM (U+FEFF) y el servidor no.
  const desc = (description ?? '').trim();
  if (
    desc.length > LIBRARY_LIMITS.descriptionMax ||
    CONTROL_EXCEPT_NEWLINE.test(desc) ||
    FORMAT_CHARS.test(description ?? '')
  ) {
    throw new LibraryError(
      'invalido',
      `La descripción admite hasta ${LIBRARY_LIMITS.descriptionMax} caracteres, sin caracteres invisibles.`,
    );
  }
  const clean = (alias ?? '').trim();
  if (clean.length > LIBRARY_LIMITS.aliasMax || CONTROL.test(clean) || FORMAT_CHARS.test(alias ?? '')) {
    throw new LibraryError(
      'invalido',
      `El nombre público admite hasta ${LIBRARY_LIMITS.aliasMax} caracteres, sin caracteres invisibles.`,
    );
  }
  if (IMPERSONATION.test(plain(clean))) {
    throw new LibraryError('invalido', 'Ese nombre público no está permitido.');
  }
  return {
    fields: [...new Set(fields)].sort() as PublishField[],
    description: desc,
    alias: clean === '' ? null : clean,
  };
}

/** Lo que devuelve `list_routine_publications` por fila. */
interface PublicationRow {
  id: string;
  name: string;
  description: string;
  alias: string;
  payload: PublishedPayload;
  creator_snapshot: ServerCreatorSnapshot;
  require_effort: boolean;
  published_at: string;
  mine: boolean;
}

/** Instantánea tal como la arma el servidor (claves en español; solo las que la persona eligió). */
export interface ServerCreatorSnapshot {
  /** Edad, peso y estatura llegan en rangos de 5 ("30-34", "80-84", "170-174"): el servidor nunca publica el dato exacto. */
  edad?: number | string;
  sexo?: string;
  peso_kg?: number | string;
  estatura_cm?: number | string;
  nivel?: string;
  objetivo?: string;
  dias?: number;
  lesiones?: { zona: string; tipo?: string; estado: string }[];
  condiciones?: { medica?: boolean; afectadas?: { zona: string; estado: string }[] };
  embarazo?: string;
}

/**
 * Instantánea del servidor -> `CreatorSnapshot` que usa la compatibilidad. Solo copia lo que viene (no inventa datos):
 * las condiciones pasan a una lista de etiquetas; el embarazo conserva su etapa ('no', 'embarazada' o 'posparto').
 */
export function toCreatorSnapshot(raw: ServerCreatorSnapshot | null | undefined, alias: string): CreatorSnapshot {
  const s = raw ?? {};
  const out: CreatorSnapshot = { alias };
  if (s.edad !== undefined) out.edad = typeof s.edad === 'string' ? s.edad : Number(s.edad);
  if (s.sexo !== undefined) out.sexo = s.sexo;
  if (s.peso_kg !== undefined) out.peso_kg = typeof s.peso_kg === 'string' ? s.peso_kg : Number(s.peso_kg);
  if (s.estatura_cm !== undefined) {
    out.estatura_cm = typeof s.estatura_cm === 'string' ? s.estatura_cm : Number(s.estatura_cm);
  }
  if (s.nivel !== undefined) out.nivel = s.nivel;
  if (s.objetivo !== undefined) out.objetivo = s.objetivo;
  if (s.dias !== undefined) out.dias = s.dias;
  if (s.lesiones !== undefined) out.lesiones = s.lesiones.map((l) => ({ zona: l.zona, estado: l.estado }));
  if (s.condiciones !== undefined) {
    out.condiciones = [
      ...(s.condiciones.medica ? ['condición médica'] : []),
      ...(s.condiciones.afectadas ?? []).filter((a) => a.estado === 'activa').map((a) => `condición en ${a.zona}`),
    ];
  }
  if (s.embarazo === 'no' || s.embarazo === 'embarazada' || s.embarazo === 'posparto') out.embarazo = s.embarazo;
  return out;
}

/**
 * Biblioteca de rutinas compartidas entre todas las cuentas (migración 031). Todo pasa por funciones de la base:
 * la lista nunca trae el id de quien publicó, y lo que se muestra del creador lo arma el servidor con los datos reales
 * de quien publica y solo con los campos que esa persona eligió. Copiar crea una rutina NUEVA de quien copia (sin
 * activarla) con los ejercicios que su propia salud permite.
 */
@Injectable({ providedIn: 'root' })
export class RoutineLibraryService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  /**
   * Una página de publicaciones (de todas las cuentas), las más recientes primero. Por defecto 50 desde el principio;
   * `limit` va de 1 a 100 y `offset` desde 0 (si no, `LibraryError('invalido')`).
   */
  async list(page: { limit?: number; offset?: number } = {}): Promise<PublishedRoutine[]> {
    this.requireUid();
    const limit = page.limit ?? LIBRARY_LIMITS.pageDefault;
    const offset = page.offset ?? 0;
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > LIBRARY_LIMITS.pageMax ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      throw new LibraryError(
        'invalido',
        `Pide entre 1 y ${LIBRARY_LIMITS.pageMax} publicaciones, desde la posición 0.`,
      );
    }
    const { data, error } = await this.sb.rpc('list_routine_publications', { p_limit: limit, p_offset: offset });
    if (error) throw toLibraryError(error);
    return ((data ?? []) as PublicationRow[]).map(toPublished);
  }

  /** Solo las publicaciones propias: recorre las páginas hasta el final (con un tope de seguridad de 50 páginas). */
  async mine(): Promise<PublishedRoutine[]> {
    const out: PublishedRoutine[] = [];
    for (let page = 0; page < MINE_MAX_PAGES; page++) {
      const rows = await this.list({ limit: LIBRARY_LIMITS.pageMax, offset: page * LIBRARY_LIMITS.pageMax });
      out.push(...rows.filter((p) => p.mine));
      if (rows.length < LIBRARY_LIMITS.pageMax) break;
    }
    return out;
  }

  /**
   * Publica (o actualiza) una rutina propia. `fields` son los datos del creador que se muestran (puede ir vacío);
   * `alias` es el nombre público ("Creada por"; vacío = Anónimo). Devuelve el id de la publicación.
   */
  async publish(
    routineId: string,
    fields: readonly PublishField[],
    description: string,
    alias?: string | null,
  ): Promise<string> {
    this.requireUid();
    const v = normalizePublishInput(fields, description, alias);
    const { data, error } = await this.sb.rpc('publish_routine', {
      p_routine_id: routineId,
      p_fields: v.fields,
      p_description: v.description,
      p_alias: v.alias,
    });
    if (error || typeof data !== 'string') throw toLibraryError(error);
    return data;
  }

  /** Quita una publicación propia. */
  async unpublish(id: string): Promise<void> {
    this.requireUid();
    const { error } = await this.sb.rpc('unpublish_routine', { p_id: id });
    if (error) throw toLibraryError(error);
  }

  /** Copia una publicación como rutina nueva (inactiva). Lo que la salud de quien copia desaconseja se omite. */
  async copy(id: string): Promise<CopyResult> {
    this.requireUid();
    const { data, error } = await this.sb.rpc('copy_published_routine', { p_publication_id: id });
    if (error || !data) throw toLibraryError(error);
    const r = data as {
      routine_id: string;
      omitted?: string[];
      omitted_codes?: { exercise_id: string; code: string }[];
    };
    return { routineId: r.routine_id, omitted: r.omitted ?? [], omittedCodes: r.omitted_codes ?? [] };
  }

  private requireUid(): void {
    if (!this.auth.user()?.id) throw new LibraryError('sin_sesion', 'Inicia sesión para continuar.');
  }
}

function toPublished(r: PublicationRow): PublishedRoutine {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    alias: r.alias,
    payload: r.payload,
    creator: toCreatorSnapshot(r.creator_snapshot, r.alias),
    require_effort: r.require_effort,
    published_at: r.published_at,
    mine: r.mine,
  };
}
