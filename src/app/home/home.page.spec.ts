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

describe('HomePage: entrenamientos pendientes y rechazados', () => {
  let rejected: RejectedWorkout[];
  let flush: FlushResult;
  let alertRole: string;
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
            rejectedWorkouts: () => rejected,
            dismissRejected,
            progress: () => Promise.resolve(null),
          },
        },
        { provide: RoutineService, useValue: { loadActive: () => Promise.resolve({ routine: null, offline: true }) } },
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
    flush = { sent: 0, rejected: [], pending: 0 };
    alertRole = 'cancel';
    dismissRejected.mockClear();
  });

  it('sin pendientes ni rechazados no muestra avisos', async () => {
    const { el } = await setup();
    expect(el.querySelector('.notice')).toBeNull();
  });

  it('muestra cuántos entrenamientos quedan por enviar', async () => {
    flush = { sent: 0, rejected: [], pending: 2 };
    const { el } = await setup();
    expect(el.querySelector('[role="status"] .notice')?.textContent).toContain('2 entrenamientos sin enviar');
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
});
