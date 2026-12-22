import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import type { HealthInput } from './models';
import { PRIVACY_POLICY_VERSION } from './privacy-policy-version';
import { ProfileService } from './profile.service';
import { SupabaseService } from './supabase.service';

describe('ProfileService.saveOnboarding y la versión del consentimiento (migración 033)', () => {
  const rpc = vi.fn();
  let service: ProfileService;

  beforeEach(() => {
    vi.resetAllMocks();
    rpc.mockResolvedValue({ error: null });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user: () => ({ id: 'u1' }) } },
        { provide: SupabaseService, useValue: { client: { rpc } } },
      ],
    });
    service = TestBed.inject(ProfileService);
    vi.spyOn(service, 'load').mockResolvedValue(undefined);
  });

  it('con consentimiento envía la versión vigente de la política (sin fecha)', async () => {
    await service.saveOnboarding({ consent_health_data: true } as HealthInput, []);
    const sent = rpc.mock.calls[0][1].p_health as Record<string, unknown>;
    expect(sent['consent_health_version']).toBe(PRIVACY_POLICY_VERSION);
    expect(sent).not.toHaveProperty('consent_at');
  });

  it('sin consentimiento no envía versión', async () => {
    await service.saveOnboarding({ consent_health_data: false } as HealthInput, []);
    expect(rpc.mock.calls[0][1].p_health).not.toHaveProperty('consent_health_version');
  });
});
