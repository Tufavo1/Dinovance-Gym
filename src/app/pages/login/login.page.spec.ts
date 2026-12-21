import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Capacitor } from '@capacitor/core';

import { AuthService } from '../../core/auth.service';
import { GuestModeService } from '../../core/guest-mode.service';
import { LoginPage } from './login.page';

describe('LoginPage: la contraseña no queda a la vista', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: { signIn: async () => ({ error: null }) } }],
    });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    return TestBed.createComponent(LoginPage).componentInstance;
  }

  it('al enviar el formulario vuelve a ocultarse', async () => {
    const page = setup();
    page.form.setValue({ email: 'a@b.cl', password: 'secreta' });
    page.showPassword.set(true);
    await page.submit();
    expect(page.showPassword()).toBe(false);
  });

  it('al salir de la pantalla vuelve a ocultarse', () => {
    const page = setup();
    page.showPassword.set(true);
    page.ionViewWillLeave();
    expect(page.showPassword()).toBe(false);
    page.showPassword.set(true);
    page.ngOnDestroy();
    expect(page.showPassword()).toBe(false);
  });
});

describe('LoginPage: recuperar contraseña', () => {
  function render(native: boolean) {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(native);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: { signIn: async () => ({ error: null }) } }],
    });
    const fixture = TestBed.createComponent(LoginPage);
    fixture.detectChanges();
    return fixture;
  }
  afterEach(() => vi.restoreAllMocks());

  it('en la APK abre la PWA pública en el navegador del sistema y lo avisa', () => {
    const fixture = render(true);
    const el: HTMLElement = fixture.nativeElement;
    const link = [...el.querySelectorAll('ion-button')].find((b) => b.textContent?.includes('Olvidaste'));
    expect((link as HTMLElement & { href?: string }).href).toBe('https://avanza.dinovance.cl/recuperar');
    expect(link?.getAttribute('routerlink')).toBeNull();
    expect(el.textContent).toContain('Se abrirá el navegador para recuperar tu contraseña.');
  });

  it('en la web navega dentro de la app, sin aviso', () => {
    const fixture = render(false);
    const el: HTMLElement = fixture.nativeElement;
    const link = [...el.querySelectorAll('ion-button')].find((b) => b.textContent?.includes('Olvidaste'));
    expect((link as HTMLElement & { href?: string }).href ?? '').not.toContain('avanza.dinovance.cl');
    expect(el.textContent).not.toContain('Se abrirá el navegador');
  });
});

describe('LoginPage: seguir sin cuenta', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { signIn: async () => ({ error: null }) } },
        { provide: GuestModeService, useValue: { start: vi.fn(), exit: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(LoginPage);
    fixture.detectChanges();
    return fixture;
  }

  it('ofrece "Seguir sin cuenta" junto a Entrar y al registro, con un solo botón relleno', () => {
    const el = setup().nativeElement as HTMLElement;
    const buttons = [...el.querySelectorAll('ion-button')];
    const labels = buttons.map((b) => b.textContent?.trim());
    expect(labels).toContain('Seguir sin cuenta');
    expect(labels).toContain('Entrar');
    expect(labels).toContain('¿No tienes cuenta? Regístrate');
    expect(buttons.filter((b) => !b.getAttribute('fill')).map((b) => b.textContent?.trim())).toEqual(['Entrar']);
  });

  it('"Seguir sin cuenta" lleva al inicio del invitado', () => {
    const el = setup().nativeElement as HTMLElement;
    const skip = [...el.querySelectorAll('ion-button')].find((b) => b.textContent?.trim() === 'Seguir sin cuenta');
    expect(skip?.getAttribute('href') ?? skip?.getAttribute('routerlink')).toContain('/invitado');
  });
});
