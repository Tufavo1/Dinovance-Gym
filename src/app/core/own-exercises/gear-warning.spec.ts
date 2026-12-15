import { ALL_GEAR, GEAR_OPTIONS, requiredGear } from '../equipment';
import type { Exercise } from '../models';
import { unmarkableGear } from './gear-warning';

const basic = new Set(GEAR_OPTIONS.map((g) => g.value));
const all = new Set(ALL_GEAR.map((g) => g.value));
const gearOf = (name: string, equipment: string) =>
  requiredGear({ name, equipment, category: 'strength' } as unknown as Exercise);

describe('unmarkableGear', () => {
  it.each([
    ['Sentadilla con barra safety squat', 'barbell', ['barra', 'rack']],
    ['Thruster con wall ball', 'medicine ball', ['balon_medicinal']],
    ['Press militar con barra romana', 'barbell', ['barra']],
    ['Remo con barra romana', 'barbell', ['barra']],
  ])('%s: equipo coherente (no null) y nada que avisar', (name, equipment, expected) => {
    expect(gearOf(name, equipment)).toEqual(expected);
    expect(unmarkableGear(name, equipment, basic)).toEqual([]);
  });

  it('avisa del implemento que el nombre exige y que no se puede marcar', () => {
    const out = unmarkableGear('Press banca con cadenas (chains)', 'barbell', basic);
    expect(out.map((g) => g.value)).toEqual(['cadenas']);
    expect(out[0].label).toBe('Cadenas para barra');
  });

  it('no avisa si el implemento sí es marcable', () => {
    expect(unmarkableGear('Squat with safety bar', 'barbell', all)).toEqual([]);
    expect(unmarkableGear('Squat with safety bar', 'barbell', basic).map((g) => g.value)).toEqual(['barra_seguridad']);
  });

  it('nombre vacío o sin coincidencias: nada', () => {
    expect(unmarkableGear('  ', 'barbell', basic)).toEqual([]);
    expect(unmarkableGear('Curl de bíceps', 'dumbbell', basic)).toEqual([]);
  });

  it('barra hexagonal: exige solo ese implemento extra', () => {
    expect(unmarkableGear('Trap bar deadlift', 'barbell', basic).map((g) => g.value)).toEqual(['barra_trampa']);
  });
});
