import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { ActionSheetController, AlertController, ModalController, ToastController } from '@ionic/angular';
import { signal } from '@angular/core';

import { ExerciseClearanceService } from '../../core/exercise-clearance.service';
import { OwnGearService } from '../../core/own-gear.service';
import type { GeneratorInput } from '../../core/routine/generator';
import { VUELTA_AL_PRIMER } from '../../core/library/templates';
import { ClearanceUi } from '../../shared/clearance-ui.service';
import { DraftService } from '../../core/drafts.service';
import { ExerciseService } from '../../core/exercise.service';
import type { Exercise, TrainingMode } from '../../core/models';
import { ctxFor } from '../../core/routine/prescription';
import type { GeneratedRoutine } from '../../core/routine/generator';
import { MAX_DROPS_PER_SESSION, rirTarget } from '../../core/prescription/set-plan';
import { ProfileService } from '../../core/profile.service';
import { RoutineService, SafetyBlockError, type StoredRoutine } from '../../core/routine.service';
import { storedToEditable } from '../../core/manual/stored-routine';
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
  let updateRoutine: ReturnType<typeof vi.fn>;
  let loadById: ReturnType<typeof vi.fn>;
  let toastCreate: ReturnType<typeof vi.fn>;
  let navigateByUrl: ReturnType<typeof vi.fn>;
  let ownCreate: ReturnType<typeof vi.fn>;
  let draftSet: ReturnType<typeof vi.fn>;
  let authorizeFn: ReturnType<typeof vi.fn>;

  async function setup(
    opts: {
      draft?: unknown;
      catalog?: Exercise[];
      mode?: TrainingMode;
      editId?: string;
      stored?: StoredRoutine | null;
      alertRole?: string;
      query?: Record<string, string>;
      input?: GeneratorInput;
      clearances?: string[];
      injuries?: unknown[];
    } = {},
  ) {
    draftSet = vi.fn();
    saveManual = vi.fn();
    updateRoutine = vi.fn();
    loadById = vi.fn(async () => opts.stored ?? null);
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
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap(opts.editId ? { id: opts.editId } : {}),
              queryParamMap: convertToParamMap(opts.query ?? {}),
            },
          },
        },
        trainingModeProvider(opts.mode ?? 'avanzado'),
        {
          provide: ExerciseClearanceService,
          useValue: { list: async () => new Set(opts.clearances ?? []), grant: vi.fn(), revoke: vi.fn() },
        },
        { provide: OwnGearService, useValue: { load: async () => undefined, options: () => [] } },
        {
          provide: ClearanceUi,
          useValue: { authorize: (authorizeFn = vi.fn(async () => true)), revoke: vi.fn(async () => true) },
        },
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
            exercises: () => opts.catalog ?? [],
            contraindications: signal([]),
            areaMuscles: () => [],
            imageUrl: () => null,
          },
        },
        {
          provide: RoutineService,
          useValue: {
            saveManual,
            updateRoutine,
            loadById,
            toEditable: storedToEditable,
            generatorInput: vi.fn(async () => (opts.input ? opts.input : Promise.reject(new Error('sin red')))),
          },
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
            injuries: () => opts.injuries ?? [],
          },
        },
        {
          provide: AlertController,
          useValue: {
            create: async () => ({
              present: async () => undefined,
              onDidDismiss: async () => ({ role: opts.alertRole ?? 'ok' }),
            }),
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
    if (!opts.draft && !opts.editId && !opts.query) page.days.set([[item('a'), item('b'), item('c')]]);
    return { fixture, page };
  }

  it('A1: un bloqueo de seguridad al guardar queda visible (persistente) y no navega', async () => {
    const { page } = await setup();
    saveManual.mockRejectedValue(
      new SafetyBlockError([{ code: 'X', message: 'Ese ejercicio no es seguro para ti.' } as never]),
    );
    page.step.set(4);
    await page.save();
    expect(page.saveBlock()).toContain('Ese ejercicio no es seguro para ti.');
    expect(page.blockers().map((b) => b.text)).toEqual([expect.stringContaining('Ese ejercicio no es seguro')]);
    expect(page.step()).toBe(4);
    expect(navigateByUrl).not.toHaveBeenCalled();
    const cfg = toastCreate.mock.calls[0][0] as { duration?: number; cssClass: string[] };
    expect(cfg.duration).toBeUndefined();
    expect(cfg.cssClass).toContain('feedback-toast-warning');
  });

  it('A3: Subir y Bajar reordenan sin arrastrar y respetan los extremos', async () => {
    const { page } = await setup();
    const ids = () => page.day().map((i) => i.exercise.id);
    expect(page.canMoveUp(0)).toBe(false);
    expect(page.canMoveDown(0)).toBe(true);
    page.moveItem(0, -1);
    expect(ids()).toEqual(['a', 'b', 'c']);
    page.moveItem(0, 1);
    expect(ids()).toEqual(['b', 'a', 'c']);
    page.moveItem(1, 1);
    expect(ids()).toEqual(['b', 'c', 'a']);
    expect(page.canMoveDown(2)).toBe(false);
    page.moveItem(2, 1);
    expect(ids()).toEqual(['b', 'c', 'a']);
  });

  it('A10: el día se elige en un desplegable (sin fila que se desliza) con nombre accesible completo', async () => {
    const { fixture, page } = await setup();
    page.step.set(2);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.day-card')).toBeNull();
    const option = root.querySelector('app-day-chips ion-select-option')!;
    expect(option.textContent?.replace(/\s+/g, ' ').trim()).toMatch(/^Día 1 · 3/);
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

  it('con el buscador vacío "Crear ejercicio" se ve junto a los filtros de zona y abre el formulario sin nombre', async () => {
    const { page, fixture } = await setup();
    page.step.set(2);
    page.query.set('');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const btn = [...el.querySelectorAll('.create-own ion-button')].find((b) =>
      b.textContent?.includes('Crear ejercicio'),
    );
    expect(btn).toBeTruthy();
    expect(el.textContent).toContain('Elegir en el cuerpo');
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
      page.bumpRir(0, +1);
      page.setNotes(0, 'nota');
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
      page.bumpRir(0, +1);
      const chosen = page.rirOf(page.day()[0]);
      page.bumpRir(0, +1);
      expect(page.rirOf(page.day()[0])).toBe(Math.min(4, chosen + 1));
      await page.save();
      const first = savedExercises()[0];
      expect(first.set_plan?.every((s) => s.rir === page.rirOf(page.day()[0]))).toBe(true);
      expect(first.rir_min).toBe(page.rirOf(page.day()[0]));
    });

    it('guardar con drop set agrega la serie drop al set_plan', async () => {
      const { page } = await setup();
      page.setDrop(1, toggleEvent(true));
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
      for (const k of [0, 1]) page.setDrop(k, toggleEvent(true));
      expect(page.day().filter((i) => i.drop).length).toBe(MAX_DROPS_PER_SESSION);
      const ev = toggleEvent(true);
      page.setDrop(2, ev);
      expect(page.day()[2].drop).toBeFalsy();
      expect((ev.target as unknown as { checked: boolean }).checked).toBe(false);
      expect(page.dropNotice()).toContain(`Máximo ${MAX_DROPS_PER_SESSION} drop sets`);
      await vi.waitFor(() => expect(toastCreate).toHaveBeenCalled());
      expect((toastCreate.mock.calls[0][0] as { cssClass: string[] }).cssClass).toContain('feedback-toast-warning');
      // Quitar uno libera el cupo.
      page.setDrop(0, toggleEvent(false));
      page.setDrop(2, toggleEvent(true));
      expect(page.day()[2].drop).toBe(true);
      expect(page.dropNotice()).toBe('');
    });

    it('las notas se guardan en el payload de saveManual (máx. 300)', async () => {
      const { page } = await setup();
      page.setNotes(0, 'Pausa de 1 s abajo');
      page.setNotes(1, 'y'.repeat(400));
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
      page.setNotes(1, 'otra cosa');
      expect(page.day()[1].notes).toBe('Mantén 30 segundos');
      await page.save();
      expect(savedExercises()[1].notes).toBe('Mantén 30 segundos');
    });

    it('Volver a lo recomendado quita RIR elegido y drop set', async () => {
      const { page } = await setup();
      page.bumpRir(0, +1);
      page.setDrop(0, toggleEvent(true));
      page.resetItem(0);
      expect(page.day()[0].rir).toBeNull();
      expect(page.day()[0].drop).toBe(false);
    });
  });

  describe('modo básico y avanzado', () => {
    const savedExercises = () => (saveManual.mock.calls[0][0] as GeneratedRoutine).days[0].exercises;
    const JARGON = /\b(RIR|RPE|1RM)\b/i;
    const sheetText = (root: HTMLElement) => {
      const parts = [root.textContent ?? ''];
      for (const n of Array.from(root.querySelectorAll<HTMLElement>('[aria-label],[title]'))) {
        parts.push(n.getAttribute('aria-label') ?? '', n.getAttribute('title') ?? '');
      }
      return parts.join('\n');
    };

    it('básico: el paso 3 solo ofrece series, repeticiones y descanso, sin la palabra RIR', async () => {
      const { fixture, page } = await setup({ mode: 'basico' });
      page.step.set(3);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      const text = sheetText(el);
      expect(text).toContain('El esfuerzo se ajusta solo');
      expect(text).not.toMatch(JARGON);
      expect(text).not.toContain('Drop set');
      expect(el.querySelector('ion-textarea.item-notes')).toBeNull();
    });

    it('avanzado: el paso 3 muestra RIR objetivo, drop set y notas', async () => {
      const { fixture, page } = await setup({ mode: 'avanzado' });
      page.step.set(3);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      const text = sheetText(el);
      expect(text).toContain('RIR objetivo');
      expect(text).toContain('Drop set');
      expect(el.querySelector('ion-textarea.item-notes')).not.toBeNull();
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

  describe('asistente por pasos', () => {
    const tick = async (fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> }) => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('empieza en el paso 1 "Tu plan" con "Paso 1 de 4" accesible', async () => {
      const { fixture, page } = await setup();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(page.step()).toBe(1);
      expect(el.querySelector('h2#step-title')?.textContent).toContain('Tu plan');
      const bar = el.querySelector('[role="progressbar"]')!;
      expect(bar.getAttribute('aria-valuenow')).toBe('1');
      expect(bar.getAttribute('aria-valuetext')).toBe('Paso 1 de 4: Tu plan');
      expect(el.textContent).toContain('Paso 1 de 4');
    });

    it('avanza y vuelve entre pasos sin perder lo elegido', async () => {
      const { fixture, page } = await setup();
      page.planName.set('Mi plan');
      page.next();
      page.next();
      page.next();
      expect(page.step()).toBe(4);
      page.back();
      page.back();
      page.back();
      expect(page.step()).toBe(1);
      expect(page.planName()).toBe('Mi plan');
      expect(page.day().map((i) => i.exercise.id)).toEqual(['a', 'b', 'c']);
      await tick(fixture);
      expect((fixture.nativeElement as HTMLElement).querySelector('h2#step-title')?.textContent).toContain('Tu plan');
    });

    it('sin ejercicios no deja pasar del paso 2 y dice por qué', async () => {
      const { fixture, page } = await setup();
      page.days.set([[]]);
      page.goTo(2);
      expect(page.step()).toBe(2);
      expect(page.nextDisabled()).toBe(true);
      page.next();
      expect(page.step()).toBe(2);
      page.goTo(3);
      expect(page.step()).toBe(2);
      await tick(fixture);
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Agrega al menos un ejercicio para seguir.');
    });

    it('el foco va al título del paso nuevo', async () => {
      const { fixture, page } = await setup();
      page.goTo(2);
      await tick(fixture);
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('step-title'));
      expect(document.activeElement?.textContent).toContain('Ejercicios');
    });

    it('Borrar búsqueda quita el botón y deja el foco en el buscador, no en body', async () => {
      const { fixture, page } = await setup();
      const el = fixture.nativeElement as HTMLElement;
      document.body.appendChild(el);
      page.goTo(2);
      await tick(fixture);
      page.updateSearch('sen');
      await tick(fixture);
      const clear = () => el.querySelector('.search-row ion-button');
      expect(clear()).not.toBeNull();
      page.clearSearch();
      await tick(fixture);
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('manual-exercise-search'));
      expect(clear()).toBeNull();
      expect(page.query()).toBe('');
      el.remove();
    });

    it('Borrar búsqueda espera a que se cierre un desplegable abierto y entonces enfoca el buscador', async () => {
      const { fixture, page } = await setup();
      const el = fixture.nativeElement as HTMLElement;
      document.body.appendChild(el);
      page.goTo(2);
      await tick(fixture);
      page.updateSearch('sen');
      await tick(fixture);
      const select = el.querySelector<HTMLElement>('ion-select')!;
      select.classList.add('select-expanded');
      select.tabIndex = 0;
      page.clearSearch();
      await tick(fixture);
      expect(document.activeElement?.id).not.toBe('manual-exercise-search');
      select.classList.remove('select-expanded');
      select.dispatchEvent(new CustomEvent('ionDismiss'));
      select.focus(); // Ionic hace setFocus() del select justo después de ionDismiss
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('manual-exercise-search'));
      el.remove();
    });

    it('el borrador guarda el paso, el nombre y los nombres de día', async () => {
      const { fixture, page } = await setup();
      page.planName.set('Invierno');
      page.setDayName(0, 'Empuje');
      page.goTo(3);
      fixture.detectChanges();
      await vi.waitFor(() => {
        const last = draftSet.mock.calls.at(-1)?.[1] as { step: number; planName: string; dayNames: string[] };
        expect(last).toMatchObject({ step: 3, planName: 'Invierno', dayNames: ['Empuje'] });
      });
    });

    it('paso 1: cambia la cantidad de días y pide confirmar si pierde ejercicios', async () => {
      const { page } = await setup({ alertRole: 'cancel' });
      await page.setDayCount(3);
      expect(page.days()).toHaveLength(3);
      expect(page.dayNames()).toHaveLength(3);
      await page.setDayCount(1);
      expect(page.days()).toHaveLength(1);
      expect(page.day()).toHaveLength(3);
      page.days.set([[item('a')], [item('b')]]);
      page.dayNames.set(['', '']);
      await page.setDayCount(1);
      expect(page.days()).toHaveLength(2);
    });

    it('paso 1: confirmar quita el día con sus ejercicios', async () => {
      const { page } = await setup({ alertRole: 'ok' });
      page.days.set([[item('a')], [item('b')]]);
      page.dayNames.set(['', '']);
      await page.setDayCount(1);
      expect(page.days()).toHaveLength(1);
      expect(page.day().map((i) => i.exercise.id)).toEqual(['a']);
    });

    it('el nombre de la rutina y de cada día llegan al guardado', async () => {
      const { page } = await setup();
      page.planName.set('  Mi plan de invierno ');
      page.setDayName(0, 'Pecho y espalda');
      await page.save();
      const routine = saveManual.mock.calls[0][0] as GeneratedRoutine;
      expect(routine.name).toBe('Mi plan de invierno');
      expect(routine.days[0].name).toBe('Día 1 · Pecho y espalda');
    });

    it('sin nombre se usa el automático', async () => {
      const { page } = await setup();
      await page.save();
      const routine = saveManual.mock.calls[0][0] as GeneratedRoutine;
      expect(routine.name).toBe('Rutina personalizada · 1 día');
      expect(routine.days[0].name).toMatch(/^Día 1 · /);
      expect(navigateByUrl).toHaveBeenCalledWith('/rutina', { replaceUrl: true });
    });
  });

  describe('revisión: bloqueos y recomendaciones', () => {
    it('un bloqueo impide guardar, dice qué y dónde, y "Ir a corregirlo" lleva al día', async () => {
      const { fixture, page } = await setup();
      const bad = { ...item('b'), sets: 25 };
      page.days.set([[item('a')], [bad]]);
      page.dayNames.set(['', '']);
      page.goTo(4);
      fixture.detectChanges();
      const blockers = page.blockers();
      expect(blockers).toHaveLength(1);
      expect(blockers[0].day).toBe(1);
      expect(blockers[0].text).toContain('Día 2');
      expect(page.nextDisabled()).toBe(true);
      await page.save();
      expect(saveManual).not.toHaveBeenCalled();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('No se puede guardar todavía');
      const fixBtn = [...el.querySelectorAll('.issues ion-button')].find((b) =>
        b.textContent?.includes('Ir a corregirlo'),
      );
      expect(fixBtn).toBeTruthy();
      (fixBtn as HTMLElement).click();
      expect(page.step()).toBe(2);
      expect(page.dayIdx()).toBe(1);
    });

    it('un ejercicio bloqueado se marca en la lista del paso 2', async () => {
      const { fixture, page } = await setup();
      page.days.set([[{ ...item('a'), sets: 25 }]]);
      page.goTo(2);
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('.row-block')?.textContent).toContain(
        'No se puede guardar con este ejercicio',
      );
    });

    it('un día vacío no bloquea: se avisa y se puede guardar sin él', async () => {
      const { fixture, page } = await setup();
      page.days.set([[item('a')], []]);
      page.dayNames.set(['', '']);
      page.goTo(4);
      fixture.detectChanges();
      expect(page.blockers()).toHaveLength(0);
      expect(page.emptyDays()).toEqual([1]);
      expect(page.nextDisabled()).toBe(false);
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('El Día 2 no tiene ejercicios');
      await page.save();
      const routine = saveManual.mock.calls[0][0] as GeneratedRoutine;
      expect(routine.days).toHaveLength(1);
    });

    it('las recomendaciones se muestran aparte y no impiden guardar; el estado no dice "Todo en orden"', async () => {
      const { fixture, page } = await setup();
      page.goTo(4);
      fixture.detectChanges();
      expect(page.blockers()).toHaveLength(0);
      expect(page.nextDisabled()).toBe(false);
      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(page.recommendations().length).toBeGreaterThan(0);
      expect(text).toContain('Puedes guardar. Revisa lo de abajo antes.');
      expect(text).not.toContain('Todo en orden');
      expect(text).toContain('Recomendaciones');
      expect(text).toContain('no impiden guardar');
    });

    it('con un día vacío tampoco dice "Todo en orden"', async () => {
      const { fixture, page } = await setup();
      page.days.set([[item('a')], []]);
      page.goTo(4);
      fixture.detectChanges();
      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('Puedes guardar. Revisa lo de abajo antes.');
      expect(text).not.toContain('Todo en orden');
    });

    it('"Todo en orden" solo cuando no hay bloqueos, días vacíos ni recomendaciones', async () => {
      const { fixture, page } = await setup();
      page.days.set([[item('a')]]);
      page.goTo(4);
      fixture.detectChanges();
      if (page.recommendations().length === 0) {
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('Todo en orden');
      } else {
        expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Todo en orden');
      }
    });

    it('al editar no ofrece "Volver a lo recomendado" ni "Personalizado" (no hay recomendación conocida)', async () => {
      const { page } = await setup();
      expect(page.needsReset({ ...item('a'), sets: 5 })).toBe(true);
      Object.defineProperty(page, 'editMode', { value: true });
      expect(page.needsReset({ ...item('a'), sets: 5 })).toBe(false);
    });
  });

  describe('editar una rutina guardada', () => {
    const ex1 = (id: string, position: number, sets = 4) => ({
      id: `e-${id}`,
      exercise_id: id,
      position,
      sets,
      reps_min: 6,
      reps_max: 8,
      rest_seconds: 120,
      notes: null,
    });
    const stored = (): StoredRoutine => ({
      id: 'r1',
      name: 'Mi rutina vieja',
      goal: 'fuerza',
      place: 'smartfit',
      notes: 'Nota A\nAviso: viejo',
      is_active: false,
      days_per_week: 2,
      created_at: '2026-01-01T00:00:00Z',
      routine_days: [
        { id: 'd1', day_index: 1, name: 'Día 1 · Pecho', estimated_minutes: 45, routine_exercises: [ex1('a', 1)] },
        {
          id: 'd2',
          day_index: 2,
          name: 'Día 2 · Espalda',
          estimated_minutes: 40,
          objective: 'Tirón',
          routine_exercises: [ex1('b', 1), ex1('c', 2)],
        },
      ],
    });
    const open = (extra: Parameters<typeof setup>[0] = {}) =>
      setup({ editId: 'r1', stored: stored(), catalog: [ex('a'), ex('b'), ex('c')], ...extra });

    it('precarga la rutina y la muestra como "Editar rutina"', async () => {
      const { fixture, page } = await open();
      expect(loadById).toHaveBeenCalledWith('r1');
      expect(page.editMode).toBe(true);
      expect(page.days().map((d) => d.map((i) => i.exercise.id))).toEqual([['a'], ['b', 'c']]);
      expect(page.dayNames()).toEqual(['Pecho', 'Espalda']);
      expect(page.planName()).toBe('Mi rutina vieja');
      expect(page.day()[0].sets).toBe(4);
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('ion-title')?.textContent).toContain('Editar rutina');
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Siguiente');
    });

    it('no pisa el borrador de la rutina nueva', async () => {
      const { fixture } = await open();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(draftSet).not.toHaveBeenCalled();
    });

    it('guarda con updateRoutine, conserva ids de día y lo que no cambió, y vuelve a Mis rutinas', async () => {
      const { page } = await open();
      page.bump(0, 'sets', +1);
      await page.save();
      expect(saveManual).not.toHaveBeenCalled();
      expect(updateRoutine).toHaveBeenCalledTimes(1);
      const [id, routine] = updateRoutine.mock.calls[0] as [string, GeneratedRoutine];
      expect(id).toBe('r1');
      expect(routine.name).toBe('Mi rutina vieja');
      expect(routine.goal).toBe('fuerza');
      expect(routine.days.map((d) => d.dayId)).toEqual(['d1', 'd2']);
      expect(routine.days[1].objective).toBe('Tirón');
      expect(routine.days[0].name).toBe('Día 1 · Pecho');
      // Lo editado se recalcula; lo que no se tocó queda como estaba guardado.
      expect(routine.days[0].exercises[0].sets).toBe(5);
      expect(routine.days[0].exercises[0].set_plan).toBeDefined();
      expect(routine.days[1].exercises[0].set_plan).toBeUndefined();
      expect(routine.days[1].exercises[0].sets).toBe(4);
      expect(routine.notes).toEqual(expect.arrayContaining(['Nota A']));
      expect(routine.notes.some((n) => n === 'Aviso: viejo')).toBe(false);
      const toast = toastCreate.mock.calls.at(-1)?.[0] as { message: string };
      expect(toast.message).toBe('Rutina actualizada.');
      expect(navigateByUrl).toHaveBeenCalledWith('/rutinas', { replaceUrl: true });
    });

    it('salir con cambios sin guardar pide confirmar; sin cambios deja salir', async () => {
      const { page } = await open({ alertRole: 'cancel' });
      expect(page.dirty()).toBe(false);
      expect(await page.confirmLeave()).toBe(true);
      page.bump(0, 'sets', +1);
      expect(page.dirty()).toBe(true);
      expect(await page.confirmLeave()).toBe(false);
    });

    it('si confirma salir sin guardar, deja salir', async () => {
      const { page } = await open({ alertRole: 'ok' });
      page.removeAt(0);
      expect(await page.confirmLeave()).toBe(true);
    });

    it('después de guardar ya no pide confirmar', async () => {
      const { page } = await open({ alertRole: 'ok' });
      page.bump(0, 'sets', +1);
      await page.save();
      expect(updateRoutine).toHaveBeenCalled();
      expect(page.dirty()).toBe(false);
      const alertCreate = vi.spyOn(TestBed.inject(AlertController), 'create');
      expect(await page.confirmLeave()).toBe(true);
      expect(alertCreate).not.toHaveBeenCalled();
    });

    it('al crear una rutina nueva no pide confirmar al salir (el borrador la conserva)', async () => {
      const { page } = await setup({ alertRole: 'cancel' });
      expect(await page.confirmLeave()).toBe(true);
    });

    it('si la rutina no existe muestra un error con salida', async () => {
      const { fixture, page } = await setup({ editId: 'nada', stored: null });
      fixture.detectChanges();
      expect(page.loadError()).toContain('No la encontramos');
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Volver a Mis rutinas');
    });

    it('un bloqueo del servidor al actualizar queda visible', async () => {
      const { page } = await open();
      updateRoutine.mockRejectedValue(new SafetyBlockError([{ code: 'X', message: 'No es seguro.' } as never]));
      await page.save();
      expect(page.saveBlock()).toContain('No es seguro.');
      expect(navigateByUrl).not.toHaveBeenCalled();
    });
  });

  describe('plantilla "Vuelta al Primer"', () => {
    const catalog = VUELTA_AL_PRIMER.days.flatMap((d) => d.exercises.map((e) => ex(e.exercise_id)));

    it('?plantilla= abre el asistente en la revisión con los 5 días y el nombre precargados', async () => {
      const { page } = await setup({ query: { plantilla: 'vuelta-al-primer' }, catalog });
      expect(page.step()).toBe(4);
      expect(page.planName()).toBe('Vuelta al Primer');
      expect(page.days()).toHaveLength(5);
      expect(page.days()[0].length).toBeGreaterThan(0);
      expect(page.dayNames()[0]).toBe(VUELTA_AL_PRIMER.days[0].name);
    });

    const tplDraft = {
      place: 'smartfit',
      days: [
        [{ exercise_id: 'a', sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90, notes: null, recommended: null }],
      ],
    };

    it('con un borrador en curso pregunta y, si cancela, conserva el borrador', async () => {
      const { page } = await setup({
        query: { plantilla: 'vuelta-al-primer' },
        catalog: [...catalog, ex('a')],
        draft: tplDraft,
        alertRole: 'cancel',
      });
      expect(page.planName()).not.toBe('Vuelta al Primer');
      expect(page.days()[0].map((i) => i.exercise.id)).toEqual(['a']);
    });

    it('con un borrador en curso y "Reemplazar" abre la plantilla', async () => {
      const { page } = await setup({
        query: { plantilla: 'vuelta-al-primer' },
        catalog: [...catalog, ex('a')],
        draft: tplDraft,
        alertRole: 'confirm',
      });
      expect(page.planName()).toBe('Vuelta al Primer');
      expect(page.days()).toHaveLength(5);
    });

    it('al guardar conserva require_effort y el rango de RIR de la plantilla', async () => {
      const { page } = await setup({ query: { plantilla: 'vuelta-al-primer' }, catalog });
      await page.save();
      expect(saveManual).toHaveBeenCalledTimes(1);
      const saved = saveManual.mock.calls[0][0] as GeneratedRoutine & { require_effort?: boolean };
      expect(saved.require_effort).toBe(true);
      expect(saved.goal).toBe(VUELTA_AL_PRIMER.goal);
      expect(saved.days).toHaveLength(5);
    });
  });

  describe('ver todos los ejercicios', () => {
    const shoulder = {
      ...ex('Shoulder_Press'),
      primary_muscles: ['shoulders'],
      equipment: 'barbell',
      name: 'Shoulder Press',
    } as Exercise;
    const rows = { ...ex('Cable_Row'), primary_muscles: ['lats'], equipment: 'cable', name: 'Cable Row' } as Exercise;
    const romana = {
      ...ex('Football_Bar_Row'),
      primary_muscles: ['lats'],
      equipment: 'barbell',
      required_gear: ['barra_romana'],
      name: 'Football Bar Row',
    } as Exercise;
    const input = {
      exercises: [shoulder, rows, romana],
      includeOwnExercises: true,
      areaMuscles: [{ area: 'hombro', muscle: 'shoulders', risk: 'alto' }],
      manualContra: [],
      health: {
        experience: 'intermedio',
        goal: 'hipertrofia',
        days_per_week: 3,
        session_minutes: 60,
        places: ['smartfit'],
        pregnancy_status: 'no',
        has_medical_condition: false,
        secondary_goals: [],
        focus_areas: [],
        sports: [],
        training_styles: [],
        place_equipment: {},
        past_activities: [],
      },
      injuries: [{ id: 'i1', body_area: 'hombro', kind: 'lesion', year: null, status: 'activa', description: null }],
      place: 'smartfit',
      gear: ['barra', 'poleas', 'barra_romana'],
      age: 30,
      gender: null,
      avoid: [],
      weightKg: 70,
      seed: 'x',
    } as unknown as GeneratorInput;
    const all = (page: ManualPage) => page.resultGroups().flatMap((g) => g.items);

    async function ready(opts: Parameters<typeof setup>[0] = {}) {
      const r = await setup({ ...opts, catalog: [shoulder, rows, romana], input });
      await vi.waitFor(() => expect(all(r.page).length).toBe(3));
      return r;
    }

    it('lista todo el catálogo: el ejercicio bloqueado por salud sale visible, con su motivo', async () => {
      const { page } = await ready();
      const blocked = all(page).find((o) => o.exercise.id === 'Shoulder_Press')!;
      expect(blocked.availability?.status).toBe('bloqueado');
      expect(blocked.availability?.reasons[0].text).toMatch(/lesión de hombro/i);
    });

    it('"Solo los que me convienen" oculta los bloqueados y vuelve a mostrarlos al quitarlo', async () => {
      const { page } = await ready();
      page.setOnlyFit(true);
      expect(all(page).map((o) => o.exercise.id)).not.toContain('Shoulder_Press');
      page.setOnlyFit(false);
      expect(all(page).map((o) => o.exercise.id)).toContain('Shoulder_Press');
    });

    it('paso 4: un ejercicio bloqueado por lesión pero autorizado deja guardar y se muestra como aviso', async () => {
      const injuries = input.injuries;
      const draft = {
        place: 'smartfit',
        days: [
          [
            {
              exercise_id: 'Shoulder_Press',
              sets: 3,
              reps_min: 8,
              reps_max: 12,
              rest_seconds: 90,
              notes: null,
              recommended: null,
            },
          ],
        ],
      };
      const blockedRun = await setup({ draft, catalog: [shoulder, rows, romana], input, injuries });
      expect(blockedRun.page.blockers().length).toBeGreaterThan(0);
      TestBed.resetTestingModule();
      const { page } = await setup({
        draft,
        catalog: [shoulder, rows, romana],
        input,
        injuries,
        clearances: ['Shoulder_Press'],
      });
      await vi.waitFor(() => expect(page.clearances().has('Shoulder_Press')).toBe(true));
      expect(page.blockers().filter((b) => b.kind === 'bloqueo' && b.id !== 'bloqueo-vacio')).toHaveLength(0);
      expect(page.authorizedNotes().length).toBeGreaterThan(0);
      expect(page.nextDisabled()).toBe(false);
    });

    it('autorizar un ejercicio bloqueado lo pasa a aviso y se puede agregar', async () => {
      const { page } = await ready();
      const blocked = all(page).find((o) => o.exercise.id === 'Shoulder_Press')!;
      await page.authorize(blocked);
      expect(authorizeFn).toHaveBeenCalledWith('Shoulder_Press', expect.any(String), expect.any(Array));
      const after = all(page).find((o) => o.exercise.id === 'Shoulder_Press')!;
      expect(after.availability?.status).toBe('aviso');
      expect(after.availability?.reasons[0].text).toMatch(/autorizado por tu profesional/i);
    });

    it('buscar "barra" agrupa por implemento (con la barra romana) y luego por nombre', async () => {
      const { page } = await ready();
      page.updateSearch('barra');
      const headings = page.resultGroups().map((g) => g.heading);
      expect(headings[0]).toMatch(/^Por implemento: Barra/);
      expect(page.resultGroups().flatMap((g) => g.items.map((o) => o.exercise.id))).toContain('Football_Bar_Row');
    });

    it('buscar por nombre en inglés o español encuentra el ejercicio', async () => {
      const { page } = await ready();
      page.updateSearch('cable row');
      expect(all(page).map((o) => o.exercise.id)).toEqual(['Cable_Row']);
    });

    it('con 0 resultados explica por qué y cómo cambiarlo (sin el mensaje de "no hay ejercicios para tu perfil")', async () => {
      const { page } = await ready();
      page.updateSearch('zzzz');
      expect(all(page)).toHaveLength(0);
      expect(page.emptyHelp()?.why).toMatch(/Nada coincide con "zzzz"/);
      expect(page.emptyHelp()?.action).toBeTruthy();
      page.resetFilters();
      expect(all(page).length).toBe(3);
    });
  });
});
