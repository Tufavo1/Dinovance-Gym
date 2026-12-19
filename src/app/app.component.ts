import { Component, inject } from '@angular/core';
import { SwUpdate, type VersionReadyEvent } from '@angular/service-worker';
import { IonApp } from '@ionic/angular/ion-app';
import { IonRouterOutlet } from '@ionic/angular/ion-router-outlet';
import { ToastController } from '@ionic/angular/toast-controller';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs';

/** Cada cuánto se busca una versión nueva con la app abierta (además de al volver a primer plano). */
export const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000;
/** Mientras se entrena no se interrumpe con avisos: se ofrece al salir del entrenamiento. */
const isTraining = (url: string) => url.startsWith('/entrenar');

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent {
  private readonly updates = inject(SwUpdate);
  private readonly toasts = inject(ToastController);
  private readonly router = inject(Router);
  private updateReady = false;
  private offering = false;

  constructor() {
    // PWA: cuando hay una versión nueva descargada, se ofrece recargar (en vez de quedar
    // con la versión vieja hasta cerrar todas las pestañas).
    if (!this.updates.isEnabled) return;
    this.updates.versionUpdates
      .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
      .subscribe(() => {
        this.updateReady = true;
        this.maybeOffer();
      });
    this.updates.unrecoverable.subscribe(() => document.location.reload());
    // Si el aviso quedó pendiente por un entrenamiento, se muestra al salir de él.
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(() => this.maybeOffer());

    // Un teléfono con la app abierta días no recarga solo: se busca al volver a primer plano y cada ~6 h.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.check();
    });
    setInterval(() => this.check(), UPDATE_CHECK_MS);
  }

  private check() {
    this.updates.checkForUpdate().catch(() => undefined);
  }

  private maybeOffer() {
    if (!this.updateReady || this.offering || isTraining(this.router.url)) return;
    this.offering = true;
    void this.offerReload().finally(() => (this.offering = false));
  }

  private async offerReload() {
    const toast = await this.toasts.create({
      message: 'Hay una versión nueva de la app.',
      position: 'bottom',
      buttons: [{ text: 'Actualizar', role: 'confirm' }],
    });
    await toast.present();
    const { role } = await toast.onDidDismiss();
    if (role === 'confirm') document.location.reload();
  }
}
