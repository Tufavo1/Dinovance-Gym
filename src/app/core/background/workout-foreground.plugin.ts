import { registerPlugin } from '@capacitor/core';

/** Fase del entrenamiento que se refleja fuera de la app. */
export type PresencePhase = 'rest' | 'exercise' | 'other';

export interface ForegroundShowOptions {
  phase: PresencePhase;
  /** Nombre corto del ejercicio. Nunca cargas ni datos de salud. */
  title: string;
  /** Epoch ms. Solo en 'rest'. */
  restEndsAt?: number;
  /** Ruta del entrenamiento en curso: la notificación lleva ahí al tocarla. Solo rutas de entrenar. */
  url?: string;
}

/**
 * Plugin propio de Android (`WorkoutForegroundPlugin.java`): servicio en primer plano con la
 * notificación continua y el aviso de fin de descanso. En web no existe: las llamadas fallan y el
 * servicio de presencia las ignora.
 */
export interface WorkoutForegroundPlugin {
  show(options: ForegroundShowOptions): Promise<{ ok: boolean }>;
  stop(): Promise<{ ok: boolean }>;
  /** ¿Se llegó tocando la notificación? Responde una sola vez y limpia la marca. */
  consumeOpenRequest(): Promise<{ open: boolean; url: string }>;
}

export const WorkoutForeground = registerPlugin<WorkoutForegroundPlugin>('WorkoutForeground');
