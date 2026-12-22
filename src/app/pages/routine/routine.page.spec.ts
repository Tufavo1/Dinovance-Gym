import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertController, ModalController, ToastController } from '@ionic/angular';

import type { Exercise } from '../../core/models';
import { ExerciseService } from '../../core/exercise.service';
import { ProfileService } from '../../core/profile.service';
import { RoutineService, type StoredRoutine } from '../../core/routine.service';
import { WorkoutService } from '../../core/workout.service';
import { RoutinePage } from './routine.page';

describe('RoutinePage', () => {
  it('A5: si falla pickerContext al editar avisa de forma persistente que se revisen series y repeticiones', async () => {
    const toastCreate = vi.fn(async (_cfg: unknown) => ({ present: async () => undefined }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ExerciseService, useValue: {} },
        { provide: RoutineService, useValue: { pickerContext: async () => Promise.reject(new Error('x')) } },
        { provide: WorkoutService, useValue: {} },
        { provide: ProfileService, useValue: { health: () => null } },
        { provide: AlertController, useValue: {} },
        { provide: ModalController, useValue: {} },
        { provide: ToastController, useValue: { create: toastCreate } },
      ],
    });
    const page = TestBed.createComponent(RoutinePage).componentInstance;
    page.routine.set({
      id: 'r1',
      routine_days: [{ id: 'd1', day_index: 1, name: 'Día 1', routine_exercises: [] }],
    } as unknown as StoredRoutine);
    await page.startEdit();
    expect(page.editing()).toBe(true);
    const cfg = toastCreate.mock.calls[0][0] as { message: string; duration?: number; cssClass: string[] };
    expect(cfg.message).toBe('No se pudo cargar tu equipo y lesiones. Revisa series y repeticiones antes de guardar.');
    expect(cfg.duration).toBeUndefined();
    expect(cfg.cssClass).toContain('feedback-toast-warning');
  });

  const broken = {
    id: 'r1',
    is_active: true,
    place: 'smartfit',
    routine_days: [
      {
        id: 'd1',
        day_index: 1,
        name: 'Día 1 · Pecho',
        routine_exercises: [
          { id: 'e1', exercise_id: 'ya-no-existe', position: 1, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90 },
        ],
      },
    ],
  } as unknown as StoredRoutine;

  function setup(extra: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ExerciseService,
          useValue: {
            ensureLoaded: async () => undefined,
            byId: () => new Map(),
            imageUrl: () => null,
            exercises: signal([]),
          },
        },
        {
          provide: RoutineService,
          useValue: { loadActive: async () => ({ routine: broken, offline: false }), pickerContext: vi.fn(), ...extra },
        },
        { provide: WorkoutService, useValue: { progress: async () => Promise.reject(new Error('x')) } },
        { provide: ProfileService, useValue: { load: async () => undefined, health: () => null } },
        { provide: AlertController, useValue: {} },
        { provide: ModalController, useValue: {} },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
      ],
    });
    return TestBed.createComponent(RoutinePage);
  }

  it('A8: un ejercicio que ya no es visible se muestra como "Ejercicio no disponible" sin romper', async () => {
    // jsdom no implementa scrollTo (ion-segment lo usa).
    Element.prototype.scrollTo = () => undefined;
    const fixture = setup();
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ejercicio no disponible');
  });

  it('un ejercicio recién creado vuelve a calcular lo recomendado y se agrega al día en edición', async () => {
    const own = { id: 'own-1', name: 'Banca sueca', primary_muscles: ['chest'] } as unknown as Exercise;
    const ctx = {
      allowed: new Set(['own-1']),
      prescribe: () => ({
        item: { exercise_id: 'own-1', sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90, notes: null },
      }),
    };
    const pickerContext = vi.fn(async () => ctx);
    const page = setup({ pickerContext }).componentInstance;
    page.routine.set(broken);
    page.draft.set([]);
    await page.addCreated(own);
    expect(pickerContext).toHaveBeenCalledTimes(1);
    expect(page.draft().map((e) => e.exercise_id)).toEqual(['own-1']);
  });

  it('ERR-005: si la carga falla muestra el error y Reintentar vuelve a cargar', async () => {
    Element.prototype.scrollTo = () => undefined;
    const loadActive = vi
      .fn()
      .mockRejectedValueOnce({ status: 503, message: 'detalle interno' })
      .mockResolvedValue({ routine: broken, offline: false });
    const fixture = setup({ loadActive });
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('app-state-message [role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).not.toContain('detalle interno');
    (alert?.querySelector('ion-button') as HTMLElement).click();
    await vi.waitFor(() => expect(loadActive).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(fixture.componentInstance.loadError()).toBe(''));
  });
});
