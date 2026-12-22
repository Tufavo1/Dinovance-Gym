import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AlertController, ToastController } from '@ionic/angular';

import { WorkoutPresenceService } from '../../core/background/workout-presence.service';
import { AuthService } from '../../core/auth.service';
import { GuestDataService, type GuestCatalog } from '../../core/guest-data.service';
import { GuestModeService } from '../../core/guest-mode.service';
import { GUEST_ANSWERS_DEFAULT } from '../../core/guest/guest-profile';
import { GUEST_TRAINING_PROVIDERS } from '../../core/guest/guest-training';
import { SupabaseService } from '../../core/supabase.service';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from '../../core/testing/synthetic-catalog';
import { WorkoutPage } from './workout.page';

const CATALOG: GuestCatalog = {
  exercises: SYNTHETIC_CATALOG,
  areaMuscles: SYNTHETIC_AREA_MUSCLES,
  contraindications: [],
};
const PUB = {
  id: 'p1',
  name: 'Rutina de prueba',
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
        exercises: [
          { exercise_id: 'Barbell_Curl', sets: 2, reps_min: 8, reps_max: 12, rest_seconds: 60 },
          { exercise_id: 'Hammer_Curls', sets: 2, reps_min: 8, reps_max: 12, rest_seconds: 60 },
        ],
      },
    ],
  },
};

const presenceMock = {
  needsPrompt: vi.fn(async () => false),
  ensurePermissions: vi.fn(async () => 'granted' as const),
  decline: vi.fn(),
  start: vi.fn(async () => undefined),
  update: vi.fn(async () => undefined),
  stop: vi.fn(async () => undefined),
  stopOrphan: vi.fn(async () => undefined),
  setResumeUrl: vi.fn(),
};

describe('WorkoutPage como invitado (fuentes en memoria)', () => {
  let navigateByUrl: ReturnType<typeof vi.fn>;
  let setItem: ReturnType<typeof vi.spyOn>;

  async function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { session: signal(null), user: () => null, signOut: async () => undefined } },
        { provide: SupabaseService, useValue: { client: {} } },
        { provide: GuestDataService, useValue: { loadCatalog: async () => CATALOG } },
        {
          provide: AlertController,
          useValue: {
            create: async () => ({ present: async () => undefined, onDidDismiss: async () => ({ role: 'leave' }) }),
          },
        },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
        { provide: WorkoutPresenceService, useValue: presenceMock },
        ...GUEST_TRAINING_PROVIDERS,
      ],
    });
    const guest = TestBed.inject(GuestModeService);
    await guest.start();
    guest.setAnswers({ ...GUEST_ANSWERS_DEFAULT, place: 'otro_gimnasio' });
    const build = await guest.select({ kind: 'comunidad', publication: PUB });
    navigateByUrl = vi.fn(async () => true);
    TestBed.inject(Router).navigateByUrl = navigateByUrl as unknown as Router['navigateByUrl'];
    const fixture: ComponentFixture<WorkoutPage> = TestBed.createComponent(WorkoutPage);
    fixture.componentRef.setInput('dayId', build.routine.routine_days[0].id);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    return { fixture, page: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, guest };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    setItem = vi.spyOn(Storage.prototype, 'setItem');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('carga el día elegido desde la fuente en memoria y no escribe nada en el almacenamiento', async () => {
    const { page } = await setup();
    expect(page.isGuest()).toBe(true);
    expect(page.phase()).toBe('prep');
    expect(page.items().length).toBe(2);
    page.onMobilityProgress(2);
    page.onPrestartReady({ mobility: 'omitida', availableMinutes: null });
    expect(setItem).not.toHaveBeenCalled();
  });

  it('el permiso de avisos del invitado no se recuerda en el almacenamiento', async () => {
    presenceMock.needsPrompt.mockResolvedValue(true);
    presenceMock.ensurePermissions.mockClear();
    const { fixture, page } = await setup();
    page.onPrestartReady({ mobility: 'omitida', availableMinutes: null });
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(page.presenceAsk()).toBe(true);
    await page.allowPresence();
    expect(presenceMock.ensurePermissions).toHaveBeenCalledWith({ remember: false });
    page.presenceAsk.set(true);
    page.declinePresence();
    expect(presenceMock.decline).toHaveBeenLastCalledWith({ remember: false });
    expect(setItem).not.toHaveBeenCalled();
  });

  it('al terminar el resumen invita a crear cuenta y se ve una sola vez', async () => {
    const { fixture, page, el, guest } = await setup();
    page.phase.set('done');
    fixture.detectChanges();
    const main = el.querySelector<HTMLElement>('ion-footer ion-button.main');
    expect(main?.textContent?.trim()).toBe('Crear cuenta para guardarlo');
    expect(el.textContent).toContain('Este resumen se ve una sola vez');
    expect(el.textContent).not.toContain('Ver mi progreso');
    const leave = [...el.querySelectorAll<HTMLElement>('ion-button')].find((b) => b.textContent?.trim() === 'Salir');
    leave!.click();
    expect(navigateByUrl).toHaveBeenCalledWith('/invitado', { replaceUrl: true });
    // Al salir del resumen se descarta: no queda rutina ni sesión.
    expect(guest.selected()).toBeNull();
  });

  it('intentar guardar sin respuestas no escribe nada en el almacenamiento', async () => {
    const { page } = await setup();
    page.phase.set('finish');
    await page.save().catch(() => undefined);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('crear cuenta borra lo temporal y va al registro', async () => {
    const { page, guest } = await setup();
    page.createAccount();
    expect(guest.active()).toBe(false);
    expect(guest.selected()).toBeNull();
    expect(navigateByUrl).toHaveBeenCalledWith('/registro', { replaceUrl: true });
  });

  it('salir del entrenamiento vuelve al inicio del invitado', async () => {
    const { page } = await setup();
    await page.exit();
    expect(navigateByUrl).toHaveBeenCalledWith('/invitado', { replaceUrl: true });
  });
});
