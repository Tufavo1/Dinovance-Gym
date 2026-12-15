import { CURATED } from './catalog/curated';
import { availableGear, gearCounts, requiredGear } from './equipment';
import type { Exercise } from './models';
// Recorte de free-exercise-db (Unlicense): solo id, name, equipment y category.
import DATASET from './testing/free-exercise-db.fixture.json';

const ex = (name: string, equipment: string | null, category = 'strength'): Exercise =>
  ({ id: name, name, equipment, category, primary_muscles: [], secondary_muscles: [] }) as unknown as Exercise;

describe('implementos extra del dataset', () => {
  it('un ejercicio con cadenas exige el implemento "cadenas"', () => {
    expect(requiredGear(ex('Bench Press with Chains', 'other'))).toEqual(expect.arrayContaining(['cadenas']));
  });

  it('un implemento "other" desconocido sigue descartado', () => {
    expect(requiredGear(ex('Mystery Machine Thing', 'other'))).toBeNull();
  });

  it('cuenta cuántos ejercicios desbloquea cada implemento', () => {
    const c = gearCounts([
      ex('Box Squat', 'barbell'),
      ex('Box Jump', 'body only', 'plyometrics'),
      ex('Curl', 'dumbbell'),
    ]);
    expect(c.get('cajon')).toBe(2);
    expect(c.get('mancuernas')).toBe(1);
  });
});

describe('requiredGear: equipo "other" y reglas por nombre', () => {
  const sorted = (e: Exercise) => [...(requiredGear(e) ?? [])].sort();

  it('Ring Dips exige anillas', () => {
    expect(sorted(ex('Ring Dips', 'other'))).toEqual(['anillas']);
  });
  it('Cable Iron Cross exige solo poleas', () => {
    expect(sorted(ex('Cable Iron Cross', 'cable'))).toEqual(['poleas']);
  });
  it('Iron Cross exige solo mancuernas', () => {
    expect(sorted(ex('Iron Cross', 'dumbbell'))).toEqual(['mancuernas']);
  });
  it('Ab Roller exige rueda abdominal', () => {
    expect(sorted(ex('Ab Roller', 'other'))).toEqual(['rueda_abdominal']);
  });
  it("Conan's Wheel exige strongman y no rueda abdominal", () => {
    expect(sorted(ex("Conan's Wheel", 'other'))).toEqual(['strongman']);
  });
  it('Inverted Row exige barra de dominadas', () => {
    expect(sorted(ex('Inverted Row', 'other'))).toEqual(['barra_dominadas']);
  });
  it('Rope Climb exige cuerda para trepar', () => {
    expect(sorted(ex('Rope Climb', 'other'))).toEqual(['cuerda_trepar']);
  });
  it('Dips - Chest Version exige paralelas', () => {
    expect(sorted(ex('Dips - Chest Version', 'other'))).toEqual(['paralelas']);
  });
  it('Weighted Bench Dip exige banco', () => {
    expect(sorted(ex('Weighted Bench Dip', 'other'))).toEqual(['banco']);
  });
  it('Weighted Pull Ups y Muscle Up exigen barra de dominadas', () => {
    expect(sorted(ex('Weighted Pull Ups', 'other'))).toEqual(['barra_dominadas']);
    expect(sorted(ex('Muscle Up', 'other'))).toEqual(['barra_dominadas']);
  });
  it('"chin" no captura palabras como machine', () => {
    expect(requiredGear(ex('Mystery Machine Thing', 'other'))).toBeNull();
  });
  it('Hyperextensions (Back Extensions) exige máquinas', () => {
    expect(sorted(ex('Hyperextensions (Back Extensions)', 'other'))).toEqual(['maquinas']);
  });
  it('el gear declarado en la ficha curada sobrevive en un "other" (Knee/Hip Raise On Parallel Bars)', () => {
    const e = { ...ex('Knee/Hip Raise On Parallel Bars', 'other'), required_gear: ['paralelas'] };
    expect(sorted(e)).toEqual(['paralelas']);
  });
  it('un "other" sin ninguna pista sigue descartado y un estiramiento "other" pasa', () => {
    expect(requiredGear(ex('Battling Ropes', 'other'))).toBeNull();
    expect(requiredGear(ex('Mystery Stretch', 'other', 'stretching'))).toEqual([]);
  });
});

describe('catálogo completo (free-exercise-db)', () => {
  const gearOf = new Map(CURATED.filter((c) => c.gear).map((c) => [c.id, c.gear as string[]]));
  const nulls = (DATASET as { id: string; name: string; equipment: string | null; category: string }[])
    .map((d) => ({ ...d, required_gear: gearOf.get(d.id) ?? null }) as unknown as Exercise)
    .filter((e) => e.category !== 'stretching' && requiredGear(e) === null);

  it('descarta menos de 81 ejercicios (antes del arreglo eran 81)', () => {
    const lista = nulls.map((e) => `${e.equipment} | ${e.name}`).join('\n');
    expect(nulls.length, `Siguen sin equipo conocido:\n${lista}`).toBeLessThan(81);
  });
});

describe('ficha curada DV_Safety_Bar_Squat', () => {
  const ficha = CURATED.find((c) => c.id === 'DV_Safety_Bar_Squat');
  const safety = (): Exercise => ({
    ...ex(ficha?.create?.name ?? '', ficha?.create?.equipment ?? null),
    id: 'DV_Safety_Bar_Squat',
    required_gear: ficha?.gear ?? null,
  });

  it('existe y exige barra de seguridad y rack', () => {
    expect(ficha).toBeDefined();
    expect(requiredGear(safety())).toEqual(expect.arrayContaining(['barra_seguridad', 'rack']));
  });
  it('gearCounts lo cuenta para barra_seguridad', () => {
    expect(gearCounts([safety()]).get('barra_seguridad')).toBe(1);
  });
});

describe('availableGear', () => {
  it('multifuncional suma poleas pero no máquinas', () => {
    const g = availableGear(['multifuncional']);
    expect(g.has('poleas')).toBe(true);
    expect(g.has('maquinas')).toBe(false);
    expect(g.has('multifuncional')).toBe(true);
  });
  it('sin multifuncional no agrega nada y no muta la entrada', () => {
    const src = ['barra'];
    expect([...availableGear(src)]).toEqual(['barra']);
    expect(src).toEqual(['barra']);
  });
});
