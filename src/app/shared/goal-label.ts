import { GOAL_OPTIONS, labelOf } from '../core/models';

/** Objetivo en palabras de todos los días (las etiquetas del formulario son más largas). */
const GOAL_SHORT: Record<string, string> = {
  perder_grasa: 'Perder grasa',
  ganar_musculo: 'Ganar músculo',
  hipertrofia: 'Ganar músculo',
  fuerza: 'Ganar fuerza',
  tonificar: 'Tonificar y definir',
  resistencia: 'Mejorar tu resistencia',
  postura: 'Mejorar tu postura',
  movilidad: 'Ganar movilidad',
  deporte: 'Rendir en tu deporte',
  retomar: 'Retomar el ejercicio',
  salud_general: 'Cuidar tu salud',
};

/** Objetivo en lenguaje llano; si no hay mapeo corto usa la etiqueta del formulario. Vacío si no hay objetivo. */
export function goalLabel(goal: string | null | undefined): string {
  if (!goal) return '';
  return GOAL_SHORT[goal] ?? labelOf(GOAL_OPTIONS, goal);
}
