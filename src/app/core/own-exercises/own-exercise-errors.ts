import { quotaMessage } from '../quota-error';

/** Errores de las RPC de ejercicios propios (migración 024) y del envío de rutinas a la pareja. */
export type OwnExerciseErrorCode =
  | 'sin_sesion'
  | 'no_encontrado'
  | 'invalido'
  | 'nombre_repetido'
  | 'tope'
  | 'en_uso'
  | 'usa_pareja'
  | 'campos_bloqueados'
  | 'compartir_personal'
  | 'imagen_demasiado_grande'
  | 'desconocido';

const MESSAGES: Record<Exclude<OwnExerciseErrorCode, 'invalido' | 'desconocido'>, string> = {
  sin_sesion: 'Inicia sesión para continuar.',
  no_encontrado: 'No se encontró el ejercicio.',
  nombre_repetido: 'Ya tienes un ejercicio con ese nombre.',
  tope: 'Llegaste al máximo de 200 ejercicios propios.',
  en_uso: 'El ejercicio está en una rutina o tiene historial: no se puede borrar.',
  usa_pareja: 'Tu pareja ya usa este ejercicio: no puede pasar a personal.',
  campos_bloqueados:
    'El ejercicio está en uso: no se pueden cambiar nombre, categoría, músculos ni patrón. Crea uno nuevo.',
  compartir_personal: 'La rutina tiene ejercicios propios personales: hazlos visibles para tu pareja para compartirla.',
  imagen_demasiado_grande: 'La imagen pesa demasiado. Elige otra o vuelve a intentarlo.',
};

export class OwnExerciseError extends Error {
  constructor(
    readonly errorCode: OwnExerciseErrorCode,
    message: string,
    /** Ids de ejercicio implicados (p. ej. los personales que impiden compartir una rutina). */
    readonly exerciseIds: string[] = [],
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'OwnExerciseError';
  }
}

const BY_SQLSTATE: Record<string, Exclude<OwnExerciseErrorCode, 'invalido' | 'desconocido'>> = {
  '42501': 'sin_sesion',
  P0002: 'no_encontrado',
  '23505': 'nombre_repetido',
  DG004: 'tope',
  DG002: 'en_uso',
  DG003: 'usa_pareja',
  DG006: 'campos_bloqueados',
  DG001: 'compartir_personal',
};

function parseIds(details: unknown): string[] {
  if (typeof details !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(details);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Traduce un error de PostgREST (`code` = SQLSTATE) a un error con código estable y mensaje en español.
 * Sirve también para share_routine_with_partner (DG001: `exerciseIds` trae los ejercicios personales).
 */
export function toOwnExerciseError(error: unknown): OwnExerciseError {
  if (error instanceof OwnExerciseError) return error;
  const e = (error ?? {}) as { code?: unknown; message?: unknown; details?: unknown };
  const sqlstate = typeof e.code === 'string' ? e.code : '';
  const quota = quotaMessage(error);
  if (quota) return new OwnExerciseError('tope', quota, [], { cause: error });
  const mapped = BY_SQLSTATE[sqlstate];
  if (mapped) return new OwnExerciseError(mapped, MESSAGES[mapped], parseIds(e.details), { cause: error });
  const message = typeof e.message === 'string' ? e.message : 'No se pudo completar la operación.';
  if (sqlstate === '22023') return new OwnExerciseError('invalido', message, [], { cause: error });
  return new OwnExerciseError('desconocido', message, [], { cause: error });
}

export function imageTooLargeError(): OwnExerciseError {
  return new OwnExerciseError('imagen_demasiado_grande', MESSAGES.imagen_demasiado_grande);
}
