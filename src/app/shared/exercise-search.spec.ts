import type { Exercise } from '../core/models';
import { matchGear, searchExercises, searchText } from './exercise-search';

const ex = (id: string, name: string, extra: Partial<Exercise> = {}): Exercise =>
  ({ id, name, category: 'strength', primary_muscles: ['chest'], equipment: 'body only', ...extra }) as Exercise;

const items = [
  ex('bench', 'Barbell Bench Press', { equipment: 'barbell' }),
  ex('romana', 'Football Bar Row', { equipment: 'barbell', required_gear: ['barra_romana'] }),
  ex('cable', 'Cable Fly', { equipment: 'cable' }),
  ex('kb', 'Kettlebell Swing', { equipment: 'kettlebells' }),
  ex('barras', 'Barra de dominadas colgado', { name_es: 'Colgarse de la barra' } as Partial<Exercise>),
].map((exercise) => ({ exercise }));
const nameOf = (e: Exercise) => e.name_es ?? e.name;

describe('searchText', () => {
  it('quita tildes y mayúsculas', () => expect(searchText('  Sentadilla ÁÉ ')).toBe('sentadilla ae'));
});

describe('matchGear', () => {
  it('"barra" nombra la barra olímpica y la barra romana', () => {
    const codes = matchGear('barra').map((g) => g.code);
    expect(codes).toContain('barra');
    expect(codes).toContain('barra_romana');
  });
  it('reconoce sinónimos: "polea", "pesa rusa", "anillas"', () => {
    expect(matchGear('polea').map((g) => g.code)).toContain('poleas');
    expect(matchGear('pesa rusa').map((g) => g.code)).toContain('kettlebells');
    expect(matchGear('anillas').map((g) => g.code)).toContain('anillas');
  });
  it('incluye los implementos propios', () => {
    const own = [{ value: 'propio:x', label: 'Máquina de aductores', group: 'Mis implementos' }];
    expect(matchGear('aductores', own).map((g) => g.code)).toEqual(['propio:x']);
  });
  it('con menos de 3 letras no adivina', () => expect(matchGear('ba')).toEqual([]));
});

describe('searchExercises', () => {
  it('agrupa por implemento y deja por nombre lo que no está en un grupo', () => {
    const r = searchExercises('barra', items, nameOf);
    expect(r.byGear.map((g) => g.gear.code)).toContain('barra_romana');
    expect(r.byGear.flatMap((g) => g.items.map((i) => i.exercise.id))).toContain('romana');
    // Un ejercicio no se repite entre grupos.
    const ids = [...r.byGear.flatMap((g) => g.items), ...r.byName].map((i) => i.exercise.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.byName.map((i) => i.exercise.id)).toContain('barras');
  });
  it('busca por nombre en inglés y en español', () => {
    expect(searchExercises('fly', items, nameOf).byName.map((i) => i.exercise.id)).toEqual(['cable']);
    expect(searchExercises('colgarse', items, nameOf).byName.map((i) => i.exercise.id)).toEqual(['barras']);
  });
  it('todas las palabras deben aparecer', () => {
    expect(searchExercises('cable press', items, nameOf).byName).toEqual([]);
  });
  it('sin texto no devuelve nada', () => {
    expect(searchExercises('  ', items, nameOf)).toEqual({ byGear: [], byName: [] });
  });
});
