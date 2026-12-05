import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { AuthService } from '../../core/auth.service';
import { RegisterPage } from './register.page';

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
