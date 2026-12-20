import { PLACE_PRESETS } from '../equipment';
import type { Exercise, HealthProfile, InjuryRecord } from '../models';
import { SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import { SYNTHETIC_PROFILES } from '../testing/synthetic-profiles';
import { assessCompatibility, type CompatItem, type CompatRoutine, type CompatViewer } from './compatibility';

const CATALOG = new Map<string, Exercise>(SYNTHETIC_CATALOG.map((e) => [e.id, e]));
const GYM = PLACE_PRESETS['otro_gimnasio'];
const idOf = (n: string) => SYNTHETIC_CATALOG.find((e) => e.name === n)!.id;
const item = (name: string, o: Partial<CompatItem> = {}): CompatItem => ({
  exercise_id: idOf(name),
  sets: 3,
  reps_min: 10,
  reps_max: 12,
  rest_seconds: 90,
  rir_target: [2, 3],
  ...o,
});
const routine = (...days: CompatItem[][]): CompatRoutine => ({
  days: days.map((exercises, i) => ({ day_index: i + 1, exercises })),
});
const health = (o: Partial<HealthProfile> = {}): HealthProfile => ({
  ...SYNTHETIC_PROFILES[2].health,
  experience: 'intermedio',
  session_minutes: 90,
  ...o,
});
const injury = (body_area: string): InjuryRecord => ({
  id: 'i',
  body_area,
  kind: 'lesion',
  status: 'activa',
  year: null,
  description: null,
});
const viewer = (o: Partial<CompatViewer> = {}): CompatViewer => ({
  profile: health(),
  injuries: [],
  gear: GYM,
  age: 30,
  ...o,
});
const assess = (r: CompatRoutine, v: CompatViewer, creator?: Parameters<typeof assessCompatibility>[0]['creator']) =>
  assessCompatibility({ routine: r, viewer: v, creator, catalogById: CATALOG });

const SIMPLE = routine([item('Dumbbell Bench Press'), item('Wide-Grip Lat Pulldown'), item('Barbell Curl')]);

describe('assessCompatibility', () => {
  it('rutina simple, sin diferencias: recomendable', () => {
    const r = assess(SIMPLE, viewer());
    expect(r).toEqual({ verdict: 'recomendable', reasons: [], blocked: [], missingGear: [], differences: [] });
  });

  it('un ejercicio bloqueado por lesión: con ajustes y lo lista con su motivo', () => {
    const r = assess(
      routine(
        [item('Dumbbell Bench Press'), item('Wide-Grip Lat Pulldown'), item('Barbell Curl'), item('Leg Extensions')],
        [item('Hack Squat'), item('Leg Extensions'), item('Bodyweight Squat'), item('Cable Crunch')],
      ),
      viewer({ injuries: [injury('rodilla')] }),
    );
    expect(r.blocked.length).toBeGreaterThan(0);
    for (const b of r.blocked) expect(b.reason).toContain('rodilla');
    expect(r.verdict === 'con_ajustes' || r.verdict === 'no_recomendable').toBe(true);
  });

  it('más de 30% bloqueado o un día completo bloqueado: no recomendable', () => {
    const legs = routine([item('Hack Squat'), item('Leg Extensions'), item('Bodyweight Squat')]);
    const r = assess(legs, viewer({ injuries: [injury('rodilla')] }));
    expect(r.verdict).toBe('no_recomendable');
    expect(r.reasons.some((x) => x.kind === 'seguridad')).toBe(true);
  });

  it('embarazo: lo que el motor bloquea cuenta como seguridad', () => {
    const jump = SYNTHETIC_CATALOG.find((e) => e.category === 'plyometrics');
    if (!jump) return;
    const r = assess(
      routine([{ ...item('Dumbbell Bench Press'), exercise_id: jump.id }]),
      viewer({ profile: health({ pregnancy_status: 'embarazada' }) }),
    );
    expect(r.verdict).not.toBe('recomendable');
  });

  it('posparto: si el creador no mostró esa etapa, hay una diferencia con texto suave; si coincide, no', () => {
    const v = viewer({ profile: health({ pregnancy_status: 'posparto' }) });
    const r = assess(SIMPLE, v, { alias: 'Ana' });
    const d = r.differences.find((x) => x.field === 'embarazo');
    expect(d?.text).toContain('posparto');
    expect(d?.creator).toBe('no');
    expect(
      assess(SIMPLE, v, { alias: 'Ana', embarazo: 'posparto' }).differences.some((x) => x.field === 'embarazo'),
    ).toBe(false);
    expect(
      assess(SIMPLE, v, { alias: 'Ana', embarazo: 'embarazada' }).differences.some((x) => x.field === 'embarazo'),
    ).toBe(true);
  });

  it('principiante ante una rutina avanzada con RIR 0-1 y drop sets: con ajustes y texto de nivel', () => {
    const hard = routine([
      item('Dumbbell Bench Press', {
        rir_target: [0, 1],
        set_plan: [{ kind: 'drop', reps: [6, 12], rir: 1, rest_sec: 0, counts_as_volume: false }],
      }),
      item('Barbell Curl', { rir_target: [0, 1] }),
    ]);
    const r = assess(hard, viewer({ profile: health({ experience: 'principiante' }) }));
    expect(r.verdict).toBe('con_ajustes');
    expect(r.reasons.find((x) => x.kind === 'nivel')?.text).toContain('nivel avanzado');
    expect(r.reasons.find((x) => x.kind === 'nivel')?.text).toContain('RIR 0-1');
    const basic = assess(hard, viewer({ profile: health({ experience: 'principiante' }), trainingMode: 'basico' }));
    expect(basic.reasons.find((x) => x.kind === 'nivel')?.text).not.toContain('RIR');
  });

  it('menos tiempo por sesión que el estimado: con ajustes y sugiere adaptar por tiempo', () => {
    const r = assess(SIMPLE, viewer({ sessionMinutes: 15 }));
    expect(r.verdict).toBe('con_ajustes');
    expect(r.reasons.find((x) => x.kind === 'tiempo')?.text).toContain('adaptar por tiempo');
  });

  it('equipo faltante: con ajustes y lo lista', () => {
    const r = assess(SIMPLE, viewer({ gear: ['mancuernas'] }));
    expect(r.verdict).toBe('con_ajustes');
    expect(r.missingGear.length).toBeGreaterThan(0);
  });

  it('diferencias con el creador: peso, nivel y lesiones, con texto', () => {
    const r = assess(SIMPLE, viewer({ weightKg: 60, injuries: [injury('hombro')] }), {
      alias: 'Ana',
      peso_kg: '90-94',
      nivel: 'avanzado',
      lesiones: [],
    });
    const fields = r.differences.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['peso', 'nivel', 'lesiones']));
    expect(r.differences.find((d) => d.field === 'peso')!.text).toContain('Ana pesa unos 90-94 kg y tú 60 kg');
    expect(r.verdict).not.toBe('recomendable');
  });

  it('un peso parecido no es una diferencia (se compara el punto medio del rango)', () => {
    const r = assess(SIMPLE, viewer({ weightKg: 78 }), { peso_kg: '80-84' });
    expect(r.differences.find((d) => d.field === 'peso')).toBeUndefined();
    expect(
      assess(SIMPLE, viewer({ weightKg: 78 }), { peso_kg: 80 }).differences.find((d) => d.field === 'peso'),
    ).toBeUndefined();
  });

  it('el peso en rango: 82 de punto medio contra 70 supera el 15 %', () => {
    const r = assess(SIMPLE, viewer({ weightKg: 70 }), { peso_kg: '80-84' });
    expect(r.differences.find((d) => d.field === 'peso')).toMatchObject({ creator: '80-84 kg', viewer: '70 kg' });
  });

  it('la edad en rango se compara por el punto medio y el texto es aproximado', () => {
    const r = assess(SIMPLE, viewer({ age: 20 }), { edad: '40-44' });
    const d = r.differences.find((x) => x.field === 'edad')!;
    expect(d.creator).toBe('40-44 años');
    expect(d.text).toContain('Hay unos 22 años de diferencia');
    expect(
      assess(SIMPLE, viewer({ age: 38 }), { edad: '40-44' }).differences.find((x) => x.field === 'edad'),
    ).toBeUndefined();
  });

  it('un rango ilegible no inventa diferencias', () => {
    const r = assess(SIMPLE, viewer({ weightKg: 70, age: 20 }), { peso_kg: 'mucho', edad: '??' });
    expect(r.differences.find((x) => x.field === 'peso' || x.field === 'edad')).toBeUndefined();
  });

  it('es determinista y no modifica la entrada', () => {
    const v = viewer({ injuries: [injury('hombro')] });
    const before = JSON.stringify([SIMPLE, v]);
    expect(assess(SIMPLE, v, { peso_kg: 90 })).toEqual(assess(SIMPLE, v, { peso_kg: 90 }));
    expect(JSON.stringify([SIMPLE, v])).toBe(before);
  });
});
