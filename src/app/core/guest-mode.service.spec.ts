import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { WorkoutPresenceService } from './background/workout-presence.service';
import { DraftService } from './drafts.service';
import { GuestDataService, type GuestCatalog } from './guest-data.service';
import { GuestModeService } from './guest-mode.service';
import { GUEST_ANSWERS_DEFAULT } from './guest/guest-profile';
import { GuestWorkoutSink } from './guest/guest-training';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from './testing/synthetic-catalog';

const CATALOG: GuestCatalog = {
  exercises: SYNTHETIC_CATALOG,
  areaMuscles: SYNTHETIC_AREA_MUSCLES,
  contraindications: [],
};

const drafts = { forCurrentUser: vi.fn() };
const presence = { stop: vi.fn(async () => undefined) };

function setup(session: unknown = null) {
  const auth = { session: signal(session), signOut: vi.fn(async () => auth.session.set(null)) };
  const data = {
    loadCatalog: vi.fn(async () => CATALOG),
    listAllPublications: vi.fn(async () => []),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: auth },
      { provide: GuestDataService, useValue: data },
      { provide: DraftService, useValue: drafts },
      { provide: WorkoutPresenceService, useValue: presence },
    ],
  });
  return { guest: TestBed.inject(GuestModeService), auth, data };
}

describe('GuestModeService (solo memoria)', () => {
  it('sale solo del modo invitado si aparece una sesión real', async () => {
    const { guest, auth } = setup();
    await guest.start();
    TestBed.tick();
    expect(guest.active()).toBe(true);
    auth.session.set({ user: { id: 'u' } });
    TestBed.tick();
    expect(guest.active()).toBe(false);
    expect(guest.answers()).toBeNull();
  });

  it('exit() detiene la presencia del entrenamiento', async () => {
    presence.stop.mockClear();
    const { guest } = setup();
    await guest.start();
    guest.exit();
    expect(presence.stop).toHaveBeenCalledTimes(1);
  });

  it('empieza sin sesión: cierra una sesión local vieja antes de usar las funciones guest_*', async () => {
    const { guest, auth } = setup({ user: { id: 'u' } });
    await guest.start();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(guest.active()).toBe(true);
  });

  it('sin sesión previa no cierra nada', async () => {
    const { guest, auth } = setup();
    await guest.start();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('no escribe en localStorage, sessionStorage, IndexedDB ni borradores', async () => {
    const local = vi.spyOn(Storage.prototype, 'setItem');
    const idbOpen = typeof indexedDB === 'undefined' ? null : vi.spyOn(indexedDB, 'open');
    const { guest } = setup();
    await guest.start();
    guest.setAnswers({ ...GUEST_ANSWERS_DEFAULT, injuryAreas: ['rodilla'] });
    await guest.ensureCatalog();
    await guest.select({ kind: 'comunidad', publication: pub() });
    await new GuestWorkoutSink().saveSession();
    guest.exit();
    expect(local).not.toHaveBeenCalled();
    expect(idbOpen?.mock.calls.length ?? 0).toBe(0);
    expect(drafts.forCurrentUser).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('el catálogo se lee una sola vez y un fallo se puede reintentar', async () => {
    const { guest, data } = setup();
    await guest.ensureCatalog();
    await guest.ensureCatalog();
    expect(data.loadCatalog).toHaveBeenCalledTimes(1);
    data.loadCatalog.mockRejectedValueOnce(new Error('red'));
    guest.exit();
    await expect(guest.ensureCatalog()).rejects.toThrow();
    await expect(guest.ensureCatalog()).resolves.toBe(CATALOG);
  });

  it('al salir se borra todo', async () => {
    const { guest } = setup();
    await guest.start();
    guest.setAnswers(GUEST_ANSWERS_DEFAULT);
    guest.notice.set('x');
    await guest.select({ kind: 'comunidad', publication: pub() });
    guest.exit();
    expect(guest.active()).toBe(false);
    expect(guest.answers()).toBeNull();
    expect(guest.selected()).toBeNull();
    expect(guest.notice()).toBeNull();
    expect(guest.profiled()).toBe(false);
  });

  it('sin cuestionario no arma rutinas', async () => {
    const { guest } = setup();
    await expect(guest.select({ kind: 'comunidad', publication: pub() })).rejects.toThrow();
  });
});

function pub() {
  return {
    id: 'p',
    name: 'R',
    description: '',
    require_effort: false,
    published_at: 'x',
    payload: {
      goal: null,
      days_per_week: 1,
      place: null,
      days: [
        {
          day_index: 1,
          name: 'A',
          exercises: [{ exercise_id: 'Barbell_Curl', sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 60 }],
        },
      ],
    },
  };
}
