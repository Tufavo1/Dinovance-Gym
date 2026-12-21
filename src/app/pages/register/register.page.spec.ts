import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { AuthService } from '../../core/auth.service';
import { GuestModeService } from '../../core/guest-mode.service';
import { SIGNUP_CAP_USER_MESSAGE } from '../../core/signup-cap';
import { REGISTER_FAILED_MESSAGE, RegisterPage, registerErrorMessage } from './register.page';

describe('RegisterPage: la contraseña no queda a la vista', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { signUp: async () => ({ data: { session: null }, error: null }) } },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    return TestBed.createComponent(RegisterPage).componentInstance;
  }

  it('al enviar el formulario vuelve a ocultarse', async () => {
    const page = setup();
    page.showPassword.set(true);
    await page.submit(); // aunque el formulario sea inválido, no debe quedar visible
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

describe('RegisterPage: correo ya registrado y datos mínimos', () => {
  it('el mensaje de correo existente es neutro', () => {
    expect(REGISTER_FAILED_MESSAGE).toBe(
      'No pudimos crear la cuenta. Si ya tienes una, inicia sesión o recupera tu contraseña.',
    );
    expect(registerErrorMessage('User already registered')).toBe(REGISTER_FAILED_MESSAGE);
    expect(registerErrorMessage('A user has already been registered')).toBe(REGISTER_FAILED_MESSAGE);
    expect(registerErrorMessage('Invalid login credentials')).not.toBe(REGISTER_FAILED_MESSAGE);
  });

  it('ya no pide teléfono ni lo envía', async () => {
    const signUp = vi.fn(async () => ({ data: { session: null }, error: null }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { signUp } },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(RegisterPage);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(page.form.get('phone')).toBeNull();
    expect(fixture.nativeElement.querySelector('#reg-phone')).toBeNull();
    page.form.setValue({
      fullName: 'Ana Pérez',
      gender: 'femenino',
      birthDate: '1990-01-01',
      weightKg: '60',
      heightCm: '165',
      country: 'Chile',
      email: 'ana@correo.cl',
      password: 'clave1234',
      password2: 'clave1234',
    });
    await page.submit();
    expect(signUp).toHaveBeenCalledTimes(1);
    const metadata = (signUp.mock.calls[0] as unknown as unknown[])[2] as Record<string, unknown>;
    expect('phone' in metadata).toBe(false);
  });
});

describe('RegisterPage: tope diario y confirmación de correo', () => {
  const VALID = {
    fullName: 'Ana Pérez',
    gender: 'femenino',
    birthDate: '1990-01-01',
    weightKg: '60',
    heightCm: '165',
    country: 'Chile',
    email: 'ana@correo.cl',
    password: 'clave1234',
    password2: 'clave1234',
  };

  function setup(result: unknown) {
    const exit = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { signUp: vi.fn(async () => result) } },
        { provide: GuestModeService, useValue: { exit } },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(RegisterPage);
    fixture.detectChanges();
    fixture.componentInstance.form.setValue(VALID);
    return { fixture, page: fixture.componentInstance, exit, navigate };
  }

  it('con el tope diario muestra el mensaje corto (el servidor responde un 500 genérico)', async () => {
    const { page, exit } = setup({
      data: { session: null },
      error: { status: 500, code: 'unexpected_failure', message: 'Database error saving new user' },
    });
    await page.submit();
    expect(page.formError()).toBe(SIGNUP_CAP_USER_MESSAGE);
    expect(exit).not.toHaveBeenCalled();
  });

  it('un error corriente sigue con su mensaje de siempre', async () => {
    const { page } = setup({ data: { session: null }, error: { message: 'User already registered' } });
    await page.submit();
    expect(page.formError()).toBe(REGISTER_FAILED_MESSAGE);
  });

  it('sin sesión (correo por confirmar) muestra "Revisa tu correo" y no entra a la app', async () => {
    const { fixture, page, exit, navigate } = setup({ data: { session: null }, error: null });
    await page.submit();
    fixture.detectChanges();
    expect(page.checkEmail()).toBe(true);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Revisa tu correo');
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('con sesión borra lo temporal del invitado y sigue al cuestionario de salud', async () => {
    const { page, exit, navigate } = setup({ data: { session: { user: {} } }, error: null });
    await page.submit();
    expect(exit).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/onboarding', { replaceUrl: true });
  });
});
