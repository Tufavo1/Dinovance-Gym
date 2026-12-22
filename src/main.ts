import { bootstrapApplication } from '@angular/platform-browser';
import { RouteReuseStrategy, provideRouter, withComponentInputBinding, withPreloading } from '@angular/router';
import { isDevMode } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
import { Capacitor } from '@capacitor/core';
import { IonicRouteStrategy } from '@ionic/angular/ionic-route-strategy';
import { provideIonicAngular } from '@ionic/angular/provide';

import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';
import { provideAppErrorHandling } from './app/core/error-handler';
import { IdlePreloadStrategy } from './app/idle-preload';

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideAppErrorHandling(),
    provideIonicAngular(),
    provideRouter(routes, withPreloading(IdlePreloadStrategy), withComponentInputBinding()),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode() && !Capacitor.isNativePlatform(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
});

/**
 * Accesibilidad: los íconos de Ionicons son decorativos cuando acompañan a un texto, así que se
 * ocultan a los lectores de pantalla (salvo los que ya traen aria-label), y las barras de
 * progreso reciben un nombre.
 */
function fixA11y(root: ParentNode) {
  root
    .querySelectorAll('ion-icon:not([aria-label]):not([aria-hidden])')
    .forEach((el) => el.setAttribute('aria-hidden', 'true'));
  root
    .querySelectorAll('ion-progress-bar:not([aria-label])')
    .forEach((el) => el.setAttribute('aria-label', 'Cargando'));
  root.querySelectorAll('ion-list > ion-radio-group').forEach((el) => el.parentElement?.setAttribute('role', 'group'));
}
let pending = false;
new MutationObserver(() => {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    fixA11y(document);
  });
}).observe(document.documentElement, { childList: true, subtree: true });
