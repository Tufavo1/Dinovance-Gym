/**
 * Pruebas dirigidas por mutación (Stryker) del núcleo de seguridad. Cada caso aísla UNA regla con un
 * ejercicio neutro, para que un cambio en esa regla (operador, límite, condición) haga fallar la prueba.
 * Datos 100 % sintéticos.
 */
import type { AreaMuscle, Exercise } from '../models';
import { strengthMinutes } from '../routine/prescription';
import { injuryBlocks, isCautious, postpartumBlocks, pregnancyBlocks, pregnancyUnsafe } from './contraindications';
import { exerciseBlockReasons, validatePlan, type PlanItemLite, type SafetyContext } from './validate';

const mk = (id: string, o: Partial<Exercise> = {}): Exercise => ({
  id,
  name: `Zeta ${id}`,
  category: 'strength',
  level: 'beginner',
  force_type: 'push',
  mechanic: 'compound',
  equipment: 'machine',
  primary_muscles: ['biceps'],
  secondary_muscles: [],
  instructions: [],
  images: [],
  ...o,
});
const NEUTRAL = mk('neutral');

describe('pregnancyUnsafe / pregnancyBlocks: cada regla aislada', () => {
  it('el ejercicio neutro es seguro', () => {
    expect(pregnancyUnsafe(NEUTRAL)).toBe(false);
    expect(pregnancyBlocks(NEUTRAL)).toBe(false);
  });
  it.each(['flexion_columna', 'extension_columna', 'core_estabilidad', 'flexion_cadera'])(
    'patrón %s se evita',
    (movement_pattern) => {
      expect(pregnancyUnsafe(mk('p', { movement_pattern }))).toBe(true);
    },
  );
  it('un patrón no listado no bloquea por patrón', () => {
    expect(pregnancyUnsafe(mk('p', { movement_pattern: 'jalon_vertical' }))).toBe(false);
  });
  it.each(['abdominals', 'lower back'])('músculo principal %s se evita', (m) => {
    expect(pregnancyUnsafe(mk('m', { primary_muscles: [m] }))).toBe(true);
  });
  it('basta UN músculo principal de riesgo entre varios (some, no every)', () => {
    expect(pregnancyUnsafe(mk('m', { primary_muscles: ['biceps', 'abdominals'] }))).toBe(true);
  });
  it('un músculo de riesgo solo como secundario no bloquea', () => {
    expect(pregnancyUnsafe(mk('m', { secondary_muscles: ['abdominals', 'lower back'] }))).toBe(false);
  });
  it('instrucciones en inglés de ejecución tumbada se evitan; basta una de varias', () => {
    expect(pregnancyUnsafe(mk('i', { instructions: ['Stand up.', 'Lie down on a flat bench.'] }))).toBe(true);
    expect(pregnancyUnsafe(mk('i', { instructions: ['Stand up.', 'Pull the handle.'] }))).toBe(false);
  });
  it('instrucciones en español de ejecución tumbada se evitan; basta una de varias', () => {
    expect(pregnancyUnsafe(mk('i', { instructions_es: ['De pie.', 'Túmbate en el banco.'] }))).toBe(true);
    expect(pregnancyUnsafe(mk('i', { instructions_es: ['De pie.', 'Tira del agarre.'] }))).toBe(false);
  });
  it('sin instrucciones (undefined / null) no falla ni bloquea', () => {
    expect(
      pregnancyUnsafe(
        mk('i', { instructions: undefined as unknown as string[], instructions_es: null, equipment: null }),
      ),
    ).toBe(false);
  });
  it.each(['barbell', 'dumbbell', 'kettlebells', 'e-z curl bar'])(
    'peso libre %s con empuje horizontal se evita',
    (equipment) => {
      expect(pregnancyUnsafe(mk('f', { equipment, movement_pattern: 'empuje_horizontal' }))).toBe(true);
    },
  );
  it('peso libre con aducción horizontal de hombro (aperturas) se evita', () => {
    expect(pregnancyUnsafe(mk('f', { equipment: 'dumbbell', movement_pattern: 'aduccion_horizontal_hombro' }))).toBe(
      true,
    );
  });
  it('peso libre con otro patrón NO usa el músculo pecho como pista', () => {
    expect(
      pregnancyUnsafe(
        mk('f', { equipment: 'dumbbell', movement_pattern: 'empuje_vertical', primary_muscles: ['chest'] }),
      ),
    ).toBe(false);
  });
  it('peso libre sin patrón: pecho como primer músculo se evita, como segundo no', () => {
    expect(
      pregnancyUnsafe(mk('f', { equipment: 'dumbbell', movement_pattern: null, primary_muscles: ['chest'] })),
    ).toBe(true);
    expect(
      pregnancyUnsafe(mk('f', { equipment: 'dumbbell', movement_pattern: null, primary_muscles: ['biceps', 'chest'] })),
    ).toBe(false);
    expect(pregnancyUnsafe(mk('f', { equipment: 'dumbbell', movement_pattern: null }))).toBe(false);
  });
  it('máquina o sin equipo con empuje horizontal no bloquea por esta regla', () => {
    expect(pregnancyUnsafe(mk('f', { equipment: 'machine', movement_pattern: 'empuje_horizontal' }))).toBe(false);
    expect(pregnancyUnsafe(mk('f', { equipment: null, movement_pattern: 'empuje_horizontal' }))).toBe(false);
    expect(pregnancyUnsafe(mk('f', { equipment: null, primary_muscles: ['chest'] }))).toBe(false);
  });
  it('pregnancyBlocks: basta el nombre, o basta el dato del catálogo', () => {
    expect(pregnancyBlocks(mk('n', { name: 'Floor Crunch' }))).toBe(true);
    expect(pregnancyBlocks(mk('n', { name: 'Zeta', movement_pattern: 'flexion_columna' }))).toBe(true);
  });
});

describe('postpartumBlocks: cada regla aislada', () => {
  it('neutro seguro; nombre solo bloquea; patrón solo bloquea', () => {
    expect(postpartumBlocks(NEUTRAL)).toBe(false);
    expect(postpartumBlocks(mk('n', { name: 'Floor Crunch' }))).toBe(true);
    expect(postpartumBlocks(mk('n', { movement_pattern: 'flexion_columna' }))).toBe(true);
    expect(postpartumBlocks(mk('n', { movement_pattern: 'jalon_vertical' }))).toBe(false);
    expect(postpartumBlocks(mk('n', { movement_pattern: null }))).toBe(false);
  });
});

describe('isCautious: cada factor y el límite de 60 años', () => {
  it('sin factores no hay cautela', () => {
    expect(isCautious({})).toBe(false);
    expect(isCautious({ has_medical_condition: false, pregnancy_status: 'no', age: 30 })).toBe(false);
  });
  it('condición médica sola', () => expect(isCautious({ has_medical_condition: true, age: 30 })).toBe(true));
  it('embarazo solo', () => expect(isCautious({ pregnancy_status: 'embarazada', age: 30 })).toBe(true));
  it('posparto solo', () => expect(isCautious({ pregnancy_status: 'posparto', age: 30 })).toBe(true));
  it('edad: 59 no, 60 sí, 61 sí', () => {
    expect(isCautious({ age: 59 })).toBe(false);
    expect(isCautious({ age: 60 })).toBe(true);
    expect(isCautious({ age: 61 })).toBe(true);
  });
  it('edad nula o ausente no activa la cautela', () => {
    expect(isCautious({ age: null })).toBe(false);
    expect(isCautious({ age: undefined })).toBe(false);
  });
});

describe('injuryBlocks: cada regla aislada', () => {
  const act = (body_area: string, kind = 'lesion') => ({ body_area, status: 'activa', kind });
  const rows = (...r: [string, string, 'alto' | 'medio' | 'bajo'][]): AreaMuscle[] =>
    r.map(([area, muscle, risk]) => ({ area, muscle, risk: risk as AreaMuscle['risk'] }));

  it('una lesión que no está activa no bloquea nada', () => {
    const ex = mk('x', { primary_muscles: ['shoulders'], movement_pattern: 'empuje_vertical', name: 'Overhead Press' });
    expect(injuryBlocks(ex, [{ body_area: 'hombro', status: 'resuelta', kind: 'lesion' }])).toBe(false);
    expect(injuryBlocks(ex, [act('hombro')])).toBe(true);
  });
  it('patrón de la ficha de la zona bloquea aunque nombre y músculos sean neutros', () => {
    expect(injuryBlocks(mk('x', { movement_pattern: 'empuje_vertical' }), [act('hombro')])).toBe(true);
    expect(injuryBlocks(mk('x', { movement_pattern: 'jalon_vertical' }), [act('hombro')])).toBe(false);
    expect(injuryBlocks(mk('x', { movement_pattern: null }), [act('hombro')])).toBe(false);
  });
  it('una zona desconocida no lanza ni bloquea', () => {
    expect(injuryBlocks(mk('x', { category: 'powerlifting', name: 'Squat' }), [act('zona_inventada')])).toBe(false);
  });
  it('músculo principal de riesgo alto bloquea; basta uno entre varios', () => {
    expect(injuryBlocks(mk('x', { primary_muscles: ['neck'] }), [act('cuello')])).toBe(true);
    expect(injuryBlocks(mk('x', { primary_muscles: ['biceps', 'neck'] }), [act('cuello')])).toBe(true);
    expect(injuryBlocks(mk('x', { primary_muscles: ['biceps'] }), [act('cuello')])).toBe(false);
  });
  it('músculo SECUNDARIO de riesgo alto también bloquea (fuerza), no si es cardio o estiramiento', () => {
    expect(injuryBlocks(mk('x', { secondary_muscles: ['neck'] }), [act('cuello')])).toBe(true);
    expect(injuryBlocks(mk('x', { secondary_muscles: ['neck'], category: 'cardio' }), [act('cuello')])).toBe(false);
    expect(injuryBlocks(mk('x', { primary_muscles: ['neck'], category: 'stretching' }), [act('cuello')])).toBe(false);
    expect(injuryBlocks(mk('x', { primary_muscles: ['neck'], category: 'cardio' }), [act('cuello')])).toBe(false);
  });
  it('músculo de riesgo medio solo bloquea con cirugía y como principal', () => {
    const ex = mk('x', { primary_muscles: ['biceps', 'traps'] });
    expect(injuryBlocks(ex, [act('cuello', 'cirugia')])).toBe(true);
    expect(injuryBlocks(ex, [act('cuello', 'lesion')])).toBe(false);
    expect(injuryBlocks(mk('x', { secondary_muscles: ['traps'] }), [act('cuello', 'cirugia')])).toBe(false);
    expect(injuryBlocks(mk('x', { primary_muscles: ['traps'], category: 'cardio' }), [act('cuello', 'cirugia')])).toBe(
      false,
    );
  });
  it('solo las filas de riesgo "medio" cuentan como medio (un "bajo" no bloquea con cirugía)', () => {
    const a = rows(['hombro', 'biceps', 'bajo']);
    expect(injuryBlocks(mk('x'), [act('hombro', 'cirugia')], a)).toBe(false);
    expect(injuryBlocks(mk('x'), [act('hombro', 'cirugia')], rows(['hombro', 'biceps', 'medio']))).toBe(true);
  });
  it('categoría bloqueada por zona; sin categoría o zona sin lista no bloquea', () => {
    expect(injuryBlocks(mk('x', { category: 'powerlifting' }), [act('espalda_baja')])).toBe(true);
    expect(injuryBlocks(mk('x', { category: 'powerlifting' }), [act('hombro')])).toBe(false);
    expect(injuryBlocks(mk('x', { category: null }), [act('espalda_baja')])).toBe(false);
    expect(injuryBlocks(mk('x', { category: 'powerlifting' }), [act('abdomen')])).toBe(false);
  });
  it('el nombre bloquea por la regla de la zona, y no por la de otra', () => {
    expect(injuryBlocks(mk('x', { name: 'Skull Crusher' }), [act('codo')])).toBe(true);
    expect(injuryBlocks(mk('x', { name: 'Skull Crusher' }), [act('abdomen')])).toBe(false);
    expect(injuryBlocks(mk('x', { name: 'Skull Crusher' }), [act('zona_inventada')])).toBe(false);
  });
});

describe('exerciseBlockReasons: cada motivo aislado', () => {
  const base = (o: Partial<SafetyContext> = {}): SafetyContext => ({
    injuries: [],
    pregnancy_status: 'no',
    has_medical_condition: false,
    age: 30,
    equipment: ['maquinas'],
    level: 1,
    ...o,
  });
  const codes = (ex: Exercise, c: SafetyContext) => exerciseBlockReasons(ex, c).map((r) => r.code);
  const plyo = mk('plyo', { category: 'plyometrics' });

  it('el contraindicado de catálogo bloquea solo con lesión ACTIVA de esa zona y ese ejercicio', () => {
    const ex = mk('e1');
    const manual = [{ exercise_id: 'e1', body_area: 'hombro', severity: 'evitar' as const }];
    const inj = (status: string, body_area = 'hombro') => ({ body_area, status, kind: 'lesion' });
    expect(codes(ex, base({ injuries: [inj('activa')], exercise_contraindications: manual }))).toEqual([
      'CONTRA_LESION',
    ]);
    expect(codes(ex, base({ injuries: [inj('resuelta')], exercise_contraindications: manual }))).toEqual([]);
    expect(codes(ex, base({ injuries: [inj('activa', 'abdomen')], exercise_contraindications: manual }))).toEqual([]);
    expect(codes(mk('otro'), base({ injuries: [inj('activa')], exercise_contraindications: manual }))).toEqual([]);
    expect(codes(ex, base({ injuries: [inj('activa')] }))).toEqual([]);
  });
  it('el mensaje de lesión lista las zonas ordenadas y sin repetir', () => {
    const ex = mk('x', { primary_muscles: ['quadriceps'], name: 'Squat' });
    const injuries = [
      { body_area: 'rodilla', status: 'activa', kind: 'lesion' },
      { body_area: 'cadera', status: 'activa', kind: 'lesion' },
      { body_area: 'rodilla', status: 'activa', kind: 'cirugia' },
    ];
    const r = exerciseBlockReasons(ex, base({ injuries }));
    expect(r).toHaveLength(1);
    expect(r[0].message).toContain('(cadera, rodilla)');
    expect(r[0].message.length).toBeGreaterThan(20);
  });
  it('embarazo: bloquea por categoría de alto riesgo sola, o por regla de embarazo sola; sin embarazo no', () => {
    const emb = base({ pregnancy_status: 'embarazada' });
    expect(codes(plyo, emb)).toContain('CONTRA_EMBARAZO');
    expect(codes(mk('c', { name: 'Floor Crunch' }), emb)).toContain('CONTRA_EMBARAZO');
    expect(codes(NEUTRAL, emb)).toEqual([]);
    expect(codes(plyo, base())).not.toContain('CONTRA_EMBARAZO');
    expect(codes(mk('c', { name: 'Floor Crunch' }), base())).toEqual([]);
    expect(exerciseBlockReasons(plyo, emb)[0].message).toMatch(/embarazo/i);
  });
  it('condición médica o 60+ años: solo alto riesgo; antes de 60 y sin condición no', () => {
    expect(codes(plyo, base({ has_medical_condition: true }))).toContain('CONTRA_CONDICION');
    expect(codes(plyo, base({ age: 60 }))).toContain('CONTRA_CONDICION');
    expect(codes(plyo, base({ age: 59 }))).not.toContain('CONTRA_CONDICION');
    expect(codes(plyo, base({ age: null }))).not.toContain('CONTRA_CONDICION');
    expect(codes(plyo, base({ age: undefined }))).not.toContain('CONTRA_CONDICION');
    expect(codes(plyo, base({ has_medical_condition: null }))).not.toContain('CONTRA_CONDICION');
    // con condición, un ejercicio que no es de alto riesgo sigue permitido
    expect(codes(NEUTRAL, base({ has_medical_condition: true, age: 70 }))).toEqual([]);
    expect(codes(mk('c', { name: 'Floor Crunch' }), base({ has_medical_condition: true }))).toEqual([]);
  });
  it('posparto: bloquea por regla de posparto sola o por alto riesgo solo; fuera de posparto no', () => {
    const pp = base({ pregnancy_status: 'posparto' });
    expect(codes(mk('c', { name: 'Floor Crunch' }), pp)).toEqual(['CONTRA_CONDICION']);
    expect(codes(plyo, pp)).toContain('CONTRA_CONDICION');
    expect(codes(mk('c', { movement_pattern: 'flexion_columna' }), pp)).toEqual(['CONTRA_CONDICION']);
    expect(codes(NEUTRAL, pp)).toEqual([]);
    expect(codes(mk('c', { name: 'Floor Crunch' }), base())).toEqual([]);
    expect(codes(mk('c', { name: 'Floor Crunch' }), base({ pregnancy_status: 'embarazada' }))).not.toContain(
      'CONTRA_CONDICION',
    );
  });
});

describe('validatePlan: alternativas, tiempo, recuperación y volumen', () => {
  const ctx = (o: Partial<SafetyContext> = {}): SafetyContext => ({
    injuries: [],
    pregnancy_status: 'no',
    has_medical_condition: false,
    age: 30,
    equipment: ['maquinas', 'mancuernas'],
    level: 1,
    ...o,
  });
  const item = (exercise_id: string, sets = 3, rest_seconds = 60, reps_max = 10): PlanItemLite => ({
    exercise_id,
    sets,
    reps_min: 8,
    reps_max,
    rest_seconds,
  });
  const cat = (...e: Exercise[]) => new Map(e.map((x) => [x.id, x]));
  const find = (f: ReturnType<typeof validatePlan>, code: string) => f.filter((x) => x.code === code);

  describe('alternativas seguras', () => {
    // Persona con condición médica: el ejercicio objetivo es de alto riesgo (pliométrico).
    const target = mk('target', { category: 'plyometrics', primary_muscles: ['quadriceps'], movement_pattern: 'P1' });
    const altSame = mk('z-same', { primary_muscles: ['quadriceps'], movement_pattern: 'P1' }); // tier 0
    const altMuscle = mk('b-muscle', { primary_muscles: ['quadriceps'], movement_pattern: 'P2' }); // tier 1
    const altPattern = mk('a-pattern', { primary_muscles: ['hamstrings'], movement_pattern: 'P1' }); // tier 2
    const unrelated = mk('unrelated', { primary_muscles: ['biceps'], movement_pattern: 'P9' });
    const highRiskAlt = mk('hr', { category: 'plyometrics', primary_muscles: ['quadriceps'], movement_pattern: 'P1' });
    const partner = mk('partner', { name: 'Partner Squat', primary_muscles: ['quadriceps'], movement_pattern: 'P1' });
    const stretching = mk('st', { category: 'stretching', primary_muscles: ['quadriceps'], movement_pattern: 'P1' });
    const cardio = mk('ca', { category: 'cardio', primary_muscles: ['quadriceps'], movement_pattern: 'P1' });
    const needsBarbell = mk('0-barbell', {
      equipment: 'barbell',
      primary_muscles: ['quadriceps'],
      movement_pattern: 'P1',
    }); // tier 0 pero sin equipo
    const c = (...extra: Exercise[]) => cat(target, altSame, altMuscle, altPattern, unrelated, highRiskAlt, ...extra);
    const alts = (m: Map<string, Exercise>, o: Partial<SafetyContext> = {}) =>
      find(
        validatePlan([{ day: 1, items: [item('target')] }], ctx({ has_medical_condition: true, ...o }), m),
        'CONTRA_CONDICION',
      )[0]?.alternatives;

    it('ordena por equipo, luego por cercanía (mismo músculo+patrón, mismo músculo, mismo patrón) y excluye lo no apto', () => {
      expect(alts(c(partner, stretching, cardio))).toEqual(['z-same', 'b-muscle', 'a-pattern']);
    });
    it('un ejercicio sin el equipo disponible va detrás de los que sí se pueden hacer, aunque sea más cercano', () => {
      expect(alts(c(needsBarbell))).toEqual(['z-same', 'b-muscle', 'a-pattern', '0-barbell']);
    });
    it('a igual cercanía y equipo, ordena por id ascendente, y limita a 5', () => {
      const many = ['m3', 'm1', 'm5', 'm2', 'm4', 'm6'].map((id) =>
        mk(id, { primary_muscles: ['quadriceps'], movement_pattern: 'P1' }),
      );
      expect(alts(cat(target, ...many))).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    });
    it('un bloqueo de fuerza no ofrece cardio ni estiramientos', () => {
      expect(alts(cat(target, stretching, cardio))).toEqual([]);
    });
    it('las alternativas respetan la lesión activa de la persona', () => {
      const knee = mk('knee', { primary_muscles: ['quadriceps'], name: 'Zeta Hack Squat', movement_pattern: 'P1' });
      const f = validatePlan(
        [{ day: 1, items: [item('target')] }],
        ctx({ has_medical_condition: true, injuries: [{ body_area: 'rodilla', status: 'activa' }] }),
        cat(target, knee, altPattern),
      );
      for (const x of f.filter((y) => y.alternatives)) expect(x.alternatives).not.toContain('knee');
    });
  });

  describe('TIEMPO', () => {
    const m = cat(mk('a'));
    // 1 serie de 10 reps: (35 + rest)/60 + 1,5 min. Con 10 series el tiempo se ajusta por el descanso.
    const tiempo = (rest: number, o: Partial<SafetyContext> = {}) => {
      const it = item('a', 10, rest);
      const f = validatePlan([{ day: 1, items: [it] }], ctx(o), m);
      return { n: find(f, 'TIEMPO').length, minutes: strengthMinutes(it), f: find(f, 'TIEMPO') };
    };
    it('con session_minutes=60 el tope es 66 min (60 x 1,1) contando 5 de calentamiento', () => {
      const ok = tiempo(319, { session_minutes: 60 }); // 60,5 + 5 = 65,5 < 66
      expect(ok.minutes).toBeCloseTo(60.5, 1);
      expect(ok.n).toBe(0);
      const long = tiempo(345, { session_minutes: 60 }); // 64,8 + 5 > 66
      expect(long.n).toBe(1);
      expect(long.f[0].message).toMatch(/^El día dura unos \d+ min/);
      expect(long.f[0].day).toBe(1);
    });
    it('el calentamiento se SUMA: 63 min de trabajo no caben en 60 + 10 %', () => {
      const r = tiempo(333, { session_minutes: 60 }); // 63,5 + 5 = 68,5
      expect(r.n).toBe(1);
    });
    it('sin session_minutes el tope por defecto es 120 min', () => {
      expect(tiempo(600).n).toBe(0); // 105 + 1,5 + 5 = 111,5 < 120
      expect(tiempo(750).n).toBe(1); // 130,8 + 1,5 + 5 > 120
    });
    it('un día vacío no avisa de tiempo aunque el tope sea ínfimo', () => {
      const f = validatePlan([{ day: 1, items: [] }], ctx({ session_minutes: 1 }), m);
      expect(find(f, 'TIEMPO')).toHaveLength(0);
    });
    it('un ejercicio con series no finitas no oculta el aviso de tiempo del resto del día', () => {
      const bad = { ...item('a'), sets: Number.NaN };
      const f = validatePlan([{ day: 1, items: [item('a', 10, 345), bad] }], ctx({ session_minutes: 60 }), m);
      expect(find(f, 'TIEMPO')).toHaveLength(1);
    });
    it('el estiramiento cuenta 1 min y el cardio 20 min', () => {
      const s = mk('s', { category: 'stretching' });
      const cd = mk('cd', { category: 'cardio' });
      const mm = cat(s, cd);
      // 6 estiramientos = 6 + 5 = 11 min: caben en 10 + 10 % (11,0000001); 7 no.
      const six = validatePlan([{ day: 1, items: Array(6).fill(item('s')) }], ctx({ session_minutes: 10 }), mm);
      const eight = validatePlan([{ day: 1, items: Array(8).fill(item('s')) }], ctx({ session_minutes: 10 }), mm);
      expect(find(six, 'TIEMPO')).toHaveLength(0);
      expect(find(eight, 'TIEMPO')).toHaveLength(1);
      // un cardio (20) + 5 > 22 (session 20 x 1,1)
      const one = validatePlan([{ day: 1, items: [item('cd')] }], ctx({ session_minutes: 20 }), mm);
      expect(find(one, 'TIEMPO')).toHaveLength(1);
      const sixteen = validatePlan([{ day: 1, items: [item('cd')] }], ctx({ session_minutes: 30 }), mm);
      expect(find(sixteen, 'TIEMPO')).toHaveLength(0);
    });
  });

  describe('ORDEN', () => {
    const iso = mk('iso', { mechanic: 'isolation' });
    const comp = mk('comp', { mechanic: 'compound' });
    const stretchIso = mk('si', { mechanic: 'isolation', category: 'stretching' });
    const m = cat(iso, comp, stretchIso);
    it('aislamiento antes de compuesto recomienda reordenar; al revés no', () => {
      expect(find(validatePlan([{ day: 1, items: [item('iso'), item('comp')] }], ctx(), m), 'ORDEN')).toHaveLength(1);
      expect(find(validatePlan([{ day: 1, items: [item('comp'), item('iso')] }], ctx(), m), 'ORDEN')).toHaveLength(0);
      expect(find(validatePlan([{ day: 1, items: [item('iso')] }], ctx(), m), 'ORDEN')).toHaveLength(0);
    });
    it('un estiramiento "aislamiento" al inicio no cuenta como trabajo', () => {
      expect(find(validatePlan([{ day: 1, items: [item('si'), item('comp')] }], ctx(), m), 'ORDEN')).toHaveLength(0);
    });
  });

  describe('RECUPERACION_48H', () => {
    const chest = mk('chest', { primary_muscles: ['chest'] });
    const abs = mk('abs', { primary_muscles: ['abdominals'] });
    const stretch = mk('str', { primary_muscles: ['chest'], category: 'stretching' });
    const m = cat(chest, abs, stretch);
    const rec = (days: { day: number; items: PlanItemLite[] }[]) =>
      find(validatePlan(days, ctx(), m), 'RECUPERACION_48H');
    it('mismo músculo con >=2 series dos días seguidos avisa en el SEGUNDO día', () => {
      const r = rec([
        { day: 1, items: [item('chest', 2)] },
        { day: 2, items: [item('chest', 2)] },
      ]);
      expect(r.map((x) => x.day)).toEqual([2]);
      expect(r[0].message).toContain('chest');
    });
    it('con 1 serie en cualquiera de los dos días no avisa', () => {
      expect(
        rec([
          { day: 1, items: [item('chest', 1)] },
          { day: 2, items: [item('chest', 2)] },
        ]),
      ).toHaveLength(0);
      expect(
        rec([
          { day: 1, items: [item('chest', 2)] },
          { day: 2, items: [item('chest', 1)] },
        ]),
      ).toHaveLength(0);
    });
    it('días no consecutivos no avisan', () => {
      expect(
        rec([
          { day: 1, items: [item('chest', 3)] },
          { day: 3, items: [item('chest', 3)] },
        ]),
      ).toHaveLength(0);
    });
    it('funciona aunque los días vengan desordenados', () => {
      const r = rec([
        { day: 2, items: [item('chest', 3)] },
        { day: 1, items: [item('chest', 3)] },
      ]);
      expect(r.map((x) => x.day)).toEqual([2]);
    });
    it('abdominales (recuperación rápida) y estiramientos no avisan', () => {
      expect(
        rec([
          { day: 1, items: [item('abs', 3)] },
          { day: 2, items: [item('abs', 3)] },
        ]),
      ).toHaveLength(0);
      expect(
        rec([
          { day: 1, items: [item('str', 3)] },
          { day: 2, items: [item('str', 3)] },
        ]),
      ).toHaveLength(0);
    });
    it('varios músculos avisan en orden alfabético', () => {
      const lats = mk('lats', { primary_muscles: ['lats'] });
      const mm = cat(chest, lats);
      const f = find(
        validatePlan(
          [
            { day: 1, items: [item('lats', 2), item('chest', 2)] },
            { day: 2, items: [item('lats', 2), item('chest', 2)] },
          ],
          ctx(),
          mm,
        ),
        'RECUPERACION_48H',
      );
      expect(f.map((x) => (x.message.match(/Entrenas (\S+)/) ?? [])[1])).toEqual(['chest', 'lats']);
    });
  });

  describe('volumen semanal por grupo grande (series principales de pecho)', () => {
    const chest = mk('chest', { primary_muscles: ['chest'] });
    const chestSec = mk('chest2', { primary_muscles: ['biceps'], secondary_muscles: ['chest'] });
    const m = cat(chest, chestSec);
    const vol = (sets: number, o: Partial<SafetyContext> = {}, extra: PlanItemLite[] = []) =>
      validatePlan([{ day: 1, items: [item('chest', sets), ...extra] }], ctx(o), m);
    const has = (f: ReturnType<typeof validatePlan>, code: string) =>
      find(f, code).some((x) => /pecho/.test(x.message));

    it('principiante (6-10): 10 series ok, 11 alto, 6 ok, 5 bajo', () => {
      expect(has(vol(10, { level: 0 }), 'VOLUMEN_ALTO')).toBe(false);
      expect(has(vol(11, { level: 0 }), 'VOLUMEN_ALTO')).toBe(true);
      expect(has(vol(6, { level: 0 }), 'VOLUMEN_BAJO')).toBe(false);
      expect(has(vol(5, { level: 0 }), 'VOLUMEN_BAJO')).toBe(true);
    });
    it('intermedio (10-16): 16 ok, 17 alto, 10 ok, 9 bajo; 14 series no se consideran altas (sueño no se supone malo)', () => {
      expect(has(vol(16), 'VOLUMEN_ALTO')).toBe(false);
      expect(has(vol(17), 'VOLUMEN_ALTO')).toBe(true);
      expect(has(vol(10), 'VOLUMEN_BAJO')).toBe(false);
      expect(has(vol(9), 'VOLUMEN_BAJO')).toBe(true);
      expect(has(vol(14), 'VOLUMEN_ALTO')).toBe(false);
    });
    it('avanzado (12-20): 20 ok, 21 alto, 12 ok, 11 bajo', () => {
      expect(has(vol(20, { level: 2 }), 'VOLUMEN_ALTO')).toBe(false);
      expect(has(vol(21, { level: 2 }), 'VOLUMEN_ALTO')).toBe(true);
      expect(has(vol(12, { level: 2 }), 'VOLUMEN_BAJO')).toBe(false);
      expect(has(vol(11, { level: 2 }), 'VOLUMEN_BAJO')).toBe(true);
    });
    it('con cautela el tope baja a la mitad del rango: intermedio 10-13', () => {
      expect(has(vol(13, { has_medical_condition: true }), 'VOLUMEN_ALTO')).toBe(false);
      expect(has(vol(14, { has_medical_condition: true }), 'VOLUMEN_ALTO')).toBe(true);
      expect(has(vol(14, { age: 65 }), 'VOLUMEN_ALTO')).toBe(true);
      expect(has(vol(14, { pregnancy_status: 'embarazada' }), 'VOLUMEN_ALTO')).toBe(true);
    });
    it('las series de un ejercicio con el músculo como secundario cuentan la mitad', () => {
      // 8 principales + 4 secundarias (=2) = 10 -> no es bajo en intermedio; 8 solas sí
      expect(has(vol(8), 'VOLUMEN_BAJO')).toBe(true);
      expect(has(vol(8, {}, [item('chest2', 4)]), 'VOLUMEN_BAJO')).toBe(false);
    });
    it('los mensajes citan las series y el límite', () => {
      expect(find(vol(17), 'VOLUMEN_ALTO').find((x) => /pecho/.test(x.message))?.message).toBe(
        '17 series semanales de pecho: sobre 16 cuesta recuperarse.',
      );
      expect(find(vol(9), 'VOLUMEN_BAJO').find((x) => /pecho/.test(x.message))?.message).toBe(
        '9 series semanales de pecho: bajo 10 el estímulo es escaso.',
      );
    });
    it('COBERTURA recomienda lo que falta solo si hay trabajo de fuerza; no la da un plan solo de estiramientos', () => {
      const f = vol(10);
      const cov = find(f, 'COBERTURA');
      expect(cov).toHaveLength(1);
      expect(cov[0].message).toBe(
        'Para un plan equilibrado te faltan: espalda, cuadriceps, isquios, gluteos, hombros.',
      );
      expect(find(vol(10, {}, []), 'COBERTURA')[0].message).not.toContain('pecho');
      const st = mk('st', { category: 'stretching', primary_muscles: ['chest'] });
      expect(find(validatePlan([{ day: 1, items: [item('st')] }], ctx(), cat(st)), 'COBERTURA')).toHaveLength(0);
    });
  });
});

describe('autorización de un profesional (clearances) en validatePlan', () => {
  const rope = mk('rope', { name: 'Rope Climb', primary_muscles: ['lats'] });
  const days = [{ day: 1, items: [{ exercise_id: 'rope', sets: 3, reps_min: 5, reps_max: 8, rest_seconds: 90 }] }];
  const cat = new Map([['rope', rope]]);
  const ctx = (o: Partial<SafetyContext> = {}): SafetyContext => ({
    injuries: [],
    pregnancy_status: 'embarazada',
    equipment: [],
    level: 1,
    ...o,
  });

  it('sin autorización: bloqueo CONTRA_EMBARAZO', () => {
    const f = validatePlan(days, ctx(), cat);
    expect(f.filter((x) => x.level === 'bloqueo').map((x) => x.code)).toEqual(['CONTRA_EMBARAZO']);
  });

  it('autorizado: el bloqueo pasa a una advertencia AUTORIZADO_PROFESIONAL con el motivo original', () => {
    const f = validatePlan(days, ctx({ clearances: new Set(['rope']) }), cat);
    expect(f.some((x) => x.level === 'bloqueo')).toBe(false);
    const a = f.find((x) => x.code === 'AUTORIZADO_PROFESIONAL')!;
    expect(a).toMatchObject({ level: 'advertencia', exercise_id: 'rope', day: 1 });
    expect(a.message).toContain('Autorizado por tu profesional');
    expect(a.message).toContain('embarazo');
  });

  it('la autorización de otro ejercicio no cambia nada', () => {
    const f = validatePlan(days, ctx({ clearances: new Set(['otro']) }), cat);
    expect(f.some((x) => x.code === 'CONTRA_EMBARAZO' && x.level === 'bloqueo')).toBe(true);
  });

  it('autorizar no tapa los errores de datos ni un ejercicio inexistente', () => {
    const bad = [{ day: 1, items: [{ exercise_id: 'rope', sets: 99, reps_min: 5, reps_max: 8, rest_seconds: 90 }] }];
    const f = validatePlan(bad, ctx({ clearances: new Set(['rope', 'x']) }), cat);
    expect(f.some((x) => x.code === 'RANGO_INVALIDO' && x.level === 'bloqueo')).toBe(true);
    const unknown = [{ day: 1, items: [{ exercise_id: 'x', sets: 3, reps_min: 5, reps_max: 8, rest_seconds: 90 }] }];
    expect(
      validatePlan(unknown, ctx({ clearances: new Set(['x']) }), cat).some((x) => x.code === 'EJERCICIO_DESCONOCIDO'),
    ).toBe(true);
  });

  it('exerciseBlockReasons (alternativas y generador) no conoce las autorizaciones', () => {
    expect(exerciseBlockReasons(rope, ctx({ clearances: new Set(['rope']) })).map((r) => r.code)).toEqual([
      'CONTRA_EMBARAZO',
    ]);
  });
});
