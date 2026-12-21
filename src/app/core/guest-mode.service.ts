import { Injectable, Injector, computed, effect, inject, signal } from '@angular/core';

import { AuthService } from './auth.service';
import { WorkoutPresenceService } from './background/workout-presence.service';
import {
  GUEST_ANSWERS_DEFAULT,
  buildGuestRoutine,
  guestGear,
  guestHealth,
  guestInjuries,
  type GuestAnswers,
  type GuestBuild,
  type GuestSource,
} from './guest/guest-profile';
import { GuestDataService, type GuestCatalog, type GuestPublication } from './guest-data.service';

/** Aviso corto cuando un invitado intenta abrir algo que es solo para quien tiene cuenta. */
export const GUEST_NEEDS_ACCOUNT = 'Necesitas una cuenta';

/**
 * Estado del modo invitado. Vive SOLO EN MEMORIA: no usa localStorage, sessionStorage, IndexedDB, borradores ni la
 * cola sin conexión. Si se recarga la app, el invitado vuelve a la pantalla de entrada (es lo esperado).
 *
 * El invitado entra SIN sesión: las funciones `guest_*` de la base fallan si hay una sesión iniciada (42501), así que
 * `start()` cierra cualquier sesión local antes de empezar. `exit()` borra todo lo guardado aquí.
 */
@Injectable({ providedIn: 'root' })
export class GuestModeService {
  // Se piden al usarse: así esta clase se puede inyectar en una guarda sin arrastrar el cliente de Supabase.
  private readonly injector = inject(Injector);

  readonly active = signal(false);
  readonly answers = signal<GuestAnswers | null>(null);
  /** Mensaje corto para mostrar en la pantalla de inicio del invitado (una vez). */
  readonly notice = signal<string | null>(null);
  /** Rutina que se está viendo o entrenando. */
  readonly selected = signal<GuestBuild | null>(null);

  /** Cuestionario temporal ya respondido. */
  readonly profiled = computed(() => this.answers() !== null);
  readonly health = computed(() => {
    const a = this.answers();
    return a ? guestHealth(a) : null;
  });
  readonly injuries = computed(() => {
    const a = this.answers();
    return a ? guestInjuries(a) : [];
  });
  readonly gear = computed(() => {
    const a = this.answers();
    return a ? guestGear(a) : [];
  });

  constructor() {
    // Si aparece una sesión real mientras el invitado está activo (enlace de recuperación, otra pestaña,
    // SIGNED_IN), se sale del modo invitado y se borra lo temporal. AuthService solo se lee mientras está activo.
    effect(() => {
      if (this.active() && this.injector.get(AuthService).session()) this.exit();
    });
  }

  private catalogPromise: Promise<GuestCatalog> | null = null;
  private publicationsPromise: Promise<GuestPublication[]> | null = null;

  /** Entra al modo invitado, sin sesión y sin datos anteriores. */
  async start(): Promise<void> {
    const auth = this.injector.get(AuthService);
    if (auth.session()) await auth.signOut();
    this.clear();
    this.active.set(true);
  }

  /** Sale del modo invitado y borra todo (respuestas, catálogo, publicaciones y rutina en curso). */
  exit(): void {
    void this.injector.get(WorkoutPresenceService).stop();
    this.clear();
    this.active.set(false);
  }

  setAnswers(answers: GuestAnswers): void {
    this.answers.set({ ...GUEST_ANSWERS_DEFAULT, ...answers, injuryAreas: [...answers.injuryAreas] });
    this.selected.set(null);
  }

  /** Catálogo aprobado, una sola lectura por visita. Si falla, la siguiente llamada lo intenta de nuevo. */
  ensureCatalog(): Promise<GuestCatalog> {
    if (!this.catalogPromise) {
      const p = this.injector.get(GuestDataService).loadCatalog();
      this.catalogPromise = p;
      p.catch(() => {
        if (this.catalogPromise === p) this.catalogPromise = null;
      });
    }
    return this.catalogPromise;
  }

  ensurePublications(): Promise<GuestPublication[]> {
    if (!this.publicationsPromise) {
      const p = this.injector.get(GuestDataService).listAllPublications();
      this.publicationsPromise = p;
      p.catch(() => {
        if (this.publicationsPromise === p) this.publicationsPromise = null;
      });
    }
    return this.publicationsPromise;
  }

  /** Vuelve a pedir las publicaciones (al tirar para refrescar). */
  refreshPublications(): Promise<GuestPublication[]> {
    this.publicationsPromise = null;
    return this.ensurePublications();
  }

  /** Arma la rutina con el cuestionario actual, la deja como la elegida y la devuelve. */
  async select(source: GuestSource): Promise<GuestBuild> {
    const answers = this.answers();
    if (!answers) throw new Error('Falta el cuestionario');
    const build = buildGuestRoutine(source, await this.ensureCatalog(), answers);
    this.selected.set(build);
    return build;
  }

  private clear(): void {
    this.answers.set(null);
    this.notice.set(null);
    this.selected.set(null);
    this.catalogPromise = null;
    this.publicationsPromise = null;
  }
}
