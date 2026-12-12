import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ActionSheetController, AlertController, ModalController, ToastController } from '@ionic/angular';
import { signal } from '@angular/core';

import { DraftService } from '../../core/drafts.service';
import { ExerciseService } from '../../core/exercise.service';
import type { Exercise } from '../../core/models';
import { ProfileService } from '../../core/profile.service';
import { RoutineService, SafetyBlockError } from '../../core/routine.service';
import { OwnExerciseUi } from '../../shared/own-exercise-ui.service';
import { ManualPage } from './manual.page';

const ex = (id: string): Exercise =>
  ({
    id,
    name: id,
    category: 'strength',
    level: 'beginner',
    force_type: 'push',
    mechanic: 'compound',
    equipment: 'barbell',
    primary_muscles: ['chest'],
    secondary_muscles: [],
    instructions: [],
    images: [],
  }) as Exercise;

const item = (id: string) => {
  const rx = { sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90 };
  return { exercise: ex(id), ...rx, notes: null, recommended: rx };
};

describe('ManualPage', () => {
  let saveManual: ReturnType<typeof vi.fn>;
  let toastCreate: ReturnType<typeof vi.fn>;
  let navigateByUrl: ReturnType<typeof vi.fn>;
  let ownCreate: ReturnType<typeof vi.fn>;

  async function setup() {
    saveManual = vi.fn();
    ownCreate = vi.fn(async () => null);
    toastCreate = vi.fn(async () => ({ present: async () => undefined }));
    navigateByUrl = vi.fn(async () => true);
    const health = {
      user_id: 'u1',
      experience: 'beginner',
      days_per_week: 1,
      session_minutes: 60,
      places: ['smartfit'],
      goal: 'hipertrofia',
      secondary_goals: [],
      focus_areas: [],
      sports: [],
      training_styles: [],
      place_equipment: {},
      past_activities: [],
      pregnancy_status: 'no',
      has_medical_condition: false,
      consent_health_data: true,
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: DraftService,
          useValue: {
            forCurrentUser: () => ({ owner: 'u1', get: () => null, set: () => undefined, remove: () => undefined }),
          },
        },
        {
          provide: ExerciseService,
          useValue: {
            ensureLoaded: async () => undefined,
            byId: () => new Map(),
            contraindications: signal([]),
            areaMuscles: () => [],
            imageUrl: () => null,
          },
        },
        {
          provide: RoutineService,
          useValue: { saveManual, generatorInput: vi.fn(async () => Promise.reject(new Error('sin red'))) },
        },
        {
          provide: OwnExerciseUi,
          useValue: { create: ownCreate, tags: () => [], isMine: () => false, preloadImages: () => undefined },
        },
        {
          provide: ProfileService,
          useValue: {
            load: async () => undefined,
            health: () => health,
            profile: () => null,
            injuries: () => [],
          },
        },
        {
          provide: AlertController,
          useValue: {
            create: async () => ({ present: async () => undefined, onDidDismiss: async () => ({ role: 'ok' }) }),
          },
        },
        { provide: ActionSheetController, useValue: {} },
        { provide: ModalController, useValue: {} },
        { provide: ToastController, useValue: { create: toastCreate } },
      ],
    });
    TestBed.inject(Router).navigateByUrl = navigateByUrl as unknown as Router['navigateByUrl'];
    const fixture = TestBed.createComponent(ManualPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    const page = fixture.componentInstance;
    page.days.set([[item('a'), item('b'), item('c')]]);
    return { fixture, page };
  }

  it('A1: un bloqueo de seguridad al guardar queda visible (persistente) y no navega', async () => {
    const { page } = await setup();
    saveManual.mockRejectedValue(
      new SafetyBlockError([{ code: 'X', message: 'Ese ejercicio no es seguro para ti.' } as never]),
    );
    page.reviewOpen.set(true);
    await page.save();
    expect(page.saveBlock()).toContain('Ese ejercicio no es seguro para ti.');
    expect(page.reviewOpen()).toBe(true);
    expect(navigateByUrl).not.toHaveBeenCalled();
    const cfg = toastCreate.mock.calls[0][0] as { duration?: number; cssClass: string[] };
    expect(cfg.duration).toBeUndefined();
    expect(cfg.cssClass).toContain('feedback-toast-warning');
  });

  it('A3: Subir y Bajar reordenan sin arrastrar y respetan los extremos', async () => {
    const { page } = await setup();
    const ids = () => page.day().map((i) => i.exercise.id);
    page.editIdx.set(0);
    expect(page.canMoveUp()).toBe(false);
    expect(page.canMoveDown()).toBe(true);
    page.moveItem(-1);
    expect(ids()).toEqual(['a', 'b', 'c']);
    page.moveItem(1);
    expect(ids()).toEqual(['b', 'a', 'c']);
    expect(page.editIdx()).toBe(1);
    page.moveItem(1);
    expect(ids()).toEqual(['b', 'c', 'a']);
    expect(page.canMoveDown()).toBe(false);
    page.moveItem(1);
    expect(ids()).toEqual(['b', 'c', 'a']);
  });

  it('A10: cada día es un chip de una línea con nombre accesible completo', async () => {
    const { fixture, page } = await setup();
    fixture.detectChanges();
    const chip = (fixture.nativeElement as HTMLElement).querySelector('.day-card')!;
    expect(chip.textContent?.replace(/\s+/g, ' ').trim()).toMatch(/^Día 1 · 3/);
    expect(page.dayLabel(0)).toMatch(/^Día 1 · 3 ejercicios/);
  });

  it('¿No está? Crear ejercicio: abre el formulario con lo buscado y agrega lo creado al día', async () => {
    const { page } = await setup();
    const own = { ...ex('propio-1'), name: 'Banca sueca', owner_id: 'u1', primary_muscles: ['quadriceps'] } as Exercise;
    ownCreate.mockResolvedValue(own);
    page.days.set([[], []]);
    page.query.set('banca sueca');
    await page.createOwn();
    expect(ownCreate).toHaveBeenCalledWith('banca sueca');
    expect(page.day().map((i) => i.exercise.id)).toEqual(['propio-1']);
  });

  it('si se cancela el formulario no agrega nada', async () => {
    const { page } = await setup();
    page.days.set([[], []]);
    await page.createOwn();
    expect(page.day()).toHaveLength(0);
  });
});
