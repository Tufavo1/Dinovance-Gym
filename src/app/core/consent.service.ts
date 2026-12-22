import { Injectable, Injector, inject, signal } from '@angular/core';

import { AuthService } from './auth.service';
import { DraftService } from './drafts.service';
import { PRIVACY_POLICY_VERSION } from './privacy-policy-version';
import { ProfileService } from './profile.service';
import { SupabaseService } from './supabase.service';
import { WorkoutService } from './workout.service';

/** Estado de los consentimientos de la persona con sesión (RPC `my_consent_status`, migración 033). */
export interface ConsentStatus {
  /** Última versión de la política aceptada, o null si nunca la aceptó. */
  policyVersion: string | null;
  /** Cuándo la aceptó (fecha del servidor, ISO). */
  policyAcceptedAt: string | null;
  /** Consentimiento vigente para guardar datos de salud. */
  healthConsent: boolean;
  /** Fecha del servidor del consentimiento vigente (null si no hay). */
  healthConsentAt: string | null;
  /** Versión de la política con la que dio el consentimiento vigente (null en consentimientos anteriores a la 033). */
  healthConsentVersion: string | null;
  /** Cuándo retiró el consentimiento (null si nunca lo retiró o si volvió a darlo). */
  healthWithdrawnAt: string | null;
}

export type ConsentErrorCode = 'sin_sesion' | 'invalido' | 'desconocido';

export class ConsentError extends Error {
  constructor(
    readonly errorCode: ConsentErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ConsentError';
  }
}

/** Traduce un error de PostgREST (SQLSTATE) a un error con mensaje en español. */
export function toConsentError(error: unknown): ConsentError {
  if (error instanceof ConsentError) return error;
  switch ((error as { code?: unknown } | null | undefined)?.code) {
    case '42501':
      return new ConsentError('sin_sesion', 'Inicia sesión para continuar.', { cause: error });
    case '22023':
      return new ConsentError('invalido', 'La versión de la política no es válida.', { cause: error });
    default:
      return new ConsentError('desconocido', 'No se pudo completar. Revisa tu internet.', { cause: error });
  }
}

/** true si la versión aceptada difiere de la vigente (incluye no haber aceptado nunca). */
export function policyNeedsAcceptance(accepted: string | null, current: string = PRIVACY_POLICY_VERSION): boolean {
  return accepted !== current;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/**
 * Aceptación de la política de privacidad y retiro del consentimiento de datos de salud. Las fechas y el historial
 * los pone el servidor: este servicio no envía ninguna fecha. Solo para quien tiene cuenta (el invitado no guarda nada).
 */
@Injectable({ providedIn: 'root' })
export class ConsentService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly profile = inject(ProfileService);
  private readonly drafts = inject(DraftService);
  // Perezoso: solo hace falta al retirar el permiso; así no se crea la cola offline al construir este servicio.
  private readonly injector = inject(Injector);

  /** Último estado leído o cambiado (null hasta la primera lectura o sin sesión). */
  readonly current = signal<ConsentStatus | null>(null);

  /** Lee el estado de consentimientos de la persona con sesión. */
  async status(): Promise<ConsentStatus> {
    this.requireUid();
    const { data, error } = await this.sb.rpc('my_consent_status');
    if (error) throw toConsentError(error);
    const d = (data ?? {}) as Record<string, unknown>;
    const s: ConsentStatus = {
      policyVersion: str(d['policy_version']),
      policyAcceptedAt: str(d['policy_accepted_at']),
      healthConsent: d['health_consent'] === true,
      healthConsentAt: str(d['health_consent_at']),
      healthConsentVersion: str(d['health_consent_version']),
      healthWithdrawnAt: str(d['health_withdrawn_at']),
    };
    this.current.set(s);
    return s;
  }

  /** true si la persona con sesión aún no aceptó la versión vigente. Sin sesión (invitado): false. */
  async needsPolicyAcceptance(): Promise<boolean> {
    if (!this.auth.user()?.id) return false;
    const s = await this.status();
    return policyNeedsAcceptance(s.policyVersion);
  }

  /** Registra la aceptación de la versión vigente (el servidor pone la fecha). Idempotente. Devuelve la fecha ISO. */
  async acceptPolicy(): Promise<string> {
    this.requireUid();
    const { data, error } = await this.sb.rpc('accept_privacy_policy', { p_version: PRIVACY_POLICY_VERSION });
    if (error) throw toConsentError(error);
    await this.status();
    return String(data);
  }

  /**
   * Retira el consentimiento y borra en el servidor los datos de salud (RPC `withdraw_health_consent`): lesiones,
   * condiciones, embarazo, notas médicas, sueño, estrés, fase nutricional, autorizaciones y molestias registradas.
   * No borra la cuenta, rutinas ni historial. Después recarga el perfil (la app vuelve a pedir el cuestionario porque
   * `consent_health_data` queda en falso) y borra el borrador local del cuestionario. Devuelve la fecha ISO del retiro.
   */
  async withdrawHealthConsent(): Promise<string> {
    this.requireUid();
    const drafts = this.drafts.forCurrentUser();
    // Antes de la RPC: un envío de la cola que llegara entre medias guardaría molestias después del retiro.
    this.injector.get(WorkoutService).clearHealthDataFromPending();
    const { data, error } = await this.sb.rpc('withdraw_health_consent');
    if (error) throw toConsentError(error);
    drafts.remove('onboarding');
    await this.profile.load(true);
    await this.status();
    return String(data);
  }

  private requireUid(): string {
    const uid = this.auth.user()?.id;
    if (!uid) throw new ConsentError('sin_sesion', 'Inicia sesión para continuar.');
    return uid;
  }
}
