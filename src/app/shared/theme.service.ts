import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

import { LIGHT, DARK } from '../../theme/palette';

export type ThemeMode = 'auto' | 'light' | 'dark';

/** Misma clave y clases que src/theme-init.js (que aplica la apariencia antes del primer pintado). */
export const THEME_KEY = 'dg-theme';
export const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'auto', label: 'Automática' },
  { value: 'light', label: 'Clara' },
  { value: 'dark', label: 'Oscura' },
];

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** ¿La pantalla se ve oscura ahora? Respeta la apariencia elegida y, en Automática, la del teléfono. */
export function isDarkTheme(): boolean {
  const cls = document.documentElement.classList;
  if (cls.contains('dg-dark')) return true;
  if (cls.contains('dg-light')) return false;
  return window.matchMedia?.(DARK_QUERY).matches ?? false;
}

/**
 * Apariencia de la app: Automática (sigue al teléfono), Clara u Oscura. Se recuerda en este dispositivo (no es un dato
 * sensible) y se aplica con clases en <html>: .dg-light, .dg-dark y .ion-palette-dark (la paleta de Ionic).
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly mode = signal<ThemeMode>(this.read());
  /** Si la pantalla se ve oscura ahora mismo. */
  readonly dark = signal(false);

  /** Aplica la apariencia guardada y sigue los cambios del teléfono. Se llama una vez al arrancar. */
  init(): void {
    this.apply();
    window.matchMedia?.(DARK_QUERY).addEventListener?.('change', () => {
      if (this.mode() === 'auto') this.apply();
    });
  }

  set(mode: ThemeMode): void {
    this.mode.set(mode);
    try {
      if (mode === 'auto') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, mode);
    } catch {
      /* sin almacenamiento: vale para esta sesión */
    }
    this.apply();
  }

  private read(): ThemeMode {
    try {
      const v = localStorage.getItem(THEME_KEY);
      return v === 'light' || v === 'dark' ? v : 'auto';
    } catch {
      return 'auto';
    }
  }

  private apply(): void {
    const root = document.documentElement;
    const mode = this.mode();
    root.classList.toggle('dg-light', mode === 'light');
    root.classList.toggle('dg-dark', mode === 'dark');
    const dark = mode === 'dark' || (mode === 'auto' && (window.matchMedia?.(DARK_QUERY).matches ?? false));
    root.classList.toggle('ion-palette-dark', dark);
    this.dark.set(dark);
    this.paintBars(mode, dark);
  }

  /** Color de la barra del navegador (PWA) y de la barra de estado (APK) acordes a la apariencia. */
  private paintBars(mode: ThemeMode, dark: boolean): void {
    const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
    metas.forEach((meta) => {
      if (!meta.dataset['media']) meta.dataset['media'] = meta.getAttribute('media') ?? '';
      const isDarkMeta = /dark/.test(meta.dataset['media']);
      if (mode === 'auto') meta.setAttribute('media', meta.dataset['media']);
      else meta.setAttribute('media', isDarkMeta === (mode === 'dark') ? 'all' : 'not all');
    });
    if (!Capacitor.isNativePlatform()) return;
    // Style.Dark = texto claro (para fondos oscuros).
    void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => undefined);
    void StatusBar.setBackgroundColor({ color: dark ? DARK.bg : LIGHT.bg }).catch(() => undefined);
  }
}
