import { ApplicationRef, ErrorHandler, effect, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ToastController } from '@ionic/angular/toast-controller';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AppErrorHandler,
  ERROR_TOAST_MESSAGE,
  ERROR_TOAST_THROTTLE_MS,
  provideAppErrorHandling,
  safeErrorTag,
} from './error-handler';

const SECRETO = 'rodilla izquierda cirugía de ligamento';

describe('ERR-005 manejador global de errores', () => {
  let create: ReturnType<typeof vi.fn>;
  let present: ReturnType<typeof vi.fn>;
  let logged: () => string;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
    present = vi.fn(async () => undefined);
    create = vi.fn(async (_o: { message: string }) => ({ present }));
    const spies = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'log')];
    spies.forEach((s) => s.mockImplementation(() => undefined));
    logged = () => JSON.stringify(spies.flatMap((s) => s.mock.calls.map((c) => c.map((a) => String(a)))));
    TestBed.configureTestingModule({
      rethrowApplicationErrors: false,
      providers: [provideAppErrorHandling(), { provide: ToastController, useValue: { create } }],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('safeErrorTag', () => {
    it('solo conserva name y code', () => {
      expect(safeErrorTag({ name: 'PostgrestError', code: '42501', message: SECRETO, details: SECRETO })).toBe(
        'PostgrestError 42501',
      );
      expect(safeErrorTag(new TypeError(SECRETO))).toBe('TypeError');
    });
    it('valores que no son errores o con formato raro no filtran contenido', () => {
      expect(safeErrorTag(SECRETO)).toBe('desconocido');
      expect(safeErrorTag(null)).toBe('desconocido');
      expect(safeErrorTag({ name: SECRETO, code: SECRETO })).toBe('desconocido');
      expect(safeErrorTag({ name: 'Error', code: 23505 })).toBe('Error 23505');
    });
  });

  it('registra solo name y code, nunca el mensaje ni el stack', () => {
    const err = Object.assign(new Error(SECRETO), { code: 'PGRST116', details: SECRETO });
    TestBed.inject(ErrorHandler).handleError(err);
    expect(logged()).toContain('Error PGRST116');
    expect(logged()).not.toContain('rodilla');
    expect(logged()).not.toContain('ligamento');
  });

  it('muestra el aviso corto y no lo repite dentro del intervalo', async () => {
    const h = TestBed.inject(ErrorHandler);
    h.handleError(new Error('a'));
    h.handleError(new Error('b'));
    await vi.advanceTimersByTimeAsync(ERROR_TOAST_THROTTLE_MS - 1);
    h.handleError(new Error('c'));
    await vi.advanceTimersByTimeAsync(0);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].message).toBe('Algo falló. Intenta de nuevo.');
    expect(ERROR_TOAST_MESSAGE).toBe('Algo falló. Intenta de nuevo.');
    await vi.advanceTimersByTimeAsync(2);
    h.handleError(new Error('d'));
    await vi.advanceTimersByTimeAsync(0);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('nunca lanza, aunque el aviso falle', async () => {
    create.mockRejectedValue(new Error(SECRETO));
    const h = TestBed.inject(ErrorHandler);
    expect(() => h.handleError(new Error('x'))).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    expect(logged()).not.toContain('rodilla');
  });

  it('es el ErrorHandler registrado', () => {
    expect(TestBed.inject(ErrorHandler)).toBeInstanceOf(AppErrorHandler);
  });

  describe('integración', () => {
    it('un throw dentro de un effect llega al manejador: aviso visible y log sin el texto sensible', async () => {
      const n = signal(0);
      TestBed.runInInjectionContext(() =>
        effect(() => {
          n();
          throw new Error(SECRETO);
        }),
      );
      await vi.advanceTimersByTimeAsync(50);
      await vi.advanceTimersByTimeAsync(0);
      expect(create).toHaveBeenCalledTimes(1);
      expect(logged()).not.toContain('rodilla');
    });

    it('un error no capturado de la ventana llega al manejador', async () => {
      TestBed.inject(ErrorHandler); // crea el manejador y activa los oyentes globales
      TestBed.inject(ApplicationRef); // los oyentes se registran al arrancar el entorno
      const ev = new ErrorEvent('error', { error: new Error(SECRETO), message: SECRETO, cancelable: true });
      window.dispatchEvent(ev);
      await vi.advanceTimersByTimeAsync(0);
      expect(create).toHaveBeenCalledTimes(1);
      expect(logged()).not.toContain('rodilla');
    });
  });
});
