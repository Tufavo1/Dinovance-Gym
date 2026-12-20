import { VUELTA_AL_PRIMER, type RoutineTemplate } from './vuelta-al-primer';

export { templateToRoutine, VUELTA_AL_PRIMER, type RoutineTemplate, type TemplateRoutine } from './vuelta-al-primer';

/** Plantillas de rutina incluidas en la app. */
export const ROUTINE_TEMPLATES: readonly RoutineTemplate[] = [VUELTA_AL_PRIMER];

export const templateById = (id: string): RoutineTemplate | undefined => ROUTINE_TEMPLATES.find((t) => t.id === id);
