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
    unlink: vi.fn(async () => undefined),
    invite: vi.fn(async () => undefined),
  };
  const alertCreate = vi.fn();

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
            create: async (opts: unknown) => {
              alertCreate(opts);
              return { present: async () => undefined, onDidDismiss: async () => ({ role }) };
            },
          },
        },
      ],
    });
    const page = TestBed.createComponent(PartnerPage).componentInstance;
    const toast = vi.fn(async () => undefined);
    (page as unknown as { toast: typeof toast }).toast = toast;
    return Object.assign(page, { toastSpy: toast });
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

  it('cancelar una invitación enviada usa su propio texto y aviso', async () => {
    const page = setup();
    partner.link.mockResolvedValueOnce({ link_id: 'l', status: 'pendiente', i_invited: true } as never);
    await page.load();
    await page.unlink();
    const opts = alertCreate.mock.calls.at(-1)![0] as { header: string; message: string; buttons: { text: string }[] };
    expect(opts.header).toBe('Cancelar invitación');
    expect(opts.message).toBe('¿Cancelar la invitación enviada?');
    expect(opts.buttons[1].text).toBe('Cancelar invitación');
    expect(partner.unlink).toHaveBeenCalledWith('l');
    expect(page.toastSpy).toHaveBeenCalledWith('Invitación cancelada.');
  });

  it('desvincular una cuenta aceptada conserva el texto original', async () => {
    const page = setup();
    await page.load();
    await page.unlink();
    const opts = alertCreate.mock.calls.at(-1)![0] as { header: string };
    expect(opts.header).toBe('Desvincular');
    expect(page.toastSpy).toHaveBeenCalledWith('Vínculo eliminado.');
  });

  it('un correo inválido muestra el error junto al campo y no invita', async () => {
    const page = setup();
    page.email.set('no-es-correo');
    await page.invite();
    expect(page.emailError()).toMatch(/correo válido/);
    expect(partner.invite).not.toHaveBeenCalled();
    expect(page.toastSpy).not.toHaveBeenCalled();
  });

  it('el formulario de invitación envía con Enter y enlaza el error al campo', async () => {
    setup();
    partner.link.mockResolvedValueOnce(null as never);
    const fixture = TestBed.createComponent(PartnerPage);
    fixture.componentInstance.email.set('mal');
    await fixture.componentInstance.load();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    const input = el.querySelector('#partner-email')!;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('partner-email-error');
    expect(el.querySelector('#partner-email-error')?.getAttribute('role')).toBe('alert');
  });
});
