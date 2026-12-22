import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { WorkoutPresenceService } from '../../core/background/workout-presence.service';
import { OneRmService } from '../../core/one-rm.service';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AlertController, ToastController } from '@ionic/angular';

import { DraftService, userDrafts, type UserDrafts } from '../../core/drafts.service';
import { AdaptationService } from '../../core/adaptation.service';
import type { PlannedExercise } from '../../core/engine/session-plan';
import { ExerciseService } from '../../core/exercise.service';
import type { Exercise } from '../../core/models';
import { ProfileService } from '../../core/profile.service';
import { ProgressionService } from '../../core/progression.service';
import type { ExerciseSession } from '../../core/progression/progression';
import { RoutineService, type StoredDay, type StoredRoutine } from '../../core/routine.service';
import type { SetSpec } from '../../core/prescription/set-plan';
import type { Alternative } from '../../core/routine/generator';
import {
  WorkoutNotStoredError,
  WorkoutRejectedError,
  WorkoutService,
  type SessionPayload,
} from '../../core/workout.service';
import { WorkoutPage } from './workout.page';

/**
 * Pruebas de CARACTERIZACIÓN de WorkoutPage: fijan el comportamiento actual (no el deseado) antes
 * de dividir la pantalla en subcomponentes. Los servicios son dobles; el reloj es falso.
 */

const T0 = new Date('2026-03-02T10:00:00.000Z');

const bench = {
  id: 'ex-bench',
  name: 'Barbell Bench Press',
  name_es: 'Press de banca',
  category: 'strength',
  level: 'beginner',
  force_type: 'push',
  mechanic: 'compound',
  equipment: 'barbell',
  primary_muscles: ['chest'],
  secondary_muscles: ['triceps'],
  instructions: [],
  images: ['bench/0.jpg', 'bench/1.jpg'],
} as Exercise;

const plank = {
  id: 'ex-plank',
  name: 'Plank',
  name_es: 'Plancha',
  category: 'strength',
  level: 'beginner',
  force_type: 'static',
  mechanic: null,
  equipment: 'body only',
  primary_muscles: ['abdominals'],
  secondary_muscles: [],
  instructions: [],
  images: [],
} as Exercise;

const altEx = {
  ...bench,
  id: 'ex-alt',
  name: 'Dumbbell Press',
  name_es: 'Press con mancuernas',
  equipment: 'dumbbell',
};

const DAY: StoredDay = {
  id: 'day-1',
  day_index: 1,
  name: 'Día 1',
  estimated_minutes: 30,
  routine_exercises: [
    {
      id: 're-1',
      exercise_id: 'ex-bench',
      position: 1,
      sets: 2,
      reps_min: 8,
      reps_max: 10,
      rest_seconds: 60,
      notes: null,
    },
    {
      id: 're-2',
      exercise_id: 'ex-plank',
      position: 2,
      sets: 1,
      reps_min: 1,
      reps_max: 1,
      rest_seconds: 0,
      notes: 'Mantén 30 segundos',
    },
  ],
};

const ROUTINE = { id: 'routine-1', routine_days: [DAY] } as unknown as StoredRoutine;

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

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })) } }));

describe('WorkoutPage: caracterización', () => {
  let drafts: UserDrafts;
  let store: Map<string, unknown>;
  let saveSession: ReturnType<typeof vi.fn>;
  let swapExercise: ReturnType<typeof vi.fn>;
  let alternatives: ReturnType<typeof vi.fn>;
  let alertRole: string;
  let navigateByUrl: ReturnType<typeof vi.fn>;
  let day: StoredDay | null;
  let plans: Map<string, PlannedExercise>;
  let planError: boolean;
  let history: Map<string, ExerciseSession[]>;
  let fixtureRef: ComponentFixture<WorkoutPage>;
  let loadGate: Promise<void> | null = null;
  let draftFails = false;
  const toastCreate = vi.fn(async (_o: { message: string }) => ({ present: async () => undefined }));

  const alt = {
    exercise: altEx,
    item: { exercise_id: 'ex-alt', sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90, notes: null },
    why: 'mismo patrón',
  } as unknown as Alternative;

  async function setup(draft?: unknown, opts: { keepPrep?: boolean } = {}) {
    store = new Map(draft === undefined ? [] : [['session.day-1', draft]]);
    drafts = {
      owner: 'u1',
      get: <T>(n: string) => (store.has(n) ? (store.get(n) as T) : null),
      set: (n, v) => {
        if (draftFails) return false;
        store.set(n, JSON.parse(JSON.stringify(v)));
        return true;
      },
      remove: (n) => void store.delete(n),
    };
    saveSession = vi.fn(async (_p: SessionPayload) => 'saved' as const);
    swapExercise = vi.fn(async () => undefined);
    alternatives = vi.fn(async () => [alt]);
    navigateByUrl = vi.fn(async () => true);
    alertRole = 'confirm';
    plans ??= new Map();

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: DraftService, useValue: { forCurrentUser: () => drafts } },
        {
          provide: ExerciseService,
          useValue: {
            ensureLoaded: async () => undefined,
            byId: () =>
              new Map([
                ['ex-bench', bench],
                ['ex-plank', plank],
                ['ex-alt', altEx],
              ]),
            imageUrls: (ex?: Exercise) => (ex?.images ?? []).map((i) => `img/${i}`),
            imageUrl: (ex?: Exercise) => (ex?.images?.[0] ? `img/${ex.images[0]}` : null),
          },
        },
        {
          provide: RoutineService,
          useValue: {
            loadActive: async () => {
              if (loadGate) await loadGate;
              return { routine: day ? { ...ROUTINE, routine_days: [day] } : null, offline: false };
            },
            alternatives,
            swapExercise,
          },
        },
        { provide: WorkoutService, useValue: { saveSession } },
        { provide: WorkoutPresenceService, useValue: presenceMock },
        { provide: OneRmService, useValue: { latestMap: async () => new Map() } },
        {
          provide: AdaptationService,
          useValue: {
            syncDecisions: async () => undefined,
            planFor: async () => {
              if (planError) throw new Error('motor no disponible');
              return plans;
            },
          },
        },
        {
          provide: ProfileService,
          useValue: { load: async () => undefined, health: () => null, profile: () => null, injuries: () => [] },
        },
        {
          provide: ProgressionService,
          useValue: {
            sessions: async () => history,
            loadSettings: async () => new Map(),
            rejectedLoads: async () => new Map(),
            saveSettings: async () => undefined,
          },
        },
        {
          provide: AlertController,
          useValue: {
            create: async () => ({ present: async () => undefined, onDidDismiss: async () => ({ role: alertRole }) }),
          },
        },
        { provide: ToastController, useValue: { create: toastCreate } },
      ],
    });
    const router = TestBed.inject(Router);
    router.navigateByUrl = navigateByUrl as unknown as Router['navigateByUrl'];
    const fixture = TestBed.createComponent(WorkoutPage);
    fixture.componentRef.setInput('dayId', 'day-1');
    fixture.detectChanges();
    await settle(fixture);
    // La pantalla previa (resumen, movilidad y ▶ Empezar) tiene sus propias pruebas: aquí se salta.
    if (!opts.keepPrep && fixture.componentInstance.phase() === 'prep') {
      fixture.componentInstance.onPrestartReady({ mobility: 'hecha', availableMinutes: null });
      fixture.detectChanges();
      await settle(fixture);
    }
    fixtureRef = fixture;
    return { fixture, page: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
  }

  /**
   * Responde TODO lo obligatorio del cierre (R3/R4) para las pruebas que solo quieren llegar a guardar.
   * `skip` deja sin responder las preguntas indicadas (claves `data-question`). Las pruebas de
   * caracterización previas guardaban con campos vacíos; el requisito nuevo lo impide (ver R5).
   */
  function answerAll(skip: readonly string[] = []) {
    const fixture = fixtureRef;
    const page = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    const ids = new Set(
      page
        .sets()
        .filter((x) => x.set_kind !== 'aproximacion')
        .map((x) => x.exercise_id),
    );
    for (const id of ids) if (page.ratingFor(id) === null && !skip.includes(`rating:${id}`)) page.rate(id, 8);
    if (!skip.includes('session_rpe') && page.sessionRpe() === null) page.sessionRpe.set(7);
    if (!skip.includes('readiness') && page.readiness() === null) page.readiness.set(3);
    if (!skip.includes('fatigue') && page.fatigue() === null) page.fatigue.set(2);
    if (!skip.includes('guide_rating') && page.guideRating() === null) page.guideRating.set(4);
    if (!skip.includes('discomfort')) {
      if (page.discomfort().length > 0) {
        if (page.discomfortScore() === null) page.setDiscomfortScore(3);
      } else {
        if (page.phase() !== 'finish') page.phase.set('finish');
        fixture.detectChanges();
        buttonByText(el, 'Sin molestias')?.click();
      }
    }
    if (!skip.includes('end_reasons') && page.incomplete() && page.endReasons().length === 0) {
      page.toggleEndReason('cansancio');
    }
    fixture.detectChanges();
  }

  async function settle(fixture: ComponentFixture<WorkoutPage>, ms = 0) {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  const mainButton = (el: HTMLElement) => el.querySelector<HTMLElement>('ion-footer ion-button.main');
  const mainLabel = (el: HTMLElement) => mainButton(el)?.textContent?.trim() ?? null;
  const buttonByText = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll<HTMLElement>('ion-button, button')].find((b) => b.textContent?.trim() === text);

  /** Empezar el ejercicio actual: cuenta regresiva de 3.7 s y primera fase de trabajo. */
  async function start(fixture: ComponentFixture<WorkoutPage>) {
    const el = fixture.nativeElement as HTMLElement;
    mainButton(el)!.click();
    await settle(fixture, 3700);
  }

  beforeEach(() => {
    day = DAY;
    loadGate = null;
    draftFails = false;
    toastCreate.mockClear();
    plans = new Map();
    planError = false;
    history = new Map();
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    Object.values(presenceMock).forEach((f) => f.mockClear());
    presenceMock.needsPrompt.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  describe('flujo de fases', () => {
    it('recorre loading, exercise, set, rir, rest, set, rir, exercise, timed, finish y done', async () => {
      const { fixture, page, el } = await setup();
      expect(page.phase()).toBe('exercise');
      expect(page.title()).toBe('Ejercicio 1 de 2');
      expect(mainLabel(el)).toBe('Empezar');
      expect(page.current()?.name).toBe('Press de banca');

      // exercise -> set (cuenta regresiva 3-2-1 + ¡Vamos!)
      mainButton(el)!.click();
      await settle(fixture, 1000);
      expect(page.countdown()).toBe(2);
      expect(
        mainButton(el)!.hasAttribute('disabled') || mainButton(el)!.getAttribute('ng-reflect-disabled'),
      ).toBeTruthy();
      await settle(fixture, 2700);
      expect(page.countdown()).toBeNull();
      expect(page.phase()).toBe('set');
      expect(mainLabel(el)).toBe('Serie 1 lista');
      expect(el.textContent).toContain('Serie 1 de 2');

      // set -> rir
      mainButton(el)!.click();
      fixture.detectChanges();
      expect(page.phase()).toBe('rir');
      expect(mainButton(el)).toBeNull(); // sin RIR elegido no hay acción principal
      expect(el.textContent).toContain('¿Cuántas más podías hacer?');

      // rir -> rest (serie 1 de 2)
      page.chooseRir(2);
      fixture.detectChanges();
      expect(page.phase()).toBe('rest');
      expect(page.setNumber()).toBe(2);
      expect(page.timerLeft()).toBe(60);
      expect(mainButton(el)).toBeNull();
      expect(el.textContent).toContain('Descansando…');

      // rest -> set al agotarse el descanso
      await settle(fixture, 61_000);
      expect(page.phase()).toBe('set');
      expect(mainLabel(el)).toBe('Serie 2 lista');

      // última serie: rir con calificación y botón "Siguiente ejercicio"
      mainButton(el)!.click();
      fixture.detectChanges();
      page.chooseRir(1);
      fixture.detectChanges();
      expect(page.phase()).toBe('rir');
      expect(page.rirChosen()).toBe(1);
      expect(el.textContent).toContain('¿Qué tal te pareció este ejercicio?');
      // R3: sin calificación no hay "Siguiente ejercicio"
      expect(mainButton(el)?.hasAttribute('disabled') ?? true).toBe(true);
      el.querySelectorAll<HTMLElement>('.scale .dot')[7].click(); // 8
      fixture.detectChanges();
      expect(mainLabel(el)).toBe('Siguiente ejercicio');

      // rir -> descanso entre ejercicios -> exercise (siguiente)
      mainButton(el)!.click();
      fixture.detectChanges();
      expect(page.phase()).toBe('rest');
      expect(page.restBetween()).toBe(true);
      expect(el.querySelector('[data-testid="rest-next"]')?.textContent).toContain('Plancha');
      buttonByText(el, 'Saltar')!.click();
      fixture.detectChanges();
      expect(page.phase()).toBe('exercise');
      expect(page.index()).toBe(1);
      expect(page.current()?.timed).toBe(true);
      expect(mainLabel(el)).toBe('Empezar');

      // exercise -> timed (arranca solo el cronómetro tras la cuenta regresiva)
      await start(fixture);
      expect(page.phase()).toBe('timed');
      expect(page.timerLeft()).toBeGreaterThan(0);
      expect(mainLabel(el)).toBe('Listo');

      // timed -> calificación obligatoria (R3, también por tiempo) -> finish (último ejercicio)
      mainButton(el)!.click();
      fixture.detectChanges();
      expect(page.phase()).not.toBe('finish');
      expect(el.querySelector('app-exercise-rating')).toBeTruthy();
      expect(mainButton(el)?.hasAttribute('disabled') ?? true).toBe(true);
      el.querySelectorAll<HTMLElement>('.scale .dot')[6].click(); // 7
      fixture.detectChanges();
      expect(mainLabel(el)).toBe('Terminar el día');
      mainButton(el)!.click();
      fixture.detectChanges();
      expect(page.phase()).toBe('finish');
      expect(page.title()).toBe('Resumen');
      expect(page.incomplete()).toBe(false);
      expect(el.textContent).toContain('¡Terminaste!');
      expect(mainLabel(el)).toBe('Guardar');

      // finish -> done (R5: con respuestas pendientes no guarda; con todo respondido, sí)
      answerAll();
      mainButton(el)!.click();
      await settle(fixture);
      expect(saveSession).toHaveBeenCalledTimes(1);
      expect(saveSession.mock.calls[0][0].day_name).toBe(page.day()?.name);
      expect(page.phase()).toBe('done');
      expect(mainLabel(el)).toBe('Volver a Hoy');
      mainButton(el)!.click();
      expect(navigateByUrl).toHaveBeenCalledWith('/home', { replaceUrl: true });
    });

    it('si el día ya no existe en la rutina muestra el error y permite reintentar', async () => {
      day = null;
      const { page, fixture, el } = await setup();
      expect(page.phase()).toBe('error');
      expect(page.error()).toBe('Este día ya no está en tu rutina actual.');
      expect(el.textContent).toContain('Este día ya no está en tu rutina actual.');
      expect(buttonByText(el, 'Reintentar')).toBeTruthy();
      expect(mainButton(el)).toBeNull();
      expect(fixture).toBeTruthy();
    });

    it('el botón anterior está desactivado en el primer ejercicio y la flecha siguiente avanza', async () => {
      const { fixture, page, el } = await setup();
      const prev = el.querySelector<HTMLElement>('ion-footer ion-button.nav') as HTMLElement & { disabled?: boolean };
      expect(prev.disabled === true || prev.hasAttribute('disabled')).toBe(true);
      el.querySelectorAll<HTMLElement>('ion-footer ion-button.nav')[1].click();
      fixture.detectChanges();
      expect(page.index()).toBe(1);
      expect(page.phase()).toBe('exercise');
    });
  });

  describe('registro de series y payload', () => {
    it('guarda reps (stepper), carga, RIR y todas las claves del payload con client_id', async () => {
      const { fixture, page, el } = await setup();
      await start(fixture);
      expect(page.reps()).toBe(10); // reps_max
      const [minus, plus] = [...el.querySelectorAll<HTMLElement>('.stepper ion-button')];
      minus.click();
      minus.click();
      plus.click();
      fixture.detectChanges();
      expect(page.reps()).toBe(9);
      page.weight.set(40);
      await settle(fixture, 25_000);
      mainButton(el)!.click();
      fixture.detectChanges();
      page.chooseRir(3);
      await settle(fixture, 61_000); // descanso completo
      expect(page.phase()).toBe('set');
      page.weight.set(42.5);
      page.bumpReps(-2);
      await settle(fixture, 20_000);
      page.finishSet();
      page.chooseRir(0);
      page.rate('ex-bench', 8);
      page.nextExercise();
      fixture.detectChanges();
      expect(page.phase()).toBe('rest'); // descanso entre ejercicios
      page.endRest();
      fixture.detectChanges();
      await start(fixture);
      await settle(fixture, 30_000);
      page.finishTimed();
      page.rate('ex-plank', 7); // R3: también el ejercicio por tiempo se califica
      page.nextExercise();
      page.sessionRpe.set(7);
      page.guideRating.set(4);
      page.feedback.set('  Todo bien  ');
      page.readiness.set(3);
      page.fatigue.set(2);
      fixture.detectChanges();
      answerAll();
      await page.save();

      expect(saveSession).toHaveBeenCalledTimes(1);
      const p = saveSession.mock.calls[0][0] as SessionPayload;
      expect(p.client_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(p).toEqual({
        routine_day_id: 'day-1',
        day_name: 'Día 1',
        started_at: T0.toISOString(),
        finished_at: p.finished_at,
        session_rpe: 7,
        guide_rating: 4,
        notes: 'Todo bien',
        inol: p.inol,
        paused_s: 0,
        ratings: [
          { exercise_id: 'ex-bench', rating: 8 },
          { exercise_id: 'ex-plank', rating: 7 },
        ],
        ended_early: false,
        end_reasons: [],
        end_note: null,
        exercises_planned: 2,
        exercises_done: 2,
        skipped_exercises: [],
        client_id: p.client_id,
        readiness: 3,
        fatigue: 2,
        discomfort_areas: [],
        discomfort_note: null,
        mobility_status: 'hecha',
        sets: p.sets,
      });
      expect(typeof p.inol === 'number' || p.inol === null).toBe(true);
      expect(new Date(p.finished_at).getTime()).toBeGreaterThanOrEqual(T0.getTime());

      expect(p.sets.length).toBe(3);
      const [s1, s2, s3] = p.sets;
      expect(s1).toMatchObject({ exercise_id: 'ex-bench', set_number: 1, reps: 9, rir: 3, rest_s: 0 });
      expect(s2).toMatchObject({ exercise_id: 'ex-bench', set_number: 2, reps: 7, rir: 0, rest_s: 60 });
      expect(s1.duration_s).toBe(25);
      expect(s2.duration_s).toBe(21); // el descanso termina en el primer tick tras vencer (61 s), no a los 60
      // Carga: lo registrado, en su unidad (kg), sin convertir.
      expect(s1.weight_kg).toBe(40);
      expect(s1.load_value).toBe(40);
      expect(s1.load_unit).toBe('kg');
      expect(s2.weight_kg).toBe(42.5);
      expect(s2.load_value).toBe(42.5);
      // Ejercicio por tiempo: sin peso ni repeticiones, solo duración.
      expect(s3).toMatchObject({
        exercise_id: 'ex-plank',
        set_number: 1,
        reps: null,
        weight_kg: null,
        rir: null,
        duration_s: 30,
        rest_s: 0,
      });
    });

    it('bumpReps queda acotado entre 0 y 100', async () => {
      const { page } = await setup();
      page.bumpReps(-50);
      expect(page.reps()).toBe(0);
      page.bumpReps(500);
      expect(page.reps()).toBe(100);
    });

    it('un entrenamiento guardado en cola ("pending") pasa a done y muestra el aviso sin conexión', async () => {
      saveSession = vi.fn();
      const { fixture, page, el } = await setup();
      saveSession.mockResolvedValue('pending');
      page.nextExercise();
      page.nextExercise();
      fixture.detectChanges();
      answerAll();
      await page.save();
      fixture.detectChanges();
      expect(page.saved()).toBe('pending');
      expect(page.phase()).toBe('done');
      expect(el.textContent).toContain('Sin conexión: lo guardamos en tu teléfono y se enviará solo.');
      expect(store.has('session.day-1')).toBe(false); // borrador eliminado
    });

    it('un guardado correcto borra el borrador y muestra "Guardado"', async () => {
      const { fixture, page, el } = await setup();
      page.nextExercise();
      page.nextExercise();
      fixture.detectChanges();
      expect(store.has('session.day-1')).toBe(true);
      answerAll();
      await page.save();
      fixture.detectChanges();
      expect(page.saved()).toBe('saved');
      expect(store.has('session.day-1')).toBe(false);
      expect(el.textContent).toContain('Guardado. La próxima recomendación');
    });

    it('un rechazo permanente conserva el borrador y muestra el aviso específico (sin pasar a done)', async () => {
      const { fixture, page, el } = await setup();
      saveSession.mockRejectedValue(new WorkoutRejectedError({ status: 400, code: '22023', message: 'inválido' }));
      page.nextExercise();
      page.nextExercise();
      fixture.detectChanges();
      answerAll();
      await page.save();
      fixture.detectChanges();
      expect(page.phase()).toBe('finish');
      expect(page.saving()).toBe(false);
      expect(page.saveError()?.title).toBe('No se pudo guardar en tu cuenta.');
      expect(page.saveError()?.body).toContain('Revisa tus respuestas y toca Guardar otra vez');
      expect(store.has('session.day-1')).toBe(true);
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('No se pudo guardar en tu cuenta.');
      // Reintentar limpia el error y vuelve a llamar.
      saveSession.mockResolvedValue('saved');
      answerAll();
      await page.save();
      expect(saveSession).toHaveBeenCalledTimes(2);
      expect(page.saveError()).toBeNull();
      expect(page.phase()).toBe('done');
    });

    it('un rechazo por cuota (DG010) muestra el mensaje del servidor y conserva el borrador', async () => {
      const { page } = await setup();
      saveSession.mockRejectedValue(
        new WorkoutRejectedError({ status: 400, code: 'DG010', message: 'Llegaste al máximo de 20000 entrenamientos' }),
      );
      page.nextExercise();
      page.nextExercise();
      answerAll();
      await page.save();
      expect(page.phase()).toBe('finish');
      expect(page.saveError()?.body).toContain('Llegaste al máximo de 20000 entrenamientos');
      expect(store.has('session.day-1')).toBe(true);
    });

    it('si no cabe en el teléfono (WorkoutNotStoredError) pide liberar espacio y conserva el borrador', async () => {
      const { page } = await setup();
      saveSession.mockRejectedValue(new WorkoutNotStoredError());
      page.nextExercise();
      page.nextExercise();
      answerAll();
      await page.save();
      expect(page.phase()).toBe('finish');
      expect(page.saveError()?.title).toContain('No hay espacio');
      expect(page.saveError()?.body).toContain('sigue en pantalla');
      expect(page.saveError()?.body).toContain('Libera espacio');
      expect(store.has('session.day-1')).toBe(true);
    });

    it('un error no permanente (p. ej. sin sesión) muestra el aviso genérico y conserva el borrador', async () => {
      const { page } = await setup();
      saveSession.mockRejectedValue(new Error('Sin sesión'));
      page.nextExercise();
      page.nextExercise();
      answerAll();
      await page.save();
      expect(page.phase()).toBe('finish');
      expect(page.saveError()?.title).toBe('No se pudo guardar.');
      expect(store.has('session.day-1')).toBe(true);
    });

    it('no envía dos veces mientras guarda (doble toque)', async () => {
      const { page } = await setup();
      let release: (v: 'saved') => void = () => undefined;
      saveSession.mockReturnValue(new Promise<'saved'>((r) => (release = r)));
      page.nextExercise();
      page.nextExercise();
      answerAll();
      const first = page.save();
      void page.save();
      expect(saveSession).toHaveBeenCalledTimes(1);
      release('saved');
      await first;
    });

    it('el client_id es el mismo en reintentos del mismo entrenamiento', async () => {
      const { page } = await setup();
      saveSession.mockRejectedValueOnce(new Error('x'));
      page.nextExercise();
      page.nextExercise();
      answerAll();
      await page.save();
      await page.save();
      const ids = saveSession.mock.calls.map((c) => (c[0] as SessionPayload).client_id);
      expect(ids[0]).toBeTruthy();
      expect(ids[1]).toBe(ids[0]);
    });
  });

  describe('calificación del ejercicio', () => {
    async function toRatingScreen() {
      const ctx = await setup();
      await start(ctx.fixture);
      ctx.page.finishSet();
      ctx.page.chooseRir(2);
      await settle(ctx.fixture, 60_000);
      ctx.page.finishSet();
      ctx.page.chooseRir(2);
      ctx.fixture.detectChanges();
      return ctx;
    }
    const swapOffer = (el: HTMLElement) => buttonByText(el, 'Cambiarlo por otro la próxima vez');

    it('sin calificar no ofrece cambio; con 5 o más tampoco', async () => {
      const { fixture, page, el } = await toRatingScreen();
      expect(page.ratingFor('ex-bench')).toBeNull();
      expect(swapOffer(el)).toBeUndefined();
      page.rate('ex-bench', 5);
      fixture.detectChanges();
      expect(swapOffer(el)).toBeUndefined();
    });

    it('con 4 o menos ofrece cambiar el ejercicio; con 5 deja de ofrecerlo', async () => {
      const { fixture, page, el } = await toRatingScreen();
      const dots = [...el.querySelectorAll<HTMLElement>('.scale .dot')];
      expect(dots.length).toBe(10);
      dots[3].click(); // 4
      fixture.detectChanges();
      expect(page.ratingFor('ex-bench')).toBe(4);
      expect(swapOffer(el)).toBeTruthy();
      dots[4].click(); // 5
      fixture.detectChanges();
      expect(page.ratingFor('ex-bench')).toBe(5);
      expect(swapOffer(el)).toBeUndefined();
      dots[0].click(); // 1
      fixture.detectChanges();
      expect(swapOffer(el)).toBeTruthy();
    });

    it('la calificación se envía como ratings y se puede cambiar', async () => {
      const { page } = await toRatingScreen();
      page.rate('ex-bench', 3);
      page.rate('ex-bench', 9);
      page.nextExercise();
      page.goNext(); // el ejercicio por tiempo aún no se hizo: no exige calificación
      answerAll();
      await page.save();
      expect((saveSession.mock.calls[0][0] as SessionPayload).ratings).toEqual([
        { exercise_id: 'ex-bench', rating: 9 },
      ]);
    });

    it('con calificación <= 4 el motivo del cambio se fija en "no me gusta"', async () => {
      const { page } = await toRatingScreen();
      page.swapReason.set('muy_dificil');
      page.rate('ex-bench', 4);
      await page.openSwap();
      expect(page.swapReason()).toBe('no_me_gusta');
      page.swapOpen.set(false);
      page.rate('ex-bench', 9);
      page.swapReason.set('muy_dificil');
      await page.openSwap();
      expect(page.swapReason()).toBe('muy_dificil');
    });
  });

  describe('cambio de ejercicio (swap)', () => {
    it('abre el selector, carga alternativas y reemplaza en la rutina con el motivo elegido', async () => {
      const { fixture, page, el } = await setup();
      buttonByText(el, 'Cambiar ejercicio')!.click();
      await settle(fixture);
      expect(page.swapOpen()).toBe(true);
      expect(alternatives).toHaveBeenCalledWith(expect.objectContaining({ id: 'routine-1' }), 'ex-bench');
      expect(page.alternatives()).toEqual([alt]);
      expect(page.alternativesLoading()).toBe(false);

      page.swapReason.set('molestia');
      await page.chooseAlternative(alt);
      expect(swapExercise).toHaveBeenCalledWith('routine-1', 'ex-bench', alt.item, 'molestia');
      expect(page.swapOpen()).toBe(false);
      expect(page.swapping()).toBe(false);
      expect(page.items()[0].exercise_id).toBe('ex-alt');
      expect(page.items()[0].id).toBe('re-1'); // conserva id y posición
      expect(page.items()[0].position).toBe(1);
      expect(page.items()[0].sets).toBe(3);
      expect(page.phase()).toBe('exercise');
      expect(page.current()?.name).toBe('Press con mancuernas');
    });

    it('opciones de motivo disponibles', async () => {
      const { page } = await setup();
      expect(page.swapReasons.map((r) => r.value)).toEqual([
        'no_me_gusta',
        'molestia',
        'no_hay_maquina',
        'muy_dificil',
      ]);
      expect(page.swapReason()).toBe('no_me_gusta');
    });

    it('si el cambio falla no modifica el día y libera swapping', async () => {
      const { page } = await setup();
      swapExercise.mockRejectedValue(new Error('red'));
      await page.openSwap();
      await page.chooseAlternative(alt);
      expect(page.items()[0].exercise_id).toBe('ex-bench');
      expect(page.swapping()).toBe(false);
    });

    it('sin alternativas (error del servicio) deja la lista vacía', async () => {
      const { page } = await setup();
      alternatives.mockRejectedValue(new Error('x'));
      await page.openSwap();
      expect(page.alternatives()).toEqual([]);
      expect(page.alternativesLoading()).toBe(false);
    });

    it('A4: si la búsqueda falla muestra el error con Reintentar (no el vacío falso) y reintenta', async () => {
      const { page } = await setup();
      alternatives.mockRejectedValueOnce(new Error('x'));
      await page.openSwap();
      expect(page.alternativesError()).toBe(true);
      await page.openSwap();
      expect(page.alternativesError()).toBe(false);
      expect(page.alternatives()).toEqual([alt]);
    });

    it('A6: la salida ofrece Seguir entrenando primero y avisa que el avance queda guardado', async () => {
      const { page } = await setup();
      const alerts = TestBed.inject(AlertController);
      const create = vi.spyOn(alerts, 'create');
      alertRole = 'keep';
      await page.exit();
      const cfg = create.mock.calls[0][0] as { message?: string; buttons: { text: string }[] };
      expect(cfg.buttons.map((b) => b.text)).toEqual([
        'Seguir entrenando',
        'Salir y seguir después',
        'Terminar el día ahora',
      ]);
      expect(cfg.message).toBe('Tu avance queda guardado en este teléfono.');
    });

    it('A8: ignora un segundo guardado de ajustes mientras el primero sigue en curso', async () => {
      const { page } = await setup();
      const save = vi.fn(() => new Promise<void>(() => undefined));
      (page as unknown as { progression: { saveSettings: unknown } }).progression.saveSettings = save;
      void page.saveLoadSettings({} as never);
      void page.saveLoadSettings({} as never);
      expect(save).toHaveBeenCalledTimes(1);
      expect(page.savingSettings()).toBe(true);
    });

    it('cambiar tras terminar la serie (fase rir) no interrumpe: sigue en rir y avisa para la próxima vez', async () => {
      const { fixture, page } = await setup();
      await start(fixture);
      page.finishSet();
      page.chooseRir(2);
      await settle(fixture, 61_000);
      page.finishSet();
      page.chooseRir(2);
      expect(page.phase()).toBe('rir');
      await page.openSwap();
      await page.chooseAlternative(alt);
      expect(page.phase()).toBe('rir');
      expect(page.items()[0].exercise_id).toBe('ex-alt');
    });
  });

  describe('presencia fuera de pantalla', () => {
    const lastCall = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls[fn.mock.calls.length - 1][0];

    it('arranca al empezar, sigue el descanso con su hora de fin y se detiene al terminar el día', async () => {
      const { fixture, page } = await setup();
      fixture.detectChanges();
      expect(presenceMock.start).toHaveBeenCalledTimes(1);
      expect(lastCall(presenceMock.start)).toEqual({ phase: 'exercise', title: 'Press de banca' });

      await start(fixture);
      page.finishSet();
      page.chooseRir(2);
      fixture.detectChanges();
      expect(page.phase()).toBe('rest');
      const end = page.timerEndsAt()!;
      expect(lastCall(presenceMock.update)).toEqual({ phase: 'rest', restEndsAt: end, title: 'Press de banca' });

      page.addRest(15);
      fixture.detectChanges();
      expect(lastCall(presenceMock.update)).toMatchObject({ phase: 'rest', restEndsAt: end + 15_000 });

      page.pauseWorkout();
      fixture.detectChanges();
      expect(lastCall(presenceMock.update)).toEqual({ phase: 'exercise', title: 'Press de banca' });
      page.resumeWorkout();
      fixture.detectChanges();
      expect(lastCall(presenceMock.update)).toMatchObject({ phase: 'rest' });

      page.endRest();
      fixture.detectChanges();
      expect(lastCall(presenceMock.update)).toEqual({ phase: 'exercise', title: 'Press de banca' });

      page.phase.set('finish');
      fixture.detectChanges();
      expect(presenceMock.stop).toHaveBeenCalledTimes(1);
      page.phase.set('done');
      fixture.detectChanges();
      expect(presenceMock.stop).toHaveBeenCalledTimes(1);
    });

    it('indica la ruta del entrenamiento para que la notificación vuelva ahí', async () => {
      const { fixture } = await setup();
      fixture.detectChanges();
      expect(presenceMock.setResumeUrl).toHaveBeenCalledWith('/entrenar/day-1');
    });

    it('sin borrador activo detiene un servicio nativo huérfano', async () => {
      const { fixture } = await setup(undefined, { keepPrep: true });
      fixture.detectChanges();
      expect(presenceMock.stopOrphan).toHaveBeenCalled();
    });

    describe('vuelta a primer plano (APK)', () => {
      let stateCb: ((s: { isActive: boolean }) => void) | null;
      let remove: ReturnType<typeof vi.fn>;
      beforeEach(() => {
        stateCb = null;
        remove = vi.fn(async () => undefined);
        vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
        vi.mocked(App.addListener).mockImplementation(((_e: string, cb: (s: { isActive: boolean }) => void) => {
          stateCb = cb;
          return Promise.resolve({ remove });
        }) as never);
      });
      afterEach(() => {
        vi.mocked(Capacitor.isNativePlatform).mockRestore();
      });

      it('appStateChange activo recalcula y vuelve a reflejar la fase; visibilitychange simultáneo no duplica', async () => {
        const { fixture } = await setup();
        fixture.detectChanges();
        await settle(fixture, 1000);
        expect(stateCb).not.toBeNull();
        presenceMock.update.mockClear();
        stateCb!({ isActive: false });
        expect(presenceMock.update).not.toHaveBeenCalled();
        stateCb!({ isActive: true });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(presenceMock.update).toHaveBeenCalledTimes(1);
        expect(lastCall(presenceMock.update)).toEqual({ phase: 'exercise', title: 'Press de banca' });
        await settle(fixture, 400);
        stateCb!({ isActive: true });
        expect(presenceMock.update).toHaveBeenCalledTimes(2);
      });

      it('suelta el listener al salir', async () => {
        const { fixture } = await setup();
        fixture.detectChanges();
        await settle(fixture, 0);
        fixture.destroy();
        expect(remove).toHaveBeenCalled();
      });
    });

    it('al salir de la pantalla se detiene', async () => {
      const { fixture } = await setup();
      fixture.detectChanges();
      fixture.destroy();
      expect(presenceMock.stop).toHaveBeenCalled();
    });

    it('explica el permiso una vez: Ahora no lo recuerda y no vuelve a salir', async () => {
      presenceMock.needsPrompt.mockResolvedValue(true);
      const { fixture, page, el } = await setup();
      fixture.detectChanges();
      expect(page.presenceAsk()).toBe(true);
      expect(el.querySelector('[role="dialog"]')?.textContent).toContain('Avisos de descanso');
      buttonByText(el, 'Ahora no')!.click();
      fixture.detectChanges();
      expect(presenceMock.decline).toHaveBeenCalledWith({ remember: true });
      expect(presenceMock.ensurePermissions).not.toHaveBeenCalled();
      expect(page.presenceAsk()).toBe(false);
      // El servicio ya recuerda la decisión: no se vuelve a mostrar.
      presenceMock.needsPrompt.mockResolvedValue(false);
      page.onPrestartReady({ mobility: 'hecha', availableMinutes: null });
      await settle(fixture);
      expect(page.presenceAsk()).toBe(false);
    });

    it('Permitir pide el permiso y deja la presencia al día', async () => {
      presenceMock.needsPrompt.mockResolvedValue(true);
      const { fixture, page, el } = await setup();
      fixture.detectChanges();
      buttonByText(el, 'Permitir')!.click();
      await settle(fixture);
      expect(presenceMock.ensurePermissions).toHaveBeenCalledWith({ remember: true });
      expect(page.presenceAsk()).toBe(false);
    });

    it('si la app queda oculta 2 minutos durante un descanso de 60 s, al volver ya terminó y se registra el descanso real', async () => {
      const { fixture, page } = await setup();
      await start(fixture);
      page.finishSet();
      page.chooseRir(2);
      fixture.detectChanges();
      expect(page.phase()).toBe('rest');
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      // Sin temporizadores activos en segundo plano: solo avanza el reloj.
      vi.setSystemTime(Date.now() + 120_000);
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      fixture.detectChanges();
      expect(page.phase()).toBe('set');
      expect(page.setNumber()).toBe(2);
      page.finishSet();
      expect(page.sets()[1].rest_s).toBe(120);
    });
  });

  describe('descanso', () => {
    async function toRest() {
      const ctx = await setup();
      await start(ctx.fixture);
      ctx.page.finishSet();
      ctx.page.chooseRir(2);
      ctx.fixture.detectChanges();
      return ctx;
    }

    it('+15 s suma 15 segundos al descanso y -15 s los quita', async () => {
      const { fixture, page, el } = await toRest();
      expect(page.phase()).toBe('rest');
      expect(page.timerLeft()).toBe(60);
      buttonByText(el, '+15 s')!.click();
      await settle(fixture);
      expect(page.timerLeft()).toBe(75);
      page.addRest(30);
      await settle(fixture);
      expect(page.timerLeft()).toBe(105);
      buttonByText(el, '−15 s')!.click();
      await settle(fixture);
      expect(page.timerLeft()).toBe(90);
    });

    it('"Saltar descanso" pasa a la siguiente serie y registra el descanso real', async () => {
      const { fixture, page, el } = await toRest();
      await settle(fixture, 12_000);
      buttonByText(el, 'Saltar')!.click();
      fixture.detectChanges();
      expect(page.phase()).toBe('set');
      expect(page.timerEndsAt()).toBeNull();
      expect(page.setNumber()).toBe(2);
      page.finishSet();
      expect(page.sets()[1].rest_s).toBe(12);
    });

    it('al terminar el tiempo el descanso pasa solo a la serie siguiente', async () => {
      const { fixture, page } = await toRest();
      await settle(fixture, 59_000);
      expect(page.phase()).toBe('rest');
      await settle(fixture, 2_000); // el descanso termina en el primer tick posterior al vencimiento
      expect(page.phase()).toBe('set');
    });

    it('pausar congela el descanso y reanudar lo retoma con el tiempo restante', async () => {
      const { fixture, page, el } = await toRest();
      await settle(fixture, 20_000);
      page.pauseWorkout();
      fixture.detectChanges();
      expect(page.paused()).toBe(true);
      expect(el.querySelector('[role="dialog"]')?.textContent).toContain('Entrenamiento en pausa');
      expect(page.canPause()).toBe(false);
      await settle(fixture, 120_000);
      expect(page.phase()).toBe('rest'); // en pausa no avanza
      page.resumeWorkout();
      await settle(fixture);
      expect(page.paused()).toBe(false);
      expect(page.timerLeft()).toBe(40);
      expect(page['pausedTotalMs']).toBe(120_000);
    });
  });

  describe('fin anticipado y motivos', () => {
    it('terminar el día confirma, marca incompleto y muestra motivos; keepTraining vuelve al primer ejercicio sin hacer', async () => {
      const { fixture, page, el } = await setup();
      await start(fixture);
      page.finishSet();
      page.chooseRir(2);
      await settle(fixture, 61_000);
      await page.askEndDay();
      fixture.detectChanges();
      expect(page.phase()).toBe('finish');
      expect(page.endedEarly()).toBe(true);
      expect(page.incomplete()).toBe(true);
      expect(el.textContent).toContain('Fin del día');
      expect(el.textContent).toContain('Hiciste 1 de 2 ejercicios.');
      expect(el.textContent).toContain('¿Por qué terminaste antes?');
      expect(el.querySelectorAll('.reasons .reason').length).toBeGreaterThanOrEqual(page.endReasonOptions.length);

      page.keepTraining();
      fixture.detectChanges();
      expect(page.endedEarly()).toBe(false);
      expect(page.endReasons()).toEqual([]);
      expect(page.finishedAt()).toBeNull();
      expect(page.phase()).toBe('exercise');
      expect(page.index()).toBe(1); // el ejercicio 0 ya tiene series: vuelve al primero sin hacer
    });

    it('keepTraining va al primer ejercicio sin series', async () => {
      const { page } = await setup();
      page.sets.set([
        { exercise_id: 'ex-bench', set_number: 1, reps: 8, weight_kg: 40, rir: 2, duration_s: 10, rest_s: 0 },
      ]);
      await page.askEndDay();
      page.keepTraining();
      expect(page.index()).toBe(1);
    });

    it('si no se confirma el cierre anticipado, no cambia nada', async () => {
      const { page } = await setup();
      alertRole = 'cancel';
      await page.askEndDay();
      expect(page.phase()).toBe('exercise');
      expect(page.endedEarly()).toBe(false);
    });

    it('envía end_reasons y end_note solo si el día quedó incompleto', async () => {
      const { page } = await setup();
      await page.askEndDay();
      page.toggleEndReason('cansancio');
      page.toggleEndReason('dolor');
      page.toggleEndReason('sin_tiempo');
      page.toggleEndReason('dolor'); // quitar
      page.endNote.set('  me dolió el hombro  ');
      answerAll();
      await page.save();
      const p = saveSession.mock.calls[0][0] as SessionPayload;
      expect(p).toMatchObject({
        ended_early: true,
        end_reasons: ['cansancio', 'sin_tiempo'],
        end_note: 'me dolió el hombro',
        exercises_planned: 2,
        exercises_done: 0,
        skipped_exercises: ['ex-bench', 'ex-plank'],
      });
    });

    it('si el día se completó, ignora motivos y nota aunque estén cargados', async () => {
      const { page } = await setup();
      page.sets.set([
        { exercise_id: 'ex-bench', set_number: 1, reps: 8, weight_kg: 40, rir: 2, duration_s: 10, rest_s: 0 },
        { exercise_id: 'ex-plank', set_number: 1, reps: null, weight_kg: null, rir: null, duration_s: 30, rest_s: 0 },
      ]);
      page.endReasons.set(['otro']);
      page.endNote.set('x');
      answerAll();
      await page.save();
      const p = saveSession.mock.calls[0][0] as SessionPayload;
      expect(p).toMatchObject({
        ended_early: false,
        end_reasons: [],
        end_note: null,
        exercises_done: 2,
        skipped_exercises: [],
      });
    });

    it('terminar el día solo pide motivos en la plantilla cuando está incompleto', async () => {
      const { fixture, page, el } = await setup();
      page.sets.set([
        { exercise_id: 'ex-bench', set_number: 1, reps: 8, weight_kg: 40, rir: 2, duration_s: 10, rest_s: 0 },
        { exercise_id: 'ex-plank', set_number: 1, reps: null, weight_kg: null, rir: null, duration_s: 30, rest_s: 0 },
      ]);
      page.goNext(); // con series sin calificar, nextExercise() ya no avanza (R3); la flecha sí
      page.goNext();
      fixture.detectChanges();
      expect(el.textContent).not.toContain('¿Por qué terminaste antes?');
    });

    it('al terminar el último ejercicio con otros sin hacer también es incompleto', async () => {
      const { fixture, page, el } = await setup();
      page.goNext(); // ir al segundo
      page.goNext(); // último: cierra el día
      fixture.detectChanges();
      expect(page.phase()).toBe('finish');
      expect(page.incomplete()).toBe(true);
      expect(el.textContent).toContain('¿Por qué terminaste antes?');
    });
  });

  describe('molestias y estado declarado', () => {
    it('envía discomfort_areas y discomfort_note (recortada) cuando hay zonas marcadas', async () => {
      const { fixture, page, el } = await setup();
      page.nextExercise();
      page.nextExercise();
      fixture.detectChanges();
      const zones = [...el.querySelectorAll<HTMLElement>('.reasons .reason')];
      expect(zones.length).toBeGreaterThan(0);
      const area = page.bodyAreas[0].value;
      const other = page.bodyAreas[1].value;
      page.toggleDiscomfort(area);
      page.toggleDiscomfort(other);
      page.toggleDiscomfort(other); // quitar
      page.discomfortNote.set('  pinchazo al subir  ');
      answerAll();
      await page.save();
      const p = saveSession.mock.calls[0][0] as SessionPayload;
      expect(p.discomfort_areas).toEqual([area]);
      expect(p.discomfort_note).toBe('pinchazo al subir');
    });

    it('sin zonas marcadas la nota se descarta (null) aunque exista texto', async () => {
      const { page } = await setup();
      page.discomfortNote.set('texto suelto');
      page.nextExercise();
      page.nextExercise();
      answerAll();
      await page.save();
      const p = saveSession.mock.calls[0][0] as SessionPayload;
      expect(p.discomfort_areas).toEqual([]);
      expect(p.discomfort_note).toBeNull();
    });

    it('nota vacía con zonas marcadas se envía como null', async () => {
      const { page } = await setup();
      page.toggleDiscomfort(page.bodyAreas[0].value);
      page.discomfortNote.set('   ');
      page.nextExercise();
      page.nextExercise();
      answerAll();
      await page.save();
      expect((saveSession.mock.calls[0][0] as SessionPayload).discomfort_note).toBeNull();
    });

    it('R7: con todo respondido, readiness, fatigue, sRPE y guía no viajan como null; notes vacío sí', async () => {
      const { page } = await setup();
      page.feedback.set('   ');
      page.nextExercise();
      page.nextExercise();
      answerAll();
      await page.save();
      const p = saveSession.mock.calls[0][0] as SessionPayload;
      expect(p).toMatchObject({ readiness: 3, fatigue: 2, session_rpe: 7, guide_rating: 4, notes: null });
      expect(p.discomfort_areas).toEqual([]);
    });

    it('la plantilla muestra el campo de nota solo cuando hay zonas marcadas', async () => {
      const { fixture, page, el } = await setup();
      page.nextExercise();
      page.nextExercise();
      fixture.detectChanges();
      expect(el.textContent).not.toContain('¿Qué sentiste?');
      expect(el.querySelectorAll('ion-textarea').length).toBe(1); // solo "¿Algo que mejorar?"
      page.toggleDiscomfort(page.bodyAreas[0].value);
      fixture.detectChanges();
      expect(el.querySelectorAll('ion-textarea').length).toBe(2);
    });
  });

  /**
   * Respuestas obligatorias (requisito del dueño: "deben responder obligatoriamente las calificaciones y
   * todo al finalizar la sesión"). Contrato de selectores para la implementación:
   *  - cada pregunta obligatoria del cierre vive en un contenedor `[data-question="<clave>"]`, fuera de
   *    cualquier <details>. Claves: `rating:<exercise_id>` (solo ejercicios con serie de trabajo sin
   *    calificar), `end_reasons` (solo si la sesión quedó incompleta), `session_rpe`, `readiness`,
   *    `fatigue`, `discomfort`, `guide_rating`. Orden en pantalla: calificaciones, end_reasons, resto.
   *  - contador `[data-testid="answer-counter"]` con el texto "X de Y respondidas".
   *  - aviso `[data-testid="missing-answers"]` con role="alert": "Te faltan N respuestas" (N=1: "Te falta 1 respuesta").
   *  - pendiente marcada tras intentar guardar: `aria-invalid="true"` en el contenedor o el texto "Falta responder".
   *  - molestias: botón "Sin molestias" (alterna con las zonas; con una zona hay que dar intensidad 0-10).
   */
  describe('respuestas obligatorias (R1 a R7)', () => {
    const norm = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const q = (el: HTMLElement, key: string) => el.querySelector<HTMLElement>(`[data-question="${key}"]`);
    const isOn = (b: HTMLElement | undefined) =>
      !!b && (b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true');
    const pendingKeys = (el: HTMLElement) =>
      [...el.querySelectorAll<HTMLElement>('[data-question]')]
        .filter((x) => x.getAttribute('aria-invalid') === 'true' || /Falta responder/.test(x.textContent ?? ''))
        .map((x) => x.getAttribute('data-question'));
    const focusedKey = () => document.activeElement?.closest('[data-question]')?.getAttribute('data-question') ?? null;
    const alertEl = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-testid="missing-answers"]');
    const counter = (el: HTMLElement) => norm(el.querySelector('[data-testid="answer-counter"]'));
    const blocked = (el: HTMLElement) => (mainButton(el)?.hasAttribute('disabled') ?? true) === true;
    const workSet = (exercise_id: string, set_number = 1) => ({
      exercise_id,
      set_number,
      reps: 8,
      weight_kg: 40,
      rir: 2,
      duration_s: 10,
      rest_s: 0,
    });
    const timedSet = {
      exercise_id: 'ex-plank',
      set_number: 1,
      reps: null,
      weight_kg: null,
      rir: null,
      duration_s: 30,
      rest_s: 0,
    };

    /** Día completo (ambos ejercicios con series) sin calificar, en el cierre. */
    async function toFinish() {
      const ctx = await setup();
      ctx.page.sets.set([workSet('ex-bench'), timedSet]);
      ctx.page.goNext(); // las flechas no exigen calificar (R3: el cierre lo pide)
      ctx.page.goNext();
      ctx.fixture.detectChanges();
      expect(ctx.page.phase()).toBe('finish');
      return ctx;
    }
    async function pressSave(ctx: { fixture: ComponentFixture<WorkoutPage>; el: HTMLElement }) {
      mainButton(ctx.el)!.click();
      await settle(ctx.fixture, 100);
    }

    describe('R1 · repeticiones en reserva', () => {
      async function toRir() {
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.finishSet();
        ctx.fixture.detectChanges();
        expect(ctx.page.phase()).toBe('rir');
        return ctx;
      }

      it('R1: sin responder no hay acción principal ni se avanza con goNext, goTo ni la flecha', async () => {
        const { fixture, page, el } = await toRir();
        expect(mainButton(el)).toBeNull();
        page.goNext();
        page.goTo(1);
        el.querySelectorAll<HTMLElement>('ion-footer ion-button.nav')[1].click();
        fixture.detectChanges();
        expect(page.phase()).toBe('rir');
        expect(page.index()).toBe(0);
        expect(page.sets()).toHaveLength(1);
        expect(page.sets()[0].rir).toBeNull();
        expect(el.textContent).toContain('¿Cuántas más podías hacer?');
      });

      it('R1: nextExercise() tampoco deja la serie con rir null', async () => {
        const { page } = await toRir();
        page.nextExercise();
        expect(page.index()).toBe(0);
        expect(page.phase()).toBe('rir');
      });

      it('R1: respondido el RIR se sigue normalmente', async () => {
        const { fixture, page } = await toRir();
        page.chooseRir(2);
        fixture.detectChanges();
        expect(page.phase()).toBe('rest');
        expect(page.sets()[0].rir).toBe(2);
      });

      it('R1: volver atrás para corregir sí se permite', async () => {
        day = {
          ...DAY,
          routine_exercises: [DAY.routine_exercises[0], { ...DAY.routine_exercises[1], exercise_id: 'ex-alt' }],
        };
        const ctx = await setup();
        ctx.page.goNext();
        await start(ctx.fixture);
        ctx.page.finishSet();
        ctx.fixture.detectChanges();
        expect(ctx.page.phase()).toBe('rir');
        expect(ctx.page.index()).toBe(1);
        ctx.page.goTo(0);
        ctx.fixture.detectChanges();
        expect(ctx.page.index()).toBe(0);
        expect(ctx.page.phase()).toBe('exercise');
      });

      it('R1b: volver atrás con la serie sin RIR la descarta y el payload nunca lleva series de trabajo con rir null', async () => {
        day = {
          ...DAY,
          routine_exercises: [
            DAY.routine_exercises[0],
            { ...DAY.routine_exercises[1], exercise_id: 'ex-alt', reps_min: 8, reps_max: 12 },
          ],
        };
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.finishSet();
        ctx.page.chooseRir(2); // serie 1 de ex-bench, con RIR
        ctx.page.goNext();
        ctx.fixture.detectChanges();
        await start(ctx.fixture);
        ctx.page.finishSet(); // serie de ex-alt sin RIR
        ctx.fixture.detectChanges();
        expect(ctx.page.sets()).toHaveLength(2);
        ctx.page.goTo(0);
        ctx.fixture.detectChanges();
        expect(ctx.page.sets()).toHaveLength(1);
        expect(ctx.page.sets()[0]).toMatchObject({ exercise_id: 'ex-bench', rir: 2 });
        ctx.page.goNext();
        ctx.page.goNext();
        ctx.fixture.detectChanges();
        answerAll();
        await ctx.page.save();
        const sent = saveSession.mock.calls[0][0] as SessionPayload;
        expect(sent.sets.filter((x) => x.rir === null && x.reps !== null && x.set_kind !== 'aproximacion')).toEqual([]);
      });

      it('R1b: terminar el día con la serie sin RIR también la descarta', async () => {
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.finishSet();
        ctx.fixture.detectChanges();
        expect(ctx.page.sets()).toHaveLength(1);
        await ctx.page.askEndDay();
        expect(ctx.page.sets()).toEqual([]);
        expect(ctx.page.phase()).toBe('finish');
      });

      it('R1: las aproximaciones no piden RIR', async () => {
        plans = new Map([
          [
            'ex-bench',
            {
              exercise_id: 'ex-bench',
              load: 60,
              sets: 1,
              reps: [8, 10],
              rir: [2, 3],
              rest_sec: 60,
              set_plan: [
                { kind: 'aproximacion', reps: [5, 5], rir: null, rest_sec: 30, counts_as_volume: false, load_pct: 0.5 },
                { kind: 'efectiva', reps: [8, 10], rir: 2, rest_sec: 60, counts_as_volume: true },
              ],
              decisions: [],
              explanation: [],
              swap_suggested: false,
              progression_blocked: false,
              recovery_recommended: false,
              load_explanation: null,
            } as unknown as PlannedExercise,
          ],
        ]);
        const { fixture, page, el } = await setup();
        await start(fixture);
        mainButton(el)!.click();
        fixture.detectChanges();
        expect(page.phase()).toBe('rest');
        expect(el.textContent).not.toContain('¿Cuántas más podías hacer?');
      });
    });

    describe('R3 · calificación de cada ejercicio', () => {
      async function toRatingScreen() {
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.finishSet();
        ctx.page.chooseRir(2);
        await settle(ctx.fixture, 60_000);
        ctx.page.finishSet();
        ctx.page.chooseRir(2);
        ctx.fixture.detectChanges();
        return ctx;
      }

      it('R3: sin calificar, "Siguiente ejercicio" no avanza (botón ni nextExercise)', async () => {
        const { fixture, page, el } = await toRatingScreen();
        expect(page.ratingFor('ex-bench')).toBeNull();
        expect(blocked(el)).toBe(true);
        mainButton(el)?.click();
        page.nextExercise();
        fixture.detectChanges();
        expect(page.index()).toBe(0);
        expect(page.phase()).toBe('rir');
      });

      it('R3: calificado, avanza', async () => {
        const { fixture, page, el } = await toRatingScreen();
        page.rate('ex-bench', 6);
        fixture.detectChanges();
        expect(mainLabel(el)).toBe('Siguiente ejercicio');
        mainButton(el)!.click();
        fixture.detectChanges();
        expect(page.index()).toBe(1);
      });

      it('R3: en el último ejercicio "Terminar el día" tampoco avanza sin calificar', async () => {
        const { fixture, page, el } = await setup();
        page.goNext(); // plank (por tiempo, 1 serie)
        fixture.detectChanges();
        await start(fixture);
        page.finishTimed();
        fixture.detectChanges();
        expect(page.phase()).not.toBe('finish');
        expect(el.querySelector('app-exercise-rating')).toBeTruthy();
        expect(el.textContent).not.toContain('¿Cuántas más podías hacer?');
        expect(blocked(el)).toBe(true);
        page.nextExercise();
        fixture.detectChanges();
        expect(page.phase()).not.toBe('finish');
        page.rate('ex-plank', 9);
        fixture.detectChanges();
        expect(mainLabel(el)).toBe('Terminar el día');
        mainButton(el)!.click();
        fixture.detectChanges();
        expect(page.phase()).toBe('finish');
      });

      it('R3: un ejercicio por tiempo en serie intermedia sigue con su descanso y se califica al terminar', async () => {
        day = {
          ...DAY,
          routine_exercises: [DAY.routine_exercises[0], { ...DAY.routine_exercises[1], sets: 2, rest_seconds: 30 }],
        };
        const { fixture, page, el } = await setup();
        page.goNext();
        await start(fixture);
        page.finishTimed();
        fixture.detectChanges();
        expect(page.phase()).toBe('rest');
        await settle(fixture, 31_000);
        expect(page.phase()).toBe('timed');
        page.finishTimed();
        fixture.detectChanges();
        expect(el.querySelector('app-exercise-rating')).toBeTruthy();
        expect(blocked(el)).toBe(true);
      });

      it('R3: la pantalla final pide calificar lo que quedó sin calificar y no guarda sin eso', async () => {
        const { fixture, page, el } = await toFinish();
        expect(q(el, 'rating:ex-bench')).toBeTruthy();
        expect(q(el, 'rating:ex-plank')).toBeTruthy();
        answerAll(['rating:ex-bench', 'rating:ex-plank']);
        q(el, 'rating:ex-plank')!.querySelectorAll<HTMLElement>('.scale .dot')[8].click(); // 9
        fixture.detectChanges();
        expect(page.ratingFor('ex-plank')).toBe(9);
        await pressSave({ fixture, el });
        expect(saveSession).not.toHaveBeenCalled();
        expect(pendingKeys(el)).toEqual(['rating:ex-bench']);
        q(el, 'rating:ex-bench')!.querySelectorAll<HTMLElement>('.scale .dot')[2].click(); // 3
        fixture.detectChanges();
        await pressSave({ fixture, el });
        expect(saveSession).toHaveBeenCalledTimes(1);
        expect((saveSession.mock.calls[0][0] as SessionPayload).ratings).toEqual([
          { exercise_id: 'ex-plank', rating: 9 },
          { exercise_id: 'ex-bench', rating: 3 },
        ]);
      });

      it('R3: un ejercicio sin series de trabajo no pide calificación', async () => {
        const { fixture, page, el } = await setup();
        page.sets.set([workSet('ex-bench')]);
        await page.askEndDay();
        fixture.detectChanges();
        expect(q(el, 'rating:ex-bench')).toBeTruthy();
        expect(q(el, 'rating:ex-plank')).toBeNull();
      });
    });

    describe('R4 · cierre', () => {
      it('R4: las preguntas obligatorias ya no van dentro de "Contar más (opcional)"', async () => {
        const { el } = await toFinish();
        for (const k of ['session_rpe', 'readiness', 'fatigue', 'discomfort', 'guide_rating']) {
          expect(q(el, k), k).toBeTruthy();
          expect(q(el, k)!.closest('details'), `${k} dentro de un desplegable`).toBeNull();
        }
      });

      it('R4: muestra "Sin molestias" y las zonas; la nota de molestia y de mejora siguen siendo opcionales', async () => {
        const { el } = await toFinish();
        expect(buttonByText(el, 'Sin molestias')).toBeTruthy();
        expect(q(el, 'discomfort')!.querySelectorAll('.reasons .reason').length).toBeGreaterThanOrEqual(5);
      });

      it.each([
        'rating:ex-bench',
        'rating:ex-plank',
        'session_rpe',
        'readiness',
        'fatigue',
        'discomfort',
        'guide_rating',
      ])('R4/R5: solo falta "%s": no guarda, avisa, marca la pregunta y le da el foco', async (key) => {
        const ctx = await toFinish();
        answerAll([key]);
        await pressSave(ctx);
        expect(saveSession).not.toHaveBeenCalled();
        expect(ctx.page.phase()).toBe('finish');
        expect(norm(alertEl(ctx.el))).toMatch(/Te faltan? 1 respuestas?/);
        expect(pendingKeys(ctx.el)).toEqual([key]);
        expect(focusedKey()).toBe(key);
      });

      it('R4: con la sesión incompleta exige al menos un motivo (end_reasons)', async () => {
        const ctx = await setup();
        ctx.page.sets.set([workSet('ex-bench')]);
        await ctx.page.askEndDay();
        ctx.fixture.detectChanges();
        expect(ctx.page.incomplete()).toBe(true);
        expect(q(ctx.el, 'end_reasons')).toBeTruthy();
        answerAll(['end_reasons']);
        await pressSave(ctx);
        expect(saveSession).not.toHaveBeenCalled();
        expect(pendingKeys(ctx.el)).toEqual(['end_reasons']);
        expect(focusedKey()).toBe('end_reasons');
        ctx.page.toggleEndReason('sin_tiempo');
        ctx.fixture.detectChanges();
        await pressSave(ctx);
        expect(saveSession).toHaveBeenCalledTimes(1);
        expect(lastSaved()).toMatchObject({ ended_early: true, end_reasons: ['sin_tiempo'] });
      });

      it('R4: con la sesión completa no se pide motivo', async () => {
        const { el } = await toFinish();
        expect(q(el, 'end_reasons')).toBeNull();
      });

      it('R4: "Sin molestias" cuenta como respuesta; una zona exige intensidad; las dos opciones se excluyen', async () => {
        const ctx = await toFinish();
        answerAll(['discomfort']);
        const none = () => buttonByText(ctx.el, 'Sin molestias')!;
        none().click();
        ctx.fixture.detectChanges();
        expect(isOn(none())).toBe(true);
        expect(ctx.page.discomfort()).toEqual([]);
        // elegir una zona deselecciona "Sin molestias" y deja la intensidad pendiente
        ctx.page.toggleDiscomfort(ctx.page.bodyAreas[0].value);
        ctx.fixture.detectChanges();
        expect(isOn(none())).toBe(false);
        await pressSave(ctx);
        expect(saveSession).not.toHaveBeenCalled();
        expect(pendingKeys(ctx.el)).toEqual(['discomfort']);
        // con la intensidad queda respondida
        ctx.page.setDiscomfortScore(0);
        ctx.fixture.detectChanges();
        await pressSave(ctx);
        expect(saveSession).toHaveBeenCalledTimes(1);
        expect(lastSaved()).toMatchObject({ discomfort_areas: [ctx.page.bodyAreas[0].value], discomfort_score: 0 });
      });

      it('R4: "Sin molestias" después de marcar una zona la quita', async () => {
        const ctx = await toFinish();
        ctx.page.toggleDiscomfort(ctx.page.bodyAreas[0].value);
        ctx.page.setDiscomfortScore(5);
        ctx.fixture.detectChanges();
        buttonByText(ctx.el, 'Sin molestias')!.click();
        ctx.fixture.detectChanges();
        expect(ctx.page.discomfort()).toEqual([]);
        answerAll();
        await pressSave(ctx);
        expect(lastSaved().discomfort_areas).toEqual([]);
        expect('discomfort_score' in lastSaved()).toBe(false);
      });

      it('R4: las notas (notes, end_note, discomfort_note) siguen siendo opcionales', async () => {
        const ctx = await toFinish();
        answerAll();
        await pressSave(ctx);
        expect(saveSession).toHaveBeenCalledTimes(1);
        expect(lastSaved()).toMatchObject({ notes: null, end_note: null, discomfort_note: null });
      });
    });

    describe('R5 · guardar', () => {
      it('R5: el botón Guardar sigue activo y, sin respuestas, avisa cuántas faltan', async () => {
        const ctx = await toFinish();
        expect(mainLabel(ctx.el)).toBe('Guardar');
        expect(mainButton(ctx.el)!.hasAttribute('disabled')).toBe(false);
        await pressSave(ctx);
        expect(saveSession).not.toHaveBeenCalled();
        expect(ctx.page.phase()).toBe('finish');
        const a = alertEl(ctx.el)!;
        expect(a.getAttribute('role') === 'alert' || a.getAttribute('aria-live') !== null).toBe(true);
        expect(norm(a)).toContain('Te faltan 7 respuestas');
        expect(mainButton(ctx.el)!.hasAttribute('disabled')).toBe(false);
      });

      it('R5: marca cada pendiente, en orden, y el foco va a la primera', async () => {
        const ctx = await toFinish();
        await pressSave(ctx);
        expect(pendingKeys(ctx.el)).toEqual([
          'rating:ex-bench',
          'rating:ex-plank',
          'session_rpe',
          'readiness',
          'fatigue',
          'discomfort',
          'guide_rating',
        ]);
        expect(focusedKey()).toBe('rating:ex-bench');
        ctx.page.rate('ex-bench', 7);
        ctx.page.rate('ex-plank', 7);
        ctx.fixture.detectChanges();
        await pressSave(ctx);
        expect(norm(alertEl(ctx.el))).toContain('Te faltan 5 respuestas');
        expect(focusedKey()).toBe('session_rpe');
      });

      it('R5: contador visible "X de Y respondidas" que se actualiza', async () => {
        const ctx = await toFinish();
        expect(counter(ctx.el)).toContain('0 de 7 respondidas');
        ctx.page.rate('ex-bench', 7);
        ctx.page.sessionRpe.set(6);
        ctx.page.guideRating.set(3);
        ctx.fixture.detectChanges();
        expect(counter(ctx.el)).toContain('3 de 7 respondidas');
        answerAll();
        expect(counter(ctx.el)).toContain('7 de 7 respondidas');
      });

      it('R5: con todo respondido guarda, y el aviso desaparece', async () => {
        const ctx = await toFinish();
        await pressSave(ctx);
        expect(alertEl(ctx.el)).toBeTruthy();
        answerAll();
        await pressSave(ctx);
        expect(saveSession).toHaveBeenCalledTimes(1);
        expect(ctx.page.phase()).toBe('done');
        expect(alertEl(ctx.el)).toBeNull();
      });

      it('A7: "Ir a la que falta" solo aparece si faltan respuestas y enfoca la primera pendiente', async () => {
        const ctx = await toFinish();
        const go = () => ctx.el.querySelector<HTMLElement>('[data-testid="go-missing"]');
        expect(go()).toBeTruthy();
        go()!.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(pendingKeys(ctx.el)).toContain('rating:ex-bench');
        expect(focusedKey()).toBe('rating:ex-bench');
        answerAll();
        expect(go()).toBeNull();
      });

      it('R5: tampoco guarda por la vía programática (save) con respuestas pendientes', async () => {
        const ctx = await toFinish();
        await ctx.page.save();
        expect(saveSession).not.toHaveBeenCalled();
        expect(ctx.page.phase()).toBe('finish');
      });
    });

    describe('R6 · borrar una escala limpiable', () => {
      it.each([
        ['readiness', '¿Cómo llegaste hoy? (recuperación)'],
        ['fatigue', '¿Qué tan fatigado/a quedaste?'],
      ])('R6: al borrar "%s" la pregunta vuelve a quedar pendiente', async (key, label) => {
        const ctx = await toFinish();
        answerAll();
        const group = ctx.el.querySelector<HTMLElement>(`[role="radiogroup"][aria-label^="${label}"]`)!;
        expect(group).toBeTruthy();
        const active = [...group.querySelectorAll<HTMLElement>('.dot')].find((d) => d.classList.contains('on'))!;
        active.click(); // volver a tocar el valor activo lo borra
        ctx.fixture.detectChanges();
        expect(key === 'readiness' ? ctx.page.readiness() : ctx.page.fatigue()).toBeNull();
        expect(counter(ctx.el)).toContain('6 de 7 respondidas');
        await pressSave(ctx);
        expect(saveSession).not.toHaveBeenCalled();
        expect(pendingKeys(ctx.el)).toEqual([key]);
      });
    });

    describe('R7 · payload y salida', () => {
      it('R7: con todo respondido no hay null en los campos obligatorios y discomfort_areas es []', async () => {
        const ctx = await toFinish();
        answerAll();
        await pressSave(ctx);
        const p = lastSaved();
        for (const k of ['session_rpe', 'readiness', 'fatigue', 'guide_rating'] as const) {
          expect(p[k], k).not.toBeNull();
          expect(p[k], k).not.toBeUndefined();
        }
        expect(p.discomfort_areas).toEqual([]);
        expect(p.ratings?.length).toBe(2);
        expect(p.ratings?.every((r) => typeof r.rating === 'number')).toBe(true);
      });

      it('R7: "Salir y seguir después" no cambia: no guarda, conserva el borrador y navega', async () => {
        const ctx = await toFinish();
        alertRole = 'leave';
        await ctx.page.exit();
        expect(saveSession).not.toHaveBeenCalled();
        expect(navigateByUrl).toHaveBeenCalledWith('/rutina', { replaceUrl: true });
        expect(store.has('session.day-1')).toBe(true);
      });
    });

    const lastSaved = () => saveSession.mock.calls.at(-1)![0] as SessionPayload;
  });

  describe('descanso entre ejercicios y series hechas', () => {
    async function finishFirstExercise() {
      const ctx = await setup();
      await start(ctx.fixture);
      ctx.page.weight.set(40);
      ctx.page.reps.set(10);
      ctx.page.finishSet();
      ctx.page.chooseRir(2);
      await settle(ctx.fixture, 61_000);
      ctx.page.weight.set(40);
      ctx.page.reps.set(9);
      ctx.page.finishSet();
      ctx.page.chooseRir(1);
      ctx.page.rate('ex-bench', 8);
      return ctx;
    }

    it('tras calificar el ejercicio entra a descansar con la duración del que viene (o la del que terminó)', async () => {
      const { fixture, page, el } = await finishFirstExercise();
      page.nextExercise();
      fixture.detectChanges();
      expect(page.phase()).toBe('rest');
      expect(page.index()).toBe(1);
      // la plancha trae 0: se usa la del press de banca (60 s)
      expect(page.timerLeft()).toBe(60);
      expect(el.querySelector('[data-testid="rest-next"]')?.textContent).toContain('Plancha');
      expect(el.querySelector('[data-testid="rest-next"]')?.textContent).not.toContain('serie');
    });

    it('usa el descanso del ejercicio que viene cuando trae dato', async () => {
      day = {
        ...DAY,
        routine_exercises: [DAY.routine_exercises[0], { ...DAY.routine_exercises[1], rest_seconds: 45 }],
      };
      const { fixture, page } = await finishFirstExercise();
      page.nextExercise();
      fixture.detectChanges();
      expect(page.timerLeft()).toBe(45);
    });

    it('al agotarse el tiempo empieza el siguiente ejercicio y anota el descanso en su primera serie', async () => {
      const { fixture, page } = await finishFirstExercise();
      page.nextExercise();
      await settle(fixture, 61_000);
      expect(page.phase()).toBe('exercise');
      expect(page.restBetween()).toBe(false);
      await start(fixture);
      page.finishTimed();
      expect(page.sets().at(-1)).toMatchObject({ exercise_id: 'ex-plank', rest_s: 60 });
    });

    it('Saltar termina el descanso y anota lo realmente tomado', async () => {
      const { fixture, page, el } = await finishFirstExercise();
      page.nextExercise();
      await settle(fixture, 12_000);
      buttonByText(el, 'Saltar')!.click();
      fixture.detectChanges();
      expect(page.phase()).toBe('exercise');
      await start(fixture);
      page.finishTimed();
      expect(page.sets().at(-1)?.rest_s).toBe(12);
    });

    it('tras el último ejercicio no hay descanso: va a finish', async () => {
      const { fixture, page } = await finishFirstExercise();
      page.nextExercise();
      page.endRest();
      await start(fixture);
      page.finishTimed();
      page.rate('ex-plank', 7);
      page.nextExercise();
      expect(page.phase()).toBe('finish');
    });

    it('el borrador del descanso entre ejercicios restaura el que viene, sin repetir ni perder series', async () => {
      const { fixture, page } = await finishFirstExercise();
      page.nextExercise();
      fixture.detectChanges();
      const saved = JSON.parse(JSON.stringify(store.get('session.day-1')));
      expect(saved).toMatchObject({ phase: 'exercise', index: 1 });
      fixture.destroy();
      TestBed.resetTestingModule();
      const second = await setup(saved);
      expect(second.page.index()).toBe(1);
      expect(second.page.phase()).toBe('exercise');
      expect(second.page.sets().length).toBe(2);
    });

    it('muestra las series hechas con los datos reales, en la serie y en el descanso', async () => {
      const { fixture, page, el } = await setup();
      await start(fixture);
      page.weight.set(12.5);
      page.reps.set(10);
      page.finishSet();
      page.chooseRir(2);
      fixture.detectChanges();
      expect(page.phase()).toBe('rest');
      const li = () => [...el.querySelectorAll('[data-testid="done-sets"] li')].map((x) => x.textContent?.trim());
      expect(li()).toEqual(['Serie 1: 10 con 12,5 kg']);
      expect(el.querySelector('[data-testid="done-sets"] ul')).toBeTruthy();
      page.endRest();
      fixture.detectChanges();
      expect(li()).toEqual(['Serie 1: 10 con 12,5 kg']);
      page.reps.set(9);
      page.finishSet();
      expect(page.doneSetLines()).toEqual(['Serie 1: 10 con 12,5 kg', 'Serie 2: 9 con 12,5 kg']);
    });
    it('calentamientos y series por tiempo se etiquetan aparte', async () => {
      const { fixture, page } = await setup();
      page.sets.set([
        {
          exercise_id: 'ex-bench',
          set_number: 1,
          reps: 8,
          weight_kg: 30,
          load_value: 30,
          rir: null,
          set_kind: 'aproximacion',
        },
        { exercise_id: 'ex-bench', set_number: 2, reps: 1, weight_kg: null, rir: 2 },
        { exercise_id: 'ex-bench', set_number: 3, reps: null, weight_kg: null, rir: null, duration_s: 40 },
        { exercise_id: 'ex-plank', set_number: 1, reps: 5, weight_kg: 10, rir: 2 },
      ]);
      fixture.detectChanges();
      expect(page.doneSetLines()).toEqual(['Calentamiento 1: 8 con 30 kg', 'Serie 1: 1 repetición', 'Serie 2: 40 s']);
    });

    it('guarda el movimiento de movilidad en curso y lo borra al empezar o terminar', async () => {
      const { page } = await setup(undefined, { keepPrep: true });
      page.onMobilityProgress(3);
      expect(store.get('mobility.day-1')).toMatchObject({ index: 3 });
      page.onMobilityProgress(null);
      expect(store.has('mobility.day-1')).toBe(false);
      page.onMobilityProgress(2);
      page.onPrestartReady({ mobility: 'hecha', availableMinutes: null });
      expect(store.has('mobility.day-1')).toBe(false);
    });
  });

  describe('borrador (recuperación tras interrupción)', () => {
    const setupWithDraft = (draft: unknown) => setup(draft);

    it('guarda el avance en cada cambio de fase y mapea rest/rir a "set"', async () => {
      const { fixture, page } = await setup();
      expect(store.get('session.day-1')).toMatchObject({
        dayId: 'day-1',
        index: 0,
        setNumber: 1,
        phase: 'exercise',
        sets: [],
      });
      await start(fixture);
      page.finishSet();
      fixture.detectChanges();
      expect(page.phase()).toBe('rir');
      expect(store.get('session.day-1')).toMatchObject({
        phase: 'set',
        sets: [expect.objectContaining({ set_number: 1 })],
      });
      page.chooseRir(2);
      fixture.detectChanges();
      expect(page.phase()).toBe('rest');
      expect(store.get('session.day-1')).toMatchObject({ phase: 'set', setNumber: 2 });
      expect((store.get('session.day-1') as { clientId: string }).clientId).toBeTruthy();
    });

    it('restaura índice, serie, series hechas, pesos, inicio y client_id; entra en "set" del ejercicio guardado', async () => {
      // Se prepara un borrador y se vuelve a abrir la pantalla con el mismo almacén.
      const first = await setup();
      await start(first.fixture);
      first.page.weight.set(37.5);
      first.page.finishSet();
      first.page.chooseRir(2);
      first.fixture.detectChanges();
      const saved = JSON.parse(JSON.stringify(store.get('session.day-1')));
      first.fixture.destroy();
      TestBed.resetTestingModule();

      const second = await setupWithDraft(saved);
      const page = second.page;
      expect(page.index()).toBe(0);
      expect(page.setNumber()).toBe(2);
      expect(page.sets().length).toBe(1);
      expect(page.weights()['ex-bench']).toBe(37.5);
      expect(page.weight()).toBe(37.5);
      // La fase guardada era "set" pero se reabre en la presentación del ejercicio (hay que pulsar Continuar).
      expect(page.phase()).toBe('set');
      expect(page['startedAt']).toBe(saved.startedAt);
      expect(page['clientId']).toBe(saved.clientId);
      answerAll();
      await page.save();
      expect((saveSession.mock.calls[0][0] as SessionPayload).client_id).toBe(saved.clientId);
      expect((saveSession.mock.calls[0][0] as SessionPayload).started_at).toBe(saved.startedAt);
    });

    it('con un borrador de más de 12 h se descarta y empieza de cero', async () => {
      const old = {
        dayId: 'day-1',
        startedAt: new Date(T0.getTime() - 13 * 3600_000).toISOString(),
        index: 1,
        setNumber: 1,
        phase: 'set',
        sets: [{ exercise_id: 'ex-bench', set_number: 1, reps: 8, weight_kg: 40, rir: 2, duration_s: 10, rest_s: 0 }],
        weights: {},
        clientId: 'old-client',
      };
      const { page } = await setupWithDraft(old);
      expect(page.index()).toBe(0);
      expect(page.sets()).toEqual([]);
      expect(page.phase()).toBe('exercise');
      expect(page['startedAt']).toBe(T0.toISOString());
      expect(page['clientId']).not.toBe('old-client');
    });

    it('un borrador con índice fuera de rango abre directamente el cierre (finish)', async () => {
      const { page } = await setupWithDraft({
        dayId: 'day-1',
        startedAt: new Date(T0.getTime() - 3600_000).toISOString(),
        index: 9,
        setNumber: 1,
        phase: 'exercise',
        sets: [],
        weights: {},
      });
      expect(page.index()).toBe(2);
      expect(page.phase()).toBe('finish');
    });

    it('un borrador sin clientId conserva el generado nuevo', async () => {
      const { page } = await setupWithDraft({
        dayId: 'day-1',
        startedAt: new Date(T0.getTime() - 3600_000).toISOString(),
        index: 0,
        setNumber: 1,
        phase: 'exercise',
        sets: [],
        weights: {},
      });
      expect(page['clientId']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('el borrador está aislado por persona: sin dueño no se lee ni se escribe', () => {
      const none = userDrafts(null);
      none.set('session.day-1', { a: 1 });
      expect(none.get('session.day-1')).toBeNull();
    });
  });

  describe('cronómetros y pausa', () => {
    it('el reloj del ejercicio y de la serie avanzan con el tiempo y se detienen en pausa', async () => {
      const { fixture, page } = await setup();
      await start(fixture);
      await settle(fixture, 10_300);
      expect(page.exerciseElapsed()).toBe(10);
      expect(page.setElapsed()).toBe(10);
      page.pauseWorkout();
      await settle(fixture, 30_000);
      page.resumeWorkout();
      await settle(fixture, 5_000);
      expect(page.exerciseElapsed()).toBe(15);
      page.finishSet();
      expect(page.sets()[0].duration_s).toBe(15);
    });

    it('el tiempo en pausa se envía como paused_s', async () => {
      const { fixture, page } = await setup();
      await start(fixture);
      page.pauseWorkout();
      await settle(fixture, 45_400);
      page.resumeWorkout();
      page.nextExercise();
      page.nextExercise();
      answerAll();
      await page.save();
      expect((saveSession.mock.calls[0][0] as SessionPayload).paused_s).toBe(45);
    });

    it('ejercicio por tiempo: el cronómetro arranca solo tras la cuenta y termina en 0', async () => {
      const { fixture, page } = await setup();
      page.goTo(1);
      expect(page.current()?.seconds).toBe(30);
      await start(fixture);
      expect(page.phase()).toBe('timed');
      expect(page.timerLeft()).toBe(30);
      await settle(fixture, 31_000);
      expect(page.timerLeft()).toBeNull();
      expect(page.phase()).toBe('timed'); // no avanza solo: espera "Listo"
    });
  });

  describe('integración del motor (RED: comportamiento aún ausente)', () => {
    const spec = (kind: SetSpec['kind'], reps: [number, number], extra: Partial<SetSpec> = {}): SetSpec => ({
      kind,
      reps,
      rir: kind === 'aproximacion' ? null : 2,
      rest_sec: kind === 'drop' ? 0 : 60,
      counts_as_volume: kind !== 'aproximacion',
      ...extra,
    });
    /** `load_explanation` lo añade backend a `PlannedExercise`: se tipa aparte hasta que exista. */
    type PlanExtra = Partial<PlannedExercise> & { load_explanation?: string | null };
    const planOf = (set_plan: SetSpec[], extra: PlanExtra = {}): PlannedExercise =>
      ({
        exercise_id: 'ex-bench',
        load: 62,
        sets: set_plan.filter((x) => x.kind !== 'aproximacion').length,
        reps: [8, 10],
        rir: [2, 3],
        rest_sec: 60,
        set_plan,
        decisions: [],
        explanation: [],
        swap_suggested: false,
        progression_blocked: false,
        recovery_recommended: false,
        load_explanation: null,
        ...extra,
      }) as PlannedExercise;
    const usePlan = (p: PlannedExercise) => (plans = new Map([['ex-bench', p]]));

    const text = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ');
    const clickText = (el: HTMLElement, label: string) => {
      const b = [...el.querySelectorAll<HTMLElement>('ion-button, button')].find(
        (x) => x.textContent?.trim() === label,
      );
      expect(b, `botón "${label}"`).toBeTruthy();
      b!.click();
    };
    /** Termina la serie en curso con el botón principal y, si se pide RIR, elige uno. */
    async function doneSet(ctx: { fixture: ComponentFixture<WorkoutPage>; el: HTMLElement }, rir = 2) {
      mainButton(ctx.el)!.click();
      await settle(ctx.fixture);
      if (text(ctx.el).includes('¿Cuántas más podías hacer?')) {
        ctx.el.querySelectorAll<HTMLElement>('.rir-list .rir')[Math.min(rir, 4)]?.click();
        await settle(ctx.fixture);
      }
    }
    async function skipRest(ctx: { fixture: ComponentFixture<WorkoutPage>; el: HTMLElement; page: WorkoutPage }) {
      if (ctx.page.phase() === 'rest') {
        clickText(ctx.el, 'Saltar');
        await settle(ctx.fixture);
      }
    }
    const lastPayload = () => saveSession.mock.calls.at(-1)![0] as SessionPayload;

    describe('1. series estructuradas', () => {
      it('recorre 2 aproximaciones (sin RIR, carga = carga x % redondeada) y luego "Serie 1 de 3"', async () => {
        usePlan(
          planOf([
            spec('aproximacion', [8, 8], { load_pct: 0.5, rest_sec: 30 }),
            spec('aproximacion', [3, 3], { load_pct: 0.75, rest_sec: 30 }),
            spec('efectiva', [8, 10]),
            spec('efectiva', [8, 10]),
            spec('efectiva', [8, 10]),
          ]),
        );
        const ctx = await setup();
        await start(ctx.fixture);
        expect(text(ctx.el)).toContain('Calentamiento 1 de 2');
        expect(ctx.page.weight()).toBe(30); // 62 x 0,5 = 31 -> incremento 2,5
        await doneSet(ctx);
        expect(ctx.page.phase()).not.toBe('rir'); // las aproximaciones no piden RIR
        await skipRest(ctx);
        expect(text(ctx.el)).toContain('Calentamiento 2 de 2');
        expect(ctx.page.weight()).toBe(47.5); // 62 x 0,75 = 46,5 -> 47,5
        await doneSet(ctx);
        expect(ctx.page.phase()).not.toBe('rir');
        await skipRest(ctx);
        expect(text(ctx.el)).toContain('Serie 1 de 3');
        expect(ctx.el.querySelector('app-set-entry h2')?.textContent).not.toContain('Calentamiento');
        expect(ctx.page.weight()).toBe(62); // la serie de trabajo vuelve a la carga del plan, no hereda la de la aproximación
      });

      describe('"La vez pasada" solo con la serie equivalente', () => {
        const past = (sets: ExerciseSession['sets']): ExerciseSession[] => [
          { workoutId: 'w-old', date: '2026-01-01T10:00:00Z', unit: 'kg', sets },
        ];
        const rec = (kind: NonNullable<ExerciseSession['sets'][number]['kind']>, reps: number, load: number) => ({
          kind,
          reps,
          load,
          rir: kind === 'aproximacion' ? null : 2,
        });
        const plan = () =>
          usePlan(
            planOf([
              spec('aproximacion', [8, 8], { load_pct: 0.5, rest_sec: 30 }),
              spec('aproximacion', [3, 3], { load_pct: 0.75, rest_sec: 30 }),
              spec('top', [6, 8]),
            ]),
          );

        it('un calentamiento muestra el calentamiento anterior, no el dato de la serie fuerte', async () => {
          history = new Map([
            ['ex-bench', past([rec('aproximacion', 5, 30), rec('aproximacion', 3, 42), rec('top', 9, 54)])],
          ]);
          plan();
          const ctx = await setup();
          await start(ctx.fixture);
          expect(ctx.page.lastTime()).toContain('5 repeticiones con 30');
          expect(text(ctx.el)).toContain('La vez pasada: 5 repeticiones con 30');
          await doneSet(ctx);
          await skipRest(ctx);
          expect(ctx.page.lastTime()).toContain('3 repeticiones con 42');
          await doneSet(ctx);
          await skipRest(ctx);
          expect(ctx.page.lastTime()).toContain('9 repeticiones con 54'); // la serie principal con la principal
        });

        it('sin calentamiento equivalente en la sesión anterior no muestra nada', async () => {
          history = new Map([['ex-bench', past([rec('top', 9, 54)])]]);
          plan();
          const ctx = await setup();
          await start(ctx.fixture);
          expect(ctx.page.lastTime()).toBeNull();
          expect(text(ctx.el)).not.toContain('La vez pasada');
        });

        it('la posición cuenta: el 2.º calentamiento no usa el dato del 1.º si falta', async () => {
          history = new Map([['ex-bench', past([rec('aproximacion', 5, 30), rec('top', 9, 54)])]]);
          plan();
          const ctx = await setup();
          await start(ctx.fixture);
          expect(ctx.page.lastTime()).toContain('5 repeticiones con 30');
          await doneSet(ctx);
          await skipRest(ctx);
          expect(ctx.page.lastTime()).toBeNull();
        });
      });

      it('envía set_kind correcto en cada serie', async () => {
        usePlan(
          planOf([
            spec('aproximacion', [8, 8], { load_pct: 0.5, rest_sec: 30 }),
            spec('aproximacion', [3, 3], { load_pct: 0.75, rest_sec: 30 }),
            spec('efectiva', [8, 10]),
            spec('efectiva', [8, 10]),
            spec('efectiva', [8, 10]),
          ]),
        );
        const ctx = await setup();
        await start(ctx.fixture);
        for (let i = 0; i < 5; i++) {
          await doneSet(ctx);
          await skipRest(ctx);
        }
        answerAll();
        await ctx.page.save();
        expect(lastPayload().sets.map((x) => x.set_kind)).toEqual([
          'aproximacion',
          'aproximacion',
          'efectiva',
          'efectiva',
          'efectiva',
        ]);
      });

      it('top y back-off muestran sus etiquetas y se envían con su set_kind', async () => {
        usePlan(planOf([spec('top', [3, 5], { rir: 1 }), spec('backoff', [6, 8], { load_pct: 0.85, rest_sec: 120 })]));
        const ctx = await setup();
        await start(ctx.fixture);
        expect(text(ctx.el)).toContain('Serie principal');
        await doneSet(ctx, 1);
        await skipRest(ctx);
        expect(text(ctx.el)).toContain('Serie más liviana');
        await doneSet(ctx, 1);
        answerAll();
        await ctx.page.save();
        expect(lastPayload().sets.map((x) => x.set_kind)).toEqual(['top', 'backoff']);
      });

      it.each([
        [105, 95], // 105 x 0,9 = 94,5 -> incremento 2,5
        [100, 90],
      ])('back-off sobre la carga realmente usada en el top: top %s kg -> back-offs %s kg', async (used, expected) => {
        usePlan(
          planOf(
            [
              spec('top', [3, 5], { rir: 1 }),
              spec('backoff', [6, 8], { load_pct: 0.9, rest_sec: 120 }),
              spec('backoff', [6, 8], { load_pct: 0.9, rest_sec: 120 }),
            ],
            { load: 100 },
          ),
        );
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.weight.set(used);
        await doneSet(ctx, 1);
        await skipRest(ctx);
        expect(text(ctx.el)).toContain('Serie más liviana');
        expect(ctx.page.weight()).toBe(expected);
        await doneSet(ctx, 1);
        await skipRest(ctx);
        expect(ctx.page.weight()).toBe(expected);
        await doneSet(ctx, 1);
        answerAll();
        await ctx.page.save();
        const sets = lastPayload().sets;
        expect(sets.map((x) => x.set_kind)).toEqual(['top', 'backoff', 'backoff']);
        expect(sets.map((x) => x.weight_kg)).toEqual([used, expected, expected]);
      });

      it('drop: tras la última efectiva aparece "Bajada de peso" con carga x % redondeada al incremento y sin descanso previo', async () => {
        usePlan(planOf([spec('efectiva', [8, 10]), spec('drop', [8, 12], { load_pct: 0.8 })], { load: 60 }));
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.weight.set(60);
        await doneSet(ctx);
        expect(ctx.page.phase()).not.toBe('rest'); // antes de un drop el descanso es siempre 0
        expect(text(ctx.el)).toContain('Bajada de peso');
        expect(ctx.page.weight()).toBe(47.5); // 60 x 0,8 = 48 -> incremento 2,5
        await doneSet(ctx, 0);
        answerAll();
        await ctx.page.save();
        const sets = lastPayload().sets;
        expect(sets.map((x) => x.set_kind)).toEqual(['efectiva', 'drop']);
        expect(sets[1].rest_s).toBe(0);
        expect(sets[1].weight_kg).toBe(47.5);
      });

      it('drop: se calcula sobre la carga realmente usada en la serie anterior, no sobre plan.load', async () => {
        usePlan(planOf([spec('efectiva', [8, 10]), spec('drop', [8, 12], { load_pct: 0.8 })], { load: 60 }));
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.weight.set(62.5);
        await doneSet(ctx);
        expect(text(ctx.el)).toContain('Bajada de peso');
        expect(ctx.page.weight()).toBe(50); // 62,5 x 0,8
        await doneSet(ctx, 0);
        answerAll();
        await ctx.page.save();
        expect(lastPayload().sets.map((x) => x.weight_kg)).toEqual([62.5, 50]);
      });

      it('el descanso previo a un drop es 0 aunque la efectiva anterior declare rest_sec; las demás sí descansan', async () => {
        usePlan(
          planOf(
            [
              spec('efectiva', [8, 10], { rest_sec: 90 }),
              spec('efectiva', [8, 10], { rest_sec: 90 }),
              spec('drop', [8, 12], { load_pct: 0.8 }),
            ],
            { load: 60 },
          ),
        );
        const ctx = await setup();
        await start(ctx.fixture);
        await doneSet(ctx);
        expect(ctx.page.phase()).toBe('rest'); // entre efectivas sí hay descanso
        await skipRest(ctx);
        await doneSet(ctx);
        expect(ctx.page.phase()).not.toBe('rest'); // la última efectiva antes del drop no descansa
        expect(text(ctx.el)).toContain('Bajada de peso');
        await doneSet(ctx, 0);
        answerAll();
        await ctx.page.save();
        expect(lastPayload().sets.map((x) => x.rest_s)[2]).toBe(0);
      });
    });

    describe('borrador con plan del motor', () => {
      const withApproach = () =>
        planOf([
          spec('aproximacion', [8, 8], { load_pct: 0.5, rest_sec: 30 }),
          spec('aproximacion', [3, 3], { load_pct: 0.75, rest_sec: 30 }),
          spec('efectiva', [8, 10]),
          spec('efectiva', [8, 10]),
          spec('efectiva', [8, 10]),
        ]);
      const reopenAfter = async (done: number) => {
        usePlan(withApproach());
        const first = await setup();
        await start(first.fixture);
        for (let n = 0; n < done; n++) {
          await doneSet(first);
          await skipRest(first);
        }
        first.fixture.detectChanges();
        const saved = JSON.parse(JSON.stringify(store.get('session.day-1')));
        first.fixture.destroy();
        TestBed.resetTestingModule();
        const second = await setup(saved);
        second.fixture.detectChanges();
        return { saved, ...second };
      };

      it('restaura en la segunda aproximación con su etiqueta y su carga sugerida', async () => {
        const { saved, page, el } = await reopenAfter(1);
        expect(saved.phase).toBe('set');
        expect(page.sets().length).toBe(1);
        expect(page.phase()).toBe('set');
        expect(el.textContent).toContain('Calentamiento 2 de 2');
        expect(page.weight()).toBe(47.5);
      });

      it('restaura en la segunda serie efectiva con etiqueta "Serie 2 de 3" y la carga de trabajo', async () => {
        const { page, el } = await reopenAfter(3);
        expect(page.sets().length).toBe(3);
        expect(el.textContent).toContain('Serie 2 de 3');
        expect(el.querySelector('app-set-entry h2')?.textContent).not.toContain('Calentamiento');
        expect(page.weight()).toBe(62);
      });
    });

    describe('2. motivo de serie corta', () => {
      const twoSets = () => usePlan(planOf([spec('efectiva', [8, 10]), spec('efectiva', [8, 10])]));
      async function shortSet(reps: number) {
        twoSets();
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.reps.set(reps);
        await doneSet(ctx);
        return ctx;
      }
      const reasons: [string, string][] = [
        ['Me faltó fuerza', 'fuerza'],
        ['Cansancio', 'fatiga'],
        ['Técnica', 'tecnica'],
        ['Dolor', 'dolor'],
        ['Descanso corto', 'descanso'],
        ['Sin tiempo', 'tiempo'],
      ];

      it('R2: con reps < reps_min pregunta "¿Qué pasó?" con 6 opciones y SIN "Omitir"', async () => {
        const { el } = await shortSet(7);
        expect(text(el)).toContain('¿Qué pasó?');
        const labels = [...el.querySelectorAll<HTMLElement>('ion-button, button')].map((b) => b.textContent?.trim());
        for (const [label] of reasons) expect(labels).toContain(label);
        expect(labels).not.toContain('Omitir');
        expect(text(el)).not.toMatch(/opcional/i); // ya no es opcional
      });

      it.each(reasons)('la opción "%s" se envía como shortfall_reason "%s"', async (label, value) => {
        const ctx = await shortSet(7);
        clickText(ctx.el, label);
        await settle(ctx.fixture);
        if (text(ctx.el).includes('¿Cuántas más podías hacer?')) {
          ctx.el.querySelectorAll<HTMLElement>('.rir-list .rir')[0].click();
          await settle(ctx.fixture);
        }
        expect(text(ctx.el)).not.toContain('¿Qué pasó?');
        answerAll();
        await ctx.page.save();
        expect(lastPayload().sets[0].shortfall_reason).toBe(value);
      });

      it('R2: sin elegir un motivo no se continúa (sin RIR, sin acción principal, sin avanzar)', async () => {
        const ctx = await shortSet(7);
        expect(ctx.page.phase()).toBe('rir');
        expect(mainButton(ctx.el)).toBeNull();
        expect(text(ctx.el)).toContain('¿Qué pasó?');
        expect(text(ctx.el)).not.toContain('¿Cuántas más podías hacer?');
        ctx.page.goNext();
        ctx.page.goTo(1);
        await settle(ctx.fixture);
        expect(ctx.page.phase()).toBe('rir');
        expect(ctx.page.index()).toBe(0);
        expect(text(ctx.el)).toContain('¿Qué pasó?');
        expect(ctx.page.sets()[0].shortfall_reason ?? null).toBeNull();
      });

      it('R2: elegido un motivo, la pregunta se cierra y el flujo sigue hasta guardar', async () => {
        const ctx = await shortSet(7);
        clickText(ctx.el, 'Técnica');
        await settle(ctx.fixture);
        if (text(ctx.el).includes('¿Cuántas más podías hacer?')) {
          ctx.el.querySelectorAll<HTMLElement>('.rir-list .rir')[2].click();
          await settle(ctx.fixture);
        }
        expect(text(ctx.el)).not.toContain('¿Qué pasó?');
        expect(ctx.page.phase()).toBe('rest'); // sigue el descanso hacia la serie 2
        await skipRest(ctx);
        expect(ctx.page.phase()).toBe('set');
        expect(text(ctx.el)).toContain('Serie 2 de 2');
        answerAll();
        await ctx.page.save();
        expect(ctx.page.phase()).toBe('done');
      });

      it('con reps >= reps_min no aparece la pregunta', async () => {
        const { el } = await shortSet(8);
        expect(text(el)).not.toContain('¿Qué pasó?');
      });
    });

    describe('3. molestia con intensidad', () => {
      async function toFinish() {
        const ctx = await setup();
        ctx.page.nextExercise();
        ctx.page.nextExercise();
        ctx.fixture.detectChanges();
        return ctx;
      }
      const control = (el: HTMLElement) => el.querySelector<HTMLElement>('[aria-label*="ntensidad"]');

      it('sin zonas no hay control ni discomfort_score', async () => {
        const ctx = await toFinish();
        expect(control(ctx.el)).toBeNull();
        answerAll();
        await ctx.page.save();
        expect(lastPayload().discomfort_score ?? null).toBeNull();
      });

      it('con una zona aparece el control 0-10 sin valor por defecto y se envía el elegido', async () => {
        const ctx = await toFinish();
        ctx.page.toggleDiscomfort(ctx.page.bodyAreas[0].value);
        await settle(ctx.fixture);
        const c = control(ctx.el)!;
        expect(c).toBeTruthy();
        const options = [...c.querySelectorAll<HTMLElement>('button, ion-button')];
        expect(options.map((o) => o.textContent?.trim())).toEqual([
          '0',
          '1',
          '2',
          '3',
          '4',
          '5',
          '6',
          '7',
          '8',
          '9',
          '10',
        ]);
        expect(options.some((o) => o.getAttribute('aria-pressed') === 'true' || o.classList.contains('on'))).toBe(
          false,
        );
        // R4: con una zona, la intensidad es obligatoria: sin elegirla no se guarda.
        answerAll(['discomfort']);
        await ctx.page.save();
        expect(saveSession).not.toHaveBeenCalled();
        options[7].click();
        await settle(ctx.fixture);
        answerAll();
        await ctx.page.save();
        expect(lastPayload().discomfort_score).toBe(7);
      });
    });

    describe('4. explicaciones del motor', () => {
      const explanation = ['Subes a 62 kg: cumpliste todas las reps con RIR bajo.', 'Mantén la técnica controlada.'];

      it('la presentación muestra exactamente los textos de explanation, sin añadidos', async () => {
        usePlan(planOf([spec('efectiva', [8, 10])], { explanation }));
        const { el } = await setup();
        for (const e of explanation) expect(text(el)).toContain(e);
        const first = [...el.querySelectorAll<HTMLElement>('li')].find(
          (n) => n.textContent?.trim() === explanation[0],
        )!;
        expect(first, 'cada explicación en su propio li').toBeTruthy();
        const items = [...first.parentElement!.children].map((n) => n.textContent?.trim());
        expect(items).toEqual(explanation);
      });

      it('progression_blocked muestra aviso de que no se subirá la carga; sin él, no', async () => {
        usePlan(planOf([spec('efectiva', [8, 10])], { progression_blocked: true }));
        let ctx = await setup();
        expect(text(ctx.el)).toMatch(/no se subirá (la )?carga/i);
        ctx.fixture.destroy();
        TestBed.resetTestingModule();
        usePlan(planOf([spec('efectiva', [8, 10])]));
        ctx = await setup();
        expect(text(ctx.el)).not.toMatch(/no se subirá (la )?carga/i);
      });

      it('swap_suggested ofrece cambiar el ejercicio y abre el selector', async () => {
        usePlan(planOf([spec('efectiva', [8, 10])], { swap_suggested: true }));
        const ctx = await setup();
        expect(text(ctx.el)).toMatch(/sugerimos cambiar/i);
        const offer = [...ctx.el.querySelectorAll<HTMLElement>('ion-button, button')].find(
          (b) => b.textContent?.trim() === 'Cambiar ejercicio',
        );
        expect(offer, 'botón "Cambiar ejercicio" junto a la sugerencia').toBeTruthy();
        offer!.click();
        await settle(ctx.fixture);
        expect(alternatives).toHaveBeenCalled();
      });

      it('sin swap_suggested no aparece la sugerencia de cambio', async () => {
        usePlan(planOf([spec('efectiva', [8, 10])]));
        const ctx = await setup();
        expect(text(ctx.el)).not.toMatch(/sugerimos cambiar/i);
      });

      it('en descanso muestra exactamente load_explanation (si no es null) y ninguna otra explicación', async () => {
        const why = 'Bajas a 60 kg: la última serie quedó lejos del RIR objetivo.';
        usePlan(planOf([spec('efectiva', [8, 10]), spec('efectiva', [8, 10])], { explanation, load_explanation: why }));
        const ctx = await setup();
        await start(ctx.fixture);
        await doneSet(ctx);
        expect(ctx.page.phase()).toBe('rest');
        expect(text(ctx.el)).toContain(why);
        for (const e of explanation) expect(text(ctx.el)).not.toContain(e);
      });

      it('en descanso con load_explanation null no muestra línea de motivo', async () => {
        usePlan(
          planOf([spec('efectiva', [8, 10]), spec('efectiva', [8, 10])], { explanation, load_explanation: null }),
        );
        const ctx = await setup();
        await start(ctx.fixture);
        await doneSet(ctx);
        expect(ctx.page.phase()).toBe('rest');
        for (const e of explanation) expect(text(ctx.el)).not.toContain(e);
        expect(ctx.el.querySelector('[data-testid="rest-reason"], .rest-reason')).toBeNull();
      });
    });

    describe('7. persistencia del borrador y guardas (D2, D3)', () => {
      const twoSets = () => usePlan(planOf([spec('efectiva', [8, 10]), spec('efectiva', [8, 10])]));
      async function reopen(first: Awaited<ReturnType<typeof setup>>) {
        first.fixture.detectChanges();
        const saved = JSON.parse(JSON.stringify(store.get('session.day-1')));
        first.fixture.destroy();
        TestBed.resetTestingModule();
        const second = await setup(saved);
        second.fixture.detectChanges();
        return second;
      }

      it('D2: recargar entre "Serie lista" y el RIR continúa en el RIR de esa serie, sin duplicarla', async () => {
        twoSets();
        const first = await setup();
        await start(first.fixture);
        mainButton(first.el)!.click();
        await settle(first.fixture);
        expect(first.page.phase()).toBe('rir');
        const second = await reopen(first);
        expect(second.page.phase()).toBe('rir');
        expect(second.page.sets().length).toBe(1);
        expect(text(second.el)).toContain('¿Cuántas más podías hacer?');
        second.el.querySelectorAll<HTMLElement>('.rir-list .rir')[2].click();
        await settle(second.fixture);
        expect(second.page.phase()).toBe('rest');
        await skipRest(second);
        expect(text(second.el)).toContain('Serie 2 de 2');
        expect(second.page.sets().map((x) => x.set_number)).toEqual([1]);
      });

      it('D2: recargar en la calificación tras el RIR de la última serie no reabre esa serie', async () => {
        usePlan(planOf([spec('efectiva', [8, 10])]));
        const first = await setup();
        await start(first.fixture);
        await doneSet(first);
        expect(text(first.el)).toContain('¡Listo!');
        const second = await reopen(first);
        expect(second.page.phase()).toBe('rir');
        expect(second.page.sets().length).toBe(1);
        expect(text(second.el)).toContain('¡Listo!');
      });

      it('D3: dos llamadas seguidas a finishSet registran una sola serie', async () => {
        usePlan(planOf([spec('aproximacion', [8, 8], { load_pct: 0.5, rest_sec: 30 }), spec('efectiva', [8, 10])]));
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.finishSet();
        ctx.page.finishSet();
        expect(ctx.page.sets().length).toBe(1);
      });

      it('motivo de carga en descanso: se muestra antes de la top o de una efectiva, no antes de aproximación, back-off ni drop', async () => {
        const why = 'Subes a 62 kg: cumpliste todas las reps.';
        const restAfterFirst = async (plan: SetSpec[]) => {
          usePlan(planOf(plan, { load_explanation: why }));
          const ctx = await setup();
          await start(ctx.fixture);
          await doneSet(ctx);
          // Antes de un drop no hay descanso: tampoco hay motivo que mostrar.
          const shown = ctx.page.phase() === 'rest' && text(ctx.el).includes(why);
          ctx.fixture.destroy();
          TestBed.resetTestingModule();
          return shown;
        };
        expect(
          await restAfterFirst([
            spec('aproximacion', [8, 8], { load_pct: 0.5 }),
            spec('aproximacion', [3, 3], { load_pct: 0.75 }),
            spec('top', [3, 5]),
          ]),
        ).toBe(false); // antes de la 2.ª aproximación: sin motivo
        expect(await restAfterFirst([spec('aproximacion', [8, 8], { load_pct: 0.5 }), spec('top', [3, 5])])).toBe(true); // antes de la top: con motivo
        expect(await restAfterFirst([spec('efectiva', [8, 10]), spec('efectiva', [8, 10])])).toBe(true);
        expect(await restAfterFirst([spec('top', [3, 5]), spec('backoff', [6, 8], { load_pct: 0.85 })])).toBe(false);
        expect(await restAfterFirst([spec('efectiva', [8, 10]), spec('drop', [8, 12], { load_pct: 0.8 })])).toBe(false);
      });
    });

    describe('5. sin motor disponible', () => {
      it('si planFor falla la pantalla funciona como hoy: sin etiquetas del motor ni set_kind', async () => {
        planError = true;
        const ctx = await setup();
        expect(ctx.page.phase()).toBe('exercise');
        await start(ctx.fixture);
        expect(text(ctx.el)).toContain('Serie 1 de 2');
        expect(text(ctx.el)).not.toMatch(/Calentamiento|Bajada de peso|Serie más liviana|Serie principal|¿Qué pasó\?/);
        ctx.page.reps.set(5);
        await doneSet(ctx);
        expect(text(ctx.el)).not.toContain('¿Qué pasó?');
        answerAll();
        await ctx.page.save();
        const first = lastPayload().sets[0];
        expect(first.set_kind ?? null).toBeNull();
        expect(first.shortfall_reason ?? null).toBeNull();
        expect(lastPayload().discomfort_score ?? null).toBeNull();
      });
    });

    describe('6. accesibilidad', () => {
      it('"¿Qué pasó?" tiene nombre accesible y recibe el foco al aparecer', async () => {
        usePlan(planOf([spec('efectiva', [8, 10]), spec('efectiva', [8, 10])]));
        const ctx = await setup();
        await start(ctx.fixture);
        ctx.page.reps.set(5);
        await doneSet(ctx);
        const title = [...ctx.el.querySelectorAll<HTMLElement>('*')].find(
          (n) => n.children.length === 0 && n.textContent?.trim() === '¿Qué pasó?',
        )!;
        expect(title).toBeTruthy();
        const box = title.closest<HTMLElement>('[role="group"], [role="radiogroup"], [role="dialog"]')!;
        expect(box, 'contenedor con rol').toBeTruthy();
        expect(box.getAttribute('aria-label') || box.getAttribute('aria-labelledby')).toBeTruthy();
        expect(box.contains(document.activeElement)).toBe(true);
      });

      it('el control de intensidad tiene nombre accesible y NO roba el foco al marcar una zona', async () => {
        const ctx = await setup();
        ctx.page.nextExercise();
        ctx.page.nextExercise();
        ctx.fixture.detectChanges();
        const zone = [...ctx.el.querySelectorAll<HTMLElement>('.reasons .reason')].find(
          (b) => b.textContent?.trim() === ctx.page.bodyAreas[0].label,
        )!;
        zone.focus();
        zone.click();
        await settle(ctx.fixture);
        const c = ctx.el.querySelector<HTMLElement>('[aria-label*="ntensidad"]')!;
        expect(c).toBeTruthy();
        expect(c.getAttribute('role')).toMatch(/group|radiogroup/);
        expect(c.contains(document.activeElement)).toBe(false);
        expect(document.activeElement).toBe(zone);
      });
    });
  });

  describe('ERR-004 aviso si no se puede guardar el avance', () => {
    it('avisa UNA sola vez, sin bloquear, aunque cada guardado falle', async () => {
      draftFails = true;
      const { fixture, page } = await setup();
      await start(fixture);
      page.finishSet();
      await settle(fixture, 1000);
      page.goTo(1);
      await settle(fixture, 1000);
      const avisos = toastCreate.mock.calls.filter((c) => c[0].message.includes('No se pudo guardar el avance'));
      expect(avisos).toHaveLength(1);
      expect(avisos[0][0].message).toBe('No se pudo guardar el avance en este teléfono. Libera espacio.');
      expect(page.phase()).not.toBe('error');
    });

    it('si guardar funciona, no avisa', async () => {
      const { fixture } = await setup();
      await start(fixture);
      await settle(fixture, 1000);
      expect(toastCreate.mock.calls.filter((c) => c[0].message.includes('avance'))).toHaveLength(0);
    });
  });

  describe('estado de carga, sonido y pantalla encendida', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined });
    });

    it('mientras loadActive no responde, la fase es loading y al responder pasa a otra', async () => {
      let open!: () => void;
      loadGate = new Promise<void>((r) => (open = r));
      const { fixture, page } = await setup(undefined, { keepPrep: true });
      expect(page.phase()).toBe('loading');
      open();
      await settle(fixture);
      expect(page.phase()).not.toBe('loading');
    });

    it('la cuenta regresiva suena y vibra: 3 avisos cortos y uno largo', async () => {
      const vibrate = vi.fn((_p: number | number[]) => true);
      Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
      const freqs: number[] = [];
      class FakeAudio {
        state = 'running';
        currentTime = 0;
        destination = {};
        resume = vi.fn();
        createOscillator = () => ({
          frequency: {
            set value(v: number) {
              freqs.push(v);
            },
          },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        });
        createGain = () => ({ gain: { value: 0 }, connect: vi.fn() });
      }
      vi.stubGlobal('AudioContext', FakeAudio);
      const { fixture, page } = await setup();
      page.goTo(1);
      await start(fixture);
      expect(vibrate.mock.calls.map((c) => c[0])).toEqual([60, 60, 60, 200]);
      expect(freqs.slice(0, 4)).toEqual([660, 660, 660, 1040]);
    });

    it('pide el bloqueo de pantalla y lo libera al salir', async () => {
      const release = vi.fn(async () => undefined);
      const request = vi.fn(async () => ({ release }));
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
      const { fixture } = await setup();
      expect(request).toHaveBeenCalledWith('screen');
      fixture.destroy();
      expect(release).toHaveBeenCalledTimes(1);
    });

    it('ERR-002: si el sistema lo concede DESPUÉS de salir de la pantalla, se libera y no queda retenido', async () => {
      let grant!: (s: { release: () => Promise<void> }) => void;
      const release = vi.fn(async () => undefined);
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: { request: () => new Promise((r) => (grant = r)) },
      });
      const { fixture } = await setup();
      fixture.destroy();
      grant({ release });
      await vi.advanceTimersByTimeAsync(0);
      expect(release).toHaveBeenCalledTimes(1);
    });

    it('sin soporte de wake lock o si la solicitud falla, la pantalla funciona igual', async () => {
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: { request: async () => Promise.reject(new Error('denegado')) },
      });
      const { page } = await setup();
      expect(page.phase()).not.toBe('error');
    });
  });
});
