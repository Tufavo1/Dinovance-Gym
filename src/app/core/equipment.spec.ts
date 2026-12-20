import { CURATED } from './catalog/curated';
import {
  ALL_GEAR,
  EXTRA_GEAR,
  GEAR_OPTIONS,
  availableGear,
  gearCounts,
  gearGroupsFor,
  isOwnGearCode,
  requiredGear,
} from './equipment';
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

describe('implementos propios y gearGroupsFor', () => {
  const ID = '11111111-aaaa-4bbb-8ccc-222222222222';
  const CODE = `propio:${ID}`;

  it('isOwnGearCode solo acepta propio:<uuid>', () => {
    expect(isOwnGearCode(CODE)).toBe(true);
    for (const bad of [
      'propio:',
      'propio:abc',
      'barra',
      `propio:${ID}x`,
      `x${CODE}`,
      'PROPIO:' + ID,
      `propio:../${ID}`,
    ]) {
      expect(isOwnGearCode(bad)).toBe(false);
    }
  });

  it('devuelve TODOS los grupos aunque el catálogo no use ningún implemento extra (0 ejercicios)', () => {
    const groups = gearGroupsFor(new Map(), []);
    expect(groups.map((g) => g.name)).toEqual([
      'Pesas libres',
      'Máquinas y cardio',
      'Calistenia',
      'Accesorios',
      'Más implementos',
      'Mis implementos',
    ]);
    const extra = groups.find((g) => g.name === 'Más implementos')!;
    expect(extra.items.map((i) => i.value)).toEqual(EXTRA_GEAR.map((g) => g.value));
    expect(extra.items.every((i) => i.count === 0)).toBe(true);
    expect(groups.find((g) => g.name === 'Mis implementos')!.items).toEqual([]);
    const all = groups.flatMap((g) => g.items.map((i) => i.value));
    expect(all).toEqual(expect.arrayContaining(ALL_GEAR.map((g) => g.value)));
    expect(all.length).toBe(GEAR_OPTIONS.length + EXTRA_GEAR.length);
  });

  it('trae el conteo por implemento, incluidos los propios', () => {
    const counts = new Map([
      ['barra', 12],
      ['cadenas', 3],
      [CODE, 2],
    ]);
    const groups = gearGroupsFor(counts, [{ value: CODE, label: 'Aductores del gym', group: 'Mis implementos' }]);
    const find = (v: string) => groups.flatMap((g) => g.items).find((i) => i.value === v);
    expect(find('barra')?.count).toBe(12);
    expect(find('cadenas')?.count).toBe(3);
    expect(find('cajon')?.count).toBe(0);
    expect(find(CODE)).toMatchObject({ label: 'Aductores del gym', count: 2 });
  });

  it('no entrega la expresión regular interna de los implementos extra', () => {
    const extra = gearGroupsFor(new Map(), []).find((g) => g.name === 'Más implementos')!;
    expect(extra.items.every((i) => !('match' in i))).toBe(true);
  });

  const own = (o: Partial<Exercise>): Exercise =>
    ({ ...ex('Aductores del gym', 'machine'), owner_id: 'u1', visibility: 'personal', ...o }) as Exercise;

  it('un ejercicio propio con implemento propio exige solo ese implemento', () => {
    expect(requiredGear(own({ required_gear: [CODE] }))).toEqual([CODE]);
    expect(requiredGear(own({ required_gear: [CODE], equipment: 'barbell', name: 'Squat with chains' }))).toEqual([
      CODE,
    ]);
  });

  it('un ejercicio propio sin implemento propio mantiene la regla por equipo', () => {
    expect(requiredGear(own({ required_gear: null }))).toEqual(['maquinas']);
  });

  it('un código propio: en un ejercicio del catálogo global se ignora', () => {
    expect(requiredGear({ ...ex('Leg Press', 'machine'), required_gear: [CODE] } as Exercise)).toEqual(['maquinas']);
  });

  it('gearCounts cuenta cuántos ejercicios exige cada implemento propio', () => {
    const c = gearCounts([
      own({ id: 'a', required_gear: [CODE] }),
      own({ id: 'b', required_gear: [CODE] }),
      ex('Curl', 'dumbbell'),
    ]);
    expect(c.get(CODE)).toBe(2);
    expect(c.get('mancuernas')).toBe(1);
  });

  it('availableGear no pierde los códigos propios', () => {
    expect(availableGear(['barra', CODE]).has(CODE)).toBe(true);
  });
});

describe('regresión: "with a twist" ya no se descarta por nombre', () => {
  it('Incline Dumbbell Flyes - With A Twist exige solo mancuernas y banco', () => {
    expect([...(requiredGear(ex('Incline Dumbbell Flyes - With A Twist', 'dumbbell')) ?? [])].sort()).toEqual([
      'banco',
      'mancuernas',
    ]);
  });
  it('los movimientos realmente exóticos siguen descartados', () => {
    expect(requiredGear(ex('Zercher Squats', 'barbell'))).toBeNull();
    expect(requiredGear(ex('Speed Squats', 'barbell'))).toBeNull();
  });
});

describe('ejercicios con discos exigen discos (implemento "barra": Barra olímpica y discos)', () => {
  const sorted = (e: Exercise) => [...(requiredGear(e) ?? [])].sort();

  it('Front Plate Raise y Plate Twist (equipo "other") exigen barra/discos y ya no se descartan', () => {
    expect(sorted(ex('Front Plate Raise', 'other'))).toEqual(['barra']);
    expect(sorted(ex('Plate Twist', 'other'))).toEqual(['barra']);
    expect(sorted(ex('Plate Pinch', 'other'))).toEqual(['barra']);
  });
  it('quien solo tiene mancuernas no los ve; quien tiene barra sí', () => {
    const e = ex('Front Plate Raise', 'other');
    const need = requiredGear(e) ?? [];
    expect(need.every((g) => availableGear(['mancuernas']).has(g))).toBe(false);
    expect(need.every((g) => availableGear(['barra']).has(g))).toBe(true);
  });
  it('los ejercicios de disco del catálogo completo ya no se descartan y se cuentan con la barra', () => {
    const plates = (DATASET as { id: string; name: string; equipment: string | null; category: string }[]).filter((d) =>
      /\bplates?\b/i.test(d.name),
    );
    expect(plates.length).toBeGreaterThan(0);
    const have = availableGear(['barra', 'rack']);
    for (const d of plates) {
      const need = requiredGear(d as unknown as Exercise);
      expect(need, d.name).not.toBeNull();
      expect(
        (need ?? []).every((g) => have.has(g)),
        d.name,
      ).toBe(true);
    }
  });
});

describe('implementos nuevos: barra romana, arms blaster, abs mat y accesorios de polea', () => {
  const codes = ['barra_romana', 'arms_blaster', 'abs_mat', 'accesorios_polea'];
  it('existen, son marcables y no se repiten', () => {
    const all = ALL_GEAR.map((g) => g.value);
    for (const c of codes) expect(all.filter((v) => v === c)).toHaveLength(1);
    expect(new Set(all).size).toBe(all.length);
  });
  it('un ejercicio de barra romana exige solo la barra romana (no la olímpica) y respeta required_gear', () => {
    const e = { ...ex('Football Bar Row', 'barbell'), required_gear: ['barra_romana'] };
    expect(requiredGear(e)).toEqual(['barra_romana']);
  });
  it('las fichas curadas nuevas declaran su implemento', () => {
    const gear = (id: string) => CURATED.find((c) => c.id === id)?.gear ?? [];
    expect(gear('DV_Wall_Ball_Thruster')).toContain('balon_medicinal');
    expect(gear('DV_Football_Bar_Overhead_Press')).toContain('barra_romana');
    expect(gear('DV_Football_Bar_Row')).toContain('barra_romana');
  });
});
