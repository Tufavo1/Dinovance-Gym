import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';

import { AppComponent, UPDATE_CHECK_MS } from './app.component';
import { WorkoutPresenceService } from './core/background/workout-presence.service';
import { AppUpdateService } from './core/app-update.service';

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })) } }));

describe('AppComponent', () => {
  it('should create the app', async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), provideServiceWorker('ngsw-worker.js', { enabled: false })],
    }).compileComponents();

    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });
});

describe('AppComponent: actualizaciones de la PWA', () => {
  async function setup(url = '/home') {
    const { NavigationEnd, Router } = await import('@angular/router');
    const { SwUpdate } = await import('@angular/service-worker');
    const { ToastController } = await import('@ionic/angular');
    const { Subject } = await import('rxjs');
    const versions = new Subject<{ type: string }>();
    const routerEvents = new Subject<unknown>();
    const router = { url, events: routerEvents.asObservable() };
    const updates = {
      isEnabled: true,
      versionUpdates: versions.asObservable(),
      unrecoverable: new Subject<unknown>().asObservable(),
      checkForUpdate: vi.fn(() => Promise.resolve(false)),
    };
    const present = vi.fn(() => Promise.resolve());
    const toasts = {
      create: vi.fn(() => Promise.resolve({ present, onDidDismiss: () => new Promise(() => undefined) })),
    };
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        { provide: SwUpdate, useValue: updates },
        { provide: Router, useValue: router },
        { provide: ToastController, useValue: toasts },
      ],
    });
    TestBed.overrideComponent(AppComponent, { set: { template: '', imports: [] } });
    TestBed.createComponent(AppComponent);
    return { versions, routerEvents, router, updates, toasts, NavigationEnd };
  }

  afterEach(() => vi.useRealTimers());

  it('busca una versión nueva al volver a primer plano', async () => {
    const { updates } = await setup();
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('busca una versión nueva cada 6 horas', async () => {
    vi.useFakeTimers();
    const { updates } = await setup();
    vi.advanceTimersByTime(UPDATE_CHECK_MS * 2 + 1000);
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it('ofrece recargar al llegar la versión nueva', async () => {
    const { versions, toasts } = await setup('/home');
    versions.next({ type: 'VERSION_READY' });
    await vi.waitFor(() => expect(toasts.create).toHaveBeenCalledTimes(1));
  });

  it('no interrumpe un entrenamiento: espera a salir de él', async () => {
    const { versions, routerEvents, router, toasts, NavigationEnd } = await setup('/entrenar/abc');
    versions.next({ type: 'VERSION_READY' });
    expect(toasts.create).not.toHaveBeenCalled();
    routerEvents.next(new NavigationEnd(1, '/entrenar/abc', '/entrenar/abc'));
    expect(toasts.create).not.toHaveBeenCalled();
    router.url = '/home';
    routerEvents.next(new NavigationEnd(2, '/home', '/home'));
    await vi.waitFor(() => expect(toasts.create).toHaveBeenCalledTimes(1));
  });
});

describe('AppComponent: notificación del entrenamiento (APK)', () => {
  let stateCb: (s: { isActive: boolean }) => void;
  const presence = { consumeOpenRequest: vi.fn(), stopOrphan: vi.fn(async () => undefined) };
  const router = {
    url: '/home',
    events: { pipe: () => ({ subscribe: () => undefined }) },
    navigateByUrl: vi.fn(async () => true),
  };

  beforeEach(() => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.mocked(App.addListener).mockImplementation(((_e: string, cb: typeof stateCb) => {
      stateCb = cb;
      return Promise.resolve({ remove: vi.fn() });
    }) as never);
    presence.consumeOpenRequest.mockReset();
    presence.stopOrphan.mockClear();
    router.navigateByUrl.mockClear();
    router.url = '/home';
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        { provide: SwUpdate, useValue: { isEnabled: false } },
        { provide: Router, useValue: router },
        { provide: WorkoutPresenceService, useValue: presence },
        { provide: AppUpdateService, useValue: { native: true, dailyNativeCheck: async () => null } },
      ],
    });
    TestBed.overrideComponent(AppComponent, { set: { template: '', imports: [] } });
  });
  afterEach(() => vi.mocked(Capacitor.isNativePlatform).mockRestore());

  const flushAll = () => new Promise((r) => setTimeout(r, 0));

  it('al abrir sin tocar la notificación detiene un servicio huérfano', async () => {
    presence.consumeOpenRequest.mockResolvedValue(null);
    TestBed.createComponent(AppComponent);
    await flushAll();
    expect(presence.stopOrphan).toHaveBeenCalledTimes(1);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('al abrir tocando la notificación navega al entrenamiento y no detiene nada', async () => {
    presence.consumeOpenRequest.mockResolvedValue('/invitado/entrenar/d1');
    TestBed.createComponent(AppComponent);
    await flushAll();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/invitado/entrenar/d1');
    expect(presence.stopOrphan).not.toHaveBeenCalled();
  });

  it('al volver a primer plano navega solo si no está ya en el entrenamiento', async () => {
    presence.consumeOpenRequest.mockResolvedValue(null);
    TestBed.createComponent(AppComponent);
    await flushAll();
    presence.consumeOpenRequest.mockResolvedValue('/entrenar/d1');
    router.url = '/entrenar/d1';
    stateCb({ isActive: true });
    await flushAll();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    router.url = '/home';
    stateCb({ isActive: true });
    await flushAll();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/entrenar/d1');
    presence.stopOrphan.mockClear();
    presence.consumeOpenRequest.mockResolvedValue(null);
    stateCb({ isActive: true });
    await flushAll();
    expect(presence.stopOrphan).not.toHaveBeenCalled();
  });
});
