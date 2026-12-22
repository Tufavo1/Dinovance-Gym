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
    links: vi.fn(async () => [{ link_id: 'l', status: 'aceptada', partner_name: 'Ana' }]),
    respond: vi.fn(async () => undefined),
    offers: vi.fn(async () => ({ received: [offer], sent: [] })),
    acceptOffer: vi.fn(async () => ({ routine_id: 'r9', skipped: [{ exercise_id: 'e1', code: 'x' }] })),
    declineOffer: vi.fn(async () => undefined),
    unlink: vi.fn(async () => undefined),
    invite: vi.fn(async () => undefined),
  };
  const alertCreate = vi.fn();

  function setup() {
    role = 'confirm';
    partner.links.mockResolvedValue([{ link_id: 'l', status: 'aceptada', partner_name: 'Ana' }] as never);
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
    partner.links.mockResolvedValue([{ link_id: 'l', status: 'pendiente', i_invited: true }] as never);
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

  it('lista todas las invitaciones recibidas y responde a la elegida', async () => {
    const page = setup();
    partner.links.mockResolvedValue([
      { link_id: 'a', status: 'pendiente', i_invited: false, partner_name: 'Ana' },
      { link_id: 'b', status: 'pendiente', i_invited: false, partner_name: 'Beto' },
    ] as never);
    await page.load();
    expect(page.received().map((r) => r.link_id)).toEqual(['a', 'b']);
    expect(page.link()).toBeNull();
    page.respond(false, page.received()[1]);
    await vi.waitFor(() => expect(partner.respond).toHaveBeenCalledWith('b', false));
  });

  it('recorta el nombre de quien invita a 40 caracteres y avisa que no está verificado', async () => {
    setup();
    partner.links.mockResolvedValue([
      { link_id: 'a', status: 'pendiente', i_invited: false, partner_name: 'X'.repeat(200) },
    ] as never);
    const fixture = TestBed.createComponent(PartnerPage);
    await fixture.componentInstance.load();
    fixture.detectChanges();
    expect(fixture.componentInstance.inviterName(fixture.componentInstance.received()[0])).toBe('X'.repeat(40));
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).not.toContain('X'.repeat(41));
    expect(text).toContain('no está verificado');
  });

  it('VULN-010: la invitación entrante muestra el correo enmascarado junto al nombre', async () => {
    setup();
    partner.links.mockResolvedValue([
      {
        link_id: 'a',
        status: 'pendiente',
        i_invited: false,
        partner_name: 'Ana',
        partner_email_masked: 'an***@e***.cl',
      },
    ] as never);
    const fixture = TestBed.createComponent(PartnerPage);
    await fixture.componentInstance.load();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('an***@e***.cl');
  });

  it('sin correo enmascarado no muestra línea de correo', async () => {
    setup();
    partner.links.mockResolvedValue([
      { link_id: 'a', status: 'pendiente', i_invited: false, partner_name: 'Ana', partner_email_masked: null },
    ] as never);
    const fixture = TestBed.createComponent(PartnerPage);
    await fixture.componentInstance.load();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.inviter-mail')).toBeNull();
  });

  it('VULN-010: al invitar con el tope diario (DG010) muestra el mensaje del servidor, no el genérico', async () => {
    const page = setup();
    page.email.set('ella@example.test');
    partner.invite.mockRejectedValueOnce({ code: 'DG010', message: 'Llegaste al máximo de 5 invitaciones por día' });
    await page.invite();
    expect(page.toastSpy).toHaveBeenCalledWith('Llegaste al máximo de 5 invitaciones por día', 'warning');
  });

  it('otro error al invitar mantiene el mensaje genérico', async () => {
    const page = setup();
    page.email.set('ella@example.test');
    partner.invite.mockRejectedValueOnce(new Error('x'));
    await page.invite();
    expect(page.toastSpy).toHaveBeenCalledWith(expect.stringContaining('No se pudo enviar'), 'warning');
  });

  it('con un vínculo aceptado no muestra invitaciones recibidas y el aceptado es el principal', async () => {
    const page = setup();
    partner.links.mockResolvedValue([
      { link_id: 'l', status: 'aceptada', i_invited: true, partner_name: 'Ana' },
      { link_id: 'x', status: 'pendiente', i_invited: false, partner_name: 'Beto' },
    ] as never);
    await page.load();
    expect(page.link()?.link_id).toBe('l');
    expect(page.received()).toEqual([]);
  });

  it('el formulario de invitar explica cuenta con correo confirmado y caducidad de 7 días', async () => {
    setup();
    partner.links.mockResolvedValue([] as never);
    const fixture = TestBed.createComponent(PartnerPage);
    await fixture.componentInstance.load();
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('correo confirmado');
    expect(text).toContain('caduca a los 7 días');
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
    partner.links.mockResolvedValue([] as never);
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
