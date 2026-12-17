/**
 * Recorta texto de usuario a un máximo de caracteres SIN partir un carácter de 2 unidades (emoji,
 * símbolos fuera del plano básico). `String.slice` puede dejar un surrogate suelto y Postgres (jsonb)
 * rechaza ese texto. Se cuenta en unidades UTF-16, igual que `maxlength` y `length`, así el resultado
 * nunca supera `max` (a lo sumo queda una unidad por debajo).
 */
export function truncateText(text: string, max: number): string {
  if (max <= 0) return '';
  if (text.length <= max) return text;
  let end = max;
  const last = text.charCodeAt(end - 1);
  // Si el corte deja una mitad alta de surrogate al final, se descarta.
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end);
}
