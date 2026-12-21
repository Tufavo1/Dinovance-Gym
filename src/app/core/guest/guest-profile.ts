/**
 * Perfil TEMPORAL del modo invitado y armado de su rutina. TypeScript puro: nada de almacenamiento ni de red.
 *
 * No hay lógica de seguridad propia: el perfil se convierte en el mismo `HealthProfile` y `InjuryRecord` que usa un
 * registrado, y cada ejercicio se evalúa con `exerciseAvailability` (el punto de verdad que ya usan la compatibilidad
 * de la comunidad, las plantillas y el creador manual, que a su vez usa el núcleo compartido de `safety/`).
 */
import { exerciseAvailability, type AvailabilityContext } from '../catalog/availability';
import { PLACE_PRESETS } from '../equipment';
import { toStoredPrescription } from '../engine/prescription-io';
import type { GuestCatalog, GuestPublication } from '../guest-data.service';
import { templateToRoutine, type RoutineTemplate } from '../library/templates';
import {
  assessCompatibility,
  type CompatRoutine,
  type CompatViewer,
  type CompatibilityResult,
} from '../library/compatibility';
import type { HealthProfile, InjuryRecord } from '../models';
import { buildAthleteProfile } from '../routine/athlete-profile';
import type { GeneratedExercise } from '../routine/generator';
import type { StoredDay, StoredExercise, StoredRoutine } from '../routine.service';

/** Respuestas del cuestionario temporal. Solo viven en memoria. */
export interface GuestAnswers {
  /** Valor de EXPERIENCE_OPTIONS. */
  experience: string;
  /** Zonas con lesión activa (códigos de BODY_AREA_OPTIONS). */
  injuryAreas: string[];
  /** Valor de PREGNANCY_OPTIONS. */
  pregnancy: string;
  /** Valor de PLACE_OPTIONS. */
  place: string;
}

export const GUEST_ANSWERS_DEFAULT: GuestAnswers = {
  experience: 'principiante',
  injuryAreas: [],
  pregnancy: 'no',
  place: 'smartfit',
};

/** Perfil de salud mínimo y neutro: solo lo preguntado cambia las reglas. Modo básico: la interfaz más simple. */
export function guestHealth(a: GuestAnswers): HealthProfile {
  return {
    user_id: 'invitado',
    experience: a.experience,
    days_per_week: null,
    session_minutes: null,
    places: [a.place],
    goal: 'salud_general',
    secondary_goals: [],
    focus_areas: [],
    goal_detail: null,
    sports: [],
    training_styles: [],
    training_styles_other: null,
    place_equipment: {},
    last_trained: 'actualmente',
    past_activities: [],
    activity_level: null,
    sleep_hours: null,
    pregnancy_status: a.pregnancy,
    has_medical_condition: false,
    medical_notes: null,
    consent_health_data: false,
    consent_at: null,
    training_mode: 'basico',
  };
}

export function guestInjuries(a: GuestAnswers): InjuryRecord[] {
  return a.injuryAreas.map((body_area, i) => ({
    id: `invitado-${i}`,
    body_area,
    kind: 'lesion',
    year: null,
    status: 'activa',
    description: null,
  }));
}

export function guestGear(a: GuestAnswers): string[] {
  return PLACE_PRESETS[a.place] ?? [];
}

/** Quien mira: el perfil temporal, con la misma forma que usa la comunidad de los registrados (`compatViewerFrom`). */
export function guestViewer(a: GuestAnswers): CompatViewer {
  return {
    profile: guestHealth(a),
    injuries: guestInjuries(a),
    gear: guestGear(a),
    age: null,
    gender: null,
    weightKg: null,
    trainingMode: 'basico',
  };
}

/** Origen de una rutina para entrenar: una plantilla de la app o una publicación de la comunidad. */
export type GuestSource =
  { kind: 'plantilla'; template: RoutineTemplate } | { kind: 'comunidad'; publication: GuestPublication };

export interface GuestBuild {
  routine: StoredRoutine;
  /** Ejercicios que el cuestionario desaconseja (salud o embarazo): quedaron fuera. */
  omitted: string[];
  /** Ejercicios que no están en el catálogo de invitado (p. ej. uno propio de quien publicó): quedaron fuera. */
  unknown: string[];
}

interface BuiltItem {
  exercise_id: string;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  notes: string | null;
  rir_min: number | null;
  rir_max: number | null;
  prescription: ReturnType<typeof toStoredPrescription>;
}

interface BuiltDay {
  day_index: number;
  name: string;
  estimated_minutes: number | null;
  items: BuiltItem[];
}

const rirOf = (e: { rir_target?: [number, number]; rir_min?: number | null }): [number | null, number | null] =>
  e.rir_target ? [e.rir_target[0], e.rir_target[1]] : [e.rir_min ?? null, e.rir_min ?? null];

/** Rutina que se compara con el perfil (la misma forma que usa la evaluación de compatibilidad). */
export function sourceRoutine(
  source: GuestSource,
  catalog: GuestCatalog,
  answers: GuestAnswers,
): { routine: CompatRoutine; require_effort: boolean; name: string; goal: string | null; place: string | null } {
  if (source.kind === 'comunidad') {
    const p = source.publication;
    return {
      routine: p.payload,
      require_effort: p.require_effort,
      name: p.name,
      goal: p.payload.goal,
      place: p.payload.place,
    };
  }
  const byId = new Map(catalog.exercises.map((e) => [e.id, e]));
  const athlete = buildAthleteProfile(guestHealth(answers), guestInjuries(answers), null, null);
  const { routine } = templateToRoutine(source.template, byId, athlete);
  return {
    routine,
    require_effort: source.template.require_effort,
    name: routine.name,
    goal: routine.goal,
    place: routine.place,
  };
}

/**
 * Arma la rutina del invitado: deja fuera lo desaconsejado por el cuestionario (la misma disponibilidad que para un
 * registrado) y lo que no existe en el catálogo de invitado. Un día que queda vacío no se ofrece.
 */
export function buildGuestRoutine(source: GuestSource, catalog: GuestCatalog, answers: GuestAnswers): GuestBuild {
  const byId = new Map(catalog.exercises.map((e) => [e.id, e]));
  const ctx: AvailabilityContext = {
    health: guestHealth(answers),
    injuries: guestInjuries(answers),
    age: null,
    gender: null,
    gear: guestGear(answers),
    areaMuscles: catalog.areaMuscles,
    exerciseContraindications: catalog.contraindications,
  };
  const base = sourceRoutine(source, catalog, answers);
  const omitted: string[] = [];
  const unknown: string[] = [];
  const days: BuiltDay[] = [];
  for (const d of base.routine.days) {
    const items: BuiltItem[] = [];
    for (const e of d.exercises) {
      const ex = byId.get(e.exercise_id);
      if (!ex) {
        if (!unknown.includes(e.exercise_id)) unknown.push(e.exercise_id);
        continue;
      }
      if (exerciseAvailability(ex, ctx).status === 'bloqueado') {
        if (!omitted.includes(e.exercise_id)) omitted.push(e.exercise_id);
        continue;
      }
      const [rir_min, rir_max] = rirOf(e);
      items.push({
        exercise_id: e.exercise_id,
        sets: e.sets,
        reps_min: e.reps_min,
        reps_max: e.reps_max,
        rest_seconds: e.rest_seconds,
        notes: e.notes ?? null,
        rir_min,
        rir_max,
        prescription: toStoredPrescription(e as GeneratedExercise),
      });
    }
    if (items.length === 0) continue;
    days.push({
      day_index: d.day_index,
      name: d.name?.trim() || `Día ${d.day_index}`,
      estimated_minutes: (d as { estimated_minutes?: number | null }).estimated_minutes ?? null,
      items,
    });
  }
  const storedDays: StoredDay[] = days.map((d, di) => ({
    id: `invitado-dia-${d.day_index}`,
    day_index: d.day_index,
    name: d.name,
    estimated_minutes: d.estimated_minutes,
    objective: null,
    routine_exercises: d.items.map((it, i): StoredExercise => ({
      id: `invitado-ej-${di}-${i}`,
      position: i + 1,
      ...it,
    })),
  }));
  return {
    routine: {
      id: 'invitado',
      name: base.name,
      goal: base.goal,
      place: answers.place,
      notes: null,
      is_active: true,
      days_per_week: storedDays.length,
      created_at: new Date(0).toISOString(),
      require_effort: base.require_effort,
      routine_days: storedDays,
    },
    omitted,
    unknown,
  };
}

/**
 * ¿Es recomendable para esta persona? Es `assessCompatibility`, la misma evaluación que ven los registrados en la
 * comunidad y en las plantillas, sobre la rutina completa (antes de dejar fuera lo desaconsejado).
 */
export function evaluateGuestSource(
  source: GuestSource,
  catalog: GuestCatalog,
  answers: GuestAnswers,
): CompatibilityResult {
  const base = sourceRoutine(source, catalog, answers);
  return assessCompatibility({
    routine: base.routine,
    viewer: guestViewer(answers),
    catalogById: new Map(catalog.exercises.map((e) => [e.id, e])),
  });
}
