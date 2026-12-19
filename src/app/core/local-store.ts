/**
 * Acceso seguro a localStorage. Todo lo que la app guarda en el teléfono lleva el prefijo
 * "avanza." para poder borrarlo al cerrar sesión (hay datos de salud en los borradores). Si el
 * almacenamiento no está disponible, la app sigue funcionando.
 *
 * Lo único que sobrevive al cierre de sesión son los entrenamientos pendientes de sincronizar
 * (`pending-workouts.<uid>…`): van ligados a su dueño y solo se envían con SU sesión
 * (ver WorkoutService). Todo lo demás se borra.
 */
const PREFIX = 'avanza.';

/** Prefijo de las claves de entrenamientos pendientes (y rechazados) de una persona. */
export const PENDING_PREFIX = 'pending-workouts.';

/**
 * Claves de borrador de versiones anteriores, sin dueño (`onboarding.draft`, `manual.draft`,
 * `session.<dayId>`). No se sabe de quién son, así que nunca se restauran: se borran. Los
 * borradores actuales llevan el `uid` en la clave (ver DraftService).
 */
export function isLegacyDraftKey(key: string): boolean {
  return key === 'onboarding.draft' || key === 'manual.draft' || key.startsWith('session.');
}

/** Días que se conserva en el teléfono un entrenamiento rechazado por el servidor (N-04). */
export const REJECTED_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * ¿Caducó un rechazo? Sí cuando han pasado 30 días o más (>= 30 × 24 h) desde `rejected_at`, o si
 * la fecha falta o no es válida.
 */
export function rejectedExpired(rejectedAt: string | null | undefined, now = Date.now()): boolean {
  const t = rejectedAt ? Date.parse(rejectedAt) : NaN;
  return !Number.isFinite(t) || now - t >= REJECTED_RETENTION_DAYS * DAY_MS;
}

/**
 * Cabecera de un entrenamiento rechazado por el servidor. Es TODO lo que se guarda del rechazo: el
 * contenido del entrenamiento (series, notas, molestias: datos de salud) nunca queda en el teléfono.
 */
export interface RejectedHeader {
  client_id: string | null;
  finished_at: string;
  day_name: string | null;
  sets_count: number;
  /** Código de Postgres/PostgREST (22023, 42501…) y mensaje, para poder avisar a la persona. */
  code: string;
  message: string;
  rejected_at: string;
}

/**
 * Reduce una entrada guardada (formato actual o el anterior, que traía `payload`) a su cabecera.
 * Descarta el payload y todo campo desconocido.
 */
export function toRejectedHeader(raw: unknown): RejectedHeader {
  const r = (raw ?? {}) as Partial<RejectedHeader> & {
    payload?: { sets?: unknown[]; day_name?: unknown; client_id?: unknown; finished_at?: unknown };
  };
  const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  return {
    client_id: str(r.client_id) ?? str(r.payload?.client_id),
    finished_at: str(r.finished_at) ?? str(r.payload?.finished_at) ?? '',
    day_name: str(r.day_name) ?? str(r.payload?.day_name),
    sets_count:
      typeof r.sets_count === 'number' ? r.sets_count : Array.isArray(r.payload?.sets) ? r.payload.sets.length : 0,
    code: str(r.code) ?? '',
    message: str(r.message) ?? '',
    rejected_at: str(r.rejected_at) ?? '',
  };
}

export const localStore = {
  get<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },

  /**
   * Guarda un valor. Devuelve false si no se pudo (sin espacio, cuota excedida o modo privado): quien
   * guarda algo que no se puede perder (la cola de entrenamientos) debe avisar a la persona.
   */
  set(key: string, value: unknown): boolean {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },

  remove(key: string): void {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      // nada que borrar
    }
  },

  /** Claves de la app guardadas en el teléfono (sin el prefijo). */
  keys(): string[] {
    const out: string[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(PREFIX)) out.push(k.slice(PREFIX.length));
      }
    } catch {
      // sin almacenamiento
    }
    return out;
  },

  /**
   * Borra los datos personales del teléfono (rutina en caché, borradores, mensajes leídos,
   * cachés) y conserva SOLO los entrenamientos pendientes, ligados a su dueño. Se usa al cerrar
   * sesión, cuando la librería avisa de que la sesión terminó y cuando cambia la persona.
   */
  clearUserData(): void {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k?.startsWith(PREFIX) && !k.startsWith(PREFIX + PENDING_PREFIX)) localStorage.removeItem(k);
      }
    } catch {
      // nada que borrar
    }
  },

  /**
   * Borra los entrenamientos RECHAZADOS por el servidor de una persona (`pending-workouts.<uid>.rejected`).
   * Ya no se pueden enviar y guardan datos de entrenamiento: no deben quedar en el teléfono tras cerrar
   * sesión. Los pendientes de envío (`pending-workouts.<uid>`) NO se tocan.
   */
  clearRejected(owner: string | null | undefined): void {
    if (owner) this.remove(`${PENDING_PREFIX}${owner}.rejected`);
  },

  /**
   * Borra del teléfono los entrenamientos rechazados caducados de CUALQUIER persona (teléfono
   * compartido). Se llama al arrancar la app y en cada lectura o vaciado de la cola.
   */
  purgeExpiredRejected(now = Date.now()): void {
    for (const key of this.keys()) {
      if (!key.startsWith(PENDING_PREFIX) || !key.endsWith('.rejected')) continue;
      const list = this.get<{ rejected_at?: string; payload?: unknown }[]>(key);
      const keep = Array.isArray(list) ? list.filter((r) => !rejectedExpired(r?.rejected_at, now)) : [];
      if (keep.length === 0) this.remove(key);
      else if (keep.length !== list?.length || keep.some((r) => 'payload' in r)) {
        // También migra el formato anterior: los rechazados dejan de guardar el payload con datos de salud.
        this.set(key, keep.map(toRejectedHeader));
      }
    }
  },
};
