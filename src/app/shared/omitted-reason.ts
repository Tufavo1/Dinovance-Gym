/** Por qué la base dejó fuera un ejercicio al copiar una rutina, en palabras de todos los días. */
export function omittedReason(code: string): string {
  switch (code) {
    case 'CONTRA_LESION':
      return 'carga una zona donde tienes una lesión activa';
    case 'CONTRA_EMBARAZO':
      return 'no se recomienda durante el embarazo o el posparto';
    case 'CONTRA_CONDICION':
      return 'tu condición de salud lo desaconseja';
    default:
      return 'no era seguro para tu perfil';
  }
}
