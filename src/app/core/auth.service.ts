import { Injectable, computed, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import type { Session } from '@supabase/supabase-js';

import { environment } from '../../environments/environment';
import { ExerciseService } from './exercise.service';
import { isLegacyDraftKey, localStore } from './local-store';
import { WorkoutPresenceService } from './background/workout-presence.service';
import { SupabaseService } from './supabase.service';

export interface SignUpMetadata {
  full_name: string;
  phone?: string;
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
  private readonly catalog = inject(ExerciseService);
  private readonly presence = inject(WorkoutPresenceService);

  readonly session = signal<Session | null>(null);
  readonly user = computed(() => this.session()?.user ?? null);
  /** true cuando la persona llegó por el enlace de recuperación (evento PASSWORD_RECOVERY): debe elegir una contraseña nueva. */
  readonly recoveryMode = signal(false);

  private onRecoveryEvent: (() => void) | undefined;

  /** Se resuelve cuando ya se leyó la sesión guardada. Las guardas de ruta esperan esto. */
  readonly initialized: Promise<void>;

  constructor() {
    // Borradores de versiones anteriores, sin dueño conocido: nunca se restauran.
    for (const key of localStore.keys()) if (isLegacyDraftKey(key)) localStore.remove(key);
    // Rechazados de más de 30 días, de cualquier persona que haya usado este teléfono (N-04).
    localStore.purgeExpiredRejected();

    // supabase-js emite PASSWORD_RECOVERY con un setTimeout(0) DESPUÉS de resolver su inicialización: sin esta
    // espera, `initialized` se resolvería con recoveryMode todavía en false y el guard de /restablecer
    // rechazaría el enlace. Solo se espera si la URL trae un enlace de recuperación (con tope de tiempo).
    const recoveryEvent = urlHasRecoveryLink()
      ? new Promise<void>((resolve) => {
          this.onRecoveryEvent = resolve;
          setTimeout(resolve, RECOVERY_WAIT_MS);
        })
      : Promise.resolve();
    this.initialized = this.sb.auth
      .getSession()
      .then(({ data }) => {
        this.apply(data.session);
      })
      // Si la sesión guardada no se puede leer, la app igual arranca (modo invitado): las guardas esperan
      // esta promesa y, si rechazara, la pantalla quedaría en blanco. No se registra el error (datos de sesión).
      .catch(() => this.apply(null))
      .then(() => recoveryEvent);
    // Importante: aquí no se llama a Supabase de forma asíncrona; solo se guarda la sesión y se
    // limpia el almacenamiento local (operaciones síncronas).
    this.sb.auth.onAuthStateChange((event, session) => {
      // SIGNED_OUT sin pasar por signOut() (refresco fallido, sesión revocada o caducada): NO se borran los
      // datos locales. Los borradores (entre ellos el entrenamiento en curso), la cola y los rechazados van
      // ligados a su uid y se recuperan si vuelve a entrar la MISMA persona; si entra otra, apply() los
      // limpia. Solo el cierre explícito (signOut()) borra los datos al instante.
      if (event === 'PASSWORD_RECOVERY') {
        this.recoveryMode.set(true);
        this.onRecoveryEvent?.();
      }
      if (event === 'SIGNED_OUT') {
        this.recoveryMode.set(false);
        this.catalog.reset(); // solo memoria: la siguiente sesión vuelve a pedir el catálogo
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
   * Pide el correo de recuperación de contraseña. La respuesta es NEUTRA: no revela si el correo existe
   * (Supabase tampoco lo hace) y solo falla por causas que no dicen nada de las cuentas: sin conexión o
   * demasiados intentos. El enlace vuelve a /restablecer del mismo origen (en la APK, a la PWA pública).
   */
  async requestPasswordReset(email: string): Promise<void> {
    const address = email.trim();
    if (!address) return;
    let error: { message?: string; status?: number } | null = null;
    try {
      ({ error } = await this.sb.auth.resetPasswordForEmail(address, { redirectTo: resetRedirectUrl() }));
    } catch (e) {
      error = { message: e instanceof Error ? e.message : 'network', status: 0 };
    }
    if (
      error &&
      (!error.status || error.status === 429 || /rate limit|too many|fetch|network/i.test(error.message ?? ''))
    ) {
      throw new Error(translateAuthError(error.message || 'network'));
    }
  }

  /** Cambia la contraseña de la sesión actual (la de recuperación incluida). Mismas reglas que el registro. */
  async updatePassword(password: string): Promise<void> {
    if (!isValidPassword(password)) throw new Error(PASSWORD_RULE_MESSAGE);
    const { error } = await this.sb.auth.updateUser({ password });
    if (error) throw new Error(translateAuthError(error.message));
    this.recoveryMode.set(false);
    // Revoca las demás sesiones de la cuenta (la contraseña cambió): la actual sigue. Si falla (sin red), la
    // contraseña ya cambió y no se informa error.
    try {
      await this.sb.auth.signOut({ scope: 'others' });
    } catch {
      // nada que hacer
    }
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
    this.catalog.reset();
    // Sin sesión no hay entrenamiento en curso: libera servicio, notificaciones y wake lock (nunca lanza).
    void this.presence.stop();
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
        this.catalog.reset();
      }
      if (owner !== uid) localStore.set(OWNER_KEY, uid);
    }
    this.session.set(session);
  }
}

/** Tiempo máximo que `initialized` espera el evento PASSWORD_RECOVERY de un enlace de recuperación. */
const RECOVERY_WAIT_MS = 3000;

/**
 * ¿La URL actual es el destino de un enlace de recuperación (flujo PKCE: `/restablecer?code=…`)?
 * Solo en esa ruta: un `?code=` en cualquier otra parte no hace esperar a `initialized`.
 */
function urlHasRecoveryLink(): boolean {
  if (typeof window === 'undefined') return false;
  const { pathname, search } = window.location;
  return /\/restablecer\/?$/.test(pathname) && /[?&]code=/.test(search);
}

const PASSWORD_RULE_MESSAGE = 'La contraseña debe tener al menos 8 caracteres, con letras y números.';

/** Mínimo 8 caracteres, con letras y dígitos (igual que el registro y que Supabase Auth: letters_digits). */
export function isValidPassword(password: string): boolean {
  return password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);
}

/** Ruta /restablecer del origen actual; en la APK (origen interno) la URL pública de la PWA. */
export function resetRedirectUrl(): string | undefined {
  const base = Capacitor.isNativePlatform() ? environment.publicAppUrl : window.location.origin;
  return base ? `${base.replace(/\/+$/, '')}/restablecer` : undefined;
}

/** Traduce los mensajes de error más comunes de Supabase Auth. */
export function translateAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('already registered') || m.includes('already been registered'))
    return 'No pudimos crear la cuenta. Si ya tienes una, inicia sesión o recupera tu contraseña.';
  if (m.includes('invalid login credentials')) return 'Correo o contraseña incorrectos.';
  if (m.includes('email not confirmed')) return 'Debes confirmar tu correo antes de entrar.';
  if (m.includes('rate limit') || m.includes('too many'))
    return 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';
  if (m.includes('different from the old') || m.includes('same_password') || m.includes('same password'))
    return 'La nueva contraseña debe ser distinta de la anterior.';
  if (m.includes('password')) return 'La contraseña debe tener al menos 8 caracteres, con letras y números.';
  if (m.includes('fetch') || m.includes('network')) return 'No se pudo conectar. Revisa tu internet.';
  return 'Ocurrió un error. Inténtalo de nuevo.';
}
