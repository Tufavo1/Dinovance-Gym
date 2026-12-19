import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

import { StateMessageComponent } from '../../shared/state-message.component';

@Component({
  selector: 'app-not-found',
  imports: [IonHeader, IonToolbar, IonTitle, IonContent, StateMessageComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Dinovance Gym</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="page">
        <h1>Esta página no existe</h1>
        <app-state-message
          kind="error"
          title="Error 404"
          text="El enlace pudo haber cambiado."
          actionLabel="Ir a Hoy"
          (action)="goHome()"
        ></app-state-message>
      </main>
    </ion-content>
  `,
})
export class NotFoundPage {
  private readonly router = inject(Router);

  goHome() {
    return this.router.navigateByUrl('/home', { replaceUrl: true });
  }
}
