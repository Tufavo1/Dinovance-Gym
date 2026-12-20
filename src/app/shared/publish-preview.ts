import { toCreatorSnapshot, type PublishField, type ServerCreatorSnapshot } from '../core/routine-library.service';
import type { CreatorSnapshot } from '../core/library/compatibility';
import type { HealthProfile, InjuryRecord, Profile } from '../core/models';
import { bandOf } from '../core/library/ranges';
import { ageFrom } from '../core/routine.service';

/** Etiqueta y explicación de cada dato que se puede mostrar (todos desmarcados por defecto: el usuario decide). */
export const PUBLISH_FIELD_INFO: Record<PublishField, { label: string; help: string }> = {
  edad: { label: 'Edad', help: 'Tu edad en años, no tu fecha de nacimiento.' },
  sexo: { label: 'Sexo', help: 'Como lo indicaste en tu perfil.' },
  peso: { label: 'Peso', help: 'Sirve para saber si las cargas te sirven de referencia.' },
  estatura: { label: 'Estatura', help: 'En centímetros.' },
  nivel: { label: 'Nivel de experiencia', help: 'Principiante, intermedio o avanzado.' },
  objetivo: { label: 'Objetivo', help: 'Por ejemplo, ganar músculo.' },
  dias: { label: 'Días por semana', help: 'Cuántos días entrenas.' },
  lesiones: { label: 'Lesiones (zona y estado)', help: 'Solo la zona y si está activa; nunca tus notas.' },
  condiciones: { label: 'Condiciones de salud', help: 'Solo si tienes una; nunca el detalle ni tus notas.' },
  embarazo: { label: 'Embarazo o posparto', help: 'Solo si es o no es el caso.' },
};

/**
 * Lo que verán las demás cuentas si publicas con estos datos: se arma con la misma regla que el servidor y se muestra
 * con el mismo componente, así la vista previa es lo que realmente se publicará.
 */
export function previewCreator(
  fields: readonly PublishField[],
  alias: string,
  profile: Profile | null,
  health: HealthProfile | null,
  injuries: readonly InjuryRecord[],
): CreatorSnapshot {
  const has = (f: PublishField) => fields.includes(f);
  const raw: ServerCreatorSnapshot = {};
  const age = ageFrom(profile?.birth_date ?? null);
  if (has('edad') && age !== null) raw.edad = bandOf(age) ?? undefined;
  if (has('sexo') && profile?.gender) raw.sexo = profile.gender;
  if (has('peso') && typeof profile?.weight_kg === 'number') raw.peso_kg = bandOf(profile.weight_kg) ?? undefined;
  if (has('estatura') && typeof profile?.height_cm === 'number')
    raw.estatura_cm = bandOf(profile.height_cm) ?? undefined;
  if (has('nivel') && health?.experience) raw.nivel = health.experience;
  if (has('objetivo') && health?.goal) raw.objetivo = health.goal;
  if (has('dias') && health?.days_per_week) raw.dias = health.days_per_week;
  if (has('embarazo')) raw.embarazo = health?.pregnancy_status || 'no';
  if (has('lesiones')) {
    raw.lesiones = injuries
      .filter((i) => i.kind !== 'condicion')
      .map((i) => ({ zona: i.body_area, tipo: i.kind, estado: i.status }));
  }
  if (has('condiciones')) {
    raw.condiciones = {
      medica: health?.has_medical_condition ?? false,
      afectadas: injuries.filter((i) => i.kind === 'condicion').map((i) => ({ zona: i.body_area, estado: i.status })),
    };
  }
  return toCreatorSnapshot(raw, alias.trim() || 'Anónimo');
}
