import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ExerciseClearanceService, toClearanceError } from './exercise-clearance.service';
import { SupabaseService } from './supabase.service';

describe('ExerciseClearanceService', () => {
  const rpc = vi.fn();
  const range = vi.fn();
  const user = signal<{ id: string } | null>({ id: 'u1' });
  const eqCalls: unknown[][] = [];
  let service: ExerciseClearanceService;

  beforeEach(() => {
    vi.resetAllMocks();
    eqCalls.length = 0;
    user.set({ id: 'u1' });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        {
          provide: SupabaseService,
          useValue: {
            client: {
              rpc,
              from: (t: string) => {
                expect(t).toBe('exercise_clearances');
                const c: Record<string, unknown> = {};
                c['select'] = () => c;
                c['is'] = (...a: unknown[]) => (eqCalls.push(a), c);
                c['order'] = () => c;
                c['range'] = range;
                return c;
              },
            },
          },
        },
      ],
    });
    service = TestBed.inject(ExerciseClearanceService);
  });

  it('list devuelve el conjunto de ejercicios con autorización activa (solo no revocadas)', async () => {
    range.mockResolvedValue({ data: [{ exercise_id: 'Barbell_Squat' }, { exercise_id: 'Ring_Dips' }], error: null });
    const s = await service.list();
    expect(s).toEqual(new Set(['Barbell_Squat', 'Ring_Dips']));
    expect(eqCalls).toEqual([['revoked_at', null]]);
  });

  it('grant envía la nota recortada o null, y revoke llama a la función', async () => {
    rpc.mockResolvedValue({ error: null });
    await service.grant('Barbell_Squat', '  Visto bueno  ');
    await service.grant('Barbell_Squat');
    await service.revoke('Barbell_Squat');
    expect(rpc.mock.calls).toEqual([
      ['grant_exercise_clearance', { p_exercise_id: 'Barbell_Squat', p_note: 'Visto bueno' }],
      ['grant_exercise_clearance', { p_exercise_id: 'Barbell_Squat', p_note: null }],
      ['revoke_exercise_clearance', { p_exercise_id: 'Barbell_Squat' }],
    ]);
  });

  it('rechaza una nota de más de 200 caracteres sin llamar a la base', async () => {
    await expect(service.grant('x', 'n'.repeat(201))).rejects.toMatchObject({ errorCode: 'invalido' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['42501', 'sin_sesion'],
    ['P0002', 'no_encontrado'],
    ['22023', 'invalido'],
    ['XX000', 'desconocido'],
  ])('SQLSTATE %s -> %s', (code, expected) => {
    expect(toClearanceError({ code, message: 'x' }).errorCode).toBe(expected);
  });

  it('el tope usa el mensaje del servidor (DG010) y los errores se traducen', async () => {
    expect(
      toClearanceError({ code: 'DG010', message: 'Llegaste al máximo de 300 autorizaciones guardados' }).errorCode,
    ).toBe('tope');
    rpc.mockResolvedValue({ error: { code: 'P0002', message: 'x' } });
    await expect(service.grant('x')).rejects.toMatchObject({ errorCode: 'no_encontrado' });
  });

  it('sin sesión no llama a la base', async () => {
    user.set(null);
    await expect(service.list()).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    await expect(service.grant('x')).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    await expect(service.revoke('x')).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    expect(rpc).not.toHaveBeenCalled();
  });
});
