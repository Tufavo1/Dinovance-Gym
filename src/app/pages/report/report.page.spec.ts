import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ModalController, ToastController } from '@ionic/angular';

import type { WeeklyReport } from '../../core/analysis/weekly-report';
import { ExerciseService } from '../../core/exercise.service';
import type { TrainingMode } from '../../core/models';
import { ProgressionService } from '../../core/progression.service';
import { ReportService, type WeeklyPlan } from '../../core/report.service';
import { trainingModeProvider } from '../../shared/testing/training-mode.fake';
import { ReportPage } from './report.page';

const REPORT = {
  version: 1,
  weekStart: '2026-03-02',
  weekEnd: '2026-03-08',
  hasData: true,
  dataNotes: [],
  summary: 'Buena semana.',
  sessions: { done: 3, planned: 3, adherencePct: 100, minutes: 150, endedEarly: 0, effectiveSets: 20 },
  muscles: [
    {
      key: 'chest',
      name: 'Pecho',
      directSets: 9,
      indirectSets: 2,
      weighted: 10,
      previousAvg: 8,
      range: [8, 16],
      status: 'en_rango',
    },
  ],
  exercises: [
    {
      exercise_id: 'e1',
      name: 'Press de banca',
      sessions: 3,
      unit: 'kg',
      load: 60,
      reps: [8, 8, 7],
      trend: 'mejoro',
      detail: 'Subiste 2,5 kg.',
      planned: 'Plan 3 × 8-10 con RIR 2-3; hecho 3 × 8, 8, 7.',
      advice: {
        action: 'subir',
        unit: 'kg',
        currentLoad: 60,
        suggestedLoad: 62.5,
        reason: 'Cumpliste el rango en todas las series.',
        nextGoal: 'Hoy: 3 × 8 con 62,5 kg.',
        flags: [],
        evidence: { rule: 'x', target: {}, sessions: [] },
      },
      effort: {
        ratedSets: 9,
        reserveFourOrMore: 1,
        atLimit: 0,
        averageRpe: 8,
        strength: { unit: 'kg', estimatedMax: 80, estimateSessions: 3, reference: null },
      },
    },
  ],
  improved: [],
  worsened: [],
  stalled: [],
  imbalances: ['Tu espalda recibe menos series que tu pecho.'],
  volumeSpikes: [],
  recovery: { avgReadiness: 4, avgFatigue: 2, avgSessionRpe: 7, avgRir: 2, discomfortAreas: [], notes: [] },
  recommendations: ['Sigue así.'],
  routineChanges: [],
} as unknown as WeeklyReport;

const PLAN = {
  routineId: 'r1',
  hasData: true,
  apply: (selected: ReadonlySet<string>) => ({
    routine: {},
    excluded: [],
    diff: [...selected].map((key) => ({
      key,
      dayIndex: 1,
      dayName: 'Día 1',
      exerciseId: 'e1',
      text: 'Press de banca: pasa de 3 a 4 series',
    })),
  }),
  recs: {
    weekStart: '2026-03-02',
    deload: false,
    muscles: [],
    exercises: [
      {
        exerciseId: 'e1',
        name: 'Press de banca',
        muscle: 'chest',
        action: 'subir_series',
        amount: { sets: 1 },
        reason: { code: 'x', text: 'Sube una serie', detail: 'Te quedó liviano.' },
        evidence: [],
        confidence: 'alta',
        effort: 'liviano',
        phrase: 'suma 1 serie',
      },
    ],
  },
} as unknown as WeeklyPlan;

const JARGON = /\b(RIR|RPE|1RM|e1RM)\b/i;

describe('ReportPage: según el modo de entrenamiento', () => {
  async function render(mode: TrainingMode) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        trainingModeProvider(mode),
        { provide: ExerciseService, useValue: { ensureLoaded: async () => undefined, byId: () => new Map() } },
        {
          provide: ReportService,
          useValue: {
            ensureReports: async () => undefined,
            current: async () => REPORT,
            list: async () => [],
            weeklyPlan: async () => PLAN,
          },
        },
        { provide: ProgressionService, useValue: { recommendations: async () => [], decide: async () => undefined } },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
        { provide: ModalController, useValue: { create: async () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(ReportPage);
    fixture.detectChanges();
    await fixture.componentInstance.load();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('básico: versión resumida sin RIR, RPE ni 1RM, y los avisos de desequilibrio siguen a la vista', async () => {
    const el = await render('basico');
    expect(el.textContent).toContain('Buena semana.');
    expect(el.textContent).not.toMatch(JARGON);
    expect(el.textContent).not.toContain('Músculos trabajados');
    expect(el.textContent).toContain('Tu espalda recibe menos series que tu pecho.');
    expect(el.textContent).toContain('Press de banca');
    expect(el.textContent).toContain('Sube un poco el peso');
    expect(el.textContent).not.toContain('62,5');
  });

  it('la tarjeta Esta semana muestra frases cortas con su motivo y el botón para aplicar', async () => {
    const el = await render('basico');
    const card = el.querySelector('app-weekly-card') as HTMLElement;
    expect(card.textContent).toContain('Esta semana');
    expect(card.querySelectorAll('details.line summary').length).toBe(1);
    expect(card.querySelector('details.line summary')?.textContent).toContain('Press de banca');
    expect(card.querySelector('.detail')?.textContent).toContain('Te quedó liviano.');
    expect(card.textContent).toContain('Aplicar a mi rutina');
    expect(card.textContent).not.toMatch(/[;=≈~→≥≤×]/);
  });

  it('avanzado: informe completo con volumen por músculo, esfuerzo y 1RM', async () => {
    const el = await render('avanzado');
    expect(el.textContent).toContain('Músculos trabajados');
    expect(el.textContent).toContain('RPE de fuerza promedio');
    expect(el.textContent).toContain('1RM estimado de esta semana');
    expect(el.textContent).toContain('Tu espalda recibe menos series que tu pecho.');
  });
});

describe('ReportPage: la lista trae solo el resumen y el informe completo se pide al abrirlo (P9)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('con la semana en curso vacía abre el último informe cerrado pidiendo UNA vez su detalle', async () => {
    const get = vi.fn(async () => REPORT);
    const summary = { weekStart: REPORT.weekStart, weekEnd: REPORT.weekEnd } as WeeklyReport;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        trainingModeProvider('avanzado'),
        { provide: ExerciseService, useValue: { ensureLoaded: async () => undefined, byId: () => new Map() } },
        {
          provide: ReportService,
          useValue: {
            ensureReports: async () => undefined,
            current: async () => ({ ...REPORT, hasData: false }),
            list: async () => [{ week_start: '2026-01-05', generated_at: 'g', report: summary }],
            get,
            weeklyPlan: async () => PLAN,
          },
        },
        { provide: ProgressionService, useValue: { recommendations: async () => [], decide: async () => undefined } },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
        { provide: ModalController, useValue: { create: async () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(ReportPage);
    fixture.detectChanges();
    await fixture.componentInstance.load();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('2026-01-05');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Buena semana.');
  });
});
