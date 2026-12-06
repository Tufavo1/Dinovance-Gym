import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../../app.routes';
import { NotFoundPage } from './not-found.page';

describe('Página no encontrada', () => {
  it('muestra una alerta 404 cuando la ruta no existe', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/ruta-que-no-existe', NotFoundPage);

    const router = TestBed.inject(Router);
    expect(router.url).toBe('/ruta-que-no-existe');
    expect(harness.routeNativeElement?.querySelector('[role="alert"]')?.textContent).toContain('Error 404');
    expect(harness.routeNativeElement?.querySelector('ion-button')?.textContent).toContain('Ir a Hoy');
  });
});
