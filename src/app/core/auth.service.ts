import { Injectable, computed, inject, signal } from '@angular/core';
import type { Session } from '@supabase/supabase-js';

import { isLegacyDraftKey, localStore } from './local-store';
import { SupabaseService } from './supabase.service';

export interface SignUpMetadata {
  full_name: string;
  phone: string;
  birth_date: string;
  gender: string;
  weight_kg: number;
  height_cm: number;
  country: string;
}

/** Última persona que tuvo sesión en este teléfono (para limpiar si entra otra). */
const OWNER_KEY = 'session-owner';

export interface SignOutResult {
  /** true si además se revocó la sesión en el servidor; false si no hubo red (la local ya no existe). */
  revokedOnServer: boolean;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly sb = inject(SupabaseService).client;

  readonly session = signal<Session | null>(null);
  readonly user = computed(() => this.session()?.user ?? null);

  /** Se resuelve cuando ya se leyó la sesión guardada. Las guardas de ruta esperan esto. */
  readonly initialized: Promise<void>;

  constructor() {
    // Borradores de versiones anteriores, sin dueño conocido: nunca se restauran.
    for (const key of localStore.keys()) if (isLegacyDraftKey(key)) localStore.remove(key);
    // Rechazados de más de 30 días, de cualquier persona que haya usado este teléfono (N-04).
    localStore.purgeExpiredRejected();

    this.initialized = this.sb.auth.getSession().then(({ data }) => {
      this.apply(data.session);
    });
    // Importante: aquí no se llama a Supabase de forma asíncrona; solo se guarda la sesión y se
    // limpia el almacenamiento local (operaciones síncronas).
    this.sb.auth.onAuthStateChange((event, session) => {
      // La sesión terminó sin pasar por signOut() (caducó, se cerró en otra pestaña…): mismos
      // datos que se borran al cerrar sesión. Los entrenamientos pendientes se conservan.
      if (event === 'SIGNED_OUT') {
        localStore.clearRejected(localStore.get<string>(OWNER_KEY) ?? this.session()?.user?.id);
        localStore.clearUserData();
      }
      this.apply(session);
    });
  }

  async signUp(email: string, password: string, metadata: SignUpMetadata) {
    const result = await this.sb.auth.signUp({ email, password, options: { data: metadata } });
    if (result.data.session) this.apply(result.data.session);
    return result;
  }

  async signIn(email: string, password: string) {
    const result = await this.sb.auth.signInWithPassword({ email, password });
    if (result.data.session) this.apply(result.data.session);
    return result;
  }

  /**
   * Cierra sesión en dos pasos:
   *  1. LOCAL e inmediato, sin depender de la red: la app queda sin sesión, se borra la sesión
   *     guardada (no reaparece al reiniciar) y los datos personales del teléfono. Los
   *     entrenamientos pendientes se conservan ligados a su dueño y solo se envían cuando ESA
   *     persona vuelva a entrar.
   *  2. Revocación en el servidor, si hay red (`scope: 'local'` revoca solo esta sesión).
   *
   * Etapa 1 (sesión en un Worker con cookie HttpOnly): el paso 1 sumará un bloqueo local
   * persistente y el paso 2 pasará a una revocación diferida en el servidor que se reintenta
   * al volver la red. La firma no cambia.
   */
  async signOut(): Promise<SignOutResult> {
    // Los rechazados de esta persona se borran; los pendientes de envío se conservan (ver clearUserData).
    localStore.clearRejected(this.session()?.user?.id ?? localStore.get<string>(OWNER_KEY));
    this.session.set(null);
    localStore.clearUserData();
    try {
      // supabase-js borra la sesión guardada ANTES de pedir la revocación: sin red, el teléfono
      // igualmente queda sin sesión y solo falla la revocación en el servidor.
      const { error } = await this.sb.auth.signOut({ scope: 'local' });
      return { revokedOnServer: !error };
    } catch {
      return { revokedOnServer: false };
    } finally {
      this.session.set(null);
    }
  }

  /** Aplica una sesión; si es de otra persona que la anterior, limpia primero los datos locales. */
  private apply(session: Session | null): void {
    const uid = session?.user?.id ?? null;
    if (uid) {
      const owner = localStore.get<string>(OWNER_KEY);
      if (owner && owner !== uid) {
        localStore.clearRejected(owner);
        localStore.clearUserData();
      }
      if (owner !== uid) localStore.set(OWNER_KEY, uid);
    }
    this.session.set(session);
  }
}

/** Traduce los mensajes de error más comunes de Supabase Auth. */
export function translateAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('already registered') || m.includes('already been registered'))
    return 'Ese correo ya está registrado. Prueba iniciando sesión.';
  if (m.includes('invalid login credentials')) return 'Correo o contraseña incorrectos.';
  if (m.includes('email not confirmed')) return 'Debes confirmar tu correo antes de entrar.';
  if (m.includes('rate limit') || m.includes('too many'))
    return 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';
  if (m.includes('password')) return 'La contraseña debe tener al menos 8 caracteres, con letras y números.';
  if (m.includes('fetch') || m.includes('network')) return 'No se pudo conectar. Revisa tu internet.';
  return 'Ocurrió un error. Inténtalo de nuevo.';
}
