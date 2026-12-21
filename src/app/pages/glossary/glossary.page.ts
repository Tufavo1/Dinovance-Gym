import { Component, inject } from '@angular/core';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

import { GuestModeService } from '../../core/guest-mode.service';
import { GLOSSARY } from '../../shared/glossary';
import { TabBarComponent } from '../../shared/tab-bar.component';
import { PlainPipe } from '../../shared/plain-symbols';

/** Glosario: qué significa cada palabra técnica, en lenguaje simple. */
@Component({
  selector: 'app-glossary',
  imports: [PlainPipe, IonHeader, IonToolbar, IonTitle, IonContent, IonButtons, IonBackButton, TabBarComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="back" text="Volver"></ion-back-button></ion-buttons>
        <ion-title>Glosario</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        <p class="hint">Qué significa cada palabra que ves al entrenar. Si algo no está aquí, dinos y lo agregamos.</p>
        <nav aria-label="Ir a un término" class="jump">
          @for (g of glossary; track g.id) {
            <button type="button" class="chip" (click)="jump(g.id)">{{ g.term }}</button>
          }
        </nav>
        <dl class="terms">
          @for (g of glossary; track g.id) {
            <div class="term" [id]="g.id">
              <dt>
                <h2>{{ g.term }}</h2>
                <span class="plain">{{ g.plain }}</span>
              </dt>
              <dd>
                <p>{{ g.simple | plain }}</p>
                <p class="more">{{ g.detail | plain }}</p>
              </dd>
            </div>
          }
        </dl>
      </div>
    </ion-content>
    <app-tab-bar active="tu"></app-tab-bar>
  `,
  styles: `
    .jump {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
      margin-bottom: var(--pz-space-4);
    }
    .chip {
      min-height: 44px;
      padding: 0 var(--pz-space-3);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      color: var(--ion-text-color);
      font: inherit;
    }
    .terms {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-3);
    }
    .term {
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
      scroll-margin-top: var(--pz-space-5);
    }
    h2 {
      margin: 0;
      padding: 0;
      font-size: var(--pz-display-1);
    }
    h2::after {
      display: none;
    }
    .plain {
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    dd {
      margin: var(--pz-space-2) 0 0;
    }
    dd p {
      margin: 0 0 var(--pz-space-2);
    }
    .more {
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
  `,
})
export class GlossaryPage {
  readonly glossary = GLOSSARY;
  /** Dónde cae el botón Volver si no hay historial: el invitado vuelve a su "Tú". */
  readonly back = inject(GuestModeService).active() ? '/invitado/tu' : '/tu';

  /** Lleva al término elegido y mueve el foco para que se lea. */
  jump(id: string) {
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: 'start', behavior: 'auto' });
  }
}
