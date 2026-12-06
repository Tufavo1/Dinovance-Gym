import { requestStatus } from '../core/postgrest-failure';

type RequestFeedback = { kind: 'silent' | 'success' } | { kind: 'error'; message: string };

const messages: Partial<Record<number, string>> = {
  0: 'Revisa tu conexión y vuelve a intentarlo.',
  400: 'Revisa los datos e inténtalo de nuevo.',
  401: 'Tu sesión ya no es válida. Vuelve a iniciar sesión.',
  403: 'Tu cuenta no tiene permiso para hacer esto.',
  404: 'No encontramos lo que estabas buscando.',
  429: 'Espera un momento antes de intentarlo de nuevo.',
  500: 'Hubo un problema en el servidor. Inténtalo más tarde.',
  501: 'Esta acción aún no está disponible.',
  502: 'El servidor no respondió bien. Inténtalo más tarde.',
  503: 'El servicio no está disponible por el momento.',
  504: 'El servidor tardó demasiado. Inténtalo más tarde.',
};

export function feedbackForStatus(status: number): RequestFeedback {
  if ((status >= 100 && status < 200) || (status >= 300 && status < 400)) return { kind: 'silent' };
  if (status >= 200 && status < 300) return { kind: 'success' };
  return { kind: 'error', message: messages[status] ?? 'Inténtalo de nuevo en un momento.' };
}

export function requestErrorText(error: unknown): string {
  const status = requestStatus(error);
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  const feedback = feedbackForStatus(status ?? (offline ? 0 : -1));
  return feedback.kind === 'error' ? feedback.message : 'Inténtalo de nuevo en un momento.';
}
