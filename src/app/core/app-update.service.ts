import { Injectable, inject, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SwUpdate } from '@angular/service-worker';

import { APP_VERSION, VERSION_URL } from './app-version';
import { isNewerVersion } from './semver';
import { plain } from '../shared/plain-symbols';

/** Qué se sabe de la versión publicada. */
export interface RemoteVersion {
  version: string;
  notes: string[];
}

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current' }
  | { kind: 'available'; version: string; notes: string[] }
  | { kind: 'error' };

const LAST_CHECK_KEY = 'dg-update-check';
const DAY_MS = 24 * 3_600_000;
const MAX_NOTES = 4;
const MAX_NOTE_LENGTH = 90;

/** Lee `version.json` con cuidado: lo que no tiene la forma esperada se descarta. */
export function parseRemoteVersion(data: unknown): RemoteVersion | null {
  if (!data || typeof data !== 'object') return null;
  const { version, notes } = data as { version?: unknown; notes?: unknown };
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+/.test(version)) return null;
  const list = Array.isArray(notes)
    ? notes
        .filter((n): n is string => typeof n === 'string')
        .map((n) => plain(n).trim().slice(0, MAX_NOTE_LENGTH))
        .filter(Boolean)
        .slice(0, MAX_NOTES)
    : [];
  return { version, notes: list };
}

/**
 * Versión de la app y búsqueda de actualizaciones. En la PWA usa el service worker (descarga y activa la versión
 * nueva); en la APK compara con `version.json` y manda a la descarga. Solo pide `version.json` al propio sitio.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly sw = inject(SwUpdate, { optional: true });

  readonly native = Capacitor.isNativePlatform();
  readonly state = signal<UpdateState>({ kind: 'idle' });

  /** Versión instalada: en la APK la que informa el sistema; en la PWA, la de esta compilación. */
  async installedVersion(): Promise<string> {
    if (!this.native) return APP_VERSION;
    try {
      return (await App.getInfo()).version || APP_VERSION;
    } catch {
      return APP_VERSION;
    }
  }

  /** Pide `version.json` sin usar copias guardadas. Null si no hay internet o la respuesta no sirve. */
  async fetchRemote(): Promise<RemoteVersion | null> {
    try {
      const url = this.native ? VERSION_URL : '/version.json';
      const res = await fetch(`${url}?t=${Date.now()}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
        credentials: 'omit',
      });
      if (!res.ok) return null;
      return parseRemoteVersion(await res.json());
    } catch {
      return null;
    }
  }

  /** Busca una versión nueva. `auto` no muestra el error si falla (por ejemplo, sin internet). */
  async check(): Promise<UpdateState> {
    this.state.set({ kind: 'checking' });
    const installed = await this.installedVersion();
    const remote = await this.fetchRemote();
    let next: UpdateState;
    if (!remote) {
      next = { kind: 'error' };
    } else if (this.native) {
      next = isNewerVersion(remote.version, installed)
        ? { kind: 'available', version: remote.version, notes: remote.notes }
        : { kind: 'current' };
    } else {
      // El service worker decide si hay archivos nuevos que bajar; version.json solo trae el nombre y las novedades.
      const swNew = this.sw?.isEnabled ? await this.sw.checkForUpdate().catch(() => false) : false;
      next =
        swNew || isNewerVersion(remote.version, installed)
          ? { kind: 'available', version: remote.version, notes: remote.notes }
          : { kind: 'current' };
    }
    this.state.set(next);
    return next;
  }

  /** PWA: activa la versión descargada y recarga. */
  async activate(): Promise<void> {
    if (this.sw?.isEnabled) await this.sw.activateUpdate().catch(() => false);
    document.location.reload();
  }

  /** APK: busca una vez por día como máximo. Devuelve la versión nueva, si la hay. */
  async dailyNativeCheck(now = Date.now()): Promise<RemoteVersion | null> {
    if (!this.native) return null;
    try {
      const last = Number(localStorage.getItem(LAST_CHECK_KEY) ?? 0);
      if (now - last < DAY_MS) return null;
      localStorage.setItem(LAST_CHECK_KEY, String(now));
    } catch {
      return null;
    }
    const result = await this.check();
    return result.kind === 'available' ? { version: result.version, notes: result.notes } : null;
  }
}
