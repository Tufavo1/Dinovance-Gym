import { TestBed } from '@angular/core/testing';

import { DataService, IMPORT_BATCH, importStopMessage } from './data.service';
import { SupabaseService } from './supabase.service';

const workouts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    client_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    started_at: new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString(),
    sets: [{ exercise_id: 'Leg_Press', set_number: 1, reps: 10 }],
  }));

function setup(reply: (call: number, rows: unknown[]) => { data: unknown; error: unknown }) {
  const calls: unknown[][] = [];
  const rpc = vi.fn(async (_n: string, args: { p_workouts: unknown[] }) => {
    calls.push(args.p_workouts);
    return reply(calls.length, args.p_workouts);
  });
  TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: { client: { rpc } } }] });
  return { service: TestBed.inject(DataService), calls };
}
const ok = (rows: unknown[]) => ({
  data: { imported: rows.length, skipped_existing: 0, rejected: [] },
  error: null,
});

describe('DataService: importación en lotes (P10)', () => {
  it('un respaldo de 450 entrenamientos se envía en 3 lotes y se suman los resultados', async () => {
    const { service, calls } = setup((_, rows) => ok(rows));
    const progress: string[] = [];
    const res = await service.importFile(
      'r.json',
      JSON.stringify({ format: 'dinovance-gym', workouts: workouts(450) }),
      (d, t) => progress.push(`${d}/${t}`),
    );
    expect(calls.map((c) => c.length)).toEqual([IMPORT_BATCH, IMPORT_BATCH, 50]);
    expect(res.imported).toBe(450);
    expect(progress).toEqual(['0/450', '200/450', '400/450', '450/450']);
  });

  it('reubica el índice de los rechazos en el archivo completo', async () => {
    const { service } = setup((n, rows) => ({
      data: {
        imported: rows.length - (n === 2 ? 1 : 0),
        skipped_existing: 0,
        rejected: n === 2 ? [{ index: 3, started_at: null, error: 'x' }] : [],
      },
      error: null,
    }));
    const res = await service.importFile('r.json', JSON.stringify(workouts(250)));
    expect(res.rejected[0].index).toBe(IMPORT_BATCH + 3);
  });

  it('si un lote posterior falla, devuelve lo ya importado con un mensaje claro (no pierde el avance)', async () => {
    const { service } = setup((n, rows) =>
      n === 1 ? ok(rows) : { data: null, error: { message: 'Límite diario de importación', code: 'P0001' } },
    );
    const res = await service.importFile('r.json', JSON.stringify(workouts(450)));
    expect(res.imported).toBe(200);
    expect(res.parseErrors.at(-1)).toContain('límite de importación');
    expect(res.parseErrors.at(-1)).toContain('200 de 450');
  });

  it('si falla el primer lote, el error se propaga', async () => {
    const { service } = setup(() => ({ data: null, error: { message: 'no' } }));
    await expect(service.importFile('r.json', JSON.stringify(workouts(5)))).rejects.toMatchObject({ message: 'no' });
  });

  it('un tope de cuota (DG010) usa el mensaje del servidor', () => {
    expect(
      importStopMessage({ code: 'DG010', message: 'Llegaste al máximo de 20000 entrenamientos' }, 200, 450),
    ).toContain('Llegaste al máximo de 20000 entrenamientos');
  });

  it('un error de red no se presenta como cuota', () => {
    expect(importStopMessage({ message: 'Failed to fetch' }, 200, 450)).toContain('conexión');
  });

  it('la exportación no lleva indentación', async () => {
    const rpc = vi.fn(async () => ({ data: { format: 'dinovance-gym', workouts: [] }, error: null }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: { client: { rpc } } }] });
    expect(await TestBed.inject(DataService).exportJson()).toBe('{"format":"dinovance-gym","workouts":[]}');
  });
});
