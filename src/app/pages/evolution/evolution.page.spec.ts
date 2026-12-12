import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertController, ToastController } from '@ionic/angular';

import { ExerciseService } from '../../core/exercise.service';
import { ProgressionService } from '../../core/progression.service';
import { ReportService } from '../../core/report.service';
import { StatsService } from '../../core/stats.service';
import { TrackingService } from '../../core/tracking.service';
import { EvolutionPage } from './evolution.page';

describe('EvolutionPage', () => {
  let role: string;
  let reportsFail: boolean;
  const toastCreate = vi.fn();
  const alertCreate = vi.fn();
  const tracking = {
    measurements: vi.fn(async () => []),
    goals: vi.fn(async () => []),
    addMeasurement: vi.fn(async () => undefined),
    setGoalStatus: vi.fn(async () => undefined),
  };

  function setup() {
    role = 'destructive';
    reportsFail = false;
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ExerciseService, useValue: { ensureLoaded: async () => undefined, byId: () => new Map() } },
        {
          provide: ProgressionService,
          useValue: { performed: async () => [], sessions: async () => new Map() },
        },
        {
          provide: ReportService,
          useValue: {
            list: async () => {
              if (reportsFail) throw new Error('x');
              return [];
            },
          },
        },
        { provide: StatsService, useValue: { load: async () => null } },
        { provide: TrackingService, useValue: tracking },
        {
          provide: ToastController,
          useValue: {
            create: async (o: unknown) => {
              toastCreate(o);
              return { present: async () => undefined };
            },
          },
        },
        {
          provide: AlertController,
          useValue: {
            create: async (o: unknown) => {
              alertCreate(o);
              return { present: async () => undefined, onDidDismiss: async () => ({ role }) };
            },
          },
        },
      ],
    });
    return TestBed.createComponent(EvolutionPage).componentInstance;
  }

  const goal = { id: 'g1', title: 'Meta', status: 'en_curso' } as never;

  it('abandonar una meta pide confirmación y solo actúa si se confirma', async () => {
    const page = setup();
    role = 'cancel';
    await page.setGoal(goal, 'abandonada');
    expect(alertCreate.mock.calls[0][0].header).toBe('¿Abandonar la meta?');
    expect(tracking.setGoalStatus).not.toHaveBeenCalled();
    expect(page.saving()).toBe(false);
    role = 'destructive';
    await page.setGoal(goal, 'abandonada');
    expect(tracking.setGoalStatus).toHaveBeenCalledWith('g1', 'abandonada');
  });

  it('marcar una meta como lograda no pide confirmación y no permite doble envío', async () => {
    const page = setup();
    const first = page.setGoal(goal, 'lograda');
    await page.setGoal(goal, 'lograda');
    await first;
    expect(alertCreate).not.toHaveBeenCalled();
    expect(tracking.setGoalStatus).toHaveBeenCalledTimes(1);
  });

  it('el rango activo se marca al elegir un rango', () => {
    const page = setup();
    expect(page.activeRange()).toBeNull();
    page.range(28);
    expect(page.activeRange()).toBe(28);
    page.range(null);
    expect(page.activeRange()).toBeNull();
  });

  it('un valor inválido se muestra junto al campo y no como aviso', async () => {
    const page = setup();
    page.measureValue.set('');
    await page.saveMeasure();
    expect(page.measureError()).not.toBe('');
    expect(toastCreate).not.toHaveBeenCalled();
    expect(tracking.addMeasurement).not.toHaveBeenCalled();
  });

  it('guardar una medición confirma con un aviso de éxito', async () => {
    const page = setup();
    page.measureValue.set('80');
    await page.saveMeasure();
    expect(tracking.addMeasurement).toHaveBeenCalled();
    expect(toastCreate.mock.calls[0][0].message).toBe('Medición guardada.');
  });

  it('la unidad del valor sigue al tipo de medida elegido', () => {
    const page = setup();
    page.measureKind.set('cintura');
    expect(page.measureUnit()).toBe('cm');
  });

  it('avisa si una fuente secundaria falló y conserva lo demás', async () => {
    const page = setup();
    reportsFail = true;
    await page.load();
    expect(page.partialLoad()).toBe(true);
    expect(page.error()).toBe('');
    reportsFail = false;
    await page.load();
    expect(page.partialLoad()).toBe(false);
  });
});
