import { registerPlugin } from '@capacitor/core';

/** Fase del entrenamiento que se refleja fuera de la app. */
export type PresencePhase = 'rest' | 'exercise' | 'other';

export interface ForegroundShowOptions {
  phase: PresencePhase;
  /** Nombre corto del ejercicio. Nunca cargas ni datos de salud. */
  title: string;
  /** Epoch ms. Solo en 'rest'. */
  restEndsAt?: number;
}

/**
 * Plugin propio de Android (`WorkoutForegroundPlugin.java`): servicio en primer plano con la
 * notificación continua y el aviso de fin de descanso. En web no existe: las llamadas fallan y el
 * servicio de presencia las ignora.
 */
export interface WorkoutForegroundPlugin {
  show(options: ForegroundShowOptions): Promise<{ ok: boolean }>;
  stop(): Promise<{ ok: boolean }>;
}

export const WorkoutForeground = registerPlugin<WorkoutForegroundPlugin>('WorkoutForeground');
