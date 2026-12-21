import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { GuestModeService } from '../guest-mode.service';
import { GuestDataService, type GuestCatalog } from '../guest-data.service';
import { AuthService } from '../auth.service';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import { GUEST_ANSWERS_DEFAULT } from './guest-profile';
import {
  GuestAdaptationSource,
  GuestExerciseService,
  GuestProfileService,
  GuestProgressionSource,
  GuestRoutineSource,
  GuestWorkoutSink,
} from './guest-training';
import { SupabaseService } from '../supabase.service';

const CATALOG: GuestCatalog = {
  exercises: SYNTHETIC_CATALOG,
  areaMuscles: SYNTHETIC_AREA_MUSCLES,
  contraindications: [],
};

function setup() {
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: { session: signal(null) } },
      { provide: GuestDataService, useValue: { loadCatalog: async () => CATALOG } },
      { provide: SupabaseService, useValue: { client: {} } },
      GuestExerciseService,
      GuestProfileService,
      GuestRoutineSource,
    ],
  });
  return TestBed.inject(GuestModeService);
}

describe('fuentes en memoria del entrenamiento invitado', () => {
  it('el catálogo y el perfil salen del invitado, no de la cuenta', async () => {
    const guest = setup();
    guest.setAnswers({ ...GUEST_ANSWERS_DEFAULT, injuryAreas: ['hombro'] });
    const catalog = TestBed.inject(GuestExerciseService);
    await catalog.ensureLoaded();
    expect(catalog.exercises().length).toBe(SYNTHETIC_CATALOG.length);
    expect(catalog.byId().has('Barbell_Curl')).toBe(true);
    const profile = TestBed.inject(GuestProfileService);
    await profile.load();
    expect(profile.health()?.training_mode).toBe('basico');
    expect(profile.injuries().map((i) => i.body_area)).toEqual(['hombro']);
    expect(profile.profile()).toBeNull();
  });

  it('la rutina activa es la elegida y no hay cambios de ejercicio', async () => {
    const guest = setup();
    guest.setAnswers(GUEST_ANSWERS_DEFAULT);
    const src = TestBed.inject(GuestRoutineSource);
    expect((await src.loadActive()).routine).toBeNull();
    await expect(src.swapExercise()).rejects.toThrow();
    expect(await src.alternatives()).toEqual([]);
  });

  it('terminar el día no guarda nada y no hay historial ni adaptación', async () => {
    expect(await new GuestWorkoutSink().saveSession()).toBe('saved');
    const prog = new GuestProgressionSource();
    expect((await prog.sessions()).size).toBe(0);
    expect((await prog.loadSettings()).size).toBe(0);
    expect((await new GuestAdaptationSource().planFor()).size).toBe(0);
  });
});
