import { TestBed } from '@angular/core/testing';

import { GuestDataService } from './guest-data.service';
import { SupabaseService } from './supabase.service';
import { fakePostgrest, type FakeCall } from './testing/fake-postgrest';

const ok = (data: unknown) => ({ data, error: null, status: 200 });
const exRow = (i: number) => ({
  id: `ex-${String(i).padStart(4, '0')}`,
  name: `E${i}`,
  exercise_muscles: [
    { muscle_code: 'b', role: 'secundario', position: 2, source: 'dataset' },
    { muscle_code: 'a', role: 'principal', position: 1, source: 'dataset' },
  ],
});

function setup(sources: Parameters<typeof fakePostgrest>[0]) {
  const client = fakePostgrest(sources);
  TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: { client } }] });
  return { service: TestBed.inject(GuestDataService), client };
}

describe('GuestDataService (invitado sin sesión)', () => {
  it('lista publicaciones solo con las funciones guest_* y acota el tamaño de página', async () => {
    const pub = {
      id: 'p1',
      name: 'R',
      description: '',
      payload: { days: [] },
      require_effort: false,
      published_at: 'x',
    };
    const { service, client } = setup({ guest_list_publications: () => ok([pub]) });
    expect(await service.listPublications(5000, -3)).toEqual([pub]);
    expect(client.calls[0].args).toEqual({ p_limit: 100, p_offset: 0 });
    expect(client.calls.every((c) => c.kind === 'rpc' && c.target.startsWith('guest_'))).toBe(true);
  });

  it('listAllPublications recorre páginas hasta una incompleta', async () => {
    const page = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }));
    const { service, client } = setup({
      guest_list_publications: (c: FakeCall) =>
        ok((c.args as { p_offset: number }).p_offset === 0 ? page(100) : page(7)),
    });
    expect(await service.listAllPublications()).toHaveLength(107);
    expect(client.calls.map((c) => (c.args as { p_offset: number }).p_offset)).toEqual([0, 100]);
  });

  it('getPublication devuelve la fila o null si no existe (P0002)', async () => {
    const found = setup({ guest_get_publication: () => ok([{ id: 'p1', name: 'R' }]) });
    expect((await found.service.getPublication('p1'))?.name).toBe('R');
    TestBed.resetTestingModule();
    const missing = setup({
      guest_get_publication: () => ({ data: null, error: { message: 'no', code: 'P0002' }, status: 404 }),
    });
    expect(await missing.service.getPublication('x')).toBeNull();
  });

  it('getPublication propaga otros errores', async () => {
    const { service } = setup({
      guest_get_publication: () => ({ data: null, error: { message: 'caído' }, status: 500 }),
    });
    await expect(service.getPublication('x')).rejects.toMatchObject({ status: 500 });
  });

  it('loadCatalog pagina ejercicios y contraindicaciones y ordena los músculos por posición', async () => {
    const { service, client } = setup({
      guest_catalog_exercises: (c: FakeCall) =>
        ok(
          (c.args as { p_offset: number }).p_offset === 0
            ? Array.from({ length: 300 }, (_, i) => exRow(i))
            : [exRow(300)],
        ),
      guest_area_muscles: () => ok([{ area: 'rodilla', muscle: 'quadriceps', risk: 'alto' }]),
      guest_catalog_contraindications: () => ok([{ exercise_id: 'ex-0000', body_area: 'rodilla', severity: 'evitar' }]),
    });
    const cat = await service.loadCatalog();
    expect(cat.exercises).toHaveLength(301);
    expect(cat.exercises[0].muscles!.map((m) => m.code)).toEqual(['a', 'b']);
    expect('exercise_muscles' in cat.exercises[0]).toBe(false);
    expect(cat.areaMuscles).toHaveLength(1);
    expect(cat.contraindications).toHaveLength(1);
    expect(client.calls.every((c) => c.kind === 'rpc' && c.target.startsWith('guest_'))).toBe(true);
  });

  it('loadCatalog falla si el servidor falla (no devuelve un catálogo parcial)', async () => {
    const { service } = setup({
      guest_catalog_exercises: () => ({ data: null, error: { message: 'x' }, status: 503 }),
      guest_area_muscles: () => ok([]),
      guest_catalog_contraindications: () => ok([]),
    });
    await expect(service.loadCatalog()).rejects.toMatchObject({ status: 503 });
  });
});
