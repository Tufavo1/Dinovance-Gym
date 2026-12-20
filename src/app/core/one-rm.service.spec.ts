import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import {
  ONE_RM_LIMITS,
  OneRmError,
  OneRmService,
  roundOneRmKg,
  todayLocalIso,
  toOneRmError,
  validateMeasuredOn,
  validateOneRmKg,
} from './one-rm.service';
import { SupabaseService } from './supabase.service';

const UID = '11111111-1111-4111-8111-111111111111';

describe('roundOneRmKg / validateOneRmKg (redondeo explícito a 0,25 kg)', () => {
  it.each([
    [100, 100],
    [100.1, 100],
    [100.13, 100.25],
    [100.375, 100.5],
    [60.62, 60.5],
    [0.9, 1],
  ])('%f kg -> %f', (input, expected) => {
    expect(roundOneRmKg(input)).toBe(expected);
  });
  it('acepta de 1 a 1000 kg y devuelve el valor ya redondeado', () => {
    expect(validateOneRmKg(100.13)).toEqual({ ok: true, kg: 100.25 });
    expect(validateOneRmKg(ONE_RM_LIMITS.minKg)).toEqual({ ok: true, kg: 1 });
    expect(validateOneRmKg(ONE_RM_LIMITS.maxKg)).toEqual({ ok: true, kg: 1000 });
  });
  it.each([0, 0.5, -10, 1000.5, 5000, NaN, Infinity])('rechaza %f', (kg) => {
    expect(validateOneRmKg(kg).ok).toBe(false);
  });
});

describe('validateMeasuredOn / todayLocalIso', () => {
  it('hoy en hora local, no en UTC', () => {
    expect(todayLocalIso(new Date(2026, 11, 20, 23, 30))).toBe('2026-12-20');
  });
  it('acepta hoy, el pasado y mañana (margen por zona horaria)', () => {
    expect(validateMeasuredOn('2026-12-20', '2026-12-20').ok).toBe(true);
    expect(validateMeasuredOn('2026-01-01', '2026-12-20').ok).toBe(true);
    expect(validateMeasuredOn('2026-12-21', '2026-12-20').ok).toBe(true);
  });
  it.each(['2026-12-22', '2026-13-01', '2026-02-30', '20/12/2026', '', '1999-12-31'])('rechaza %j', (iso) => {
    expect(validateMeasuredOn(iso, '2026-12-20').ok).toBe(false);
  });
});

describe('toOneRmError', () => {
  it.each([
    ['42501', 'sin_sesion'],
    ['23514', 'invalido'],
    ['23503', 'invalido'],
    ['XX000', 'desconocido'],
  ])('SQLSTATE %s -> %s', (code, expected) => {
    expect(toOneRmError({ code, message: 'x' }).errorCode).toBe(expected);
  });
  it('el tope usa el mensaje del servidor (DG010)', () => {
    const e = toOneRmError({ code: 'DG010', message: 'Llegaste al máximo de 2000 marcas de 1RM guardados' });
    expect(e.errorCode).toBe('tope');
    expect(e.message).toContain('2000');
  });
});

/** Cadena de consulta de supabase-js: cada método devuelve la misma cadena y `then` entrega el resultado. */
function chain(result: unknown) {
  const calls: [string, unknown[]][] = [];
  const c: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'order', 'limit', 'range', 'insert', 'delete']) {
    c[m] = (...args: unknown[]) => {
      calls.push([m, args]);
      return c;
    };
  }
  c['maybeSingle'] = () => Promise.resolve(result);
  c['single'] = () => Promise.resolve(result);
  c['then'] = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(result).then(ok, ko);
  return { c, calls };
}

describe('OneRmService', () => {
  const user = signal<{ id: string } | null>({ id: UID });
  let q: ReturnType<typeof chain>;
  let service: OneRmService;

  const row = (id: string, ex: string, kg: number | string, on: string) => ({
    id,
    exercise_id: ex,
    kg,
    measured_on: on,
    created_at: `${on}T10:00:00Z`,
  });

  const setup = (result: unknown) => {
    q = chain(result);
    user.set({ id: UID });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        { provide: SupabaseService, useValue: { client: { from: () => q.c } } },
      ],
    });
    service = TestBed.inject(OneRmService);
  };

  it('latest pide la marca más reciente del ejercicio (fecha y luego alta, descendente, límite 1)', async () => {
    setup({ data: row('a', 'Barbell_Squat', '100.25', '2026-12-01'), error: null });
    const r = await service.latest('Barbell_Squat');
    expect(r).toMatchObject({ id: 'a', kg: 100.25, measured_on: '2026-12-01' });
    expect(q.calls).toEqual(
      expect.arrayContaining([
        ['eq', ['exercise_id', 'Barbell_Squat']],
        ['order', ['measured_on', { ascending: false }]],
        ['order', ['created_at', { ascending: false }]],
        ['limit', [1]],
      ]),
    );
  });

  it('latest devuelve null si no hay marcas', async () => {
    setup({ data: null, error: null });
    expect(await service.latest('x')).toBeNull();
  });

  it('latestMap deja la primera (más reciente) de cada ejercicio', async () => {
    setup({
      data: [row('a', 'sq', 120, '2026-12-01'), row('b', 'bp', 80, '2026-11-15'), row('c', 'sq', 110, '2026-10-01')],
      error: null,
    });
    const m = await service.latestMap();
    expect([...m.keys()].sort()).toEqual(['bp', 'sq']);
    expect(m.get('sq')?.kg).toBe(120);
  });

  it('latestMap pagina: pide la página siguiente si la primera viene llena', async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => row(`p${i}`, `ex${i}`, 50, '2026-12-01'));
    const results = [
      { data: page1, error: null },
      { data: [row('z', 'exz', 60, '2026-11-01')], error: null },
    ];
    const rangeCalls: unknown[][] = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        {
          provide: SupabaseService,
          useValue: {
            client: {
              from: () => {
                const c: Record<string, unknown> = {};
                for (const m of ['select', 'order']) c[m] = () => c;
                c['range'] = (...a: unknown[]) => {
                  rangeCalls.push(a);
                  return Promise.resolve(results.shift());
                };
                return c;
              },
            },
          },
        },
      ],
    });
    const m = await TestBed.inject(OneRmService).latestMap();
    expect(rangeCalls).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    expect(m.size).toBe(1001);
  });

  it('history devuelve todas las marcas del ejercicio en el orden recibido', async () => {
    setup({ data: [row('a', 'sq', 120, '2026-12-01'), row('c', 'sq', 110, '2026-10-01')], error: null });
    const h = await service.history('sq');
    expect(h.map((x) => x.id)).toEqual(['a', 'c']);
    expect(q.calls).toEqual(expect.arrayContaining([['eq', ['exercise_id', 'sq']]]));
  });

  it('add redondea a 0,25, usa hoy por defecto y devuelve la fila guardada', async () => {
    setup({ data: row('n', 'sq', 100.25, todayLocalIso()), error: null });
    const r = await service.add('sq', 100.13);
    expect(q.calls).toEqual(
      expect.arrayContaining([['insert', [{ exercise_id: 'sq', kg: 100.25, measured_on: todayLocalIso() }]]]),
    );
    expect(r.kg).toBe(100.25);
  });

  it('add rechaza kg o fecha inválidos sin llamar a la base', async () => {
    setup({ data: null, error: null });
    await expect(service.add('sq', 0)).rejects.toMatchObject({ errorCode: 'invalido' });
    await expect(service.add('sq', 100, '2999-01-01')).rejects.toMatchObject({ errorCode: 'invalido' });
    await expect(service.add('sq', 100, 'ayer')).rejects.toMatchObject({ errorCode: 'invalido' });
    expect(q.calls).toEqual([]);
  });

  it('add traduce el tope de cuota y el rechazo de RLS', async () => {
    setup({ data: null, error: { code: 'DG010', message: 'Llegaste al máximo de 2000 marcas de 1RM guardados' } });
    await expect(service.add('sq', 100)).rejects.toMatchObject({ errorCode: 'tope' });
    setup({ data: null, error: { code: '42501', message: 'x' } });
    await expect(service.add('sq', 100)).rejects.toMatchObject({ errorCode: 'sin_sesion' });
  });

  it('remove borra por id y propaga el error traducido', async () => {
    setup({ error: null });
    await service.remove('abc');
    expect(q.calls).toEqual(
      expect.arrayContaining([
        ['delete', []],
        ['eq', ['id', 'abc']],
      ]),
    );
    setup({ error: { code: '42501', message: 'x' } });
    await expect(service.remove('abc')).rejects.toBeInstanceOf(OneRmError);
  });

  it('sin sesión no consulta nada', async () => {
    setup({ data: null, error: null });
    user.set(null);
    await expect(service.latest('x')).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    await expect(service.latestMap()).rejects.toMatchObject({ errorCode: 'sin_sesion' });
    expect(q.calls).toEqual([]);
  });
});
