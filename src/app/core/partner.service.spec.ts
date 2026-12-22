import { TestBed } from '@angular/core/testing';

import { PartnerService, type PartnerLink } from './partner.service';
import { isQuotaError, quotaMessage } from './quota-error';
import { SupabaseService } from './supabase.service';

const LINK_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('PartnerService', () => {
  const rpc = vi.fn();

  function setup(result: { data?: unknown; error?: unknown }) {
    TestBed.resetTestingModule();
    rpc.mockReset();
    rpc.mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: { client: { rpc } } }] });
    return TestBed.inject(PartnerService);
  }

  it('links() usa my_partner_v2 y expone el correo enmascarado de la invitación entrante (nunca el completo)', async () => {
    const incoming: PartnerLink = {
      link_id: LINK_ID,
      partner_user_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      partner_name: 'Ana',
      status: 'pendiente',
      i_invited: false,
      i_share: false,
      partner_shares: false,
      partner_email_masked: 'an***@e***.cl',
    };
    const service = setup({ data: [incoming] });
    const links = await service.links();
    expect(rpc).toHaveBeenCalledWith('my_partner_v2');
    expect(links[0].partner_email_masked).toBe('an***@e***.cl');
    // El servicio no reconstruye ni completa el correo: solo entrega lo que devuelve el servidor.
    expect(JSON.stringify(links)).not.toMatch(/@[a-z]{2,}\./i);
  });

  it('links() sin datos devuelve una lista vacía y propaga el error', async () => {
    expect(await setup({ data: null }).links()).toEqual([]);
    await expect(setup({ error: { code: '42501', message: 'x' } }).links()).rejects.toMatchObject({ code: '42501' });
  });

  it('invite() propaga el tope diario (DG010) para que la pantalla muestre el mensaje del servidor', async () => {
    const service = setup({
      error: { code: 'DG010', message: 'Llegaste al máximo de 5 invitaciones de pareja por día' },
    });
    const error = await service.invite('otra@correo.cl').catch((e: unknown) => e);
    expect(isQuotaError(error)).toBe(true);
    expect(quotaMessage(error)).toContain('5 invitaciones');
  });
});
