import type { GuestCatalog, GuestPublication } from '../guest-data.service';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import {
  GUEST_ANSWERS_DEFAULT,
  buildGuestRoutine,
  evaluateGuestSource,
  guestHealth,
  guestInjuries,
  type GuestAnswers,
} from './guest-profile';

const CATALOG: GuestCatalog = {
  exercises: SYNTHETIC_CATALOG,
  areaMuscles: SYNTHETIC_AREA_MUSCLES,
  contraindications: [],
};
const LEG_EXT = 'Leg_Extensions';
const CURL = 'Barbell_Curl';

const item = (exercise_id: string) => ({
  exercise_id,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
});

function publication(ids: string[], extra: Partial<GuestPublication['payload']> = {}): GuestPublication {
  return {
    id: 'pub-1',
    name: 'Rutina de prueba',
    description: '',
    require_effort: false,
    published_at: '2026-01-01',
    payload: {
      goal: 'salud_general',
      days_per_week: 1,
      place: 'otro_gimnasio',
      days: [{ day_index: 1, name: 'Día A', exercises: ids.map(item) }],
      ...extra,
    },
  };
}

const answers = (o: Partial<GuestAnswers> = {}): GuestAnswers => ({
  ...GUEST_ANSWERS_DEFAULT,
  experience: 'intermedio',
  place: 'otro_gimnasio',
  ...o,
});

describe('perfil temporal del invitado', () => {
  it('convierte el cuestionario en el mismo perfil y lesiones que usa un registrado', () => {
    const a = answers({ injuryAreas: ['rodilla'], pregnancy: 'embarazada' });
    expect(guestHealth(a).experience).toBe('intermedio');
    expect(guestHealth(a).pregnancy_status).toBe('embarazada');
    expect(guestInjuries(a)).toEqual([expect.objectContaining({ body_area: 'rodilla', status: 'activa' })]);
  });
});

describe('buildGuestRoutine: misma validación de seguridad que un registrado', () => {
  it('sin lesión incluye todos los ejercicios', () => {
    const b = buildGuestRoutine({ kind: 'comunidad', publication: publication([LEG_EXT, CURL]) }, CATALOG, answers());
    expect(b.omitted).toEqual([]);
    expect(b.routine.routine_days[0].routine_exercises.map((e) => e.exercise_id)).toEqual([LEG_EXT, CURL]);
  });

  it('con lesión de rodilla deja fuera el ejercicio contraindicado y conserva el resto', () => {
    const b = buildGuestRoutine(
      { kind: 'comunidad', publication: publication([LEG_EXT, CURL]) },
      CATALOG,
      answers({ injuryAreas: ['rodilla'] }),
    );
    expect(b.omitted).toEqual([LEG_EXT]);
    expect(b.routine.routine_days[0].routine_exercises.map((e) => e.exercise_id)).toEqual([CURL]);
  });

  it('un ejercicio que no está en el catálogo de invitado se omite y se informa', () => {
    const b = buildGuestRoutine(
      { kind: 'comunidad', publication: publication(['propio-123', CURL]) },
      CATALOG,
      answers(),
    );
    expect(b.unknown).toEqual(['propio-123']);
    expect(b.routine.routine_days[0].routine_exercises.map((e) => e.exercise_id)).toEqual([CURL]);
  });

  it('un día que queda vacío no se ofrece', () => {
    const p = publication([LEG_EXT]);
    const b = buildGuestRoutine({ kind: 'comunidad', publication: p }, CATALOG, answers({ injuryAreas: ['rodilla'] }));
    expect(b.routine.routine_days).toEqual([]);
  });
});

describe('evaluateGuestSource: misma evaluación que la comunidad de los registrados', () => {
  it('rutina sin problemas: recomendable', () => {
    const r = evaluateGuestSource(
      { kind: 'comunidad', publication: publication([CURL, 'Hammer_Curls']) },
      CATALOG,
      answers(),
    );
    expect(r.verdict).toBe('recomendable');
  });

  it('rutina con un ejercicio contraindicado para rodilla: no es recomendable y dice por qué', () => {
    const r = evaluateGuestSource(
      { kind: 'comunidad', publication: publication([LEG_EXT]) },
      CATALOG,
      answers({ injuryAreas: ['rodilla'] }),
    );
    expect(r.verdict).toBe('no_recomendable');
    expect(r.blocked.map((b) => b.exerciseId)).toEqual([LEG_EXT]);
    expect(r.reasons.some((x) => x.kind === 'seguridad')).toBe(true);
  });
});
