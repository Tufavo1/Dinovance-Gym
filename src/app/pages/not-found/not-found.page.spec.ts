import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../../app.routes';
import { AuthService } from '../../core/auth.service';
import { NotFoundPage } from './not-found.page';

describe('Página no encontrada', () => {
  it('con sesión, muestra una alerta 404 cuando la ruta no existe', async () => {
    const session = { user: { id: 'u1' } };
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: AuthService, useValue: { initialized: Promise.resolve(), session: signal(session) } },
      ],
    });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/ruta-que-no-existe', NotFoundPage);

    const router = TestBed.inject(Router);
    expect(router.url).toBe('/ruta-que-no-existe');
    expect(harness.routeNativeElement?.querySelector('[role="alert"]')?.textContent).toContain('Error 404');
    expect(harness.routeNativeElement?.querySelector('ion-button')?.textContent).toContain('Ir a Hoy');
  });

  it('sin sesión, una dirección desconocida lleva al inicio del invitado', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: AuthService, useValue: { initialized: Promise.resolve(), session: signal(null) } },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/ruta-que-no-existe');
    expect(TestBed.inject(Router).url).toBe('/invitado');
  });
});
