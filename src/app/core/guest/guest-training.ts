/**
 * Fuentes EN MEMORIA para entrenar como invitado con la misma página de entrenamiento que un registrado.
 *
 * La página pide sus datos a servicios que hablan con la cuenta (rutina activa, historial, adaptación, perfil, catálogo).
 * La ruta `/invitado` los sustituye con `GUEST_TRAINING_PROVIDERS`: la página no cambia y la cuenta no se toca.
 * Nada de lo de aquí escribe en el servidor, en el almacenamiento del navegador ni en la cola sin conexión.
 */
import { Injectable, computed, inject, signal, type Provider } from '@angular/core';

import { AdaptationService } from '../adaptation.service';
import { ExerciseService } from '../exercise.service';
import { GuestModeService } from '../guest-mode.service';
import type { Alternative } from '../routine/generator';
import type { HealthProfile, InjuryRecord, Profile } from '../models';
import { OneRmService, type OneRm } from '../one-rm.service';
import { ProfileService } from '../profile.service';
import { ProgressionService } from '../progression.service';
import { RoutineService, type StoredRoutine } from '../routine.service';
import { TrainingModeService } from '../training-mode.service';
import type { LoadSettings } from '../progression/load-units';
import type { ExerciseSession } from '../progression/progression';
import type { PlannedExercise } from '../engine/session-plan';
import { WorkoutService } from '../workout.service';

/** Catálogo del invitado: los ejercicios aprobados que entrega `guest_catalog_*`, sin ejercicios propios. */
@Injectable()
export class GuestExerciseService extends ExerciseService {
  private readonly guest = inject(GuestModeService);
  private loadedFrom: unknown = null;

  override async ensureLoaded(): Promise<void> {
    const catalog = await this.guest.ensureCatalog();
    if (this.loadedFrom === catalog) return;
    this.loadedFrom = catalog;
    this.exercises.set(catalog.exercises);
    this.areaMuscles.set(catalog.areaMuscles);
    this.contraindications.set(catalog.contraindications);
  }
}

/** Perfil temporal: el del cuestionario. Sin lectura ni escritura de datos de cuenta. */
@Injectable()
export class GuestProfileService {
  private readonly guest = inject(GuestModeService);
  readonly profile = signal<Profile | null>(null).asReadonly();
  readonly health = computed<HealthProfile | null>(() => this.guest.health());
  readonly injuries = computed<InjuryRecord[]>(() => this.guest.injuries());

  async load(): Promise<void> {
    // Nada que cargar: todo está en memoria.
  }
}

/** La rutina elegida, armada por `GuestModeService.select`. Sin cambios de ejercicio (se guardarían en la cuenta). */
@Injectable()
export class GuestRoutineSource {
  private readonly guest = inject(GuestModeService);

  async loadActive(): Promise<{ routine: StoredRoutine | null; offline: boolean }> {
    return { routine: this.guest.selected()?.routine ?? null, offline: false };
  }

  async alternatives(): Promise<Alternative[]> {
    return [];
  }

  async swapExercise(): Promise<void> {
    throw new Error('Necesitas una cuenta');
  }
}

/** Fin de la sesión: no se guarda en ningún lado. El resumen lo muestra la propia página, una sola vez. */
@Injectable()
export class GuestWorkoutSink {
  async saveSession(): Promise<'saved' | 'pending'> {
    return 'saved';
  }
}

/** Sin historial, sin configuración de carga guardada y sin cargas rechazadas: la persona parte de cero. */
@Injectable()
export class GuestProgressionSource {
  async sessions(): Promise<Map<string, ExerciseSession[]>> {
    return new Map();
  }
  async loadSettings(): Promise<Map<string, LoadSettings>> {
    return new Map();
  }
  async rejectedLoads(): Promise<Map<string, number>> {
    return new Map();
  }
  /** La unidad elegida vale mientras dura la pantalla (la página la conserva); nada se guarda. */
  async saveSettings(): Promise<void> {
    // en memoria de la página
  }
}

@Injectable()
export class GuestAdaptationSource {
  async planFor(): Promise<Map<string, PlannedExercise>> {
    return new Map();
  }
  async syncDecisions(): Promise<void> {
    // Sin historial no hay decisiones que calcular.
  }
}

@Injectable()
export class GuestOneRmSource {
  async latestMap(): Promise<Map<string, OneRm>> {
    return new Map();
  }
}

/** Proveedores de la ruta `/invitado`: cada servicio de cuenta se reemplaza por su fuente en memoria. */
export const GUEST_TRAINING_PROVIDERS: Provider[] = [
  GuestExerciseService,
  GuestProfileService,
  GuestRoutineSource,
  GuestWorkoutSink,
  GuestProgressionSource,
  GuestAdaptationSource,
  GuestOneRmSource,
  { provide: ExerciseService, useExisting: GuestExerciseService },
  { provide: ProfileService, useExisting: GuestProfileService },
  { provide: RoutineService, useExisting: GuestRoutineSource },
  { provide: WorkoutService, useExisting: GuestWorkoutSink },
  { provide: ProgressionService, useExisting: GuestProgressionSource },
  { provide: AdaptationService, useExisting: GuestAdaptationSource },
  { provide: OneRmService, useExisting: GuestOneRmSource },
  // Modo de entrenamiento: se calcula con el perfil temporal (modo básico), no con el de una cuenta.
  { provide: TrainingModeService, useClass: TrainingModeService },
];
