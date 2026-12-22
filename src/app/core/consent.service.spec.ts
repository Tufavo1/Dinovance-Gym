import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ConsentService, policyNeedsAcceptance, toConsentError } from './consent.service';
import { DraftService } from './drafts.service';
import { PRIVACY_POLICY_VERSION } from './privacy-policy-version';
import { ProfileService } from './profile.service';
import { SupabaseService } from './supabase.service';
import { WorkoutService } from './workout.service';

describe('ConsentService', () => {
  const rpc = vi.fn();
  const load = vi.fn();
  const remove = vi.fn();
  const clearHealth = vi.fn(() => 0);
  const user = signal<{ id: string } | null>({ id: 'u1' });
  let service: ConsentService;

  const STATUS = {
    policy_version: '2026-12-21',
    policy_accepted_at: '2026-12-21T10:00:00Z',
    health_consent: true,
    health_consent_version: '2026-12-21',
    health_consent_at: '2026-12-21T10:01:00Z',
    health_withdrawn_at: null,
  };

  beforeEach(() => {
    vi.resetAllMocks();
    user.set({ id: 'u1' });
    load.mockResolvedValue(undefined);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        { provide: SupabaseService, useValue: { client: { rpc } } },
        { provide: ProfileService, useValue: { load } },
        { provide: WorkoutService, useValue: { clearHealthDataFromPending: clearHealth } },
        { provide: DraftService, useValue: { forCurrentUser: () => ({ owner: 'u1', remove }) } },
      ],
    });
    service = TestBed.inject(ConsentService);
  });

  it('la versión vigente tiene formato AAAA-MM-DD', () => {
    expect(PRIVACY_POLICY_VERSION).toBe('2026-12-21');
    expect(PRIVACY_POLICY_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('status mapea la respuesta del servidor', async () => {
    rpc.mockResolvedValue({ data: STATUS, error: null });
    const s = await service.status();
    expect(rpc).toHaveBeenCalledWith('my_consent_status');
    expect(s).toEqual({
      policyVersion: '2026-12-21',
      policyAcceptedAt: '2026-12-21T10:00:00Z',
      healthConsent: true,
      healthConsentAt: '2026-12-21T10:01:00Z',
      healthConsentVersion: '2026-12-21',
      healthWithdrawnAt: null,
    });
    expect(service.current()).toEqual(s);
  });

  it('status sin nada aceptado devuelve nulos y consentimiento falso', async () => {
    rpc.mockResolvedValue({ data: { health_consent: false }, error: null });
    expect(await service.status()).toEqual({
      policyVersion: null,
      policyAcceptedAt: null,
      healthConsent: false,
      healthConsentAt: null,
      healthConsentVersion: null,
      healthWithdrawnAt: null,
    });
  });

  it.each([
    [null, true],
    ['2026-01-01', true],
    ['2026-12-21', false],
  ])('policyNeedsAcceptance(%s) = %s', (accepted, expected) => {
    expect(policyNeedsAcceptance(accepted)).toBe(expected);
  });

  it('needsPolicyAcceptance es true si la versión aceptada difiere y false si coincide', async () => {
    rpc.mockResolvedValueOnce({ data: { ...STATUS, policy_version: '2025-01-01' }, error: null });
    expect(await service.needsPolicyAcceptance()).toBe(true);
    rpc.mockResolvedValueOnce({ data: STATUS, error: null });
    expect(await service.needsPolicyAcceptance()).toBe(false);
  });

  it('sin sesión (invitado) needsPolicyAcceptance es false y no llama a la base', async () => {
    user.set(null);
    expect(await service.needsPolicyAcceptance()).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('acceptPolicy envía solo la versión vigente (nunca una fecha) y devuelve la fecha del servidor', async () => {
    rpc.mockResolvedValueOnce({ data: '2026-12-21T10:00:00Z', error: null });
    rpc.mockResolvedValueOnce({ data: STATUS, error: null });
    expect(await service.acceptPolicy()).toBe('2026-12-21T10:00:00Z');
    expect(rpc.mock.calls[0]).toEqual(['accept_privacy_policy', { p_version: '2026-12-21' }]);
  });

  it('withdrawHealthConsent limpia los datos de salud de los entrenamientos pendientes ANTES de llamar a la RPC', async () => {
    const order: string[] = [];
    clearHealth.mockImplementation(() => {
      order.push('limpiar');
      return 1;
    });
    rpc.mockImplementation(async (name: string) => {
      order.push(name);
      return { data: name === 'my_consent_status' ? STATUS : '2026-12-22T09:00:00Z', error: null };
    });
    await service.withdrawHealthConsent();
    expect(order.slice(0, 2)).toEqual(['limpiar', 'withdraw_health_consent']);
  });

  it('withdrawHealthConsent llama a la RPC, borra el borrador local y recarga el perfil', async () => {
    rpc.mockResolvedValueOnce({ data: '2026-12-22T09:00:00Z', error: null });
    rpc.mockResolvedValueOnce({
      data: { ...STATUS, health_consent: false, health_consent_at: null, health_withdrawn_at: '2026-12-22T09:00:00Z' },
      error: null,
    });
    expect(await service.withdrawHealthConsent()).toBe('2026-12-22T09:00:00Z');
    expect(rpc.mock.calls[0]).toEqual(['withdraw_health_consent']);
    expect(remove).toHaveBeenCalledWith('onboarding');
    expect(load).toHaveBeenCalledWith(true);
    expect(service.current()?.healthConsent).toBe(false);
  });

  it('si el retiro falla no borra el borrador ni recarga y el error se traduce', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'x' } });
    await expect(service.withdrawHealthConsent()).rejects.toMatchObject({ errorCode: 'desconocido' });
    expect(remove).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it('sin sesión ninguna operación llama a la base', async () => {
    user.set(null);
    await expect(service.status()).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    await expect(service.acceptPolicy()).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    await expect(service.withdrawHealthConsent()).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['42501', 'sin_sesion'],
    ['22023', 'invalido'],
    ['XX000', 'desconocido'],
  ])('SQLSTATE %s -> %s', (code, expected) => {
    expect(toConsentError({ code, message: 'x' }).errorCode).toBe(expected);
  });
});
