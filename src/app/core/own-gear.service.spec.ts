import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { OwnGearError, OwnGearService, ownGearCode, toOwnGearError, validateOwnGearName } from './own-gear.service';
import { ProfileService } from './profile.service';
import { SupabaseService } from './supabase.service';

const UID = '11111111-1111-4111-8111-111111111111';
const ID1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ID2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('validateOwnGearName', () => {
  it('recorta los espacios y acepta 1 a 40 caracteres', () => {
    expect(validateOwnGearName('  Máquina de aductores  ')).toEqual({ ok: true, name: 'Máquina de aductores' });
    expect(validateOwnGearName('x'.repeat(40)).ok).toBe(true);
  });
  it.each(['', '   ', 'x'.repeat(41), 'a\u0007b', 'a\nb'])('rechaza %j', (name) => {
    expect(validateOwnGearName(name).ok).toBe(false);
  });
});

describe('toOwnGearError', () => {
  it.each([
    ['42501', 'sin_sesion'],
    ['23505', 'nombre_repetido'],
    ['23514', 'invalido'],
    ['P0002', 'no_encontrado'],
    ['DG011', 'en_uso'],
    ['DG010', 'tope'],
    ['XX000', 'desconocido'],
  ])('SQLSTATE %s -> %s, con mensaje en español', (code, expected) => {
    const e = toOwnGearError({
      code,
      message: code === 'DG010' ? 'Llegaste al máximo de 50 implementos propios guardados' : 'x',
    });
    expect(e.errorCode).toBe(expected);
    expect(e.message).toMatch(/[a-záéíóú]/i);
    expect(e.message).not.toBe('x');
  });
  it('el tope usa el mensaje del servidor (reutiliza quota-error)', () => {
    expect(
      toOwnGearError({ code: 'DG010', message: 'Llegaste al máximo de 50 implementos propios guardados' }).message,
    ).toContain('50');
  });
});

describe('OwnGearService', () => {
  const order = vi.fn();
  const single = vi.fn();
  const insert = vi.fn();
  const update = vi.fn();
  const rpc = vi.fn();
  const load = vi.fn();
  const user = signal<{ id: string } | null>({ id: UID });
  let select: ReturnType<typeof vi.fn>;
  let service: OwnGearService;

  beforeEach(() => {
    vi.resetAllMocks();
    user.set({ id: UID });
    load.mockResolvedValue(undefined);
    // from('own_gear') -> select(...).order(...) | insert(...).select().single() | update(...).eq().select()
    select = vi.fn(() => ({ order, single, eq: vi.fn(() => ({ select: update })) }));
    insert.mockReturnValue({ select: vi.fn(() => ({ single })) });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        { provide: ProfileService, useValue: { load } },
        {
          provide: SupabaseService,
          useValue: {
            client: {
              rpc,
              from: (t: string) => {
                expect(t).toBe('own_gear');
                return { select, insert, update: () => ({ eq: () => ({ select: update }) }) };
              },
            },
          },
        },
      ],
    });
    service = TestBed.inject(OwnGearService);
  });

  it('load guarda los implementos con su código propio:<id> y los expone en options()', async () => {
    order.mockResolvedValue({ data: [{ id: ID1, name: 'Aductores' }], error: null });
    await service.load();
    expect(service.items()).toEqual([{ id: ID1, name: 'Aductores', code: `propio:${ID1}` }]);
    expect(service.options()).toEqual([{ value: `propio:${ID1}`, label: 'Aductores', group: 'Mis implementos' }]);
    expect(ownGearCode(ID1)).toBe(`propio:${ID1}`);
  });

  it('no muestra los implementos de otra cuenta tras cambiar de sesión', async () => {
    order.mockResolvedValue({ data: [{ id: ID1, name: 'Aductores' }], error: null });
    await service.load();
    user.set({ id: 'otra-persona' });
    expect(service.items()).toEqual([]);
    expect(service.options()).toEqual([]);
  });

  it('create valida, inserta y agrega el nuevo a la lista (orden alfabético)', async () => {
    order.mockResolvedValue({ data: [{ id: ID1, name: 'Zeta' }], error: null });
    await service.load();
    single.mockResolvedValue({ data: { id: ID2, name: 'Aductores' }, error: null });
    const created = await service.create('  Aductores ');
    expect(insert).toHaveBeenCalledWith({ name: 'Aductores' });
    expect(created).toEqual({ id: ID2, name: 'Aductores', code: `propio:${ID2}` });
    expect(service.items().map((g) => g.name)).toEqual(['Aductores', 'Zeta']);
  });

  it('create rechaza un nombre inválido o repetido (sin distinguir mayúsculas) sin llamar a la base', async () => {
    order.mockResolvedValue({ data: [{ id: ID1, name: 'Aductores' }], error: null });
    await service.load();
    await expect(service.create('')).rejects.toMatchObject({ errorCode: 'invalido' });
    await expect(service.create('ADUCTORES')).rejects.toMatchObject({ errorCode: 'nombre_repetido' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('create traduce el tope de cuota del servidor (DG010)', async () => {
    order.mockResolvedValue({ data: [], error: null });
    await service.load();
    single.mockResolvedValue({
      data: null,
      error: { code: 'DG010', message: 'Llegaste al máximo de 50 implementos propios guardados' },
    });
    await expect(service.create('Nuevo')).rejects.toMatchObject({ errorCode: 'tope' });
  });

  it('create frena en el cliente al llegar a 50', async () => {
    order.mockResolvedValue({
      data: Array.from({ length: 50 }, (_, i) => ({ id: `id-${i}`, name: `Implemento ${i}` })),
      error: null,
    });
    await service.load();
    await expect(service.create('Uno más')).rejects.toMatchObject({ errorCode: 'tope' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('create exige sesión', async () => {
    user.set(null);
    await expect(service.create('Algo')).rejects.toBeInstanceOf(OwnGearError);
  });

  it('rename actualiza el nombre en la lista y avisa si no existe', async () => {
    order.mockResolvedValue({ data: [{ id: ID1, name: 'Aductores' }], error: null });
    await service.load();
    update.mockResolvedValueOnce({ data: [{ id: ID1 }], error: null });
    await service.rename(ID1, ' Abductores ');
    expect(service.items()[0].name).toBe('Abductores');
    update.mockResolvedValueOnce({ data: [], error: null });
    await expect(service.rename(ID1, 'Otro')).rejects.toMatchObject({ errorCode: 'no_encontrado' });
  });

  it('remove llama a delete_own_gear, lo quita de la lista y recarga el perfil (place_equipment)', async () => {
    order.mockResolvedValue({ data: [{ id: ID1, name: 'Aductores' }], error: null });
    await service.load();
    rpc.mockResolvedValue({ error: null });
    await service.remove(ID1);
    expect(rpc).toHaveBeenCalledWith('delete_own_gear', { p_id: ID1 });
    expect(service.items()).toEqual([]);
    expect(load).toHaveBeenCalledWith(true);
  });

  it('remove con ejercicios que lo usan (DG011) se bloquea con un mensaje claro y conserva el implemento', async () => {
    order.mockResolvedValue({ data: [{ id: ID1, name: 'Aductores' }], error: null });
    await service.load();
    rpc.mockResolvedValue({ error: { code: 'DG011', message: 'x' } });
    await expect(service.remove(ID1)).rejects.toMatchObject({
      errorCode: 'en_uso',
      message: expect.stringContaining('ejercicios tuyos'),
    });
    expect(service.items()).toHaveLength(1);
    expect(load).not.toHaveBeenCalled();
  });
});
