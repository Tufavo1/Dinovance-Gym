import { TestBed } from '@angular/core/testing';

import type { ForegroundShowOptions } from './workout-foreground.plugin';
import {
  PRESENCE_IDLE_MS,
  PRESENCE_NATIVE,
  PRESENCE_PERMISSION_KEY,
  WEB_NOTIFICATION_TAG,
  WorkoutPresenceService,
  shortTitle,
} from './workout-presence.service';

const native = {
  on: false,
  isAndroid: () => native.on,
  foreground: {
    show: vi.fn(async (_o: ForegroundShowOptions) => ({ ok: true })),
    stop: vi.fn(async () => ({ ok: true })),
    consumeOpenRequest: vi.fn(async () => ({ open: false, url: '' })),
  },
  notifications: { checkPermissions: vi.fn(), requestPermissions: vi.fn() },
};
const ln = native.notifications;
const fg = native.foreground;

function setNative(on: boolean) {
  native.on = on;
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function mockNotification(permission: NotificationPermission, requested: NotificationPermission = 'granted') {
  const requestPermission = vi.fn(async () => requested);
  vi.stubGlobal('Notification', { permission, requestPermission });
  return requestPermission;
}

function mockServiceWorker() {
  const close = vi.fn();
  const registration = {
    showNotification: vi.fn(async () => undefined),
    getNotifications: vi.fn(async () => [{ close }]),
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: vi.fn(async () => registration) },
  });
  return { registration, close };
}

function mockWakeLock() {
  const sentinels: { release: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn> }[] = [];
  const request = vi.fn(async () => {
    const s = { release: vi.fn(async () => undefined), addEventListener: vi.fn() };
    sentinels.push(s);
    return s;
  });
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  return { request, sentinels };
}

const created: WorkoutPresenceService[] = [];

function service() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [{ provide: PRESENCE_NATIVE, useValue: native }] });
  const svc = TestBed.inject(WorkoutPresenceService);
  created.push(svc);
  return svc;
}

beforeEach(() => {
  localStorage.clear();
  setNative(false);
  setVisibility('visible');
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: undefined });
});

afterEach(async () => {
  await Promise.all(created.splice(0).map((s) => s.stop()));
  vi.unstubAllGlobals();
});

describe('shortTitle', () => {
  it('recorta a 40, quita saltos y tolera no-cadenas', () => {
    expect(shortTitle('a'.repeat(60))).toHaveLength(40);
    expect(shortTitle('  Sentadilla\nbúlgara ')).toBe('Sentadilla búlgara');
    expect(shortTitle(undefined)).toBe('');
  });
});

describe('WorkoutPresenceService — permisos', () => {
  it('web: concedido, denegado, no soportado', async () => {
    const svc = service();
    mockNotification('default', 'granted');
    expect(await svc.ensurePermissions()).toBe('granted');
    expect(localStorage.getItem(PRESENCE_PERMISSION_KEY)).toBe('granted');

    localStorage.clear();
    mockNotification('default', 'denied');
    expect(await service().ensurePermissions()).toBe('denied');

    vi.stubGlobal('Notification', undefined);
    expect(await service().ensurePermissions()).toBe('unsupported');
  });

  it('web: no vuelve a preguntar si ya lo negó', async () => {
    const ask = mockNotification('default', 'denied');
    const svc = service();
    expect(await svc.ensurePermissions()).toBe('denied');
    expect(await svc.ensurePermissions()).toBe('denied');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('web: con remember=false no escribe localStorage pero recuerda en memoria', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const ask = mockNotification('default', 'denied');
    const svc = service();
    await svc.ensurePermissions({ remember: false });
    await svc.ensurePermissions({ remember: false });
    expect(set).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(1);
    set.mockRestore();
  });

  it('Android: pide con local-notifications y recuerda la negativa', async () => {
    setNative(true);
    ln.checkPermissions.mockResolvedValue({ display: 'prompt' });
    ln.requestPermissions.mockResolvedValue({ display: 'denied' });
    const svc = service();
    expect(await svc.ensurePermissions()).toBe('denied');
    expect(await svc.ensurePermissions()).toBe('denied');
    expect(ln.requestPermissions).toHaveBeenCalledTimes(1);
  });

  it('Android: ya concedido no pregunta; concedido tras preguntar', async () => {
    setNative(true);
    ln.checkPermissions.mockResolvedValue({ display: 'granted' });
    expect(await service().ensurePermissions()).toBe('granted');
    expect(ln.requestPermissions).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    localStorage.clear();
    ln.checkPermissions.mockResolvedValue({ display: 'prompt' });
    ln.requestPermissions.mockResolvedValue({ display: 'granted' });
    expect(await service().ensurePermissions()).toBe('granted');
  });

  it('nunca lanza si el plugin falla', async () => {
    setNative(true);
    ln.checkPermissions.mockRejectedValue(new Error('x'));
    expect(await service().ensurePermissions()).toBe('unsupported');
  });
});

describe('WorkoutPresenceService — Android', () => {
  beforeEach(() => {
    setNative(true);
    ln.checkPermissions.mockResolvedValue({ display: 'granted' });
  });

  it('start/update envían solo fase, título corto y fin del descanso', async () => {
    const svc = service();
    const end = Date.now() + 90_000;
    await svc.start({ phase: 'rest', restEndsAt: end, title: 'Press banca' });
    expect(fg.show).toHaveBeenCalledWith({ phase: 'rest', title: 'Press banca', restEndsAt: end });
    await svc.update({ phase: 'exercise', title: 'Remo' });
    expect(fg.show).toHaveBeenLastCalledWith({ phase: 'exercise', title: 'Remo' });
    expect(Object.keys(fg.show.mock.calls[1][0]).sort()).toEqual(['phase', 'title']);
  });

  it('sin permiso no inicia el servicio', async () => {
    ln.checkPermissions.mockResolvedValue({ display: 'denied' });
    await service().start({ phase: 'exercise', title: 'x' });
    expect(fg.show).not.toHaveBeenCalled();
  });

  it('stop detiene el servicio, es idempotente y no usa wake lock del navegador', async () => {
    const { request } = mockWakeLock();
    const svc = service();
    await svc.start({ phase: 'other', title: '' });
    await svc.stop();
    await svc.stop();
    expect(fg.stop).toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    await svc.update({ phase: 'rest', restEndsAt: Date.now() + 5000, title: 'x' });
    expect(fg.show).toHaveBeenCalledTimes(1);
  });

  it('stop espera a que termine un show en curso (sin carrera show→stop)', async () => {
    const order: string[] = [];
    let release!: () => void;
    fg.show.mockImplementationOnce(async () => {
      order.push('show:inicio');
      await new Promise<void>((r) => (release = r));
      order.push('show:fin');
      return { ok: true };
    });
    fg.stop.mockImplementationOnce(async () => {
      order.push('stop');
      return { ok: true };
    });
    const svc = service();
    const started = svc.start({ phase: 'exercise', title: 'a' });
    await flush();
    const stopped = svc.stop();
    await flush();
    expect(order).toEqual(['show:inicio']); // stop aún espera
    release();
    await Promise.all([started, stopped]);
    expect(order).toEqual(['show:inicio', 'show:fin', 'stop']);
  });

  it('stop sin ningún show previo no toca el servicio nativo', async () => {
    const svc = service();
    await svc.stop();
    expect(fg.stop).not.toHaveBeenCalled();
  });

  it('nunca lanza si el plugin nativo falla', async () => {
    fg.show.mockRejectedValueOnce(new Error('x'));
    fg.stop.mockRejectedValueOnce(new Error('x'));
    const svc = service();
    await expect(svc.start({ phase: 'exercise', title: 'a' })).resolves.toBeUndefined();
    await expect(svc.stop()).resolves.toBeUndefined();
  });
});

describe('WorkoutPresenceService — web', () => {
  it('wake lock: se pide al empezar, se re-adquiere al volver visible y se libera al parar', async () => {
    const { request, sentinels } = mockWakeLock();
    const svc = service();
    await svc.start({ phase: 'exercise', title: 'a' });
    expect(request).toHaveBeenCalledWith('screen');
    // El navegador lo suelta al ocultar la página.
    sentinels[0].addEventListener.mock.calls[0][1]();
    setVisibility('hidden');
    setVisibility('visible');
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    await svc.stop();
    expect(sentinels[1].release).toHaveBeenCalled();
    setVisibility('hidden');
    setVisibility('visible');
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('sin wake lock o si lo rechazan no pasa nada', async () => {
    const svc = service();
    await expect(svc.start({ phase: 'exercise', title: 'a' })).resolves.toBeUndefined();
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request: vi.fn(async () => Promise.reject(new Error('NotAllowed'))) },
    });
    const other = service();
    await expect(other.start({ phase: 'exercise', title: 'a' })).resolves.toBeUndefined();
    await svc.stop();
  });

  it('muestra "Descanso" con la hora de fin solo en descanso + oculta + permiso', async () => {
    mockNotification('granted');
    const { registration } = mockServiceWorker();
    const svc = service();
    await svc.start({ phase: 'rest', restEndsAt: Date.now() + 60_000, title: 'Sentadilla' });
    expect(registration.showNotification).not.toHaveBeenCalled(); // visible
    setVisibility('hidden');
    await flush();
    expect(registration.showNotification).toHaveBeenCalledTimes(1);
    const [title, opts] = registration.showNotification.mock.calls[0] as unknown as [string, NotificationOptions];
    expect(title).toBe('Descanso');
    expect(opts.body).toMatch(/^Termina a las \d{2}:\d{2}$/);
    expect(opts.tag).toBe(WEB_NOTIFICATION_TAG);
    expect(opts.data).toEqual({ onActionClick: { default: { operation: 'focusLastFocusedOrOpen', url: '/' } } });
    expect(JSON.stringify([title, opts])).not.toContain('Sentadilla');
    await svc.stop();
  });

  it('no muestra fuera de descanso, sin permiso o con el descanso vencido', async () => {
    const perm = mockNotification('granted');
    const { registration } = mockServiceWorker();
    const svc = service();
    await svc.start({ phase: 'exercise', title: 'a' });
    setVisibility('hidden');
    await flush();
    await svc.update({ phase: 'rest', restEndsAt: Date.now() - 1000, title: 'a' });
    expect(registration.showNotification).not.toHaveBeenCalled();
    await svc.stop();

    vi.stubGlobal('Notification', { permission: 'default', requestPermission: perm });
    const other = service();
    await other.start({ phase: 'rest', restEndsAt: Date.now() + 60_000, title: 'a' });
    setVisibility('hidden');
    await flush();
    expect(registration.showNotification).not.toHaveBeenCalled();
    await other.stop();
  });

  it('cierra la notificación al volver visible, al salir del descanso y al parar', async () => {
    mockNotification('granted');
    const { close, registration } = mockServiceWorker();
    const svc = service();
    await svc.start({ phase: 'rest', restEndsAt: Date.now() + 60_000, title: 'a' });
    setVisibility('hidden');
    await flush();
    close.mockClear();
    setVisibility('visible');
    await flush();
    expect(registration.getNotifications).toHaveBeenCalledWith({ tag: WEB_NOTIFICATION_TAG });
    expect(close).toHaveBeenCalledTimes(1);
    close.mockClear();
    await svc.stop();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('sin service worker (iOS PWA / dev) degrada sin errores', async () => {
    mockNotification('granted');
    const svc = service();
    await svc.start({ phase: 'rest', restEndsAt: Date.now() + 60_000, title: 'a' });
    setVisibility('hidden');
    await flush();
    await expect(svc.stop()).resolves.toBeUndefined();
  });

  it('start repetido no duplica oyentes ni wake locks', async () => {
    const { request } = mockWakeLock();
    const svc = service();
    await svc.start({ phase: 'exercise', title: 'a' });
    await svc.start({ phase: 'exercise', title: 'b' });
    expect(request).toHaveBeenCalledTimes(1);
    await svc.stop();
  });

  describe('needsPrompt y decline', () => {
    it('web: pregunta solo si el permiso está sin decidir y se recuerda "Ahora no"', async () => {
      mockNotification('default');
      const svc = service();
      expect(await svc.needsPrompt()).toBe(true);
      svc.decline();
      expect(await svc.needsPrompt()).toBe(false);
      expect(localStorage.getItem(PRESENCE_PERMISSION_KEY)).toBe('denied');
    });

    it('decline sin recordar no escribe en storage', async () => {
      mockNotification('default');
      const svc = service();
      svc.decline({ remember: false });
      expect(localStorage.getItem(PRESENCE_PERMISSION_KEY)).toBeNull();
      expect(await svc.needsPrompt()).toBe(false);
    });

    it('web: no pregunta si ya está concedido, negado o sin soporte', async () => {
      mockNotification('granted');
      expect(await service().needsPrompt()).toBe(false);
      mockNotification('denied');
      expect(await service().needsPrompt()).toBe(false);
      vi.stubGlobal('Notification', undefined);
      expect(await service().needsPrompt()).toBe(false);
    });

    it('Android: pregunta si no hay permiso ni decisión previa', async () => {
      setNative(true);
      ln.checkPermissions.mockResolvedValue({ display: 'prompt' });
      expect(await service().needsPrompt()).toBe(true);
      ln.checkPermissions.mockResolvedValue({ display: 'granted' });
      expect(await service().needsPrompt()).toBe(false);
    });
  });
});

describe('WorkoutPresenceService — reanudación, inactividad y notificación', () => {
  afterEach(() => vi.useRealTimers());

  it('Android: la ruta del entrenamiento viaja al servicio nativo; otra ruta se ignora', async () => {
    setNative(true);
    ln.checkPermissions.mockResolvedValue({ display: 'granted' });
    const svc = service();
    svc.setResumeUrl('https://evil.example/x');
    await svc.start({ phase: 'exercise', title: 'a' });
    expect(fg.show.mock.calls[0][0].url).toBeUndefined();
    svc.setResumeUrl('/invitado/entrenar/abc-123');
    await svc.update({ phase: 'exercise', title: 'a' });
    expect(fg.show.mock.calls[1][0].url).toBe('/invitado/entrenar/abc-123');
    svc.setResumeUrl('//evil.example');
    await svc.update({ phase: 'exercise', title: 'a' });
    expect(fg.show.mock.calls[2][0].url).toBeUndefined();
  });

  it('Android: consumeOpenRequest devuelve la ruta una sola vez y rechaza rutas ajenas', async () => {
    setNative(true);
    const svc = service();
    fg.consumeOpenRequest.mockResolvedValueOnce({ open: true, url: '/entrenar/d1' });
    expect(await svc.consumeOpenRequest()).toBe('/entrenar/d1');
    expect(await svc.consumeOpenRequest()).toBeNull();
    fg.consumeOpenRequest.mockResolvedValueOnce({ open: true, url: '/ajustes' });
    expect(await svc.consumeOpenRequest()).toBeNull();
    fg.consumeOpenRequest.mockRejectedValueOnce(new Error('x'));
    expect(await svc.consumeOpenRequest()).toBeNull();
    setNative(false);
    expect(await service().consumeOpenRequest()).toBeNull();
  });

  it('stopOrphan detiene el nativo solo en Android y sin presencia activa', async () => {
    setNative(false);
    await service().stopOrphan();
    expect(fg.stop).not.toHaveBeenCalled();
    setNative(true);
    ln.checkPermissions.mockResolvedValue({ display: 'granted' });
    const svc = service();
    await svc.stopOrphan();
    expect(fg.stop).toHaveBeenCalledTimes(1);
    await svc.start({ phase: 'exercise', title: 'a' });
    fg.stop.mockClear();
    await svc.stopOrphan();
    expect(fg.stop).not.toHaveBeenCalled();
  });

  it('Android: permiso revocado en los ajustes no vuelve a preguntar ni lanza', async () => {
    setNative(true);
    localStorage.setItem(PRESENCE_PERMISSION_KEY, 'granted');
    ln.checkPermissions.mockResolvedValue({ display: 'denied' });
    const svc = service();
    expect(await svc.needsPrompt()).toBe(false);
    expect(await svc.ensurePermissions()).toBe('denied');
    expect(ln.requestPermissions).not.toHaveBeenCalled();
    await svc.start({ phase: 'exercise', title: 'a' });
    expect(fg.show).not.toHaveBeenCalled();
  });

  it('invitado: la pregunta no se repite en la misma sesión de app y no escribe storage', async () => {
    setNative(true);
    const set = vi.spyOn(Storage.prototype, 'setItem');
    ln.checkPermissions.mockResolvedValue({ display: 'prompt' });
    const svc = service();
    expect(await svc.needsPrompt()).toBe(true);
    svc.decline({ remember: false });
    expect(await svc.needsPrompt()).toBe(false);
    expect(set).not.toHaveBeenCalled();
    set.mockRestore();
  });

  it('tras 30 min sin cambios se detiene (borrador intacto) y el siguiente cambio la retoma sin permiso', async () => {
    vi.useFakeTimers();
    setNative(true);
    ln.checkPermissions.mockResolvedValue({ display: 'granted' });
    const svc = service();
    await svc.start({ phase: 'exercise', title: 'a' });
    await vi.advanceTimersByTimeAsync(PRESENCE_IDLE_MS - 1000);
    expect(fg.stop).not.toHaveBeenCalled();
    await svc.update({ phase: 'exercise', title: 'a' }); // actividad: reinicia el plazo
    await vi.advanceTimersByTimeAsync(PRESENCE_IDLE_MS - 1000);
    expect(fg.stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(fg.stop).toHaveBeenCalledTimes(1);
    expect(svc.isActive()).toBe(false);
    fg.show.mockClear();
    await svc.update({ phase: 'exercise', title: 'b' });
    expect(svc.isActive()).toBe(true);
    expect(fg.show).toHaveBeenCalledTimes(1);
    expect(ln.requestPermissions).not.toHaveBeenCalled();
    await svc.stop();
    await vi.advanceTimersByTimeAsync(PRESENCE_IDLE_MS * 2);
    expect(fg.stop).toHaveBeenCalledTimes(2);
    await svc.update({ phase: 'exercise', title: 'c' }); // detenida a propósito: no revive
    expect(svc.isActive()).toBe(false);
  });

  it('web: la inactividad libera el wake lock', async () => {
    vi.useFakeTimers();
    const { sentinels } = mockWakeLock();
    const svc = service();
    await svc.start({ phase: 'exercise', title: 'a' });
    await vi.advanceTimersByTimeAsync(0);
    expect(sentinels).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(PRESENCE_IDLE_MS + 10);
    expect(sentinels[0].release).toHaveBeenCalled();
  });

  it('web: tocar la notificación abre la ruta del entrenamiento', async () => {
    const { registration } = mockServiceWorker();
    mockNotification('granted');
    const svc = service();
    svc.setResumeUrl('/entrenar/d1');
    await svc.start({ phase: 'rest', restEndsAt: Date.now() + 60_000, title: 'a' });
    setVisibility('hidden');
    await flush();
    const opts = registration.showNotification.mock.calls[0] as unknown as [string, { data: unknown }];
    expect(JSON.stringify(opts[1].data)).toContain('/entrenar/d1');
  });
});
