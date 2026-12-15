import { ALL_GEAR, requiredGear, type GearOption } from '../equipment';
import type { Exercise } from '../models';

/**
 * Implementos que el NOMBRE de un ejercicio propio exige (EXTRA_GEAR por regex, vía requiredGear) y que la
 * persona no puede marcar en "Equipo de entrenamiento", así que el ejercicio nunca se le recomendaría.
 * `markable` son los códigos que ofrece el modal de equipo: lo básico más los extras con ejercicios en el
 * catálogo cargado (ver gearCounts y GearModalComponent.groups). Función pura: no duplica regex.
 */
export function unmarkableGear(name: string, equipment: string, markable: ReadonlySet<string>): GearOption[] {
  if (!name.trim()) return [];
  const probe = { name, equipment: equipment || null, category: 'strength' } as unknown as Exercise;
  const needed = requiredGear(probe) ?? [];
  return needed.filter((code) => !markable.has(code)).flatMap((code) => ALL_GEAR.find((g) => g.value === code) ?? []);
}
