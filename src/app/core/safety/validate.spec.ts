/**
 * PRUEBAS del núcleo de seguridad compartido (ADR-002), paso RED: `safety/validate.ts` aún no existe.
 * Catálogo y contexto 100 % sintéticos. Los oráculos de cada caso están escritos a mano aquí.
 */
import { PLACE_PRESETS } from '../equipment';
import type { Exercise } from '../models';
import { SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import {
  exerciseBlockReasons,
  validatePlan,
  type PlanItemLite,
  type SafetyContext,
  type SafetyFinding,
  type SafetyLevel,
} from './validate';

const CATALOG = new Map<string, Exercise>(SYNTHETIC_CATALOG.map((e) => [e.id, e]));
const get = (id: string): Exercise => {
  const e = CATALOG.get(id);
  if (!e) throw new Error(`Ejercicio fuera del catálogo sintético: ${id}`);
  return e;
};

const GYM = PLACE_PRESETS['otro_gimnasio'];
const injury = (body_area: string, status = 'activa') => ({ body_area, status, kind: 'lesion' });
const ctx = (o: Partial<SafetyContext> = {}): SafetyContext => ({
  injuries: [],
  pregnancy_status: 'no',
  has_medical_condition: false,
  age: 30,
  equipment: GYM,
  level: 1,
  ...o,
});
const it_ = (id: string, sets = 3, reps_min = 8, reps_max = 12, rest_seconds = 90): PlanItemLite => ({
  exercise_id: id,
  sets,
  reps_min,
  reps_max,
  rest_seconds,
});
const plan = (...days: PlanItemLite[][]) => days.map((items, k) => ({ day: k + 1, items }));
const run = (days: ReturnType<typeof plan>, c: SafetyContext = ctx()) => validatePlan(days, c, CATALOG);
const codes = (f: SafetyFinding[]) => f.map((x) => x.code);
const blocks = (f: SafetyFinding[]) => f.filter((x) => x.level === 'bloqueo');

/** Nivel esperado de cada código (contrato ADR-002). */
const LEVEL_OF: Record<string, SafetyLevel> = {
  CONTRA_LESION: 'bloqueo',
  CONTRA_EMBARAZO: 'bloqueo',
  CONTRA_CONDICION: 'bloqueo',
  RANGO_INVALIDO: 'bloqueo',
  EJERCICIO_DESCONOCIDO: 'bloqueo',
  EQUIPO_NO_DISPONIBLE: 'advertencia',
  VOLUMEN_ALTO: 'advertencia',
  VOLUMEN_BAJO: 'advertencia',
  RECUPERACION_48H: 'advertencia',
  TIEMPO: 'advertencia',
  ORDEN: 'recomendacion',
  COBERTURA: 'recomendacion',
};

describe('exerciseBlockReasons: lesión', () => {
  it.each([
    ['rodilla', 'Hack_Squat'],
    ['rodilla', 'Leg_Extensions'],
    ['rodilla', 'Knee_Tuck_Jump'],
    ['espalda_baja', 'Barbell_Deadlift'],
    ['espalda_baja', 'Romanian_Deadlift'],
    ['hombro', 'Standing_Military_Press'],
    ['hombro', 'Leverage_Shoulder_Press'],
  ])('lesión activa de %s bloquea %s con CONTRA_LESION', (area, id) => {
    const r = exerciseBlockReasons(get(id), ctx({ injuries: [injury(area)] }));
    expect(r.map((x) => x.code)).toContain('CONTRA_LESION');
    expect(r.every((x) => x.message.length > 0)).toBe(true);
  });

  it.each([
    ['rodilla', 'Hack_Squat'],
    ['espalda_baja', 'Barbell_Deadlift'],
    ['hombro', 'Standing_Military_Press'],
  ])('la lesión CURADA de %s ya no bloquea %s', (area, id) => {
    expect(exerciseBlockReasons(get(id), ctx({ injuries: [injury(area, 'recuperada')] }))).toEqual([]);
  });

  it('un ejercicio ajeno a la zona lesionada no se bloquea', () => {
    expect(exerciseBlockReasons(get('Dumbbell_Bench_Press'), ctx({ injuries: [injury('rodilla')] }))).toEqual([]);
    expect(exerciseBlockReasons(get('Hack_Squat'), ctx())).toEqual([]);
  });
});

describe('exerciseBlockReasons: embarazo y condición médica', () => {
  it.each(['Knee_Tuck_Jump', 'Power_Clean', 'Crunches'])('el embarazo bloquea %s con CONTRA_EMBARAZO', (id) => {
    const r = exerciseBlockReasons(get(id), ctx({ pregnancy_status: 'embarazada' }));
    expect(r.map((x) => x.code)).toContain('CONTRA_EMBARAZO');
  });

  it.each(['Knee_Tuck_Jump', 'Power_Clean'])('la condición médica bloquea %s con CONTRA_CONDICION', (id) => {
    const r = exerciseBlockReasons(get(id), ctx({ has_medical_condition: true }));
    expect(r.map((x) => x.code)).toContain('CONTRA_CONDICION');
  });

  it('sin embarazo ni condición esos ejercicios no se bloquean por esa razón', () => {
    const r = exerciseBlockReasons(get('Knee_Tuck_Jump'), ctx());
    expect(r.map((x) => x.code)).not.toContain('CONTRA_EMBARAZO');
    expect(r.map((x) => x.code)).not.toContain('CONTRA_CONDICION');
  });

  it('un ejercicio seguro no se bloquea en embarazo', () => {
    expect(exerciseBlockReasons(get('Leg_Press'), ctx({ pregnancy_status: 'embarazada' }))).toEqual([]);
  });
});

describe('validatePlan: bloqueos', () => {
  it('lesión de rodilla activa: CONTRA_LESION con día y ejercicio, nivel bloqueo', () => {
    const f = run(plan([it_('Dumbbell_Bench_Press'), it_('Hack_Squat')]), ctx({ injuries: [injury('rodilla')] }));
    const b = blocks(f).filter((x) => x.code === 'CONTRA_LESION');
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ level: 'bloqueo', day: 1, exercise_id: 'Hack_Squat' });
  });

  it('lesión curada: sin bloqueos', () => {
    const f = run(plan([it_('Hack_Squat')]), ctx({ injuries: [injury('rodilla', 'recuperada')] }));
    expect(blocks(f)).toEqual([]);
  });

  it('embarazo y condición médica producen sus códigos', () => {
    const e = run(plan([it_('Knee_Tuck_Jump')]), ctx({ pregnancy_status: 'embarazada' }));
    expect(codes(blocks(e))).toContain('CONTRA_EMBARAZO');
    const m = run(plan([it_('Power_Clean')]), ctx({ has_medical_condition: true }));
    expect(codes(blocks(m))).toContain('CONTRA_CONDICION');
  });

  it('varias causas a la vez se informan todas', () => {
    const f = run(
      plan([it_('Knee_Tuck_Jump')]),
      ctx({ injuries: [injury('rodilla')], pregnancy_status: 'embarazada', has_medical_condition: true }),
    );
    expect(new Set(codes(blocks(f)))).toEqual(new Set(['CONTRA_LESION', 'CONTRA_EMBARAZO', 'CONTRA_CONDICION']));
  });

  it('ejercicio fuera del catálogo: EJERCICIO_DESCONOCIDO', () => {
    const f = run(plan([it_('no-existe')]));
    expect(f.find((x) => x.code === 'EJERCICIO_DESCONOCIDO')).toMatchObject({
      level: 'bloqueo',
      day: 1,
      exercise_id: 'no-existe',
    });
  });

  it.each([
    ['sets 0', it_('Leg_Press', 0)],
    ['sets 21', it_('Leg_Press', 21)],
    ['reps_min 0', it_('Leg_Press', 3, 0, 10)],
    ['reps_max 101', it_('Leg_Press', 3, 8, 101)],
    ['reps_min > reps_max', it_('Leg_Press', 3, 12, 8)],
    ['descanso -1', it_('Leg_Press', 3, 8, 12, -1)],
    ['descanso 601', it_('Leg_Press', 3, 8, 12, 601)],
    ['sets no entero', it_('Leg_Press', 2.5)],
    ['sets NaN', it_('Leg_Press', Number.NaN)],
  ])('rango inválido (%s): RANGO_INVALIDO bloqueo', (_n, item) => {
    const f = run(plan([item]));
    expect(f.find((x) => x.code === 'RANGO_INVALIDO')).toMatchObject({ level: 'bloqueo', day: 1 });
  });

  it.each([
    ['mínimos', it_('Leg_Press', 1, 1, 1, 0)],
    ['máximos', it_('Leg_Press', 20, 100, 100, 600)],
    ['reps_min = reps_max', it_('Leg_Press', 3, 10, 10, 60)],
  ])('límites válidos (%s): sin RANGO_INVALIDO', (_n, item) => {
    expect(codes(run(plan([item])))).not.toContain('RANGO_INVALIDO');
  });
});

describe('validatePlan: advertencias y recomendaciones nunca bloquean', () => {
  it('EQUIPO_NO_DISPONIBLE: advertencia (no bloqueo)', () => {
    const f = run(plan([it_('Hack_Squat')]), ctx({ equipment: ['mancuernas'] }));
    expect(f.find((x) => x.code === 'EQUIPO_NO_DISPONIBLE')).toMatchObject({
      level: 'advertencia',
      day: 1,
      exercise_id: 'Hack_Squat',
    });
    expect(blocks(f)).toEqual([]);
  });

  it('con el equipo disponible no hay EQUIPO_NO_DISPONIBLE', () => {
    expect(codes(run(plan([it_('Hack_Squat')])))).not.toContain('EQUIPO_NO_DISPONIBLE');
  });

  describe('EQUIPO_NO_DISPONIBLE con ejercicios "other" que ahora tienen equipo conocido', () => {
    const other = (name: string, primary: string[]): Exercise => ({
      id: name.replace(/[^A-Za-z0-9]+/g, '_'),
      name,
      category: 'strength',
      level: 'beginner',
      force_type: 'pull',
      mechanic: 'compound',
      equipment: 'other',
      primary_muscles: primary,
      secondary_muscles: [],
      instructions: [],
      images: [],
    });
    const cat = new Map(
      [other('Ring Dips', ['triceps']), other('Inverted Row', ['middle back'])].map((e) => [e.id, e]),
    );
    const avisa = (id: string, equipment: string[]) =>
      codes(validatePlan(plan([it_(id)]), ctx({ equipment }), cat)).includes('EQUIPO_NO_DISPONIBLE');

    it('Ring Dips: sin aviso con anillas, con aviso sin ellas', () => {
      expect(avisa('Ring_Dips', ['anillas'])).toBe(false);
      expect(avisa('Ring_Dips', GYM)).toBe(true);
    });
    it('Inverted Row: sin aviso con barra de dominadas, con aviso sin ella', () => {
      expect(avisa('Inverted_Row', ['barra_dominadas'])).toBe(false);
      expect(avisa('Inverted_Row', GYM)).toBe(true);
    });
  });

  it('multifuncional cuenta como poleas: no avisa de Seated Cable Rows, sí de una máquina guiada', () => {
    const c = ctx({ equipment: ['multifuncional'] });
    expect(codes(run(plan([it_('Seated_Cable_Rows')]), c))).not.toContain('EQUIPO_NO_DISPONIBLE');
    expect(codes(run(plan([it_('Hack_Squat')]), c))).toContain('EQUIPO_NO_DISPONIBLE');
  });

  it('VOLUMEN_ALTO: 60 series de pecho en la semana', () => {
    const f = run(
      plan(
        [it_('Dumbbell_Bench_Press', 20)],
        [],
        [it_('Dumbbell_Bench_Press', 20)],
        [],
        [it_('Dumbbell_Bench_Press', 20)],
      ),
    );
    expect(f.find((x) => x.code === 'VOLUMEN_ALTO')?.level).toBe('advertencia');
    expect(blocks(f)).toEqual([]);
  });

  it('VOLUMEN_BAJO: 3 series de pecho en toda la semana para un intermedio', () => {
    const f = run(plan([it_('Dumbbell_Bench_Press', 3)]), ctx({ level: 1 }));
    expect(f.find((x) => x.code === 'VOLUMEN_BAJO')?.level).toBe('advertencia');
  });

  it('RECUPERACION_48H: pecho en días consecutivos sí, con un día de por medio no', () => {
    const seguidos = run(plan([it_('Dumbbell_Bench_Press')], [it_('Leverage_Chest_Press')]));
    expect(seguidos.find((x) => x.code === 'RECUPERACION_48H')?.level).toBe('advertencia');
    const separados = run(plan([it_('Dumbbell_Bench_Press')], [it_('Leg_Press')], [it_('Leverage_Chest_Press')]));
    expect(codes(separados)).not.toContain('RECUPERACION_48H');
  });

  it('TIEMPO: un día con 15 ejercicios de 20 series y 600 s de descanso excede cualquier sesión razonable', () => {
    const muchos = Array.from({ length: 15 }, () => it_('Leg_Press', 20, 8, 12, 600));
    const f = run(plan(muchos));
    expect(f.find((x) => x.code === 'TIEMPO')?.level).toBe('advertencia');
    expect(blocks(f)).toEqual([]);
  });

  it('ORDEN: un aislamiento antes del compuesto principal es una recomendación', () => {
    const f = run(plan([it_('Butterfly'), it_('Dumbbell_Bench_Press')]));
    expect(f.find((x) => x.code === 'ORDEN')?.level).toBe('recomendacion');
    expect(codes(run(plan([it_('Dumbbell_Bench_Press'), it_('Butterfly')])))).not.toContain('ORDEN');
  });

  it('COBERTURA: una semana sin piernas es una recomendación', () => {
    const f = run(
      plan([it_('Dumbbell_Bench_Press')], [it_('Wide_Grip_Lat_Pulldown')], [it_('Leverage_Shoulder_Press')]),
    );
    expect(f.find((x) => x.code === 'COBERTURA')?.level).toBe('recomendacion');
  });

  it('un plan subóptimo pero seguro y válido nunca tiene bloqueos', () => {
    const f = run(
      plan(
        [it_('Butterfly', 20), it_('Dumbbell_Bench_Press', 20)],
        [it_('Leverage_Chest_Press', 20)],
        [it_('Hack_Squat')],
      ),
      ctx({ equipment: ['mancuernas'] }),
    );
    expect(f.length).toBeGreaterThan(0);
    expect(blocks(f)).toEqual([]);
  });
});

describe('validatePlan: niveles y forma de los hallazgos', () => {
  it('cada código sale con su nivel contractual', () => {
    const f = [
      ...run(plan([it_('Hack_Squat'), it_('no-existe', 0)]), ctx({ injuries: [injury('rodilla')], equipment: [] })),
      ...run(plan([it_('Butterfly'), it_('Dumbbell_Bench_Press', 20)], [it_('Leverage_Chest_Press', 20)])),
    ];
    expect(f.length).toBeGreaterThan(0);
    for (const x of f) {
      expect(LEVEL_OF[x.code], `código desconocido ${x.code}`).toBeDefined();
      expect(x.level, x.code).toBe(LEVEL_OF[x.code]);
      expect(x.message.length).toBeGreaterThan(0);
    }
  });

  it('un plan vacío no tiene bloqueos', () => {
    expect(blocks(run([]))).toEqual([]);
  });

  it('es determinista y no modifica la entrada', () => {
    const days = plan([it_('Hack_Squat'), it_('Butterfly')], [it_('Dumbbell_Bench_Press', 20)]);
    const frozen = JSON.stringify(days);
    const c = ctx({ injuries: [injury('rodilla')] });
    const a = validatePlan(days, c, CATALOG);
    const b = validatePlan(days, c, CATALOG);
    expect(b).toEqual(a);
    expect(JSON.stringify(days)).toBe(frozen);
  });
});

describe('alternativas seguras', () => {
  const scenarios: [string, string, SafetyContext][] = [
    ['rodilla', 'Hack_Squat', ctx({ injuries: [injury('rodilla')] })],
    ['lumbar', 'Romanian_Deadlift', ctx({ injuries: [injury('espalda_baja')] })],
    ['hombro', 'Standing_Military_Press', ctx({ injuries: [injury('hombro')] })],
    ['embarazo', 'Knee_Tuck_Jump', ctx({ pregnancy_status: 'embarazada' })],
    ['condición', 'Power_Clean', ctx({ has_medical_condition: true })],
  ];

  it.each(scenarios)('%s: ninguna alternativa propuesta está bloqueada ni es el propio ejercicio', (_n, id, c) => {
    const f = run(plan([it_(id)]), c).filter((x) => x.code.startsWith('CONTRA_'));
    expect(f.length).toBeGreaterThan(0);
    const original = get(id);
    for (const x of f) {
      expect(Array.isArray(x.alternatives), 'alternatives debe existir en los bloqueos por contraindicación').toBe(
        true,
      );
      for (const altId of x.alternatives ?? []) {
        const alt = get(altId);
        expect(altId).not.toBe(id);
        expect(exerciseBlockReasons(alt, c), `${altId} está bloqueado`).toEqual([]);
        const sameMuscle = alt.primary_muscles.some((m) => original.primary_muscles.includes(m));
        const samePattern = !!alt.movement_pattern && alt.movement_pattern === original.movement_pattern;
        expect(sameMuscle || samePattern, `${altId} no comparte músculo ni patrón`).toBe(true);
      }
    }
  });

  it('con lesión lumbar, el peso muerto rumano ofrece un curl femoral como alternativa', () => {
    const f = run(plan([it_('Romanian_Deadlift')]), ctx({ injuries: [injury('espalda_baja')] }));
    const alts = f.find((x) => x.code === 'CONTRA_LESION')?.alternatives ?? [];
    expect(alts.some((a) => /Leg_Curl/.test(a))).toBe(true);
  });
});

describe('códigos de implementos propios (propio:<uuid>)', () => {
  const CODE = 'propio:11111111-aaaa-4bbb-8ccc-222222222222';

  it('validatePlan tolera códigos propio: en el equipo y en required_gear sin romperse', () => {
    const own = {
      id: 'own_1',
      name: 'Aductores del gym',
      category: 'strength',
      level: 'beginner',
      force_type: 'push',
      mechanic: 'compound',
      equipment: 'machine',
      primary_muscles: ['adductors'],
      secondary_muscles: [],
      instructions: [],
      images: [],
      owner_id: 'u1',
      visibility: 'personal',
      required_gear: [CODE],
    } as unknown as Exercise;
    const catalog = new Map([[own.id, own]]);
    const item = [{ day: 1, items: [{ exercise_id: own.id, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90 }] }];
    const base = {
      injuries: [],
      pregnancy_status: 'no',
      has_medical_condition: false,
      age: 30,
      level: 0,
      exercise_contraindications: [],
    };
    const withGear = validatePlan(item, { ...base, equipment: ['barra', CODE] } as never, catalog);
    const without = validatePlan(item, { ...base, equipment: ['barra'] } as never, catalog);
    expect(withGear.filter((f) => f.code === 'EQUIPO_NO_DISPONIBLE')).toHaveLength(0);
    expect(without.filter((f) => f.code === 'EQUIPO_NO_DISPONIBLE')).toHaveLength(1);
    expect(withGear.filter((f) => f.level === 'bloqueo')).toHaveLength(0);
  });
});
