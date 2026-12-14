import { Injectable, computed, effect, inject } from '@angular/core';

import { AuthService } from './auth.service';
import { localStore } from './local-store';
import type { TrainingMode } from './models';
import { ProfileService } from './profile.service';
import { isTrainingMode, visibilityFor } from './training/training-mode';

const cacheKey = (uid: string) => `training-mode.${uid}`;

/**
 * Modo de entrenamiento de la persona con sesión y qué muestra la interfaz en cada modo. Las pantallas
 * leen estas señales y nunca comparan el modo. Toda la lógica de visibilidad vive en
 * `training/training-mode.ts` (funciones puras).
 *
 * Mientras el perfil no ha cargado (o no hay conexión) se usa el último modo guardado en este teléfono
 * (localStorage con prefijo `avanza.`, ligado al uid y borrado al cerrar sesión; solo guarda la palabra
 * 'basico' o 'avanzado', nunca tokens). Si tampoco hay ese dato, 'avanzado': muestra todo, así que a una
 * persona existente no se le oculta nada (los perfiles anteriores a la migración 026 quedaron en 'avanzado').
 * El costo es un breve parpadeo de la vista avanzada para quien está en básico y nunca abrió la app en este
 * teléfono; `loaded` permite a la pantalla esperar si lo prefiere.
 */
@Injectable({ providedIn: 'root' })
export class TrainingModeService {
  private readonly profiles = inject(ProfileService);
  private readonly auth = inject(AuthService);

  /** true cuando el modo viene del perfil (no del respaldo local ni del valor por defecto). */
  readonly loaded = computed(() => this.profiles.health() !== null);

  private readonly cached = computed<TrainingMode | null>(() => {
    const uid = this.auth.user()?.id;
    const v = uid ? localStore.get<unknown>(cacheKey(uid)) : null;
    return isTrainingMode(v) ? v : null;
  });

  readonly mode = computed<TrainingMode>(() => this.profiles.health()?.training_mode ?? this.cached() ?? 'avanzado');
  readonly isBasic = computed(() => this.mode() === 'basico');
  readonly isAdvanced = computed(() => this.mode() === 'avanzado');
  readonly visibility = computed(() => visibilityFor(this.mode()));

  readonly showRir = computed(() => this.visibility().showRir);
  readonly showRpe = computed(() => this.visibility().showRpe);
  readonly showOneRm = computed(() => this.visibility().showOneRm);
  readonly showSetKinds = computed(() => this.visibility().showSetKinds);
  readonly showLoadPct = computed(() => this.visibility().showLoadPct);
  readonly showWeeklyVolume = computed(() => this.visibility().showWeeklyVolume);
  readonly showFullReport = computed(() => this.visibility().showFullReport);
  readonly effortInput = computed(() => this.visibility().effortInput);
  readonly sessionFeel = computed(() => this.visibility().sessionFeel);
  readonly manualAdvancedFields = computed(() => this.visibility().manualAdvancedFields);
  readonly ownExerciseFullForm = computed(() => this.visibility().ownExerciseFullForm);
  readonly loadAdvice = computed(() => this.visibility().loadAdvice);

  constructor() {
    // Respaldo sin conexión: recuerda el último modo leído del perfil.
    effect(() => {
      const uid = this.auth.user()?.id;
      const h = this.profiles.health();
      if (uid && h && isTrainingMode(h.training_mode)) localStore.set(cacheKey(uid), h.training_mode);
    });
  }

  /** Cambia el modo (solo esa columna). Lanza el error de la base si falla. */
  setMode(mode: TrainingMode): Promise<void> {
    return this.profiles.setTrainingMode(mode);
  }
}
