import { Injectable, inject, signal } from '@angular/core';

import { AuthService } from './auth.service';
import type { EffortScale } from './training/effort-scale';
import type { HealthInput, HealthProfile, InjuryDraft, InjuryRecord, Profile, TrainingMode } from './models';
import { PRIVACY_POLICY_VERSION } from './privacy-policy-version';
import { SupabaseService } from './supabase.service';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  readonly profile = signal<Profile | null>(null);
  readonly health = signal<HealthProfile | null>(null);
  readonly injuries = signal<InjuryRecord[]>([]);

  private loadedFor: string | null = null;

  /** Carga perfil y datos de salud del usuario con sesión. Lanza error si falla la red o la base. */
  async load(force = false): Promise<void> {
    const uid = this.auth.user()?.id;
    if (!uid) {
      this.reset();
      return;
    }
    if (!force && this.loadedFor === uid) return;

    const [p, h, inj] = await Promise.all([
      this.sb.from('profiles').select('*').eq('id', uid).maybeSingle(),
      this.sb.from('health_profiles').select('*').eq('user_id', uid).maybeSingle(),
      this.sb.from('injury_records').select('id,body_area,kind,year,status,description').eq('user_id', uid),
    ]);
    if (p.error) throw p.error;
    if (h.error) throw h.error;
    if (inj.error) throw inj.error;

    this.profile.set(p.data as Profile | null);
    this.health.set(h.data as HealthProfile | null);
    this.injuries.set((inj.data ?? []) as InjuryRecord[]);
    this.loadedFor = uid;
  }

  isOnboarded(): boolean {
    const h = this.health();
    return (
      !!h &&
      h.consent_health_data &&
      !!h.experience &&
      !!h.goal &&
      !!h.last_trained &&
      (h.training_styles?.length ?? 0) > 0
    );
  }

  /**
   * Guarda el cuestionario de salud y reemplaza la lista de lesiones/cirugías en UNA transacción
   * (RPC save_onboarding): o queda todo guardado o nada. El dueño lo fija el servidor con la
   * sesión (auth.uid()); el cliente nunca envía un user_id.
   */
  async saveOnboarding(health: HealthInput, injuries: InjuryDraft[]): Promise<void> {
    if (!this.auth.user()?.id) throw new Error('Sin sesión');
    // Al dar el consentimiento de salud se envía la versión vigente de la política; la fecha la pone el servidor.
    const payload: HealthInput = health.consent_health_data
      ? { ...health, consent_health_version: health.consent_health_version ?? PRIVACY_POLICY_VERSION }
      : health;
    const { error } = await this.sb.rpc('save_onboarding', {
      p_health: payload,
      p_injuries: injuries.map((i) => ({
        body_area: i.body_area,
        kind: i.kind,
        year: i.year,
        status: i.status,
        description: i.description.trim() || null,
      })),
    });
    if (error) throw error;
    await this.load(true);
  }

  /** Guarda el equipo disponible de un lugar sin tocar el resto del cuestionario. */
  async saveEquipment(place: string, gear: string[]): Promise<void> {
    const uid = this.auth.user()?.id;
    const h = this.health();
    if (!uid || !h) throw new Error('Sin perfil');
    const next = { ...(h.place_equipment ?? {}), [place]: gear };
    const { error } = await this.sb.from('health_profiles').update({ place_equipment: next }).eq('user_id', uid);
    if (error) throw error;
    this.health.set({ ...h, place_equipment: next });
  }

  /**
   * Cambia el modo de entrenamiento (básico / avanzado). Actualiza SOLO esa columna: no toca rutinas,
   * historial ni el resto del perfil. RLS limita la fila a la persona con sesión.
   */
  async setTrainingMode(mode: TrainingMode): Promise<void> {
    const uid = this.auth.user()?.id;
    const h = this.health();
    if (!uid || !h) throw new Error('Sin perfil');
    if (mode !== 'basico' && mode !== 'avanzado') throw new Error('Modo no válido');
    const { error } = await this.sb.from('health_profiles').update({ training_mode: mode }).eq('user_id', uid);
    if (error) throw error;
    this.health.set({ ...h, training_mode: mode });
  }

  /**
   * Cambia la escala con la que se ve y registra el esfuerzo (RIR o RPE). Actualiza SOLO esa columna; lo que se
   * guarda en cada serie sigue siendo el RIR entero. RLS limita la fila a la persona con sesión.
   */
  async setEffortScale(scale: EffortScale): Promise<void> {
    const uid = this.auth.user()?.id;
    const h = this.health();
    if (!uid || !h) throw new Error('Sin perfil');
    if (scale !== 'rir' && scale !== 'rpe') throw new Error('Escala no válida');
    const { error } = await this.sb.from('health_profiles').update({ effort_scale: scale }).eq('user_id', uid);
    if (error) throw error;
    this.health.set({ ...h, effort_scale: scale });
  }

  /** Corrige los datos personales que usa el generador (edad, peso y estatura). */
  async savePersonal(data: {
    birth_date: string | null;
    weight_kg: number | null;
    height_cm: number | null;
  }): Promise<void> {
    const uid = this.auth.user()?.id;
    if (!uid) throw new Error('Sin sesión');
    const { error } = await this.sb.from('profiles').update(data).eq('id', uid);
    if (error) throw error;
    await this.load(true);
  }

  reset(): void {
    this.profile.set(null);
    this.health.set(null);
    this.injuries.set([]);
    this.loadedFor = null;
  }
}
