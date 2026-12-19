import { TestBed } from '@angular/core/testing';

import { CATALOG_CACHE, CATALOG_CACHE_FORMAT, type CatalogCache, type CatalogCacheStore } from './catalog-cache';
import { ExerciseService } from './exercise.service';
import { SupabaseService } from './supabase.service';
import { fakePostgrest, type FakeCall } from './testing/fake-postgrest';

const exRow = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `ex-${String(i).padStart(5, '0')}`,
  name: `Ejercicio ${i}`,
  category: 'strength',
  level: null,
  force_type: null,
  mechanic: null,
  equipment: null,
  primary_muscles: [],
  secondary_muscles: [],
  instructions: [],
  images: [],
  owner_id: null,
  exercise_muscles: [
    { muscle_code: 'b', role: 'secundario', position: 2, source: 'dataset' },
    { muscle_code: 'a', role: 'principal', position: 1, source: 'dataset' },
  ],
  ...extra,
});
const OWN = exRow(99999, { id: 'own-1', owner_id: 'u1', exercise_muscles: undefined });

function memoryCache(initial: CatalogCache | null = null) {
  const store = { value: initial, saved: 0 };
  const api: CatalogCacheStore = {
    load: async () => store.value,
    save: async (c) => {
      store.value = c;
      store.saved++;
    },
  };
  return { store, api };
}

function setup(opts: {
  exercises?: unknown[];
  own?: unknown[];
  fingerprint?: string | null;
  cache?: CatalogCache | null;
  offline?: boolean;
}) {
  const all = opts.exercises ?? [];
  const client = fakePostgrest({
    exercises: (call: FakeCall) => {
      if (opts.offline) return { data: null, error: { message: 'Failed to fetch' }, status: 0 };
      return call.filters.some((f) => f.startsWith('not(owner_id')) ? (opts.own ?? []) : [...all, ...(opts.own ?? [])];
    },
    area_muscles: opts.offline
      ? () => ({ data: null, error: { message: 'x' }, status: 0 })
      : [{ area: 'rodilla', muscle: 'quadriceps', risk: 'alto' }],
    exercise_contraindications: [{ exercise_id: 'ex-00000', body_area: 'rodilla', severity: 'evitar' }],
    catalog_fingerprint: () =>
      opts.fingerprint === null || opts.offline
        ? { data: null, error: { message: 'x' }, status: 0 }
        : { data: opts.fingerprint ?? 'fp1', error: null, status: 200 },
  });
  const cache = memoryCache(opts.cache ?? null);
  TestBed.configureTestingModule({
    providers: [
      { provide: SupabaseService, useValue: { client } },
      { provide: CATALOG_CACHE, useValue: cache.api },
    ],
  });
  return { service: TestBed.inject(ExerciseService), client, cache };
}

const exerciseCalls = (client: ReturnType<typeof fakePostgrest>) =>
  client.calls.filter((c) => c.target === 'exercises');

describe('ExerciseService: catálogo paginado y en caché (P3)', () => {
  it('con más de 1000 ejercicios los pagina con orden por id (sin recorte silencioso) y trae los músculos embebidos', async () => {
    const { service, client } = setup({ exercises: Array.from({ length: 1500 }, (_, i) => exRow(i)), own: [OWN] });
    await service.ensureLoaded();

    expect(service.exercises()).toHaveLength(1501);
    expect(exerciseCalls(client)).toHaveLength(2);
    for (const c of exerciseCalls(client)) expect(c.filters).toContain('order(id)');
    expect(exerciseCalls(client)[0].select).toContain('exercise_muscles(');
    expect(client.calls.some((c) => c.target === 'exercise_muscles')).toBe(false);
    expect(
      service
        .byId()
        .get('ex-00000')!
        .muscles!.map((m) => m.code),
    ).toEqual(['a', 'b']);
    expect(service.contraindications()).toHaveLength(1);
  });

  it('guarda en la copia local SOLO el catálogo global (nunca ejercicios propios) con la huella del servidor', async () => {
    const { service, cache } = setup({ exercises: [exRow(0), exRow(1)], own: [OWN] });
    await service.ensureLoaded();
    await Promise.resolve();

    expect(cache.store.saved).toBe(1);
    expect(cache.store.value!.fingerprint).toBe('fp1');
    expect(cache.store.value!.exercises.map((e) => e.id)).toEqual(['ex-00000', 'ex-00001']);
    expect(JSON.stringify(cache.store.value)).not.toContain('own-1');
    expect(service.exercises().map((e) => e.id)).toContain('own-1');
  });

  it('con la copia al día (misma huella) no descarga el catálogo: solo pide los ejercicios propios', async () => {
    const cached: CatalogCache = {
      format: CATALOG_CACHE_FORMAT,
      fingerprint: 'fp1',
      exercises: [{ ...exRow(0), muscles: [] } as never],
      areaMuscles: [],
      contraindications: [],
    };
    const { service, client, cache } = setup({ exercises: [exRow(7)], own: [OWN], cache: cached });
    await service.ensureLoaded();

    expect(service.exercises().map((e) => e.id)).toEqual(['ex-00000', 'own-1']);
    expect(exerciseCalls(client)).toHaveLength(1);
    expect(exerciseCalls(client)[0].filters.some((f) => f.startsWith('not(owner_id'))).toBe(true);
    expect(client.calls.some((c) => c.target === 'area_muscles')).toBe(false);
    expect(cache.store.saved).toBe(0);
  });

  it('un fallo transitorio (5xx) en la descarga no baja a menos columnas ni se guarda en caché', async () => {
    const client = fakePostgrest({
      exercises: (call: FakeCall) =>
        call.select?.includes('exercise_muscles')
          ? { data: null, error: { message: 'boom', code: '' }, status: 503 }
          : [exRow(0)],
      area_muscles: [],
      exercise_contraindications: [],
      catalog_fingerprint: () => ({ data: 'fp1', error: null, status: 200 }),
    });
    const cache = memoryCache();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client } },
        { provide: CATALOG_CACHE, useValue: cache.api },
      ],
    });
    const service = TestBed.inject(ExerciseService);
    await expect(service.ensureLoaded()).rejects.toBeTruthy();
    expect(exerciseCalls(client)).toHaveLength(1);
    expect(cache.store.saved).toBe(0);
  });

  it('con un esquema sin owner_id (42703) baja de columnas pero NO guarda en la copia local', async () => {
    const client = fakePostgrest({
      exercises: (call: FakeCall) =>
        call.select?.includes('owner_id')
          ? { data: null, error: { message: 'column does not exist', code: '42703' }, status: 400 }
          : [exRow(0, { owner_id: undefined })],
      area_muscles: [],
      exercise_contraindications: [],
      catalog_fingerprint: () => ({ data: 'fp1', error: null, status: 200 }),
    });
    const cache = memoryCache();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client } },
        { provide: CATALOG_CACHE, useValue: cache.api },
      ],
    });
    const service = TestBed.inject(ExerciseService);
    await service.ensureLoaded();
    await Promise.resolve();
    expect(service.exercises().map((e) => e.id)).toEqual(['ex-00000']);
    expect(cache.store.saved).toBe(0);
  });

  it('si la huella cambió, vuelve a descargar y reemplaza la copia', async () => {
    const cached: CatalogCache = {
      format: CATALOG_CACHE_FORMAT,
      fingerprint: 'vieja',
      exercises: [],
      areaMuscles: [],
      contraindications: [],
    };
    const { service, cache } = setup({ exercises: [exRow(0)], fingerprint: 'nueva', cache: cached });
    await service.ensureLoaded();
    await Promise.resolve();
    expect(service.exercises().map((e) => e.id)).toEqual(['ex-00000']);
    expect(cache.store.value!.fingerprint).toBe('nueva');
  });

  it('sin conexión usa la última copia (sin propios) y sigue funcionando', async () => {
    const cached: CatalogCache = {
      format: CATALOG_CACHE_FORMAT,
      fingerprint: 'fp1',
      exercises: [{ ...exRow(0), muscles: [] } as never],
      areaMuscles: [{ area: 'rodilla', muscle: 'quadriceps', risk: 'alto' }] as never,
      contraindications: [],
    };
    const { service } = setup({ offline: true, cache: cached });
    await service.ensureLoaded();
    expect(service.exercises().map((e) => e.id)).toEqual(['ex-00000']);
    expect(service.areaMuscles()).toHaveLength(1);
  });

  it('sin conexión y sin copia, el error llega a quien lo pide y se puede reintentar', async () => {
    const { service } = setup({ offline: true });
    await expect(service.ensureLoaded()).rejects.toBeDefined();
    await expect(service.ensureLoaded()).rejects.toBeDefined();
  });

  it('sin la RPC de huella (base antigua) descarga normalmente y no guarda copia', async () => {
    const { service, cache } = setup({ exercises: [exRow(0)], fingerprint: null });
    await service.ensureLoaded();
    expect(service.exercises()).toHaveLength(1);
    expect(cache.store.saved).toBe(0);
  });
});
