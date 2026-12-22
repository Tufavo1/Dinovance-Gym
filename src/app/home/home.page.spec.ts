import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertController } from '@ionic/angular';

import { ReportService } from '../core/report.service';
import { RoutineService } from '../core/routine.service';
import { WorkoutService, type FlushResult, type RejectedWorkout } from '../core/workout.service';
import { HomePage } from './home.page';

describe('HomePage', () => {
  let component: HomePage;
  let fixture: ComponentFixture<HomePage>;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(HomePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});

describe('HomePage: hoja de volver a aceptar la política', () => {
  it('incluye la hoja para quien no aceptó la versión vigente', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('app-policy-update-sheet')).not.toBeNull();
  });
});

describe('HomePage: entrenamientos pendientes y rechazados', () => {
  let rejected: RejectedWorkout[];
  let flush: FlushResult;
  let alertRole: string;
  let reason: string | null;
  const loadActive = vi.fn<() => ReturnType<RoutineService['loadActive']>>();
  const dismissRejected = vi.fn(() => {
    rejected = [];
  });

  const fakeRejected = (id: string) => ({ client_id: id }) as RejectedWorkout;

  async function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: WorkoutService,
          useValue: {
            flushPending: () => Promise.resolve(flush),
            pendingCount: () => flush.pending,
            lastQueuedReason: () => reason,
            rejectedWorkouts: () => rejected,
            dismissRejected,
            progress: () => Promise.resolve(null),
          },
        },
        { provide: RoutineService, useValue: { loadActive } },
        { provide: ReportService, useValue: { ensureReports: () => Promise.resolve() } },
        {
          provide: AlertController,
          useValue: {
            create: () =>
              Promise.resolve({
                present: () => Promise.resolve(),
                onDidDismiss: () => Promise.resolve({ role: alertRole }),
              }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(HomePage);
    const page = fixture.componentInstance;
    page.ionViewWillEnter();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    return { fixture, page, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    rejected = [];
    flush = { sent: 0, rejected: [], pending: 0, unsupported: 0 };
    alertRole = 'cancel';
    reason = null;
    dismissRejected.mockClear();
    loadActive.mockReset().mockResolvedValue({ routine: null, offline: false });
  });

  it('sin pendientes ni rechazados no muestra avisos', async () => {
    const { el } = await setup();
    expect(el.querySelector('.notice')).toBeNull();
  });

  it('muestra una alerta con reintento si el servidor no responde y luego recupera la pantalla', async () => {
    loadActive.mockRejectedValueOnce({ status: 503, message: 'detalle interno' });
    const { fixture, el } = await setup();
    const alert = el.querySelector('app-state-message [role="alert"]');
    expect(alert?.textContent).toContain('El servicio no está disponible por el momento.');
    expect(alert?.textContent).not.toContain('detalle interno');
    expect(el.textContent).not.toContain('Todavía no tienes rutina');

    (alert?.querySelector('ion-button') as HTMLElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(loadActive).toHaveBeenCalledTimes(2);
    expect(el.querySelector('app-state-message')).toBeNull();
    expect(el.textContent).toContain('Todavía no tienes rutina');
  });

  it('muestra cuántos entrenamientos quedan por enviar', async () => {
    flush = { sent: 0, rejected: [], pending: 2, unsupported: 0 };
    const { el } = await setup();
    const text = el.querySelector('[role="status"] .notice')?.textContent ?? '';
    expect(text).toContain('2 entrenamientos guardados en el teléfono');
    expect(text).toContain('Se enviarán al haber conexión');
  });

  it('avisa de entrenamientos guardados con otra versión de la app', async () => {
    flush = { sent: 0, rejected: [], pending: 2, unsupported: 2 };
    const { el } = await setup();
    expect(el.textContent).toContain(
      'Hay 2 entrenamientos guardados con otra versión de la app. Actualiza la app para enviarlos.',
    );
  });

  it('sin entradas de otra versión no muestra ese aviso', async () => {
    const { el } = await setup();
    expect(el.textContent).not.toContain('otra versión de la app');
  });

  it('con la sesión expirada pide iniciar sesión para enviarlos', async () => {
    flush = { sent: 0, rejected: [], pending: 1, unsupported: 0 };
    reason = 'session_expired';
    const { el } = await setup();
    const text = el.querySelector('[role="status"] .notice')?.textContent ?? '';
    expect(text).toContain('1 entrenamiento guardado en el teléfono');
    expect(text).toContain('Inicia sesión para enviarlos');
  });

  it('avisa de los rechazados con role="alert"', async () => {
    rejected = [fakeRejected('a')];
    const { el } = await setup();
    const alert = el.querySelector('.notice.warn[role="alert"]');
    expect(alert?.textContent).toContain('1 entrenamiento no se pudo guardar');
  });

  it('no descarta si la persona cancela la confirmación', async () => {
    rejected = [fakeRejected('a'), fakeRejected('b')];
    const { page } = await setup();
    await page.discardRejected();
    expect(dismissRejected).not.toHaveBeenCalled();
    expect(page.rejectedCount()).toBe(2);
  });

  it('descarta tras confirmar y oculta el aviso', async () => {
    rejected = [fakeRejected('a')];
    alertRole = 'destructive';
    const { page, fixture, el } = await setup();
    await page.discardRejected();
    fixture.detectChanges();
    expect(dismissRejected).toHaveBeenCalledTimes(1);
    expect(page.rejectedCount()).toBe(0);
    expect(el.querySelector('.notice.warn')).toBeNull();
  });

  it('al deslizar para actualizar recarga y completa el gesto aunque falle', async () => {
    const { page } = await setup();
    const complete = vi.fn(async () => undefined);
    const ev = { target: { complete } } as never;
    await page.refresh(ev);
    expect(loadActive).toHaveBeenCalledTimes(2);
    expect(complete).toHaveBeenCalledTimes(1);
    loadActive.mockRejectedValueOnce({ status: 503 });
    await page.refresh(ev);
    expect(complete).toHaveBeenCalledTimes(2);
  });
});
