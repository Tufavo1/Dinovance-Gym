import { PLACE_PRESETS } from '../equipment';
import type { Exercise, HealthProfile, InjuryRecord } from '../models';
import { allowedExerciseIds } from '../routine/generator';
import { AREA_MUSCLES } from '../safety/contraindications';
import { SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import { SYNTHETIC_PROFILES } from '../testing/synthetic-profiles';
import { exerciseAvailability, type AvailabilityContext } from './availability';

const GYM = PLACE_PRESETS['otro_gimnasio'];

const mk = (name: string, o: Partial<Exercise> = {}): Exercise => ({
  id: name.replace(/[^A-Za-z0-9]+/g, '_'),
  name,
  category: 'strength',
  level: 'beginner',
  force_type: 'push',
  mechanic: 'compound',
  equipment: 'barbell',
  primary_muscles: ['chest'],
  secondary_muscles: [],
  instructions: [],
  images: [],
  ...o,
});

const health = (o: Partial<HealthProfile> = {}): HealthProfile => ({
  ...SYNTHETIC_PROFILES[2].health,
  experience: 'avanzado',
  last_trained: 'actualmente',
  goal: 'ganar_musculo',
  secondary_goals: [],
  ...o,
});
const injury = (body_area: string, status = 'activa'): InjuryRecord => ({
  id: `i-${body_area}`,
  body_area,
  kind: 'lesion',
  status,
  year: null,
  description: null,
});
const ctx = (o: Partial<AvailabilityContext> = {}): AvailabilityContext => ({
  health: health(),
  injuries: [],
  age: 30,
  gear: GYM,
  areaMuscles: AREA_MUSCLES,
  ...o,
});

describe('exerciseAvailability', () => {
  it('un ejercicio normal con el equipo marcado está disponible', () => {
    expect(exerciseAvailability(mk('Barbell Curl', { equipment: 'barbell' }), ctx())).toEqual({
      status: 'disponible',
      reasons: [],
    });
  });

  it('nivel: "Retomar" oculta ejercicios intermedios, pero se ven con aviso y motivo', () => {
    const ex = mk('Weighted Pull Ups', { level: 'intermediate' });
    const r = exerciseAvailability(
      ex,
      ctx({ health: health({ secondary_goals: ['retomar'] }), gear: [...GYM, 'barra_dominadas'] }),
    );
    expect(r.status).toBe('aviso');
    expect(r.reasons[0].kind).toBe('nivel');
    expect(r.reasons[0].text).toContain('estás en modo retomar');
  });

  it('nivel: más de 6 meses sin entrenar y experiencia distinta de avanzado', () => {
    const exp = mk('Front Barbell Squat', { level: 'expert' });
    const long = exerciseAvailability(exp, ctx({ health: health({ last_trained: 'mas_6_meses' }) }));
    expect(long.reasons.find((x) => x.kind === 'nivel')?.text).toContain('más de 6 meses');
    const mid = exerciseAvailability(exp, ctx({ health: health({ experience: 'intermedio' }) }));
    expect(mid.status).toBe('aviso');
    expect(mid.reasons[0].text).toBe('Nivel avanzado: tu experiencia es intermedio');
  });

  it('equipo: indica qué falta con su nombre', () => {
    const ex = mk('Ring Dips', { level: 'beginner', equipment: 'other' });
    const r = exerciseAvailability(ex, ctx());
    expect(r.status).toBe('aviso');
    expect(r.reasons).toEqual([{ kind: 'equipo', text: 'Falta: anillas o trx', gear: ['anillas'] }]);
    expect(exerciseAvailability(ex, ctx({ gear: [...GYM, 'anillas'] })).status).toBe('disponible');
  });

  it('salud: una lesión activa bloquea con motivo corto; una recuperada no', () => {
    const ex = mk('Barbell Shoulder Press', { primary_muscles: ['shoulders'] });
    const blocked = exerciseAvailability(ex, ctx({ injuries: [injury('hombro')] }));
    expect(blocked.status).toBe('bloqueado');
    expect(blocked.reasons[0]).toMatchObject({ kind: 'salud', text: 'No recomendado por tu lesión de hombro' });
    expect(exerciseAvailability(ex, ctx({ injuries: [injury('hombro', 'recuperada')] })).status).toBe('disponible');
  });

  it('autorización del profesional: el bloqueo por salud pasa a aviso con el motivo original; sin ella sigue bloqueado', () => {
    const ex = mk('Barbell Shoulder Press', { primary_muscles: ['shoulders'] });
    const base = ctx({ injuries: [injury('hombro')] });
    expect(exerciseAvailability(ex, base).status).toBe('bloqueado');
    expect(exerciseAvailability(ex, { ...base, clearances: new Set(['otro']) }).status).toBe('bloqueado');
    const ok = exerciseAvailability(ex, { ...base, clearances: new Set([ex.id]) });
    expect(ok.status).toBe('aviso');
    expect(ok.reasons[0]).toMatchObject({ kind: 'salud', text: 'Autorizado por tu profesional' });
    expect(ok.reasons[0].detail).toContain('lesión de hombro');
  });

  it('la autorización no inventa avisos: un ejercicio sin bloqueo sigue disponible', () => {
    const ex = mk('Barbell Curl');
    expect(exerciseAvailability(ex, { ...ctx(), clearances: new Set([ex.id]) }).status).toBe('disponible');
  });

  it('embarazo: bloquea lo que el motor bloquea', () => {
    const ex = mk('Box Jump', { category: 'plyometrics', equipment: 'body only', level: 'beginner' });
    const r = exerciseAvailability(
      ex,
      ctx({ health: health({ pregnancy_status: 'embarazada' }), gear: [...GYM, 'cajon'] }),
    );
    expect(r.status).toBe('bloqueado');
    expect(r.reasons.map((x) => x.kind)).toContain('embarazo');
  });

  it('salud pesa más que nivel y equipo: sigue bloqueado y conserva todos los motivos', () => {
    const ex = mk('Ring Dips', { level: 'expert', equipment: 'other', primary_muscles: ['shoulders'] });
    const r = exerciseAvailability(
      ex,
      ctx({ health: health({ experience: 'intermedio' }), injuries: [injury('hombro')] }),
    );
    expect(r.status).toBe('bloqueado');
    expect(r.reasons.map((x) => x.kind)).toEqual(['salud', 'nivel', 'equipo']);
  });

  it('contraindicación manual del catálogo', () => {
    const ex = mk('Odd Press');
    const r = exerciseAvailability(
      ex,
      ctx({
        injuries: [injury('codo')],
        exerciseContraindications: [{ exercise_id: ex.id, body_area: 'codo', severity: 'evitar' }],
      }),
    );
    expect(r.status).toBe('bloqueado');
  });

  it('"no me gusta" es un aviso, no un bloqueo', () => {
    const ex = mk('Barbell Curl');
    expect(exerciseAvailability(ex, ctx({ avoid: [ex.id] })).status).toBe('aviso');
  });

  it('es determinista y no modifica la entrada', () => {
    const ex = mk('Weighted Pull Ups', { level: 'intermediate' });
    const c = ctx({ health: health({ secondary_goals: ['retomar'] }) });
    const before = JSON.stringify([ex, c]);
    expect(exerciseAvailability(ex, c)).toEqual(exerciseAvailability(ex, c));
    expect(JSON.stringify([ex, c])).toBe(before);
  });
});

describe('exerciseAvailability coincide con el generador (propiedad)', () => {
  it('lo que el generador permite está "disponible"; lo que descarta nunca lo es', () => {
    for (const sp of SYNTHETIC_PROFILES) {
      const allowed = allowedExerciseIds({
        exercises: SYNTHETIC_CATALOG,
        areaMuscles: AREA_MUSCLES,
        manualContra: [],
        health: sp.health,
        injuries: sp.injuries,
        place: sp.place,
        gear: sp.gear,
        age: sp.age,
        gender: sp.gender,
        seed: 's',
      });
      for (const ex of SYNTHETIC_CATALOG) {
        const a = exerciseAvailability(ex, {
          health: sp.health,
          injuries: sp.injuries,
          age: sp.age,
          gender: sp.gender,
          gear: sp.gear,
          areaMuscles: AREA_MUSCLES,
        });
        const inPool = allowed.has(ex.id);
        // El generador filtra además por modalidad/estilo (categorías) y por NOT_FOR_ROUTINE: solo se compara
        // el sentido seguro de la implicación y la ausencia de bloqueos en lo permitido.
        if (inPool) expect(a.status, `${sp.id} ${ex.name}`).toBe('disponible');
        if (a.status !== 'disponible') expect(inPool, `${sp.id} ${ex.name}`).toBe(false);
      }
    }
  });
});
