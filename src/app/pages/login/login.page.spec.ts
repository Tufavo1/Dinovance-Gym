import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { AuthService } from '../../core/auth.service';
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
