/** Elige la forma singular o plural según la cantidad: `plural(1, 'ejercicio', 'ejercicios')`. */
export function plural(n: number, singular: string, pluralForm: string): string {
  return n === 1 ? singular : pluralForm;
}

/** Cantidad con su unidad: `count(2, 'ejercicio', 'ejercicios')` devuelve "2 ejercicios". */
export function count(n: number, singular: string, pluralForm: string): string {
  return `${n} ${plural(n, singular, pluralForm)}`;
}
