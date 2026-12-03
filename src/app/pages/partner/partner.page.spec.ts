import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertController } from '@ionic/angular';

import { ExerciseService } from '../../core/exercise.service';
import { PartnerService, type ShareOffer } from '../../core/partner.service';
import { RoutineService } from '../../core/routine.service';
import { StatsService } from '../../core/stats.service';
import { PartnerPage } from './partner.page';

const offer = { id: 'o1', routine_name: 'Empuje', status: 'pendiente' } as ShareOffer;

describe('PartnerPage: ofertas de rutina', () => {
  let role: string;
  const partner = {
    link: vi.fn(async () => ({ link_id: 'l', status: 'aceptada', partner_name: 'Ana' })),
    offers: vi.fn(async () => ({ received: [offer], sent: [] })),
    acceptOffer: vi.fn(async () => ({ routine_id: 'r9', skipped: [{ exercise_id: 'e1', code: 'x' }] })),
    declineOffer: vi.fn(async () => undefined),
  };

  function setup() {
    role = 'confirm';
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PartnerService, useValue: partner },
        { provide: RoutineService, useValue: { list: async () => [] } },
        { provide: StatsService, useValue: {} },
        {
          provide: ExerciseService,
          useValue: { ensureLoaded: async () => undefined, byId: () => new Map([['e1', { name: 'Squat' }]]) },
        },
        {
          provide: AlertController,
          useValue: {
            create: async () => ({ present: async () => undefined, onDidDismiss: async () => ({ role }) }),
          },
        },
      ],
    });
    const page = TestBed.createComponent(PartnerPage).componentInstance;
    (page as unknown as { toast: () => Promise<void> }).toast = async () => undefined;
    return page;
  }

  it('acepta una oferta y lista los ejercicios omitidos por nombre', async () => {
    const page = setup();
    await page.load();
    expect(page.offers().received.length).toBe(1);
    await page.acceptOffer(offer);
    expect(partner.acceptOffer).toHaveBeenCalledWith('o1');
    expect(page.accepted()?.routineId).toBe('r9');
    expect(page.accepted()?.skipped.length).toBe(1);
    expect(page.accepted()?.skipped[0]).not.toBe('x');
  });

  it('rechaza solo si se confirma', async () => {
    const page = setup();
    await page.load();
    role = 'cancel';
    await page.declineOffer(offer);
    expect(partner.declineOffer).not.toHaveBeenCalled();
    role = 'confirm';
    await page.declineOffer(offer);
    expect(partner.declineOffer).toHaveBeenCalledWith('o1');
  });
});
