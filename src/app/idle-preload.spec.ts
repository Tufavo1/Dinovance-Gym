import type { Route } from '@angular/router';
import { Observable, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { IdlePreloadStrategy, whenIdle } from './idle-preload';

describe('IdlePreloadStrategy', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('no carga las rutas sin la marca preload', () => {
    const load = vi.fn(() => of('x'));
    new IdlePreloadStrategy().preload({ path: 'ciencia' }, load).subscribe();
    expect(load).not.toHaveBeenCalled();
  });

  it('no carga una ruta con preload distinto de true', () => {
    const load = vi.fn(() => of('x'));
    new IdlePreloadStrategy().preload({ path: 'a', data: { preload: 'yes' } } as Route, load).subscribe();
    expect(load).not.toHaveBeenCalled();
  });

  it('carga la ruta marcada solo cuando el navegador queda libre', () => {
    let idleCb: () => void = () => undefined;
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      idleCb = cb;
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', () => undefined);
    const load = vi.fn(() => of('chunk'));
    const out: unknown[] = [];
    new IdlePreloadStrategy().preload({ path: 'home', data: { preload: true } }, load).subscribe((v) => out.push(v));
    expect(load).not.toHaveBeenCalled();
    idleCb();
    expect(load).toHaveBeenCalledTimes(1);
    expect(out).toEqual(['chunk']);
  });

  it('sin requestIdleCallback usa un temporizador', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    const load = vi.fn(() => of('chunk'));
    new IdlePreloadStrategy().preload({ path: 'home', data: { preload: true } }, load).subscribe();
    vi.advanceTimersByTime(1999);
    expect(load).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('al cancelar la suscripción no queda nada pendiente', () => {
    const cancel = vi.fn();
    vi.stubGlobal('requestIdleCallback', () => 7);
    vi.stubGlobal('cancelIdleCallback', cancel);
    const sub = whenIdle().subscribe();
    sub.unsubscribe();
    expect(cancel).toHaveBeenCalledWith(7);
    expect(whenIdle()).toBeInstanceOf(Observable);
  });
});
