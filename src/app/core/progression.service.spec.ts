import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ProgressionService } from './progression.service';
import type { ProgressionAdvice } from './progression/progression';
import { SupabaseService } from './supabase.service';
import { fakePostgrest } from './testing/fake-postgrest';

function setup(sources: Parameters<typeof fakePostgrest>[0], uid = () => 'u1') {
  const client = fakePostgrest(sources);
  TestBed.configureTestingModule({
    providers: [
      { provide: SupabaseService, useValue: { client } },
      { provide: AuthService, useValue: { user: () => ({ id: uid() }) } },
    ],
  });
  return { service: TestBed.inject(ProgressionService), client };
}

const row = (workout: number, set: number, extra: Record<string, unknown> = {}) => ({
  id: `s-${workout}-${set}`,
  workout_id: `w${workout}`,
  exercise_id: 'Leg_Press',
  set_number: set,
  reps: 10,
  load_value: '100.00',
  load_unit: 'kg',
  rir: 2,
  started_at: new Date(Date.UTC(2026, 0, 1 + workout)).toISOString(),
  set_kind: 'efectiva',
  shortfall_reason: null,
  ...extra,
});

describe('ProgressionService.sessions: RPC exercise_recent_sessions', () => {
  it('una sola llamada por página (sin leer set_history ni set_logs) y agrupa por sesión', async () => {
    const { service, client } = setup({
      exercise_recent_sessions: [
        row(1, 1),
        row(1, 2, { set_kind: 'top', shortfall_reason: 'fatiga' }),
        row(2, 1, { load_unit: 'lb', load_value: null }),
      ],
    });
    const map = await service.sessions(['Leg_Press'], 8);
    const sessions = map.get('Leg_Press')!;

    expect(client.calls.map((c) => `${c.kind}:${c.target}`)).toEqual(['rpc:exercise_recent_sessions']);
    expect(client.calls[0].args).toEqual({ p_exercise_ids: ['Leg_Press'], p_sessions: 8 });
    expect(sessions.map((s) => s.workoutId)).toEqual(['w1', 'w2']);
    expect(sessions[0].sets).toEqual([
      { reps: 10, load: 100, rir: 2, order: 1 },
      { reps: 10, load: 100, rir: 2, order: 2, kind: 'top', shortfall: 'fatiga' },
    ]);
    expect(sessions[1]).toMatchObject({ unit: 'lb', sets: [{ load: null }] });
  });

  it('con más de 1000 series (p. ej. /evolucion con 200 sesiones) no recorta en silencio: las pagina', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => row(Math.floor(i / 5), (i % 5) + 1));
    const { service, client } = setup({ exercise_recent_sessions: rows });
    const map = await service.sessions(['Leg_Press'], 200);

    expect(map.get('Leg_Press')).toHaveLength(500);
    expect(map.get('Leg_Press')!.reduce((n, s) => n + s.sets.length, 0)).toBe(2500);
    expect(client.calls).toHaveLength(3);
  });

  it('sin ejercicios no llama al servidor', async () => {
    const { service, client } = setup({});
    expect((await service.sessions([])).size).toBe(0);
    expect(client.calls).toHaveLength(0);
  });
});

describe('ProgressionService.performed', () => {
  it('pide al servidor solo los ids distintos (RPC), no una fila por serie', async () => {
    const { service, client } = setup({ performed_exercise_ids: ['Leg_Press', 'Hack_Squat'] });
    expect(await service.performed()).toEqual(['Leg_Press', 'Hack_Squat']);
    expect(client.calls.map((c) => c.target)).toEqual(['performed_exercise_ids']);
  });
});

describe('ProgressionService.storeRecommendations: lote', () => {
  const advice = (action: ProgressionAdvice['action']): ProgressionAdvice =>
    ({
      action,
      currentLoad: 100,
      suggestedLoad: 105,
      unit: 'kg',
      reason: 'x'.repeat(700),
      evidence: { regla: 'doble progresión' },
    }) as unknown as ProgressionAdvice;

  it('guarda varias semanas y ejercicios en UNA llamada y recorta el motivo a 600', async () => {
    const { service, client } = setup({ store_recommendations: () => ({ data: 3, error: null, status: 200 }) });
    await service.storeRecommendations(
      [
        { exerciseId: 'a', weekStart: '2026-01-05', advice: advice('subir') },
        { exerciseId: 'b', weekStart: '2026-01-05', advice: advice('bajar') },
        { exerciseId: 'a', weekStart: '2026-01-12', advice: advice('subir') },
      ],
      'u1',
    );
    expect(client.calls).toHaveLength(1);
    const rows = (client.calls[0].args as { p_rows: Record<string, unknown>[] }).p_rows;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      exercise_id: 'a',
      week_start: '2026-01-05',
      action: 'subir',
      current_value: 100,
      suggested_value: 105,
      load_unit: 'kg',
      evidence: { regla: 'doble progresión', weekly_policy: 1 },
    });
    expect((rows[0]['reason'] as string).length).toBe(600);
  });

  it('sin filas no llama; si la cuenta cambió, no escribe', async () => {
    let uid = 'u1';
    const { service, client } = setup(
      { store_recommendations: () => ({ data: 1, error: null, status: 200 }) },
      () => uid,
    );
    await service.storeRecommendations([], 'u1');
    uid = 'otra';
    await service.storeRecommendations([{ exerciseId: 'a', weekStart: '2026-01-05', advice: advice('subir') }], 'u1');
    expect(client.calls).toHaveLength(0);
  });

  it('propaga el error del servidor', async () => {
    const { service } = setup({ store_recommendations: () => ({ data: null, error: { message: 'no' }, status: 400 }) });
    await expect(
      service.storeRecommendations([{ exerciseId: 'a', weekStart: '2026-01-05', advice: advice('subir') }], 'u1'),
    ).rejects.toMatchObject({ message: 'no' });
  });
});
