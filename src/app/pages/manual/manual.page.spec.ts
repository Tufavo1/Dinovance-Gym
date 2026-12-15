import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ActionSheetController, AlertController, ModalController, ToastController } from '@ionic/angular';
import { signal } from '@angular/core';

import { DraftService } from '../../core/drafts.service';
import { ExerciseService } from '../../core/exercise.service';
import type { Exercise, TrainingMode } from '../../core/models';
import { ctxFor } from '../../core/routine/prescription';
import type { GeneratedRoutine } from '../../core/routine/generator';
import { MAX_DROPS_PER_SESSION, rirTarget } from '../../core/prescription/set-plan';
import { ProfileService } from '../../core/profile.service';
import { RoutineService, SafetyBlockError } from '../../core/routine.service';
import { trainingModeProvider } from '../../shared/testing/training-mode.fake';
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
  let draftSet: ReturnType<typeof vi.fn>;

  async function setup(opts: { draft?: unknown; catalog?: Exercise[]; mode?: TrainingMode } = {}) {
    draftSet = vi.fn();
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
        trainingModeProvider(opts.mode ?? 'avanzado'),
        {
          provide: DraftService,
          useValue: {
            forCurrentUser: () => ({
              owner: 'u1',
              get: () => opts.draft ?? null,
              set: draftSet,
              remove: () => undefined,
            }),
          },
        },
        {
          provide: ExerciseService,
          useValue: {
            ensureLoaded: async () => undefined,
            byId: () => new Map((opts.catalog ?? []).map((e) => [e.id, e])),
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
    if (!opts.draft) page.days.set([[item('a'), item('b'), item('c')]]);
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

  it('con el buscador vacío "Crear ejercicio" se ve junto a "Explorar por zona" y abre el formulario sin nombre', async () => {
    const { page, fixture } = await setup();
    page.mode.set('agregar');
    page.query.set('');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const btn = [...el.querySelectorAll('.create-own ion-button')].find((b) =>
      b.textContent?.includes('Crear ejercicio'),
    );
    expect(btn).toBeTruthy();
    expect(el.textContent).toContain('Explorar por zona');
    const own = { ...ex('propio-2'), name: 'Remo propio', owner_id: 'u1', primary_muscles: ['lats'] } as Exercise;
    ownCreate.mockResolvedValue(own);
    page.days.set([[], []]);
    (btn as HTMLElement).click();
    await vi.waitFor(() => expect(page.day().map((i) => i.exercise.id)).toEqual(['propio-2']));
    expect(ownCreate).toHaveBeenCalledWith('');
  });

  it('lo creado pasa por canAdd: si el día no lo admite, no se agrega y se avisa', async () => {
    const { page } = await setup();
    // 'a' ya está en el día: canAdd lo niega por repetido (los demás límites usan el mismo camino).
    ownCreate.mockResolvedValue({ ...ex('a'), owner_id: 'u1' } as Exercise);
    const alertCreate = vi.spyOn(TestBed.inject(AlertController), 'create');
    await page.createOwn();
    expect(page.day().map((i) => i.exercise.id)).toEqual(['a', 'b', 'c']);
    expect(alertCreate).toHaveBeenCalled();
    expect(alertCreate.mock.calls[0]?.[0]?.header).toBe('No se puede agregar aquí');
  });

  it('si se cancela el formulario no agrega nada', async () => {
    const { page } = await setup();
    page.days.set([[], []]);
    await page.createOwn();
    expect(page.day()).toHaveLength(0);
  });

  describe('borrador del creador', () => {
    const rx = { sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90 };
    const draftItem = { exercise_id: 'a', ...rx, notes: null, recommended: rx };

    it('un borrador anterior (sin rir, drop ni notas nuevas) sigue cargando', async () => {
      const { page } = await setup({ draft: { place: 'smartfit', days: [[draftItem]] }, catalog: [ex('a')] });
      const it = page.day()[0];
      expect(it.exercise.id).toBe('a');
      expect(it.rir).toBeNull();
      expect(it.drop).toBe(false);
      expect(page.rirOf(it)).toBe(page.rirDefault(it));
    });

    it('un borrador nuevo conserva RIR, drop set y notas', async () => {
      const saved = { ...draftItem, rir: 3, drop: true, notes: 'tempo lento' };
      const { page } = await setup({ draft: { place: 'smartfit', days: [[saved]] }, catalog: [ex('a')] });
      const it = page.day()[0];
      expect([it.rir, it.drop, it.notes]).toEqual([3, true, 'tempo lento']);
    });

    it('el borrador que se guarda incluye los campos nuevos', async () => {
      const { page, fixture } = await setup();
      page.editIdx.set(0);
      page.bumpRir(+1);
      page.setNotes('nota');
      fixture.detectChanges();
      await vi.waitFor(() => {
        const last = draftSet.mock.calls.at(-1)?.[1] as { days: { rir: number | null; notes: string | null }[][] };
        expect(last.days[0][0].notes).toBe('nota');
        expect(last.days[0][0].rir).toBe(page.day()[0].rir);
      });
    });
  });

  describe('RIR objetivo, drop set y notas por ejercicio', () => {
    const toggleEvent = (checked: boolean) => {
      const target = { checked };
      return { target, detail: { checked } } as unknown as Event;
    };
    const savedExercises = () => {
      const routine = saveManual.mock.calls[0][0] as GeneratedRoutine;
      return routine.days[0].exercises;
    };

    it('el RIR por defecto es el rirTarget del generador según el rol del ejercicio', async () => {
      const { page } = await setup();
      const p = page.athlete()!;
      const it = page.day()[0];
      expect(page.rirOf(it)).toBe(rirTarget(ctxFor(it.exercise, p, it))[0]);
      expect(page.rirDefault(it)).toBe(page.rirOf(it));
    });

    it('el RIR elegido llega al set_plan guardado', async () => {
      const { page } = await setup();
      page.editIdx.set(0);
      page.bumpRir(+1);
      const chosen = page.rirOf(page.day()[0]);
      page.bumpRir(+1);
      expect(page.rirOf(page.day()[0])).toBe(Math.min(4, chosen + 1));
      await page.save();
      const first = savedExercises()[0];
      expect(first.set_plan?.every((s) => s.rir === page.rirOf(page.day()[0]))).toBe(true);
      expect(first.rir_min).toBe(page.rirOf(page.day()[0]));
    });

    it('guardar con drop set agrega la serie drop al set_plan', async () => {
      const { page } = await setup();
      page.editIdx.set(1);
      page.setDrop(toggleEvent(true));
      expect(page.day()[1].drop).toBe(true);
      await page.save();
      const [a, b] = savedExercises();
      expect(a.set_plan?.some((s) => s.kind === 'drop')).toBe(false);
      expect(b.set_plan?.at(-1)).toEqual({
        kind: 'drop',
        reps: [6, 12],
        rir: 1,
        load_pct: 0.75,
        rest_sec: 0,
        counts_as_volume: false,
      });
      expect(b.set_plan).toHaveLength(b.sets + 1);
    });

    it('un tercer drop set en el mismo día muestra el aviso y no se activa', async () => {
      const { page } = await setup();
      for (const k of [0, 1]) {
        page.editIdx.set(k);
        page.setDrop(toggleEvent(true));
      }
      expect(page.day().filter((i) => i.drop).length).toBe(MAX_DROPS_PER_SESSION);
      page.editIdx.set(2);
      const ev = toggleEvent(true);
      page.setDrop(ev);
      expect(page.day()[2].drop).toBeFalsy();
      expect((ev.target as unknown as { checked: boolean }).checked).toBe(false);
      expect(page.dropNotice()).toContain(`Máximo ${MAX_DROPS_PER_SESSION} drop sets`);
      await vi.waitFor(() => expect(toastCreate).toHaveBeenCalled());
      expect((toastCreate.mock.calls[0][0] as { cssClass: string[] }).cssClass).toContain('feedback-toast-warning');
      // Quitar uno libera el cupo.
      page.editIdx.set(0);
      page.setDrop(toggleEvent(false));
      page.editIdx.set(2);
      page.setDrop(toggleEvent(true));
      expect(page.day()[2].drop).toBe(true);
      expect(page.dropNotice()).toBe('');
    });

    it('las notas se guardan en el payload de saveManual (máx. 300)', async () => {
      const { page } = await setup();
      page.editIdx.set(0);
      page.setNotes('Pausa de 1 s abajo');
      page.editIdx.set(1);
      page.setNotes('y'.repeat(400));
      await page.save();
      const [a, b, c] = savedExercises();
      expect(a.notes).toBe('Pausa de 1 s abajo');
      expect(b.notes).toHaveLength(300);
      expect(c.notes).toBeNull();
    });

    it('el campo de notas se oculta en ejercicios por tiempo y la duración llega intacta', async () => {
      const { page } = await setup();
      const timed = {
        ...item('plancha'),
        sets: 1,
        reps_min: 1,
        reps_max: 1,
        notes: 'Mantén 30 segundos',
      };
      page.days.set([[item('a'), timed]]);
      expect(page.canNotes(page.day()[0])).toBe(true);
      expect(page.canNotes(page.day()[1])).toBe(false);
      page.editIdx.set(1);
      page.setNotes('otra cosa');
      expect(page.day()[1].notes).toBe('Mantén 30 segundos');
      await page.save();
      expect(savedExercises()[1].notes).toBe('Mantén 30 segundos');
    });

    it('Volver a lo recomendado quita RIR elegido y drop set', async () => {
      const { page } = await setup();
      page.editIdx.set(0);
      page.bumpRir(+1);
      page.setDrop(toggleEvent(true));
      page.resetItem();
      expect(page.day()[0].rir).toBeNull();
      expect(page.day()[0].drop).toBe(false);
    });
  });

  describe('modo básico y avanzado', () => {
    const savedExercises = () => (saveManual.mock.calls[0][0] as GeneratedRoutine).days[0].exercises;
    const JARGON = /\b(RIR|RPE|1RM)\b/i;
    const sheetText = () => {
      const parts = [document.body.textContent ?? ''];
      for (const n of Array.from(document.body.querySelectorAll<HTMLElement>('[aria-label],[title]'))) {
        parts.push(n.getAttribute('aria-label') ?? '', n.getAttribute('title') ?? '');
      }
      return parts.join('\n');
    };

    it('básico: la hoja de edición solo ofrece series, repeticiones y descanso, sin la palabra RIR', async () => {
      const { fixture, page } = await setup({ mode: 'basico' });
      page.editIdx.set(0);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const text = sheetText();
      expect(text).toContain('Esfuerzo ajustado automáticamente');
      expect(text).not.toMatch(JARGON);
      expect(text).not.toContain('Drop set');
      expect(document.body.querySelector('ion-textarea.item-notes')).toBeNull();
    });

    it('avanzado: la hoja de edición muestra RIR objetivo, drop set y notas', async () => {
      const { fixture, page } = await setup({ mode: 'avanzado' });
      page.editIdx.set(0);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const text = sheetText();
      expect(text).toContain('RIR objetivo');
      expect(text).toContain('Drop set');
      expect(document.body.querySelector('ion-textarea.item-notes')).not.toBeNull();
    });

    it('básico: guarda con RIR del generador y sin drop set aunque el borrador los trajera', async () => {
      const { page } = await setup({ mode: 'basico' });
      page.days.set([[{ ...item('a'), rir: 4, drop: true }, item('b'), item('c')]]);
      await page.save();
      const [a] = savedExercises();
      const p = page.athlete()!;
      const first = page.day()[0];
      expect(a.set_plan?.some((s) => s.kind === 'drop')).toBe(false);
      expect(a.rir_min).toBe(rirTarget(ctxFor(first.exercise, p, first))[0]);
    });

    it('avanzado: conserva el RIR y el drop set elegidos', async () => {
      const { page } = await setup({ mode: 'avanzado' });
      page.days.set([[{ ...item('a'), rir: 4, drop: true }, item('b'), item('c')]]);
      await page.save();
      const [a] = savedExercises();
      expect(a.set_plan?.some((s) => s.kind === 'drop')).toBe(true);
      expect(a.rir_min).toBe(4);
    });
  });
});
