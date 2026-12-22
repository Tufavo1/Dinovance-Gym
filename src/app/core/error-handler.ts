import {
  ErrorHandler,
  Injectable,
  Injector,
  inject,
  makeEnvironmentProviders,
  provideBrowserGlobalErrorListeners,
  type EnvironmentProviders,
} from '@angular/core';
import { ToastController } from '@ionic/angular/toast-controller';

export const ERROR_TOAST_MESSAGE = 'Algo falló. Intenta de nuevo.';
/** Mientras pasa este tiempo desde el último aviso, los errores se registran pero no se vuelve a avisar. */
export const ERROR_TOAST_THROTTLE_MS = 5000;

const SAFE_TOKEN = /^[A-Za-z0-9_.-]{1,40}$/;

/**
 * Etiqueta registrable de un error: SOLO `name` y `code`, y solo si tienen forma de identificador. Nunca el mensaje,
 * el stack ni otros campos (pueden traer datos de salud, correos o tokens).
 */
export function safeErrorTag(error: unknown): string {
  if (typeof error !== 'object' || error === null) return 'desconocido';
  const { name, code } = error as { name?: unknown; code?: unknown };
  const parts: string[] = [];
  if (typeof name === 'string' && SAFE_TOKEN.test(name)) parts.push(name);
  if ((typeof code === 'string' && SAFE_TOKEN.test(code)) || (typeof code === 'number' && Number.isFinite(code))) {
    parts.push(String(code));
  }
  return parts.length ? parts.join(' ') : 'desconocido';
}

/**
 * Manejador global (ERR-005): ningún error queda en silencio ni deja la pantalla sin explicación. Registra solo la
 * etiqueta del error y muestra un aviso corto, como máximo uno cada pocos segundos. Nunca lanza.
 */
@Injectable()
export class AppErrorHandler implements ErrorHandler {
  private readonly injector = inject(Injector);
  private lastToastAt = Number.NEGATIVE_INFINITY;

  handleError(error: unknown): void {
    try {
      console.error('[error]', safeErrorTag(error));
      const now = Date.now();
      if (now - this.lastToastAt < ERROR_TOAST_THROTTLE_MS) return;
      this.lastToastAt = now;
      void this.showToast().catch(() => undefined);
    } catch {
      // un fallo del propio manejador no debe causar otro
    }
  }

  private async showToast(): Promise<void> {
    // Se pide al usarlo (no al construir) para no crear una dependencia circular con el arranque.
    const toast = await this.injector.get(ToastController).create({
      message: ERROR_TOAST_MESSAGE,
      duration: 4000,
      position: 'top',
      cssClass: ['feedback-toast', 'feedback-toast-warning'],
      buttons: [{ text: 'Cerrar', role: 'cancel' }],
    });
    await toast.present();
  }
}

/** Manejador global + oyentes de `error` y `unhandledrejection` de la ventana. */
export function provideAppErrorHandling(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: ErrorHandler, useClass: AppErrorHandler },
    provideBrowserGlobalErrorListeners(),
  ]);
}
