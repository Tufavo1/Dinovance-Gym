import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AlertController, ToastController } from '@ionic/angular';

import { WorkoutPresenceService } from '../../core/background/workout-presence.service';
import { DraftService, type UserDrafts } from '../../core/drafts.service';
import { AdaptationService } from '../../core/adaptation.service';
import { ExerciseService } from '../../core/exercise.service';
import type { Exercise, TrainingMode } from '../../core/models';
import { ProfileService } from '../../core/profile.service';
import { ProgressionService } from '../../core/progression.service';
import { RoutineService, type StoredDay, type StoredRoutine } from '../../core/routine.service';
import type { PlannedExercise } from '../../core/engine/session-plan';
import type { SetSpec } from '../../core/prescription/set-plan';
import { OneRmService } from '../../core/one-rm.service';
import { WorkoutService, type SessionPayload } from '../../core/workout.service';
import { trainingModeProvider } from '../../shared/testing/training-mode.fake';
import { WorkoutPage } from './workout.page';

/** Modos de entrenamiento en la pantalla de entrenar: mismo motor, distinta presentación y registro. */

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
  images: ['bench/0.jpg'],
} as Exercise;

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
  ],
};
const ROUTINE = { id: 'routine-1', routine_days: [DAY] } as unknown as StoredRoutine;

/** Cualquier texto o atributo visible por una persona o un lector de pantalla. */
function visibleText(el: HTMLElement): string {
  const parts = [el.textContent ?? ''];
  for (const node of Array.from(el.querySelectorAll<HTMLElement>('*'))) {
    for (const attr of ['aria-label', 'title', 'alt', 'placeholder', 'aria-description']) {
      const v = node.getAttribute(attr);
      if (v) parts.push(v);
    }
  }
  return parts.join('\n');
}
const JARGON = /\b(RIR|RPE|sRPE|1RM|e1RM)\b/i;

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

describe('WorkoutPage: modos de entrenamiento', () => {
  let saveSession: ReturnType<typeof vi.fn>;
  let plans: Map<string, PlannedExercise>;

  async function setup(mode: TrainingMode, opts: { keepPrep?: boolean } = {}) {
    const store = new Map<string, unknown>();
    const drafts: UserDrafts = {
      owner: 'u1',
      get: <T>(n: string) => (store.has(n) ? (store.get(n) as T) : null),
      set: (n, v) => store.set(n, JSON.parse(JSON.stringify(v))) && true,
      remove: (n) => void store.delete(n),
    };
    saveSession = vi.fn(async (_p: SessionPayload) => 'saved' as const);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        trainingModeProvider(mode),
        { provide: DraftService, useValue: { forCurrentUser: () => drafts } },
        {
          provide: ExerciseService,
          useValue: {
            ensureLoaded: async () => undefined,
            byId: () => new Map([['ex-bench', bench]]),
            imageUrls: () => [],
            imageUrl: () => null,
          },
        },
        {
          provide: RoutineService,
          useValue: {
            loadActive: async () => ({ routine: ROUTINE, offline: false }),
            alternatives: async () => [],
            swapExercise: async () => undefined,
          },
        },
        { provide: WorkoutService, useValue: { saveSession } },
        { provide: WorkoutPresenceService, useValue: presenceMock },
        { provide: OneRmService, useValue: { latestMap: async () => new Map() } },
        {
          provide: AdaptationService,
          useValue: { syncDecisions: async () => undefined, planFor: async () => plans },
        },
        {
          provide: ProfileService,
          useValue: { load: async () => undefined, health: () => null, profile: () => null, injuries: () => [] },
        },
        {
          provide: ProgressionService,
          useValue: {
            sessions: async () => new Map(),
            loadSettings: async () => new Map(),
            rejectedLoads: async () => new Map(),
            saveSettings: async () => undefined,
          },
        },
        {
          provide: AlertController,
          useValue: { create: async () => ({ present: async () => undefined, onDidDismiss: async () => ({}) }) },
        },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
      ],
    });
    TestBed.inject(Router).navigateByUrl = vi.fn(async () => true) as unknown as Router['navigateByUrl'];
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
    return { fixture, page: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
  }

  async function settle(fixture: ComponentFixture<WorkoutPage>, ms = 0) {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  const main = (el: HTMLElement) => el.querySelector<HTMLElement>('ion-footer ion-button.main');
  const byText = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.includes(text));

  /** Empieza el ejercicio y deja la primera serie hecha: queda esperando cómo costó. */
  async function toEffort(fixture: ComponentFixture<WorkoutPage>) {
    const el = fixture.nativeElement as HTMLElement;
    main(el)!.click();
    await settle(fixture, 3700);
    main(el)!.click();
    fixture.detectChanges();
  }

  beforeEach(() => {
    plans = new Map();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-02T10:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  describe('básico', () => {
    it('muestra Fácil / Justo / Al límite y guarda RIR 4 / 2 / 0 por la misma vía', async () => {
      for (const [label, rir] of [
        ['Fácil', 4],
        ['Justo', 2],
        ['Al límite', 0],
      ] as const) {
        const { fixture, page, el } = await setup('basico');
        await toEffort(fixture);
        expect(page.phase()).toBe('rir');
        const buttons = [...el.querySelectorAll<HTMLElement>('.rir-list button')];
        expect(buttons.map((b) => b.querySelector('.rir-text')?.textContent?.trim())).toEqual([
          'Fácil',
          'Justo',
          'Al límite',
        ]);
        expect(el.querySelector('.rir-list')?.getAttribute('role')).toBe('group');
        byText(el, label)!.click();
        fixture.detectChanges();
        expect(page.sets()[0].rir).toBe(rir);
        TestBed.resetTestingModule();
      }
    });

    it('en la serie, el esfuerzo y el fin de sesión no muestran RIR, RPE ni 1RM (texto ni atributos)', async () => {
      const { fixture, page, el } = await setup('basico');
      expect(visibleText(el)).not.toMatch(JARGON);
      main(el)!.click();
      await settle(fixture, 3700);
      expect(page.phase()).toBe('set');
      expect(visibleText(el)).not.toMatch(JARGON);
      expect(el.textContent).toContain('Esfuerzo ideal hoy');
      main(el)!.click();
      fixture.detectChanges();
      expect(visibleText(el)).not.toMatch(JARGON);
      byText(el, 'Justo')!.click();
      fixture.detectChanges();
      expect(visibleText(el)).not.toMatch(JARGON);
      page.phase.set('finish');
      fixture.detectChanges();
      expect(visibleText(el)).not.toMatch(JARGON);
      expect(el.textContent).toContain('¿Cómo te sentiste?');
    });

    it('las 5 caritas guardan sRPE 2, 4, 6, 8 y 10 en session_rpe', async () => {
      const expected = [2, 4, 6, 8, 10];
      for (let i = 0; i < 5; i++) {
        const { fixture, page, el } = await setup('basico');
        page.phase.set('finish');
        fixture.detectChanges();
        expect(el.querySelector('[role="radiogroup"][aria-label^="¿Qué tan duro"]')).toBeNull(); // sin la escala 1-10
        const faces = [...el.querySelectorAll<HTMLElement>('app-faces-picker button[role="radio"]')];
        expect(faces).toHaveLength(5);
        // Nombre accesible: texto, no solo emoji.
        expect(faces.map((f) => f.querySelector('.word')?.textContent?.trim())).toEqual([
          'Muy suave',
          'Suave',
          'Moderado',
          'Duro',
          'Máximo',
        ]);
        faces[i].click();
        fixture.detectChanges();
        expect(page.sessionRpe()).toBe(expected[i]);
        expect(faces[i].getAttribute('aria-checked')).toBe('true');
        TestBed.resetTestingModule();
      }
    });

    it('no rotula tipos de serie y el esfuerzo ideal usa las palabras del registro simple', async () => {
      const { page } = await setup('basico');
      expect(page.helpKind()).toBeNull();
      expect(page.effortGoal()).toBe('Justo');
    });
  });

  describe('tipos de serie según el modo', () => {
    const spec = (kind: SetSpec['kind']): SetSpec => ({
      kind,
      reps: [8, 10],
      rir: kind === 'aproximacion' ? null : 2,
      rest_sec: 60,
      counts_as_volume: kind !== 'aproximacion',
    });
    const withPlan = () => {
      plans = new Map([
        [
          'ex-bench',
          {
            exercise_id: 'ex-bench',
            load: 62,
            sets: 3,
            reps: [8, 10],
            rir: [2, 3],
            rest_sec: 60,
            set_plan: [spec('aproximacion'), spec('top'), spec('backoff'), spec('drop')],
            decisions: [],
            explanation: [],
            swap_suggested: false,
            progression_blocked: false,
            recovery_recommended: false,
            load_explanation: null,
          } as unknown as PlannedExercise,
        ],
      ]);
    };
    const titles = (page: WorkoutPage) =>
      [1, 2, 3, 4].map((n) => {
        page.setNumber.set(n);
        return page.step()?.title;
      });

    it('básico: calentamiento, series numeradas juntas y "Serie extra" (sin principal ni más liviana)', async () => {
      withPlan();
      const { page } = await setup('basico');
      expect(titles(page)).toEqual(['Calentamiento 1 de 1', 'Serie 1 de 2', 'Serie 2 de 2', 'Serie extra']);
      page.setNumber.set(4);
      expect(page.helpKind()).toBe('drop_basico');
      page.setNumber.set(2);
      expect(page.helpKind()).toBeNull();
    });

    it('avanzado: conserva los tipos de serie', async () => {
      withPlan();
      const { page } = await setup('avanzado');
      expect(titles(page)).toEqual(['Calentamiento 1 de 1', 'Serie principal', 'Serie más liviana', 'Bajada de peso']);
      page.setNumber.set(2);
      expect(page.helpKind()).toBe('top');
    });
  });

  describe('avanzado', () => {
    it('muestra el selector de 5 opciones en la escala elegida (RIR por defecto)', async () => {
      const { fixture, page, el } = await setup('avanzado');
      await toEffort(fixture);
      expect(page.phase()).toBe('rir');
      const buttons = [...el.querySelectorAll<HTMLElement>('.rir-list button')];
      expect(buttons).toHaveLength(5);
      // Con la escala por defecto (RIR) cada opción dice su RIR; con RPE diría su RPE (10 - RIR).
      const hints = buttons.map((b) => b.querySelector('.rir-hint')?.textContent?.replace(/\s+/g, ' ').trim());
      expect(hints.map((h) => /RIR (\d)/.exec(h ?? '')?.[1])).toEqual(['0', '1', '2', '3', '4']);
      buttons[2].click();
      fixture.detectChanges();
      expect(page.sets()[0].rir).toBe(2);
    });

    it('al cierre usa la escala 1-10 de siempre', async () => {
      const { fixture, page, el } = await setup('avanzado');
      page.phase.set('finish');
      fixture.detectChanges();
      expect(el.querySelector('app-faces-picker')).toBeNull();
      const scale = el.querySelector('[role="radiogroup"][aria-label^="¿Qué tan duro"]');
      expect(scale?.querySelectorAll('button')).toHaveLength(10);
      expect(el.textContent).toContain('¿Qué tan duro fue hoy?');
    });
  });
});
