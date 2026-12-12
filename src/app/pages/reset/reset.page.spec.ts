import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { AuthService } from '../../core/auth.service';
import { recoveryGuard } from './recovery.guard';
import { ResetPage } from './reset.page';

describe('ResetPage: contraseña nueva', () => {
  function setup(update: (p: string) => Promise<void> = async () => undefined) {
    const updatePassword = vi.fn(update);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { updatePassword } },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ResetPage);
    fixture.detectChanges();
    return { fixture, page: fixture.componentInstance, updatePassword, navigate };
  }

  it.each([
    ['abc1', 'Mínimo 8 caracteres.'],
    ['sololetras', 'Usa letras y números.'],
    ['12345678', 'Usa letras y números.'],
  ])('rechaza "%s" con el mensaje junto al campo', async (password, message) => {
    const { fixture, page, updatePassword } = setup();
    page.form.setValue({ password, password2: password });
    await page.submit();
    fixture.detectChanges();
    expect(updatePassword).not.toHaveBeenCalled();
    expect(page.passwordError()).toBe(message);
    const input = fixture.nativeElement.querySelector('#res-password') as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('res-password-error');
  });

  it('exige que las dos contraseñas coincidan', async () => {
    const { page, updatePassword } = setup();
    page.form.setValue({ password: 'clave1234', password2: 'clave12345' });
    await page.submit();
    expect(updatePassword).not.toHaveBeenCalled();
    expect(page.password2Error()).toBe('Las contraseñas no coinciden.');
  });

  it('con datos válidos actualiza la contraseña y va a home', async () => {
    const { page, updatePassword, navigate } = setup();
    page.form.setValue({ password: 'clave1234', password2: 'clave1234' });
    await page.submit();
    expect(updatePassword).toHaveBeenCalledWith('clave1234');
    expect(navigate).toHaveBeenCalledWith('/home', { replaceUrl: true });
  });

  it('si falla muestra el error y deja reintentar', async () => {
    const { page, navigate } = setup(async () => {
      throw new Error('network');
    });
    page.form.setValue({ password: 'clave1234', password2: 'clave1234' });
    await page.submit();
    expect(page.formError()).not.toBe('');
    expect(page.busy()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('recoveryGuard', () => {
  function run(recovery: boolean) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { initialized: Promise.resolve(), recoveryMode: signal(recovery) } },
      ],
    });
    return TestBed.runInInjectionContext(() => recoveryGuard({} as never, {} as never));
  }

  it('deja pasar con el enlace de recuperación', async () => {
    expect(await run(true)).toBe(true);
  });

  it('sin enlace válido manda a pedir uno nuevo', async () => {
    const result = (await run(false)) as UrlTree;
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/recuperar?enlace=invalido');
  });
});
