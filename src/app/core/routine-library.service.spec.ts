import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import {
  PUBLISH_FIELDS,
  RoutineLibraryService,
  normalizePublishInput,
  toCreatorSnapshot,
  toLibraryError,
} from './routine-library.service';
import { SupabaseService } from './supabase.service';

const UID = '11111111-1111-4111-8111-111111111111';

describe('normalizePublishInput', () => {
  it('ordena y quita repetidos de los campos, recorta y trata el alias vacío como ausente', () => {
    expect(normalizePublishInput(['peso', 'edad', 'peso'], '  hola ', '   ')).toEqual({
      fields: ['edad', 'peso'],
      description: 'hola',
      alias: null,
    });
    expect(normalizePublishInput([], '', ' Ana A ').alias).toBe('Ana A');
  });
  it('acepta exactamente la lista blanca', () => {
    expect(normalizePublishInput([...PUBLISH_FIELDS], '', null).fields).toHaveLength(10);
  });
  it.each([['email'], ['full_name'], ['birth_date'], ['notas'], ['medical_notes'], ['user_id']])(
    'rechaza el campo %s',
    (f) => {
      expect(() => normalizePublishInput([f], '', null)).toThrowError(/no permitido/);
    },
  );
  it('rechaza una descripción de más de 500 caracteres, un alias de más de 40 y caracteres de control', () => {
    expect(() => normalizePublishInput([], 'x'.repeat(501), null)).toThrow();
    expect(() => normalizePublishInput([], 'x'.repeat(500), null)).not.toThrow();
    expect(() => normalizePublishInput([], '', 'x'.repeat(41))).toThrow();
    expect(() => normalizePublishInput([], '', 'a\u0007b')).toThrow();
    expect(() => normalizePublishInput([], 'línea 1\nlínea 2', null)).not.toThrow();
  });
  it.each([['\u200B'], ['\u202E'], ['\u2066'], ['\uFEFF']])(
    'rechaza el carácter de formato %j en alias y descripción',
    (c) => {
      expect(() => normalizePublishInput([], '', `Ana${c}`)).toThrow();
      expect(() => normalizePublishInput([], `hola${c}`, null)).toThrow();
      // También al borde: trim() de JS quita el BOM, pero el servidor no.
      expect(() => normalizePublishInput([], '', `${c}Ana`)).toThrow();
    },
  );
  it.each(['Dinovance', 'DiNoVáNcE', 'Dínovance', 'soporte', 'ADMIN', 'Equipo Oficial', 'Oficiál'])(
    'rechaza el alias que imita a la app: %s',
    (a) => {
      expect(() => normalizePublishInput([], '', a)).toThrowError(/no está permitido/);
    },
  );
  it('acepta nombres normales con tildes y emojis', () => {
    expect(normalizePublishInput([], '', 'María José 💪').alias).toBe('María José 💪');
  });
});

describe('toCreatorSnapshot', () => {
  it('solo copia lo que el servidor envió y agrega el alias', () => {
    expect(toCreatorSnapshot({ edad: '30-34', peso_kg: '60-64', estatura_cm: '165-169' }, 'Ana A')).toEqual({
      alias: 'Ana A',
      edad: '30-34',
      peso_kg: '60-64',
      estatura_cm: '165-169',
    });
    // Un número suelto (formato antiguo) se acepta como valor exacto.
    expect(toCreatorSnapshot({ edad: 30, peso_kg: 62.5 }, 'Ana A')).toMatchObject({ edad: 30, peso_kg: 62.5 });
    expect(toCreatorSnapshot(null, 'Anónimo')).toEqual({ alias: 'Anónimo' });
  });
  it('lesiones sin el tipo, condiciones como etiquetas y el embarazo conserva la etapa', () => {
    const c = toCreatorSnapshot(
      {
        lesiones: [{ zona: 'rodilla', tipo: 'lesion', estado: 'activa' }],
        condiciones: {
          medica: true,
          afectadas: [
            { zona: 'cuello', estado: 'activa' },
            { zona: 'codo', estado: 'recuperada' },
          ],
        },
        embarazo: 'posparto',
      },
      'A',
    );
    expect(c.lesiones).toEqual([{ zona: 'rodilla', estado: 'activa' }]);
    expect(c.condiciones).toEqual(['condición médica', 'condición en cuello']);
    expect(c.embarazo).toBe('posparto');
    expect(toCreatorSnapshot({ embarazo: 'embarazada' }, 'A').embarazo).toBe('embarazada');
    expect(toCreatorSnapshot({ embarazo: 'no' }, 'A').embarazo).toBe('no');
  });
  it('un campo no elegido queda ausente (no se rellena con valores por defecto)', () => {
    const c = toCreatorSnapshot({ sexo: 'femenino' }, 'A');
    expect(Object.keys(c).sort()).toEqual(['alias', 'sexo']);
  });
});

describe('toLibraryError', () => {
  it.each([
    ['42501', 'sin_sesion'],
    ['P0002', 'no_encontrada'],
    ['DG001', 'ejercicios_propios'],
    ['DG012', 'sin_consentimiento'],
    ['22023', 'invalido'],
    ['XX000', 'desconocido'],
  ])('SQLSTATE %s -> %s', (code, expected) => {
    expect(toLibraryError({ code, message: 'x' }).errorCode).toBe(expected);
  });
  it('22023 con "demasiadas rutinas" es rutinas_llenas; DG010 es tope', () => {
    expect(toLibraryError({ code: '22023', message: 'Ya tienes demasiadas rutinas guardadas' }).errorCode).toBe(
      'rutinas_llenas',
    );
    expect(
      toLibraryError({ code: 'DG010', message: 'Llegaste al máximo de 20 rutinas publicadas guardados' }).errorCode,
    ).toBe('tope');
  });
});

describe('RoutineLibraryService', () => {
  const rpc = vi.fn();
  const user = signal<{ id: string } | null>({ id: UID });
  let service: RoutineLibraryService;

  beforeEach(() => {
    vi.resetAllMocks();
    user.set({ id: UID });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        { provide: SupabaseService, useValue: { client: { rpc } } },
      ],
    });
    service = TestBed.inject(RoutineLibraryService);
  });

  const pub = (id: string, mine: boolean) => ({
    id,
    name: `Rutina ${id}`,
    description: 'd',
    alias: 'Ana A',
    payload: { goal: 'fuerza', days_per_week: 1, place: null, days: [] },
    creator_snapshot: { edad: '30-34' },
    require_effort: true,
    published_at: '2026-12-01T00:00:00Z',
    mine,
  });

  it('list llama a list_routine_publications y arma PublishedRoutine con el creador', async () => {
    rpc.mockResolvedValue({ data: [pub('a', true), pub('b', false)], error: null });
    const l = await service.list();
    expect(rpc).toHaveBeenCalledWith('list_routine_publications', { p_limit: 50, p_offset: 0 });
    expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({
      id: 'a',
      alias: 'Ana A',
      mine: true,
      require_effort: true,
      creator: { alias: 'Ana A', edad: '30-34' },
    });
    expect(Object.keys(l[0])).not.toContain('owner_id');
  });

  it('list pagina: pasa limit y offset y rechaza páginas fuera de rango sin llamar a la base', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await service.list({ limit: 20, offset: 40 });
    expect(rpc).toHaveBeenCalledWith('list_routine_publications', { p_limit: 20, p_offset: 40 });
    rpc.mockClear();
    for (const bad of [{ limit: 0 }, { limit: 101 }, { limit: 1.5 }, { offset: -1 }, { offset: 0.5 }]) {
      await expect(service.list(bad)).rejects.toMatchObject({ errorCode: 'invalido' });
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it('mine filtra las propias', async () => {
    rpc.mockResolvedValue({ data: [pub('a', true), pub('b', false)], error: null });
    expect((await service.mine()).map((p) => p.id)).toEqual(['a']);
  });

  it('mine recorre todas las páginas hasta una incompleta', async () => {
    const full = Array.from({ length: 100 }, (_, i) => pub(`x${i}`, i === 99));
    rpc.mockResolvedValueOnce({ data: full, error: null });
    rpc.mockResolvedValueOnce({ data: [pub('y1', true), pub('y2', false)], error: null });
    expect((await service.mine()).map((p) => p.id)).toEqual(['x99', 'y1']);
    expect(rpc).toHaveBeenNthCalledWith(1, 'list_routine_publications', { p_limit: 100, p_offset: 0 });
    expect(rpc).toHaveBeenNthCalledWith(2, 'list_routine_publications', { p_limit: 100, p_offset: 100 });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('publish envía solo campos de la lista blanca, ordenados, con alias nulo si va vacío', async () => {
    rpc.mockResolvedValue({ data: 'pub-1', error: null });
    expect(await service.publish('r1', ['peso', 'edad'], ' Buena ', '')).toBe('pub-1');
    expect(rpc).toHaveBeenCalledWith('publish_routine', {
      p_routine_id: 'r1',
      p_fields: ['edad', 'peso'],
      p_description: 'Buena',
      p_alias: null,
    });
  });

  it('publish no llama a la base con un campo no permitido', async () => {
    await expect(service.publish('r1', ['email' as never], '', null)).rejects.toMatchObject({ errorCode: 'invalido' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('publish traduce rutina con ejercicios propios y el tope', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'DG001', message: 'x' } });
    await expect(service.publish('r1', [], '')).rejects.toMatchObject({ errorCode: 'ejercicios_propios' });
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'DG010', message: 'Llegaste al máximo de 20 rutinas publicadas guardados' },
    });
    await expect(service.publish('r1', [], '')).rejects.toMatchObject({ errorCode: 'tope' });
  });

  it('publish distingue la falta de consentimiento de datos de salud (DG012)', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'DG012', message: 'x' } });
    await expect(service.publish('r1', [], '')).rejects.toMatchObject({ errorCode: 'sin_consentimiento' });
  });

  it('unpublish llama a unpublish_routine', async () => {
    rpc.mockResolvedValue({ error: null });
    await service.unpublish('p1');
    expect(rpc).toHaveBeenCalledWith('unpublish_routine', { p_id: 'p1' });
    rpc.mockResolvedValue({ error: { code: 'P0002', message: 'x' } });
    await expect(service.unpublish('p1')).rejects.toMatchObject({ errorCode: 'no_encontrada' });
  });

  it('copy devuelve la rutina nueva y lo omitido', async () => {
    rpc.mockResolvedValue({
      data: {
        routine_id: 'r9',
        omitted: ['Barbell_Squat'],
        omitted_codes: [{ exercise_id: 'Barbell_Squat', code: 'CONTRA_LESION' }],
      },
      error: null,
    });
    expect(await service.copy('p1')).toEqual({
      routineId: 'r9',
      omitted: ['Barbell_Squat'],
      omittedCodes: [{ exercise_id: 'Barbell_Squat', code: 'CONTRA_LESION' }],
    });
    expect(rpc).toHaveBeenCalledWith('copy_published_routine', { p_publication_id: 'p1' });
  });

  it('copy sin omitidos y errores traducidos', async () => {
    rpc.mockResolvedValueOnce({ data: { routine_id: 'r1' }, error: null });
    expect(await service.copy('p1')).toMatchObject({ omitted: [], omittedCodes: [] });
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '22023', message: 'Ya tienes demasiadas rutinas guardadas' },
    });
    await expect(service.copy('p1')).rejects.toMatchObject({ errorCode: 'rutinas_llenas' });
  });

  it('sin sesión ninguna operación llama a la base', async () => {
    user.set(null);
    await expect(service.list()).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    await expect(service.publish('r', [], '')).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    await expect(service.unpublish('p')).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    await expect(service.copy('p')).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    expect(rpc).not.toHaveBeenCalled();
  });
});
