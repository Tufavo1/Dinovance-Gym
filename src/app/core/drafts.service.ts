import { Injectable, inject } from '@angular/core';

import { AuthService } from './auth.service';
import { localStore } from './local-store';

/**
 * Borradores automáticos (cuestionario, entrenamiento en curso, rutina a mano), SIEMPRE ligados a
 * la persona que los escribió: la clave lleva su `uid`, así el borrador de una persona nunca se
 * restaura en la sesión de otra (aunque compartan el teléfono). Se borran al cerrar sesión.
 *
 * Nombres en uso: 'onboarding', 'manual' y 'session.<dayId>'.
 */
export interface UserDrafts {
  /** Persona dueña de estos borradores (null = sin sesión: no se guarda ni se lee nada). */
  readonly owner: string | null;
  get<T>(name: string): T | null;
  /** true si quedó guardado (o no había nada que guardar); false si el almacenamiento falló (p. ej. lleno). */
  set(name: string, value: unknown): boolean;
  remove(name: string): void;
}

const keyOf = (owner: string, name: string) => `draft.${owner}.${name}`;

/** Accesor de borradores de una persona concreta. Sin dueño no hace nada. */
export function userDrafts(owner: string | null): UserDrafts {
  return {
    owner,
    get: <T>(name: string) => (owner ? localStore.get<T>(keyOf(owner, name)) : null),
    set: (name, value) => (owner ? localStore.set(keyOf(owner, name), value) : true),
    remove: (name) => {
      if (owner) localStore.remove(keyOf(owner, name));
    },
  };
}

@Injectable({ providedIn: 'root' })
export class DraftService {
  private readonly auth = inject(AuthService);

  /**
   * Borradores de la persona con sesión EN ESTE MOMENTO. La página lo pide al crearse y conserva
   * el dueño: si después cambiara la sesión, no escribe el borrador de una persona en la otra.
   */
  forCurrentUser(): UserDrafts {
    return userDrafts(this.auth.user()?.id ?? null);
  }
}
