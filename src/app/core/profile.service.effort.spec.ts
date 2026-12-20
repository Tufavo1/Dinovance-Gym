import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import type { HealthProfile } from './models';
import { ProfileService } from './profile.service';
import { SupabaseService } from './supabase.service';

describe('ProfileService.setEffortScale (migración 031)', () => {
  const eq = vi.fn();
  const update = vi.fn();
  let service: ProfileService;

  beforeEach(() => {
    vi.resetAllMocks();
    eq.mockResolvedValue({ error: null });
    update.mockReturnValue({ eq });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user: () => ({ id: 'u1' }) } },
        { provide: SupabaseService, useValue: { client: { from: () => ({ update }) } } },
      ],
    });
    service = TestBed.inject(ProfileService);
    service.health.set({ user_id: 'u1', effort_scale: 'rir' } as HealthProfile);
  });

  it('actualiza solo effort_scale de su propia fila y refleja el cambio', async () => {
    await service.setEffortScale('rpe');
    expect(update).toHaveBeenCalledWith({ effort_scale: 'rpe' });
    expect(eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(service.health()?.effort_scale).toBe('rpe');
  });

  it('rechaza una escala desconocida sin llamar a la base', async () => {
    await expect(service.setEffortScale('rpm' as never)).rejects.toThrow('Escala no válida');
    expect(update).not.toHaveBeenCalled();
  });

  it('propaga el error de la base y no cambia el estado local', async () => {
    eq.mockResolvedValue({ error: { code: '23514', message: 'x' } });
    await expect(service.setEffortScale('rpe')).rejects.toMatchObject({ code: '23514' });
    expect(service.health()?.effort_scale).toBe('rir');
  });
});
