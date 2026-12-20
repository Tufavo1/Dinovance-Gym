import { REFERENCE_BY_ID } from '../evidence/references';
import type { Exercise } from '../models';
import { SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import { MOBILITY_BLOCKS, MOBILITY_CONFIDENCE, MOBILITY_RULES } from './mobility-protocol';
import { GENERAL_MOBILITY_MINUTES, dayTypeOf, mobilityFor } from './mobility';

const CATALOG = new Map<string, Exercise>(SYNTHETIC_CATALOG.map((e) => [e.id, e]));
const id = (n: string) => ({ exercise_id: SYNTHETIC_CATALOG.find((e) => e.name === n)!.id });
const upper = [id('Dumbbell Bench Press'), id('Wide-Grip Lat Pulldown'), id('Barbell Curl')];
const lower = [id('Leg Extensions'), id('Bodyweight Squat'), id('Hack Squat')];
const injury = (body_area: string, status = 'activa') => ({ body_area, status });
const none = { injuries: [] };

describe('protocolo de movilidad', () => {
  it('tiene los 16 ejercicios del dueño en 6 bloques, en orden, y dura unos 11 min', () => {
    expect(MOBILITY_BLOCKS.map((b) => b.steps.length)).toEqual([1, 3, 5, 1, 3, 3]);
    expect(MOBILITY_BLOCKS.flatMap((b) => b.steps.map((s) => s.n))).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1),
    );
    expect(GENERAL_MOBILITY_MINUTES).toBe(11);
    expect(MOBILITY_RULES).toHaveLength(3);
    expect(MOBILITY_CONFIDENCE).toHaveLength(3);
  });
});

describe('mobilityFor', () => {
  it('siempre trae los 6 bloques generales en orden, sin depender del catálogo', () => {
    for (const d of [upper, lower, [], [id('Crunches')]]) {
      const p = mobilityFor(d, CATALOG, none);
      expect(p.blocks.slice(0, 6).map((b) => b.id)).toEqual(MOBILITY_BLOCKS.map((b) => b.id));
      expect(p.generalMinutes).toBe(11);
      expect(p.rpe).toEqual([3, 4]);
      expect(p.approachSets.percents).toEqual([50, 70, 85]);
      expect(p.rules).toHaveLength(3);
    }
    expect(mobilityFor(upper, new Map(), none).blocks.length).toBeGreaterThanOrEqual(6);
  });

  it('tipo de día: torso, pierna, mixto y otro', () => {
    expect(dayTypeOf(upper, CATALOG)).toBe('torso');
    expect(dayTypeOf(lower, CATALOG)).toBe('pierna');
    expect(dayTypeOf([...upper.slice(0, 2), ...lower.slice(0, 2)], CATALOG)).toBe('mixto');
    expect(dayTypeOf([id('Crunches')], CATALOG)).toBe('otro');
  });

  it('bloque 7: torso repite 7 y 9 + flexiones; pierna repite 14 y 15 + goblet; mixto, ambos; otro, ninguno', () => {
    const steps = (d: { exercise_id: string }[]) => mobilityFor(d, CATALOG, none).blocks[6]?.steps.map((s) => s.n);
    expect(steps(upper)).toEqual([7, 9, 17]);
    expect(steps(lower)).toEqual([14, 15, 18]);
    expect(steps([...upper.slice(0, 2), ...lower.slice(0, 2)])).toEqual([7, 9, 17, 14, 15, 18]);
    expect(steps([id('Crunches')])).toBeUndefined();
    const torso = mobilityFor(upper, CATALOG, none);
    expect(torso.blocks[6].steps.filter((s) => s.repeated).map((s) => s.n)).toEqual([7, 9]);
    expect(torso.minutes).toBeGreaterThan(torso.generalMinutes);
    expect(torso.minutes).toBeLessThanOrEqual(13);
  });

  it('sin lesión no hay aviso ni marcas; una lesión recuperada tampoco cuenta', () => {
    for (const inj of [[], [injury('hombro', 'recuperada')]]) {
      const p = mobilityFor(upper, CATALOG, { injuries: inj });
      expect(p.notice).toBeNull();
      expect(p.blocks.flatMap((b) => b.steps).every((s) => s.caution === null)).toBe(true);
    }
  });

  it('lesión activa: aviso arriba y pasos marcados (no se quitan)', () => {
    const base = mobilityFor(upper, CATALOG, none);
    for (const [area, zoneStep] of [
      ['hombro', 7],
      ['rodilla', 14],
      ['espalda_baja', 3],
    ] as const) {
      const p = mobilityFor(upper, CATALOG, { injuries: [injury(area)] });
      expect(p.notice).toBe('Esta rutina no reemplaza la indicación de tu kinesiólogo.');
      expect(p.blocks.map((b) => b.steps.length)).toEqual(base.blocks.map((b) => b.steps.length));
      const marked = p.blocks.flatMap((b) => b.steps).find((s) => s.n === zoneStep && !s.repeated)!;
      expect(marked.caution).toContain('sin dolor');
    }
    const shoulder = mobilityFor(upper, CATALOG, { injuries: [injury('hombro')] });
    expect(shoulder.blocks[1].steps.every((s) => s.caution === null)).toBe(true);
    expect(
      shoulder.blocks[2].steps.every(
        (s) => s.caution === 'Hazlo solo sin dolor y con recorrido reducido (lesión de hombro).',
      ),
    ).toBe(true);
    expect(shoulder.blocks[6].steps.find((s) => s.n === 17)!.caution).toContain('hombro');
  });

  it('es determinista y cita referencias reales', () => {
    expect(mobilityFor(upper, CATALOG, none)).toEqual(mobilityFor(upper, CATALOG, none));
    for (const r of mobilityFor(upper, CATALOG, none).evidence.references) expect(REFERENCE_BY_ID.has(r)).toBe(true);
  });
});
