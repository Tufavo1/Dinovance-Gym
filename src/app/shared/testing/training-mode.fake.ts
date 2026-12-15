import { signal } from '@angular/core';

import type { TrainingMode } from '../../core/models';
import { TrainingModeService } from '../../core/training-mode.service';
import { visibilityFor } from '../../core/training/training-mode';

/**
 * Doble de `TrainingModeService` para las pruebas de pantallas: mismas señales, calculadas con las funciones
 * puras reales (`visibilityFor`), sin perfil ni sesión. `setMode` es el que se pase (por defecto, no hace nada).
 */
export function fakeTrainingMode(mode: TrainingMode, setMode: (m: TrainingMode) => Promise<void> = async () => {}) {
  const v = visibilityFor(mode);
  const modeSig = signal<TrainingMode>(mode);
  return {
    mode: modeSig,
    isBasic: signal(mode === 'basico'),
    isAdvanced: signal(mode === 'avanzado'),
    loaded: signal(true),
    visibility: signal(v),
    showRir: signal(v.showRir),
    showRpe: signal(v.showRpe),
    showOneRm: signal(v.showOneRm),
    showSetKinds: signal(v.showSetKinds),
    showLoadPct: signal(v.showLoadPct),
    showWeeklyVolume: signal(v.showWeeklyVolume),
    showFullReport: signal(v.showFullReport),
    effortInput: signal(v.effortInput),
    sessionFeel: signal(v.sessionFeel),
    manualAdvancedFields: signal(v.manualAdvancedFields),
    ownExerciseFullForm: signal(v.ownExerciseFullForm),
    loadAdvice: signal(v.loadAdvice),
    setMode,
  };
}

/** Proveedor para `TestBed.configureTestingModule({ providers: [...] })`. */
export const trainingModeProvider = (mode: TrainingMode, setMode?: (m: TrainingMode) => Promise<void>) => ({
  provide: TrainingModeService,
  useValue: fakeTrainingMode(mode, setMode),
});
