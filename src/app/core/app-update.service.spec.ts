import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';

import { AppUpdateService, parseRemoteVersion } from './app-update.service';
import { APP_VERSION } from './app-version';

describe('parseRemoteVersion', () => {
  it('acepta la forma esperada y limpia las novedades', () => {
    expect(parseRemoteVersion({ version: '1.2.3', notes: ['Rápido = fácil', 'Otra', 3] })).toEqual({
      version: '1.2.3',
      notes: ['Rápido es fácil', 'Otra'],
    });
  });
  it('limita a 4 novedades y descarta lo que no sirve', () => {
    expect(parseRemoteVersion({ version: '1.0.0', notes: ['a', 'b', 'c', 'd', 'e'] })?.notes).toHaveLength(4);
    expect(parseRemoteVersion({ version: 'x' })).toBeNull();
    expect(parseRemoteVersion(null)).toBeNull();
    expect(parseRemoteVersion({ version: '1.0.0' })?.notes).toEqual([]);
  });
});

describe('AppUpdateService (PWA)', () => {
  let swNew = false;
  const sw = {
    isEnabled: true,
    checkForUpdate: () => Promise.resolve(swNew),
    activateUpdate: () => Promise.resolve(true),
  };
  const remote = (version: string) =>
    vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ version, notes: ['Novedad uno', 'Novedad dos'] }), { status: 200 }),
      );

  beforeEach(() => {
    swNew = false;
    TestBed.configureTestingModule({ providers: [{ provide: SwUpdate, useValue: sw }] });
  });
  afterEach(() => vi.restoreAllMocks());

  it('dice que estás al día cuando la versión publicada es la misma', async () => {
    remote(APP_VERSION);
    const s = TestBed.inject(AppUpdateService);
    expect((await s.check()).kind).toBe('current');
  });

  it('avisa de la versión nueva con sus novedades cuando el service worker la encontró', async () => {
    remote('9.9.9');
    swNew = true;
    const s = TestBed.inject(AppUpdateService);
    expect(await s.check()).toEqual({ kind: 'available', version: '9.9.9', notes: ['Novedad uno', 'Novedad dos'] });
  });

  it('sin internet no inventa nada: error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const s = TestBed.inject(AppUpdateService);
    expect((await s.check()).kind).toBe('error');
  });

  it('pide version.json sin usar copias guardadas', async () => {
    const spy = remote(APP_VERSION);
    await TestBed.inject(AppUpdateService).check();
    expect(String(spy.mock.calls[0][0])).toMatch(/^\/version\.json\?t=\d+$/);
    expect(spy.mock.calls[0][1]).toMatchObject({ cache: 'no-store', credentials: 'omit' });
  });

  it('si el sitio responde HTML (fallback SPA) no se puede comprobar: error sin romper', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    const s = TestBed.inject(AppUpdateService);
    expect(await s.fetchRemote()).toBeNull();
    expect((await s.check()).kind).toBe('error');
  });

  it('la búsqueda diaria solo corre en la APK', async () => {
    expect(await TestBed.inject(AppUpdateService).dailyNativeCheck()).toBeNull();
  });
});
