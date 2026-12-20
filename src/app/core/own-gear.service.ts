import { Injectable, computed, inject, signal, type Signal } from '@angular/core';

import { AuthService } from './auth.service';
import { OWN_GEAR_GROUP, OWN_GEAR_PREFIX, type GearOption } from './equipment';
import { ProfileService } from './profile.service';
import { quotaMessage } from './quota-error';
import { SupabaseService } from './supabase.service';

/** Implemento que la persona creó ("Máquina de aductores del gym"). `code` = 'propio:' + id. */
export interface OwnGear {
  id: string;
  name: string;
  code: string;
}

export const OWN_GEAR_LIMITS = { nameMin: 1, nameMax: 40, perUserMax: 50 } as const;

export type OwnGearErrorCode =
  'sin_sesion' | 'invalido' | 'nombre_repetido' | 'tope' | 'en_uso' | 'no_encontrado' | 'desconocido';

export class OwnGearError extends Error {
  constructor(
    readonly errorCode: OwnGearErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'OwnGearError';
  }
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** Código con el que se guarda un implemento propio en `place_equipment` y en `required_gear`. */
export const ownGearCode = (id: string): string => OWN_GEAR_PREFIX + id;

/** Nombre normalizado (sin espacios en los bordes) o un mensaje en español si no es válido. Función pura. */
export function validateOwnGearName(name: string): { ok: true; name: string } | { ok: false; message: string } {
  const clean = (name ?? '').trim();
  if (clean.length < OWN_GEAR_LIMITS.nameMin || clean.length > OWN_GEAR_LIMITS.nameMax || CONTROL.test(clean)) {
    return {
      ok: false,
      message: `El nombre debe tener entre ${OWN_GEAR_LIMITS.nameMin} y ${OWN_GEAR_LIMITS.nameMax} caracteres.`,
    };
  }
  return { ok: true, name: clean };
}

/** Traduce un error de PostgREST (SQLSTATE) a un error con mensaje en español. */
export function toOwnGearError(error: unknown): OwnGearError {
  if (error instanceof OwnGearError) return error;
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  const quota = quotaMessage(error);
  if (quota) return new OwnGearError('tope', quota, { cause: error });
  switch (e.code) {
    case '42501':
      return new OwnGearError('sin_sesion', 'Inicia sesión para continuar.', { cause: error });
    case '23505':
      return new OwnGearError('nombre_repetido', 'Ya tienes un implemento con ese nombre.', { cause: error });
    case '23514':
      return new OwnGearError('invalido', 'El nombre no es válido.', { cause: error });
    case 'P0002':
      return new OwnGearError('no_encontrado', 'No se encontró el implemento.', { cause: error });
    case 'DG011':
      return new OwnGearError(
        'en_uso',
        'Hay ejercicios tuyos que usan este implemento. Cámbialos o bórralos antes de borrarlo.',
        { cause: error },
      );
    default:
      return new OwnGearError('desconocido', 'No se pudo completar la operación. Revisa tu internet.', {
        cause: error,
      });
  }
}

/**
 * Implementos propios (migración 030). RLS: cada persona solo ve y crea los suyos (máximo 50). El generador
 * automático NO los usa para elegir ejercicios del catálogo (no sabe qué desbloquean); sirven para marcar el equipo
 * de un lugar y para los ejercicios propios que los exigen. Un implemento usado por un ejercicio propio NO se puede
 * borrar (DG011): hay que cambiar o borrar antes ese ejercicio. Al borrarlo, la base lo quita de `place_equipment`.
 */
@Injectable({ providedIn: 'root' })
export class OwnGearService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly profiles = inject(ProfileService);

  // Los implementos se guardan junto con la cuenta a la que pertenecen: al cambiar de sesión no se ven los de otra.
  private readonly store = signal<{ uid: string; list: OwnGear[] } | null>(null);

  readonly items: Signal<OwnGear[]> = computed(() => {
    const s = this.store();
    return s && s.uid === this.auth.user()?.id ? s.list : [];
  });

  async load(): Promise<void> {
    const uid = this.auth.user()?.id;
    if (!uid) {
      this.store.set(null);
      return;
    }
    const { data, error } = await this.sb.from('own_gear').select('id,name').order('name');
    if (error) throw toOwnGearError(error);
    this.store.set({ uid, list: (data ?? []).map((r) => toOwnGear(r as { id: string; name: string })) });
  }

  async create(name: string): Promise<OwnGear> {
    const uid = this.requireUid();
    const v = validateOwnGearName(name);
    if (!v.ok) throw new OwnGearError('invalido', v.message);
    this.assertUniqueLocally(v.name);
    if (this.items().length >= OWN_GEAR_LIMITS.perUserMax) {
      throw new OwnGearError('tope', `Llegaste al máximo de ${OWN_GEAR_LIMITS.perUserMax} implementos propios.`);
    }
    const { data, error } = await this.sb.from('own_gear').insert({ name: v.name }).select('id,name').single();
    if (error || !data) throw toOwnGearError(error);
    const created = toOwnGear(data as { id: string; name: string });
    this.setList(uid, [...this.items(), created]);
    return created;
  }

  async rename(id: string, name: string): Promise<void> {
    const uid = this.requireUid();
    const v = validateOwnGearName(name);
    if (!v.ok) throw new OwnGearError('invalido', v.message);
    this.assertUniqueLocally(v.name, id);
    const { data, error } = await this.sb.from('own_gear').update({ name: v.name }).eq('id', id).select('id');
    if (error) throw toOwnGearError(error);
    if (!data || data.length === 0) throw new OwnGearError('no_encontrado', 'No se encontró el implemento.');
    this.setList(
      uid,
      this.items().map((g) => (g.id === id ? { ...g, name: v.name } : g)),
    );
  }

  /** Borra el implemento. Lo rechaza (`en_uso`) si algún ejercicio propio lo exige; si no, la base lo quita de los lugares. */
  async remove(id: string): Promise<void> {
    const uid = this.requireUid();
    const { error } = await this.sb.rpc('delete_own_gear', { p_id: id });
    if (error) throw toOwnGearError(error);
    this.setList(
      uid,
      this.items().filter((g) => g.id !== id),
    );
    // La base ya quitó el código de place_equipment: se recarga el perfil para que la pantalla vea lo mismo.
    await this.profiles.load(true).catch(() => undefined);
  }

  /** Implementos propios como opciones del modal de equipo (grupo 'Mis implementos'). */
  options(): GearOption[] {
    return this.items().map((g) => ({ value: g.code, label: g.name, group: OWN_GEAR_GROUP }));
  }

  private requireUid(): string {
    const uid = this.auth.user()?.id;
    if (!uid) throw new OwnGearError('sin_sesion', 'Inicia sesión para continuar.');
    return uid;
  }

  private setList(uid: string, list: OwnGear[]): void {
    this.store.set({ uid, list: [...list].sort((a, b) => a.name.localeCompare(b.name, 'es')) });
  }

  /** Misma regla que el índice único de la base (sin distinguir mayúsculas), para avisar antes de enviar. */
  private assertUniqueLocally(name: string, exceptId?: string): void {
    const lower = name.toLowerCase();
    if (this.items().some((g) => g.id !== exceptId && g.name.toLowerCase() === lower)) {
      throw new OwnGearError('nombre_repetido', 'Ya tienes un implemento con ese nombre.');
    }
  }
}

function toOwnGear(r: { id: string; name: string }): OwnGear {
  return { id: r.id, name: r.name, code: ownGearCode(r.id) };
}
