import { plural } from '../core/format-number';

// Una sola implementación (en core, que no depende de shared); se re-exporta para no cambiar la API.
export { plural };

/** Cantidad con su unidad: `count(2, 'ejercicio', 'ejercicios')` devuelve "2 ejercicios". */
export function count(n: number, singular: string, pluralForm: string): string {
  return `${n} ${plural(n, singular, pluralForm)}`;
}
