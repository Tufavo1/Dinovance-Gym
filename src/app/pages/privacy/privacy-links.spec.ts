import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { ModalController, ToastController } from '@ionic/angular';

import { AuthService } from '../../core/auth.service';
import { ConsentService } from '../../core/consent.service';
import { DraftService } from '../../core/drafts.service';
import { ExerciseService } from '../../core/exercise.service';
import { GuestModeService } from '../../core/guest-mode.service';
import { ProfileService } from '../../core/profile.service';
import { RoutineLibraryService } from '../../core/routine-library.service';
import { RoutineService } from '../../core/routine.service';
import { localStore } from '../../core/local-store';
import { PublishSheetComponent } from '../../shared/publish-sheet.component';
import { LoginPage } from '../login/login.page';
import { OnboardingPage } from '../onboarding/onboarding.page';
import { RegisterPage } from '../register/register.page';

const hasPrivacyLink = (el: HTMLElement) =>
  !!el.querySelector('a[href="/privacidad"], [href="/privacidad"], [routerlink="/privacidad"]');

describe('enlaces a /privacidad', () => {
  const toasts = { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } };

  it('el inicio de sesión enlaza a la política', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { signIn: async () => ({ error: null }) } },
        { provide: ConsentService, useValue: { acceptPolicy: vi.fn() } },
      ],
    });
    const f = TestBed.createComponent(LoginPage);
    f.detectChanges();
    expect(hasPrivacyLink(f.nativeElement)).toBe(true);
  });

  it('el registro trae la línea de aceptación con el enlace', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { signUp: vi.fn() } },
        { provide: ConsentService, useValue: { acceptPolicy: vi.fn() } },
        toasts,
      ],
    });
    const f = TestBed.createComponent(RegisterPage);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Al crear tu cuenta aceptas la Política de privacidad');
    expect(hasPrivacyLink(el)).toBe(true);
  });

  it('el onboarding enlaza a la política junto al permiso de salud', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ProfileService,
          useValue: {
            load: async () => undefined,
            health: () => null,
            injuries: () => [],
            profile: () => ({ gender: 'femenino' }),
          },
        },
        {
          provide: DraftService,
          useValue: {
            forCurrentUser: () => ({ owner: 'u', get: () => null, set: () => undefined, remove: () => undefined }),
          },
        },
        toasts,
      ],
    });
    const f = TestBed.createComponent(OnboardingPage);
    f.componentInstance.step.set(f.componentInstance.total - 1);
    f.detectChanges();
    expect(hasPrivacyLink(f.nativeElement)).toBe(true);
  });
});

describe('VULN-015: aviso de alcance de los datos de salud al publicar', () => {
  it('dice que los datos de salud elegidos los ve cualquier persona con cuenta', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ModalController, useValue: { dismiss: vi.fn() } },
        { provide: ProfileService, useValue: { profile: () => null, health: () => null, injuries: () => [] } },
        { provide: RoutineLibraryService, useValue: {} },
        { provide: RoutineService, useValue: { loadById: async () => null } },
        { provide: ExerciseService, useValue: { ensureLoaded: async () => undefined, byId: () => new Map() } },
      ],
    });
    const f = TestBed.createComponent(PublishSheetComponent);
    f.componentRef.setInput('routineId', 'r1');
    f.componentRef.setInput('routineName', 'Rutina');
    f.detectChanges();
    const fields = (f.nativeElement as HTMLElement).querySelector('fieldset.fields')!;
    expect(fields.textContent).toContain('Los datos de salud que marques los ve cualquier persona con cuenta.');
  });
});

describe('aceptación de la política al crear la cuenta (ERR-003 y consentimiento)', () => {
  const acceptPolicy = vi.fn(async () => '2026-12-21T10:00:00Z');
  let signUp: ReturnType<typeof vi.fn>;

  function setup(session: unknown) {
    signUp = vi.fn(async () => ({ data: { session }, error: null }));
    acceptPolicy.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { signUp } },
        { provide: ConsentService, useValue: { acceptPolicy } },
        { provide: GuestModeService, useValue: { exit: vi.fn() } },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const page = TestBed.createComponent(RegisterPage).componentInstance;
    page.form.setValue({
      fullName: 'Persona Prueba',
      gender: 'femenino',
      birthDate: '1990-01-01',
      weightKg: '60',
      heightCm: '165',
      country: 'Chile',
      email: 'Prueba@Example.test',
      password: 'abc12345',
      password2: 'abc12345',
    });
    return { page, navigate };
  }

  afterEach(() => localStore.remove('policy-accept-for'));

  it('con sesión inmediata registra la aceptación y sigue al onboarding', async () => {
    const { page, navigate } = setup({ user: { id: 'u' } });
    await page.submit();
    expect(acceptPolicy).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/onboarding', { replaceUrl: true });
  });

  it('si el registro de la aceptación falla, igual sigue (la hoja de /home vuelve a pedirla)', async () => {
    const { page, navigate } = setup({ user: { id: 'u' } });
    acceptPolicy.mockRejectedValueOnce(new Error('red'));
    await page.submit();
    expect(navigate).toHaveBeenCalledWith('/onboarding', { replaceUrl: true });
  });

  it('sin sesión (falta confirmar el correo) no guarda el correo en el teléfono y no registra aún la aceptación', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { page } = setup(null);
    await page.submit();
    expect(acceptPolicy).not.toHaveBeenCalled();
    expect(setItem.mock.calls.some(([, v]) => String(v).includes('prueba@example.test'))).toBe(false);
    expect(localStore.get('policy-accept-for')).toBeNull();
    setItem.mockRestore();
  });

  it('el primer inicio de sesión no registra la aceptación: la hoja de Inicio la pide', async () => {
    acceptPolicy.mockClear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { signIn: async () => ({ error: null }) } },
        { provide: ConsentService, useValue: { acceptPolicy } },
        { provide: GuestModeService, useValue: { exit: vi.fn() } },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const login = TestBed.createComponent(LoginPage).componentInstance;
    login.form.setValue({ email: 'Prueba@example.test', password: 'abc12345' });
    await login.submit();
    expect(acceptPolicy).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/home', { replaceUrl: true });
  });

  it('ERR-003: a las 22:00 en Santiago, "hoy" del registro es la fecha local y no la de UTC', () => {
    const env = (process as unknown as { env: Record<string, string | undefined> }).env;
    const prevTz = env['TZ'];
    env['TZ'] = 'America/Santiago';
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-21T01:00:00Z')); // 22:00 del 20 de diciembre en Santiago (verano)
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: AuthService, useValue: { session: signal(null) } },
          { provide: ConsentService, useValue: {} },
        ],
      });
      expect(TestBed.createComponent(RegisterPage).componentInstance.today).toBe('2026-12-20');
    } finally {
      vi.useRealTimers();
      if (prevTz === undefined) delete env['TZ'];
      else env['TZ'] = prevTz;
    }
  });
});
