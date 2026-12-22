import { Injectable, inject } from '@angular/core';

import { toOwnExerciseError } from './own-exercises/own-exercise-errors';
import { SupabaseService } from './supabase.service';

export interface PartnerLink {
  link_id: string;
  /** null mientras la invitación que YO envié está pendiente (no se revela quién es hasta que acepte). */
  partner_user_id: string | null;
  /** Mientras la invitación que envié está pendiente: 'Invitación pendiente'. */
  partner_name: string;
  status: 'pendiente' | 'aceptada';
  i_invited: boolean;
  i_share: boolean;
  partner_shares: boolean;
  /**
   * Solo en la invitación ENTRANTE pendiente: correo de quien invita, enmascarado por el servidor ('an***@e***.cl').
   * Sirve para distinguir a dos cuentas con el mismo nombre. En el resto de los vínculos es null.
   */
  partner_email_masked: string | null;
}

export interface PartnerSummary {
  available: boolean;
  /** Por qué no hay resumen: sin vínculo aceptado, o la otra persona no lo comparte. */
  reason?: 'sin_vinculo' | 'no_comparte';
  weeks?: { week_start: string; sessions: number; minutes: number; effective_sets: number }[];
  muscle_sets?: Record<string, number>;
}

export interface ShareOffer {
  id: string;
  from_user: string;
  to_user: string;
  routine_name: string;
  status: 'pendiente' | 'aceptada' | 'rechazada';
  created_at: string;
  decided_at: string | null;
  accepted_routine_id: string | null;
}

export interface ShareOffers {
  /** Ofertas pendientes dirigidas a mí. */
  received: ShareOffer[];
  /** Ofertas que envié (cualquier estado). */
  sent: ShareOffer[];
}

export interface AcceptedShare {
  routine_id: string;
  /** Ejercicios que no se copiaron por tus restricciones de seguridad (solo código, sin detalles privados). */
  skipped: { exercise_id: string; code: string }[];
}

/**
 * Vínculo opcional entre los dos perfiles. Solo sirve para compartir una rutina (se envía una
 * oferta con la estructura, sin cargas, que la otra persona acepta o rechaza) y para ver un resumen agregado si la otra persona lo permite.
 * Ninguna función devuelve pesos, repeticiones ni series de la otra persona, y nada de esto
 * alimenta las recomendaciones: cada progresión usa solo los registros propios.
 */
@Injectable({ providedIn: 'root' })
export class PartnerService {
  private readonly sb = inject(SupabaseService).client;

  /**
   * Vínculos de la persona: primero el aceptado y luego las invitaciones (recibidas y enviadas) vigentes,
   * la más nueva primero. Las invitaciones caducan a los 7 días.
   */
  async links(): Promise<PartnerLink[]> {
    const { data, error } = await this.sb.rpc('my_partner_v2');
    if (error) throw error;
    return (data ?? []) as PartnerLink[];
  }

  async invite(email: string): Promise<void> {
    const { error } = await this.sb.rpc('invite_partner', { p_email: email.trim() });
    if (error) throw error;
  }

  async respond(linkId: string, accept: boolean): Promise<void> {
    const { error } = await this.sb.rpc('respond_partner', { p_link_id: linkId, p_accept: accept });
    if (error) throw error;
  }

  async setSharing(share: boolean): Promise<void> {
    const { error } = await this.sb.rpc('set_partner_sharing', { p_share: share });
    if (error) throw error;
  }

  async unlink(linkId: string): Promise<void> {
    const { error } = await this.sb.from('partner_links').delete().eq('id', linkId);
    if (error) throw error;
  }

  /** Crea una oferta para la pareja (no escribe en su cuenta). Devuelve el id de la oferta. */
  async shareRoutine(routineId: string): Promise<string> {
    const { data, error } = await this.sb.rpc('share_routine_with_partner', { p_routine_id: routineId });
    // DG001: la rutina trae ejercicios propios 'personal'. exerciseIds lista cuáles hay que pasar a 'pareja'.
    if (error?.code === 'DG001') throw toOwnExerciseError(error);
    if (error) throw error;
    return data as string;
  }

  /** Ofertas recibidas pendientes y ofertas enviadas. La lectura la acota RLS a las propias. */
  async offers(): Promise<ShareOffers> {
    const { data, error } = await this.sb
      .from('routine_share_offers')
      .select('id, from_user, to_user, routine_name, status, created_at, decided_at, accepted_routine_id')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    const rows = (data ?? []) as ShareOffer[];
    const me = (await this.sb.auth.getUser()).data.user?.id;
    return {
      received: rows.filter((o) => o.to_user === me && o.status === 'pendiente'),
      sent: rows.filter((o) => o.from_user === me),
    };
  }

  async acceptOffer(offerId: string): Promise<AcceptedShare> {
    const { data, error } = await this.sb.rpc('accept_routine_share', { p_offer_id: offerId });
    if (error) throw error;
    return data as AcceptedShare;
  }

  async declineOffer(offerId: string): Promise<void> {
    const { error } = await this.sb.rpc('decline_routine_share', { p_offer_id: offerId });
    if (error) throw error;
  }

  async summary(weeks = 8): Promise<PartnerSummary> {
    const { data, error } = await this.sb.rpc('partner_weekly_summary', { p_weeks: weeks });
    if (error) throw error;
    return data as PartnerSummary;
  }
}
