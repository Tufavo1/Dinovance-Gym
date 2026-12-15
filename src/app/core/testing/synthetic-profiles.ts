/**
 * Perfiles 100 % sintéticos (ids `synthetic-*`) para las pruebas de propiedades del generador.
 * No hay datos reales de nadie. Cada perfil declara qué representa (`tags`) para que las
 * propiedades sepan cuándo aplican, sin depender del generador.
 */
import { PLACE_PRESETS } from '../equipment';
import type { HealthProfile, InjuryRecord } from '../models';
import type { TrainingHistory } from '../routine/generator';

export interface SyntheticProfile {
  id: string;
  label: string;
  health: HealthProfile;
  injuries: InjuryRecord[];
  age: number | null;
  gender: string | null;
  place: string;
  gear: string[];
  history?: TrainingHistory;
  /** Nivel declarado: 0 principiante, 1 intermedio, 2 avanzado. */
  level: 0 | 1 | 2;
  tags: string[];
}

const GYM_GEAR = PLACE_PRESETS['otro_gimnasio'];

function base(id: string, o: Partial<HealthProfile> = {}): HealthProfile {
  return {
    user_id: id,
    training_mode: 'avanzado',
    experience: 'intermedio',
    days_per_week: 3,
    session_minutes: 60,
    places: ['otro_gimnasio'],
    goal: 'ganar_musculo',
    secondary_goals: [],
    focus_areas: [],
    goal_detail: null,
    sports: [],
    training_styles: ['hipertrofia'],
    training_styles_other: null,
    place_equipment: {},
    last_trained: 'actualmente',
    past_activities: [],
    activity_level: 'activo',
    sleep_hours: 'entre_7_y_8',
    stress_level: 'bajo',
    pregnancy_status: 'no',
    has_medical_condition: false,
    medical_notes: null,
    consent_health_data: true,
    consent_at: null,
    ...o,
  };
}

const LEVEL_OF: Record<string, 0 | 1 | 2> = { principiante: 0, intermedio: 1, avanzado: 2 };

function profile(
  id: string,
  label: string,
  h: Partial<HealthProfile>,
  o: Partial<Omit<SyntheticProfile, 'id' | 'label' | 'health' | 'level'>> = {},
): SyntheticProfile {
  const health = base(`synthetic-${id}`, h);
  return {
    id: `synthetic-${id}`,
    label,
    health,
    injuries: [],
    age: 30,
    gender: null,
    place: 'otro_gimnasio',
    gear: GYM_GEAR,
    level: LEVEL_OF[health.experience ?? ''] ?? 0,
    tags: [],
    ...o,
  };
}

const injury = (body_area: string): InjuryRecord => ({
  id: `synthetic-inj-${body_area}`,
  body_area,
  kind: 'lesion',
  status: 'activa',
  year: null,
  description: null,
});

export const SYNTHETIC_PROFILES: SyntheticProfile[] = [
  profile('01-principiante-hipertrofia', '1 principiante hipertrofia', { experience: 'principiante' }),
  profile('02-intermedio-hipertrofia', '2 intermedio hipertrofia', { experience: 'intermedio', days_per_week: 4 }),
  profile('03-avanzado-hipertrofia', '3 avanzado hipertrofia', { experience: 'avanzado', days_per_week: 4 }),
  profile(
    '04-fuerza',
    '4 fuerza',
    { experience: 'intermedio', goal: 'fuerza', training_styles: ['fuerza'], days_per_week: 4 },
    { tags: ['fuerza'] },
  ),
  profile(
    '05-resistencia',
    '5 resistencia',
    { experience: 'intermedio', goal: 'resistencia', training_styles: ['cardio'] },
    { tags: ['resistencia'] },
  ),
  profile(
    '06-concurrente',
    '6 concurrente (fuerza + cardio/running)',
    {
      experience: 'intermedio',
      goal: 'fuerza',
      secondary_goals: ['resistencia'],
      training_styles: ['fuerza', 'cardio'],
      sports: ['running'],
      days_per_week: 4,
    },
    { tags: ['fuerza', 'concurrente'] },
  ),
  profile('07-dos-dias', '7 dos días', { days_per_week: 2 }, { tags: ['dias-2'] }),
  profile('08-tres-dias', '8 tres días', { days_per_week: 3 }),
  profile('09-cinco-dias', '9 cinco días', { experience: 'avanzado', days_per_week: 5 }),
  profile('10-tiempo-limitado', '10 tiempo limitado (40 min)', { session_minutes: 40 }, { tags: ['tiempo'] }),
  profile(
    '11-equipo-limitado',
    '11 equipamiento limitado (mancuernas + peso corporal)',
    { places: ['casa'] },
    { place: 'casa', gear: ['mancuernas', 'banco'], tags: ['equipo-limitado'] },
  ),
  profile('12-columna', '12 lumbar activa', {}, { injuries: [injury('espalda_baja')], tags: ['lesion'] }),
  profile('13-rodilla', '13 rodilla activa', {}, { injuries: [injury('rodilla')], tags: ['lesion'] }),
  profile('14-hombro', '14 hombro activo', {}, { injuries: [injury('hombro')], tags: ['lesion'] }),
  profile(
    '15-recuperacion',
    '15 recuperación insuficiente',
    { sleep_hours: 'menos_5', stress_level: 'alto' },
    { tags: ['recuperacion'] },
  ),
  profile(
    '16-estancamiento',
    '16 estancamiento',
    { experience: 'intermedio' },
    {
      tags: ['historial', 'estancamiento'],
      history: {
        performed: ['Leg_Press', 'Leverage_Chest_Press', 'Wide_Grip_Lat_Pulldown'],
        stalled: ['Leg_Press', 'Leverage_Chest_Press'],
        hoursSince: {},
        weeklySets: {},
      },
    },
  ),
  profile('17-sin-historial', '17 sin historial', {}, { tags: ['sin-historial'] }),
  profile(
    '18-condicion-medica',
    '18 condición médica',
    { has_medical_condition: true, medical_notes: 'sintético' },
    { tags: ['cautela'] },
  ),
  profile(
    '19-embarazo',
    '19 embarazo',
    { pregnancy_status: 'embarazada', experience: 'principiante' },
    { gender: 'femenino', tags: ['cautela', 'embarazo'] },
  ),
  profile(
    '20-datos-incompletos',
    '20 datos incompletos',
    {
      experience: null,
      days_per_week: null,
      session_minutes: null,
      goal: null,
      training_styles: [],
      last_trained: null,
      activity_level: null,
      sleep_hours: null,
      stress_level: null,
    },
    { age: null, tags: ['incompleto'] },
  ),
];
