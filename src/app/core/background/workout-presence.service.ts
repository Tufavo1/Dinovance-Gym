import { Injectable, InjectionToken, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

import {
  WorkoutForeground,
  type ForegroundShowOptions,
  type PresencePhase,
  type WorkoutForegroundPlugin,
} from './workout-foreground.plugin';

export type { PresencePhase } from './workout-foreground.plugin';

/** Resultado de pedir permiso de notificaciones. */
export type PresencePermission = 'granted' | 'denied' | 'unsupported';

/** Qué muestra la app fuera de pantalla. Solo datos mínimos: sin cargas, lesiones ni salud. */
export interface PresenceState {
  phase: PresencePhase;
  /** Epoch ms de fin del descanso. Solo se usa en 'rest'. */
  restEndsAt?: number;
  /** Nombre corto del ejercicio (se recorta a 40 caracteres). */
  title: string;
}

/**
 * Clave de la ÚNICA preferencia que vive en localStorage: lo que la persona respondió al permiso de
 * notificaciones ('granted' | 'denied'), para no volver a insistir. No es un dato sensible, no lleva
 * identificador ni contenido de salud. Si no hay almacenamiento, se usa solo memoria.
 */
export const PRESENCE_PERMISSION_KEY = 'dg-presence-perm';
export const WEB_NOTIFICATION_TAG = 'dg-descanso';
export const MAX_TITLE = 40;

export function shortTitle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const t = raw.replace(/[\r\n\t]+/g, ' ').trim();
  return t.length > MAX_TITLE ? t.slice(0, MAX_TITLE) : t;
}

function clockText(epoch: number): string {
  const d = new Date(epoch);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Acceso nativo, inyectable para poder sustituirlo en pruebas. */
export interface PresenceNative {
  isAndroid(): boolean;
  foreground: WorkoutForegroundPlugin;
  notifications: Pick<typeof LocalNotifications, 'checkPermissions' | 'requestPermissions'>;
}

export const PRESENCE_NATIVE = new InjectionToken<PresenceNative>('PRESENCE_NATIVE', {
  providedIn: 'root',
  factory: () => ({
    isAndroid: () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android',
    foreground: WorkoutForeground,
    notifications: LocalNotifications,
  }),
});

function safe<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

/**
 * Mantiene "viva" la sesión de entrenamiento mientras la app está en segundo plano.
 *
 * - APK (Android): servicio en primer plano propio con notificación continua; en descanso, cuenta
 *   regresiva nativa y aviso al terminar. Requiere permiso de notificaciones.
 * - PWA / web: Screen Wake Lock (pantalla encendida) y, solo si la página queda oculta durante un
 *   descanso y hay permiso, una notificación "Descanso" con la hora de fin. Sin push ni servidor.
 *
 * Todos los métodos son idempotentes y NUNCA lanzan: sin soporte o sin permiso degradan en silencio.
 * Solo debe estar activo mientras haya un entrenamiento en curso: llamar `stop()` al terminar,
 * abandonar o cerrar sesión.
 */
@Injectable({ providedIn: 'root' })
export class WorkoutPresenceService {
  private chain: Promise<void> = Promise.resolve();
  private active = false;
  /** Ya se envió un show nativo y no se ha detenido. */
  private nativeShown = false;
  private state: PresenceState | null = null;
  private epoch = 0;
  private wakeLock: WakeLockSentinel | null = null;
  private listening = false;
  private readonly nativeApi = inject(PRESENCE_NATIVE);
  private memoryPref: 'granted' | 'denied' | null = null;

  private readonly onVisibility = (): void => {
    if (!this.active) return;
    if (document.visibilityState === 'visible') {
      void this.closeWebNotification();
      void this.acquireWakeLock();
    } else {
      void this.showWebNotificationIfResting();
    }
  };

  private get native(): boolean {
    return safe(() => this.nativeApi.isAndroid()) === true;
  }

  /**
   * Pide permiso de notificaciones SOLO cuando se llama (al empezar a entrenar, tras la explicación de
   * la interfaz). Si la persona ya lo negó, no vuelve a preguntar. `unsupported`: el entorno no tiene
   * notificaciones (p. ej. iOS sin instalar); el entrenamiento sigue sin ellas.
   */
  async ensurePermissions(options: { remember?: boolean } = {}): Promise<PresencePermission> {
    const remember = options.remember !== false;
    try {
      const result = this.native ? await this.nativePermission(remember) : await this.webPermission(remember);
      return result;
    } catch {
      return 'unsupported';
    }
  }

  /**
   * ¿Falta preguntar? `true` solo si el permiso aún no se decidió (ni en el sistema ni antes en la app) y el
   * entorno puede mostrarlo. No pide nada ni escribe nada.
   */
  async needsPrompt(): Promise<boolean> {
    try {
      if (this.native) {
        if ((await this.nativeApi.notifications.checkPermissions()).display === 'granted') return false;
        return this.readPref() === null;
      }
      if (typeof Notification === 'undefined') return false;
      if (Notification.permission !== 'default') return false;
      return this.readPref() === null;
    } catch {
      return false;
    }
  }

  /** "Ahora no": recuerda la respuesta para no insistir. `remember: false` solo la guarda en memoria. */
  decline(options: { remember?: boolean } = {}): void {
    this.writePref('denied', options.remember !== false);
  }

  /** Empieza a reflejar el entrenamiento. Si ya estaba activo, solo actualiza. */
  start(state: PresenceState): Promise<void> {
    if (!this.active) {
      this.active = true;
      this.epoch += 1;
      this.addListeners();
      this.enqueue(async () => {
        if (!this.native) await this.acquireWakeLock();
      });
    }
    return this.update(state);
  }

  /** Cambia lo que se muestra (descanso, ejercicio, otro). Sin `start()` previo no hace nada. */
  update(state: PresenceState): Promise<void> {
    if (!this.active) return this.chain;
    const epoch = this.epoch;
    const next: PresenceState = {
      phase: state.phase,
      title: shortTitle(state.title),
      restEndsAt: state.phase === 'rest' ? state.restEndsAt : undefined,
    };
    this.state = next;
    return this.enqueue(async () => {
      if (this.native) {
        await this.nativeShow(next, epoch);
      } else if (document.visibilityState === 'hidden') {
        await this.showWebNotificationIfResting();
      } else {
        await this.closeWebNotification();
      }
    });
  }

  /**
   * Libera servicio, notificaciones y wake lock. Idempotente. Espera a que termine cualquier start/update en
   * curso: así el `stop` nativo nunca se adelanta a un `show` (carrera show→stop).
   */
  stop(): Promise<void> {
    const wasActive = this.active;
    this.active = false;
    this.epoch += 1;
    this.state = null;
    this.removeListeners();
    return this.enqueue(async () => {
      await Promise.all([
        this.releaseWakeLock(),
        this.closeWebNotification(),
        wasActive || this.nativeShown ? this.nativeStop() : Promise.resolve(),
      ]);
    });
  }

  /** Ejecuta las operaciones una tras otra; un fallo no rompe la cola. */
  private enqueue(task: () => Promise<void>): Promise<void> {
    this.chain = this.chain.then(task).catch(() => undefined);
    return this.chain;
  }

  // ---- permisos ----

  private readPref(): 'granted' | 'denied' | null {
    const stored = safe(() => localStorage.getItem(PRESENCE_PERMISSION_KEY));
    const value = stored === 'granted' || stored === 'denied' ? stored : this.memoryPref;
    return value ?? null;
  }

  private writePref(value: 'granted' | 'denied', remember: boolean): void {
    this.memoryPref = value;
    if (remember) safe(() => localStorage.setItem(PRESENCE_PERMISSION_KEY, value));
  }

  private async nativePermission(remember: boolean): Promise<PresencePermission> {
    const current = (await this.nativeApi.notifications.checkPermissions()).display;
    if (current === 'granted') {
      this.writePref('granted', remember);
      return 'granted';
    }
    if (this.readPref() === 'denied') return 'denied';
    const asked = (await this.nativeApi.notifications.requestPermissions()).display;
    this.writePref(asked === 'granted' ? 'granted' : 'denied', remember);
    return asked === 'granted' ? 'granted' : 'denied';
  }

  private async webPermission(remember: boolean): Promise<PresencePermission> {
    if (typeof Notification === 'undefined') return 'unsupported';
    if (Notification.permission === 'granted') {
      this.writePref('granted', remember);
      return 'granted';
    }
    if (Notification.permission === 'denied') {
      this.writePref('denied', remember);
      return 'denied';
    }
    if (this.readPref() === 'denied') return 'denied';
    const asked = await Notification.requestPermission();
    this.writePref(asked === 'granted' ? 'granted' : 'denied', remember);
    return asked === 'granted' ? 'granted' : 'denied';
  }

  // ---- Android ----

  private async nativeShow(state: PresenceState, epoch: number): Promise<void> {
    const granted = (await this.nativeApi.notifications.checkPermissions()).display === 'granted';
    if (!granted || epoch !== this.epoch) return;
    const payload: ForegroundShowOptions = { phase: state.phase, title: state.title };
    if (state.phase === 'rest' && typeof state.restEndsAt === 'number') {
      payload.restEndsAt = Math.round(state.restEndsAt);
    }
    this.nativeShown = true;
    await this.nativeApi.foreground.show(payload);
  }

  private async nativeStop(): Promise<void> {
    if (!this.native || !this.nativeShown) return;
    this.nativeShown = false;
    try {
      await this.nativeApi.foreground.stop();
    } catch {
      /* sin servicio que detener */
    }
  }

  // ---- web ----

  private addListeners(): void {
    if (this.listening || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.onVisibility);
    this.listening = true;
  }

  private removeListeners(): void {
    if (!this.listening || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.listening = false;
  }

  private async acquireWakeLock(): Promise<void> {
    try {
      if (!this.active || this.wakeLock || typeof navigator === 'undefined' || !navigator.wakeLock) return;
      if (document.visibilityState !== 'visible') return;
      const epoch = this.epoch;
      const sentinel = await navigator.wakeLock.request('screen');
      if (!this.active || epoch !== this.epoch) {
        await sentinel.release();
        return;
      }
      this.wakeLock = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.wakeLock === sentinel) this.wakeLock = null;
      });
    } catch {
      /* no soportado o rechazado */
    }
  }

  private async releaseWakeLock(): Promise<void> {
    const sentinel = this.wakeLock;
    this.wakeLock = null;
    try {
      await sentinel?.release();
    } catch {
      /* ya liberado */
    }
  }

  private async showWebNotificationIfResting(): Promise<void> {
    try {
      const s = this.state;
      const resting = this.active && !this.native && s?.phase === 'rest' && typeof s.restEndsAt === 'number';
      if (!resting || s.restEndsAt! <= Date.now()) {
        await this.closeWebNotification();
        return;
      }
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      if (document.visibilityState !== 'hidden' || !('serviceWorker' in navigator)) return;
      // getRegistration (no `ready`): sin service worker (dev) resuelve ya en vez de colgarse.
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) return;
      await registration.showNotification('Descanso', {
        body: `Termina a las ${clockText(s.restEndsAt!)}`,
        tag: WEB_NOTIFICATION_TAG,
        data: { onActionClick: { default: { operation: 'focusLastFocusedOrOpen', url: '/' } } },
      });
    } catch {
      /* sin service worker o rechazado */
    }
  }

  private async closeWebNotification(): Promise<void> {
    try {
      if (this.native || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) return;
      const open = await registration.getNotifications({ tag: WEB_NOTIFICATION_TAG });
      open.forEach((n) => n.close());
    } catch {
      /* nada que cerrar */
    }
  }
}
