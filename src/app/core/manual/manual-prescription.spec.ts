import { parseStoredPrescription, withPrescription } from '../engine/prescription-io';
import type { Exercise, HealthProfile } from '../models';
import { MAX_DROPS_PER_SESSION, rirTarget } from '../prescription/set-plan';
import { buildAthleteProfile } from '../routine/athlete-profile';
import { ctxFor, roleOf } from '../routine/prescription';
import { moveMuscle, type PlanDay, type PlanItem } from './manual-plan';
import {
  MAX_NOTES_LENGTH,
  canActivateDrop,
  defaultRirFor,
  dropCount,
  effectiveRir,
  supportsRir,
  toManualExercise,
  withDropRoom,
} from './manual-prescription';

const ex = (name: string, primary: string[], o: Partial<Exercise> = {}): Exercise => ({
  id: name,
  name,
  category: 'strength',
  level: 'beginner',
  force_type: 'push',
  mechanic: 'isolation',
  equipment: 'machine',
  primary_muscles: primary,
  secondary_muscles: [],
  instructions: [],
  images: [],
  ...o,
});

const item = (e: Exercise, o: Partial<PlanItem> = {}): PlanItem => ({
  exercise: e,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  notes: null,
  recommended: { sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90 },
  ...o,
});

const profile = (o: Partial<HealthProfile> = {}) =>
  buildAthleteProfile(
    {
      experience: 'intermedio',
      days_per_week: 3,
      session_minutes: 60,
      goal: 'ganar_musculo',
      training_styles: ['musculacion'],
      last_trained: 'actualmente',
      ...o,
    } as HealthProfile,
    [],
    30,
    null,
  );

const fly = ex('Butterfly', ['chest']);
const press = ex('Leverage Chest Press', ['chest'], { mechanic: 'compound' });
const walk = ex('Walking, Treadmill', ['quadriceps'], { category: 'cardio', equipment: 'machine' });

describe('prescripción del creador manual', () => {
  it('el RIR por defecto es el mismo que asigna el generador según el rol', () => {
    const p = profile();
    for (const e of [fly, press]) {
      const it = item(e);
      const generator = rirTarget(ctxFor(e, p, it))[0];
      expect(defaultRirFor(it, p)).toBe(generator);
      expect(effectiveRir(it, p)).toBe(generator);
    }
    // El rol cambia el valor: el compuesto principal/secundario no tiene el mismo RIR que el aislamiento.
    expect(roleOf(fly)).toBe('aislamiento');
    expect(roleOf(press)).toBe('compuesto_principal');
    expect(defaultRirFor(item(press), p)).not.toBe(defaultRirFor(item(fly), p));
  });

  it('con cautela el RIR por defecto nunca baja de 2 (R-04)', () => {
    const p = profile({ has_medical_condition: true } as Partial<HealthProfile>);
    expect(defaultRirFor(item(fly), p)).toBeGreaterThanOrEqual(2);
  });

  it('el RIR elegido llega al set_plan, a rir_target y a rir_min/rir_max', () => {
    const out = toManualExercise(item(fly, { rir: 3 }), profile());
    expect(out.set_plan?.filter((s) => s.kind === 'efectiva').map((s) => s.rir)).toEqual([3, 3, 3]);
    expect(out.rir_target).toEqual([3, 3]);
    expect([out.rir_min, out.rir_max]).toEqual([3, 3]);
  });

  it('un RIR fuera de 0-4 se acota', () => {
    const p = profile();
    expect(effectiveRir(item(fly, { rir: 9 }), p)).toBe(4);
    expect(effectiveRir(item(fly, { rir: -2 }), p)).toBe(0);
  });

  it('sin elección conserva el rango del generador', () => {
    const p = profile();
    const out = toManualExercise(item(fly), p);
    expect(out.rir_target).toEqual(rirTarget(ctxFor(fly, p, item(fly))));
    expect(out.set_plan?.[0].rir).toBe(out.rir_target?.[0]);
  });

  it('arma las series efectivas con reps, descanso y volumen; sin drop no hay serie drop', () => {
    const out = toManualExercise(
      item(fly, { sets: 4, reps_min: 10, reps_max: 15, rest_seconds: 75, rir: 1 }),
      profile(),
    );
    expect(out.set_plan).toHaveLength(4);
    expect(out.set_plan?.every((s) => s.kind === 'efectiva' && s.counts_as_volume && s.rest_sec === 75)).toBe(true);
    expect(out.set_plan?.[0].reps).toEqual([10, 15]);
    expect(out.rule_ids).toEqual(['R-04', 'R-07']);
  });

  it('con drop set agrega la serie drop al final y no cuenta como volumen', () => {
    const out = toManualExercise(item(fly, { rir: 1, drop: true }), profile());
    expect(out.set_plan).toHaveLength(4);
    expect(out.set_plan?.[3]).toEqual({
      kind: 'drop',
      reps: [6, 12],
      rir: 1,
      load_pct: 0.75,
      rest_sec: 0,
      counts_as_volume: false,
    });
    expect(out.set_plan?.filter((s) => s.counts_as_volume)).toHaveLength(3);
    expect(out.rule_ids).toContain('R-08');
  });

  it('el drop manual no depende del equipo (peso corporal también)', () => {
    const bw = ex('Push-up', ['chest'], { equipment: 'body only' });
    expect(toManualExercise(item(bw, { drop: true }), profile()).set_plan?.at(-1)?.kind).toBe('drop');
  });

  it('las notas se recortan, se limitan a 300 caracteres y el vacío queda en null', () => {
    const p = profile();
    expect(toManualExercise(item(fly, { notes: '  pausa 1 s  ' }), p).notes).toBe('pausa 1 s');
    expect(toManualExercise(item(fly, { notes: 'x'.repeat(500) }), p).notes).toHaveLength(MAX_NOTES_LENGTH);
    expect(toManualExercise(item(fly, { notes: '   ' }), p).notes).toBeNull();
  });

  it('cardio y trabajo por tiempo no llevan RIR ni drop set', () => {
    const p = profile();
    const it = item(walk, { sets: 1, reps_min: 1, reps_max: 1, rir: 3, drop: true });
    expect(supportsRir(it)).toBe(false);
    const out = toManualExercise(it, p);
    expect(out.set_plan?.map((s) => [s.kind, s.rir])).toEqual([['efectiva', null]]);
    expect(out.rir_min).toBeNull();
    expect(out.rir_target).toEqual([0, 0]);
  });

  it('viaje redondo: armar -> serializar -> parseStoredPrescription conserva el set_plan', () => {
    const out = toManualExercise(item(fly, { rir: 2, drop: true, notes: 'ok' }), profile());
    const wire = JSON.parse(JSON.stringify(withPrescription(out).prescription));
    const parsed = parseStoredPrescription(wire);
    expect(parsed).not.toBeNull();
    expect(parsed?.set_plan).toEqual(out.set_plan);
    expect(parsed?.role).toBe('aislamiento');
    expect(parsed?.rir_target).toEqual([2, 2]);
    expect(parsed?.engine_version).toBeTruthy();
  });

  it('viaje redondo también sin RIR (cardio)', () => {
    const out = toManualExercise(item(walk, { sets: 1, reps_min: 1, reps_max: 1 }), profile());
    const parsed = parseStoredPrescription(JSON.parse(JSON.stringify(withPrescription(out).prescription)));
    expect(parsed?.set_plan).toEqual(out.set_plan);
  });
});

describe('tope de drop sets por día', () => {
  const day = (...drops: boolean[]): PlanDay => drops.map((d, i) => item(ex(`E${i}`, ['chest']), { drop: d }));

  it('usa MAX_DROPS_PER_SESSION: con 2 activos no deja activar un tercero', () => {
    expect(MAX_DROPS_PER_SESSION).toBe(2);
    const d = day(true, true, false);
    expect(dropCount(d)).toBe(2);
    expect(canActivateDrop(d, d[2])).toBe(false);
    expect(canActivateDrop(d, d[0])).toBe(true); // el que ya está activo puede mantenerse
    expect(canActivateDrop(day(true, false, false), day(true, false, false)[1])).toBe(true);
  });

  it('withDropRoom: los drops del día de destino tienen prioridad y los que llegan de más se apagan', () => {
    const dest = day(true, false);
    const arriving = day(true, true);
    const out = withDropRoom(dest, arriving);
    expect(out.map((i) => i.drop)).toEqual([true, false]);
    expect(withDropRoom(day(false), arriving).map((i) => i.drop)).toEqual([true, true]);
  });

  it('moveMuscle respeta el tope en el día de destino', () => {
    const a = item(ex('A', ['chest']), { drop: true });
    const b = item(ex('B', ['chest']), { drop: true });
    const c = item(ex('C', ['back']), { drop: true });
    const d = item(ex('D', ['back']), { drop: true });
    const moved = moveMuscle(
      [
        [a, b],
        [c, d],
      ],
      0,
      1,
      'chest',
    );
    expect(dropCount(moved[1])).toBe(MAX_DROPS_PER_SESSION);
    expect(moved[0]).toHaveLength(0);
    expect(moved[1].filter((i) => i.exercise.primary_muscles.includes('chest')).every((i) => i.drop === false)).toBe(
      true,
    );
  });

  describe('drop sets que ya no se pueden aplicar', () => {
    const fixed = (name: string) => item(ex(name, ['chest']), { reps_min: 1, reps_max: 1, drop: true });

    it('dropCount solo cuenta los ítems que soportan drop', () => {
      const d: PlanDay = [item(fly, { drop: true }), fixed('Isométrico')];
      expect(dropCount(d)).toBe(1);
    });

    it('un ítem 1-1 con drop:true no gasta el cupo de la sesión', () => {
      const d: PlanDay = [fixed('A'), fixed('B'), item(fly, { drop: false })];
      expect(canActivateDrop(d, d[2])).toBe(true);
    });

    it('withDropRoom: un ítem que no soporta drop no consume cupo y llega con drop:false', () => {
      const out = withDropRoom([], [fixed('A'), item(fly, { drop: true })]);
      expect(out.map((i) => i.drop)).toEqual([false, true]);
    });
  });

  it('las notas con emoji en el borde no dejan un surrogate suelto', () => {
    const notes = 'a'.repeat(MAX_NOTES_LENGTH - 1) + '💪💪';
    const out = toManualExercise(item(fly, { notes }), profile()).notes ?? '';
    expect(out.length).toBeLessThanOrEqual(MAX_NOTES_LENGTH);
    expect(/[\ud800-\udbff](?![\udc00-\udfff])/.test(out)).toBe(false);
  });
});
