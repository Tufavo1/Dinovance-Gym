import { Injectable } from '@angular/core';
import type { PreloadingStrategy, Route } from '@angular/router';
import { Observable, of, switchMap } from 'rxjs';

/** Espera a que el navegador esté libre (o, como máximo, `timeoutMs`) antes de emitir una vez. */
export function whenIdle(timeoutMs = 4000): Observable<void> {
  return new Observable<void>((subscriber) => {
    const done = () => {
      subscriber.next();
      subscriber.complete();
    };
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(done, { timeout: timeoutMs });
      return () => cancelIdleCallback(id);
    }
    const id = setTimeout(done, Math.min(timeoutMs, 2000));
    return () => clearTimeout(id);
  });
}

/**
 * Precarga solo las pantallas marcadas con `data: { preload: true }` (las del uso diario), y lo hace
 * cuando el navegador está libre tras el arranque. El service worker ya guarda el resto en segundo
 * plano, así que no se descarga todo al abrir la app (three.js incluido).
 */
@Injectable({ providedIn: 'root' })
export class IdlePreloadStrategy implements PreloadingStrategy {
  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    if (route.data?.['preload'] !== true) return of(null);
    return whenIdle().pipe(switchMap(() => load()));
  }
}
