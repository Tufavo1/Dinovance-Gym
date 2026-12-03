/**
 * Pruebas dirigidas por mutación (Stryker, segunda ronda) de la lectura y escritura de la prescripción
 * estructurada. La columna de la base acepta cualquier objeto: toda forma inválida debe dar null.
 */
import type { GeneratedExercise } from '../routine/generator';
import { parseStoredPrescription, toStoredPrescription, withPrescription } from './prescription-io';

const spec = (o: Record<string, unknown> = {}) => ({
  kind: 'efectiva',
  reps: [8, 12],
  rir: 2,
  rest_sec: 90,
  counts_as_volume: true,
  ...o,
});
const stored = (o: Record<string, unknown> = {}) => ({
  role: 'aislamiento',
  set_plan: [spec()],
  rir_target: [1, 2],
  rule_ids: ['R-04', 'R-07'],
  engine_version: '2.0.0',
  ...o,
});
const parse = (o: Record<string, unknown> = {}) => parseStoredPrescription(stored(o));
const parseSpec = (o: Record<string, unknown>) => parse({ set_plan: [spec(o)] });

describe('parseStoredPrescription: formas inválidas dan null', () => {
  it('lo válido se devuelve completo y como copia', () => {
    const raw = stored({
      set_plan: [spec(), spec({ kind: 'drop', load_pct: 0.75, rir: null, rest_sec: 0, counts_as_volume: false })],
    });
    const out = parseStoredPrescription(raw)!;
    expect(out).toEqual(raw);
    expect(out.rir_target).not.toBe(raw.rir_target);
    expect(out.set_plan[0].reps).not.toBe((raw.set_plan[0] as { reps: number[] }).reps);
  });
  it.each([null, undefined, 'x', 5, [], [stored()]])('raíz no objeto: %j', (raw) => {
    expect(parseStoredPrescription(raw)).toBeNull();
  });
  it.each([
    ['role no string', { role: 5 }],
    ['role ausente', { role: undefined }],
    ['set_plan vacío', { set_plan: [] }],
    ['set_plan no arreglo', { set_plan: 'x' }],
    ['rir_target no par', { rir_target: [1] }],
    ['rir_target invertido', { rir_target: [3, 2] }],
    ['rule_ids no arreglo', { rule_ids: 'R-04' }],
    ['rule_ids con un número', { rule_ids: ['R-04', 7] }],
    ['engine_version no string', { engine_version: 2 }],
    ['engine_version ausente', { engine_version: undefined }],
  ])('%s', (_n, o) => {
    expect(parse(o)).toBeNull();
  });
  it('un solo elemento inválido en set_plan invalida todo', () => {
    expect(parse({ set_plan: [spec(), spec({ kind: 'otro' })] })).toBeNull();
    expect(parse({ set_plan: [spec(), null] })).toBeNull();
    expect(parse({ set_plan: [null, spec()] })).toBeNull();
  });
  it('rule_ids vacío es válido', () => {
    expect(parse({ rule_ids: [] })!.rule_ids).toEqual([]);
  });
});

describe('parseStoredPrescription: cada campo de una serie', () => {
  it.each(['aproximacion', 'efectiva', 'top', 'backoff', 'drop'])('kind %s válido', (kind) => {
    expect(parseSpec({ kind })!.set_plan[0].kind).toBe(kind);
  });
  it.each([
    ['kind desconocido', { kind: 'otro' }],
    ['kind no string', { kind: 5 }],
    ['kind ausente', { kind: undefined }],
    ['reps no arreglo', { reps: '8-12' }],
    ['reps de 3 elementos', { reps: [8, 12, 14] }],
    ['reps de 1 elemento', { reps: [8] }],
    ['reps no enteras', { reps: [8.5, 12] }],
    ['reps como texto', { reps: ['8', 12] }],
    ['segunda rep como texto', { reps: [8, '12'] }],
    ['reps negativas', { reps: [-1, 12] }],
    ['reps invertidas', { reps: [12, 8] }],
    ['rir decimal', { rir: 2.5 }],
    ['rir texto', { rir: '2' }],
    ['rir ausente', { rir: undefined }],
    ['rest_sec texto', { rest_sec: '90' }],
    ['rest_sec decimal', { rest_sec: 90.5 }],
    ['rest_sec ausente', { rest_sec: undefined }],
    ['counts_as_volume texto', { counts_as_volume: 'true' }],
    ['counts_as_volume ausente', { counts_as_volume: undefined }],
    ['load_pct cero', { load_pct: 0 }],
    ['load_pct negativo', { load_pct: -0.5 }],
    ['load_pct sobre 1', { load_pct: 1.01 }],
    ['load_pct texto', { load_pct: '0.5' }],
    ['load_pct null', { load_pct: null }],
  ])('%s', (_n, o) => {
    expect(parseSpec(o)).toBeNull();
  });
  it('límites válidos: reps [0,0], [3,3]; rir 0 y null; rest 0; load_pct en (0, 1]', () => {
    expect(parseSpec({ reps: [0, 0] })!.set_plan[0].reps).toEqual([0, 0]);
    expect(parseSpec({ reps: [3, 3] })!.set_plan[0].reps).toEqual([3, 3]);
    expect(parseSpec({ rir: 0 })!.set_plan[0].rir).toBe(0);
    expect(parseSpec({ rir: null })!.set_plan[0].rir).toBeNull();
    expect(parseSpec({ rest_sec: 0 })!.set_plan[0].rest_sec).toBe(0);
    expect(parseSpec({ load_pct: 1 })!.set_plan[0].load_pct).toBe(1);
    expect(parseSpec({ load_pct: 0.01 })!.set_plan[0].load_pct).toBe(0.01);
  });
  it('load_pct solo aparece si viene; sin él no hay la clave', () => {
    expect('load_pct' in parseSpec({})!.set_plan[0]).toBe(false);
    expect(parseSpec({ load_pct: 0.5 })!.set_plan[0].load_pct).toBe(0.5);
  });
  it('series que no son objetos', () => {
    for (const bad of ['x', 5, null, undefined, true]) expect(parse({ set_plan: [bad] })).toBeNull();
    expect(parse({ set_plan: [[]] })).toBeNull();
  });
  it('campos extra se descartan', () => {
    const out = parseSpec({ extra: 1 })!;
    expect(Object.keys(out.set_plan[0]).sort()).toEqual(['counts_as_volume', 'kind', 'reps', 'rest_sec', 'rir']);
  });
});

describe('toStoredPrescription / withPrescription', () => {
  const ex = (o: Record<string, unknown> = {}) =>
    ({
      exercise_id: 'e1',
      role: 'aislamiento',
      set_plan: [spec()],
      rir_target: [1, 2],
      rule_ids: ['R-04'],
      ...o,
    }) as unknown as GeneratedExercise;

  it('convierte con copias y la versión del motor', () => {
    const e = ex();
    const out = toStoredPrescription(e)!;
    expect(out).toEqual({
      role: 'aislamiento',
      set_plan: [spec()],
      rir_target: [1, 2],
      rule_ids: ['R-04'],
      engine_version: '2.0.0',
    });
    expect(out.rule_ids).not.toBe(e.rule_ids);
    expect(out.rir_target).not.toBe(e.rir_target);
    expect(out.set_plan[0].reps).not.toBe(e.set_plan![0].reps);
  });
  it('sin rule_ids queda vacío', () => {
    expect(toStoredPrescription(ex({ rule_ids: undefined }))!.rule_ids).toEqual([]);
  });
  it.each([
    ['sin rol', { role: undefined }],
    ['rol vacío', { role: '' }],
    ['sin set_plan', { set_plan: undefined }],
    ['set_plan vacío', { set_plan: [] }],
    ['sin rir_target', { rir_target: undefined }],
  ])('devuelve null %s', (_n, o) => {
    expect(toStoredPrescription(ex(o))).toBeNull();
    expect('prescription' in withPrescription(ex(o))).toBe(false);
  });
  it('withPrescription añade la prescripción sin modificar el original', () => {
    const e = ex();
    const out = withPrescription(e);
    expect(out.prescription).toEqual(toStoredPrescription(e));
    expect(out).not.toBe(e);
    expect('prescription' in e).toBe(false);
    expect(out.exercise_id).toBe('e1');
  });
  it('sin prescripción devuelve una copia del ejercicio', () => {
    const e = ex({ role: undefined });
    const out = withPrescription(e);
    expect(out).toEqual(e);
    expect(out).not.toBe(e);
  });
  it('lo escrito se puede volver a leer', () => {
    const out = toStoredPrescription(ex())!;
    expect(parseStoredPrescription(out)).toEqual(out);
  });
});
