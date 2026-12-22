import { Component, computed, inject, signal, type OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton } from '@ionic/angular/ion-button';
import { IonContent } from '@ionic/angular/ion-content';
import { IonModal } from '@ionic/angular/ion-modal';

import { ConsentService } from '../core/consent.service';

/**
 * Hoja corta para volver a aceptar la política de privacidad cuando cambió la versión (o nunca se aceptó). No bloquea
 * la app: se puede cerrar y vuelve a salir al entrar de nuevo. Una sola acción principal: "Aceptar"; "Ver" abre el texto.
 * Sin sesión (invitado) o sin red no hace nada. Al abrir la app y cada vez que Inicio vuelve a mostrarse se consulta de nuevo.
 */
@Component({
  selector: 'app-policy-update-sheet',
  imports: [IonModal, IonContent, IonButton],
  template: `
    <ion-modal
      aria-label="Política de privacidad"
      [isOpen]="open()"
      [canDismiss]="!busy()"
      [initialBreakpoint]="0.5"
      [breakpoints]="[0, 0.5]"
      (didDismiss)="open.set(false)"
    >
      <ng-template>
        <ion-content class="ion-padding">
          <h2 class="t">{{ title() }}</h2>
          <p>Para seguir usando tu cuenta, léela y acéptala.</p>
          @if (error()) {
            <p class="error" role="alert">{{ error() }}</p>
          }
          <ion-button expand="block" size="large" [disabled]="busy()" (click)="accept()">{{
            busy() ? 'Guardando…' : 'Aceptar'
          }}</ion-button>
          <ion-button expand="block" fill="outline" [disabled]="busy()" (click)="view()">Ver</ion-button>
        </ion-content>
      </ng-template>
    </ion-modal>
  `,
  styles: `
    .t {
      margin: 0 0 var(--pz-space-2);
      font-size: 1.6rem;
    }
    .error {
      margin: 0 0 var(--pz-space-2);
      font-weight: 700;
      color: var(--pz-danger);
    }
    ion-button {
      margin: var(--pz-space-2) 0 0;
    }
  `,
})
export class PolicyUpdateSheetComponent implements OnInit {
  private readonly consent = inject(ConsentService);
  private readonly router = inject(Router);

  readonly open = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  /** "Actualizamos…" si ya había aceptado otra versión; si nunca aceptó, no se dice que se actualizó. */
  readonly title = computed(() =>
    this.consent.current()?.policyVersion
      ? 'Actualizamos la política de privacidad'
      : 'Acepta la política de privacidad',
  );

  ngOnInit() {
    void this.check();
  }

  /** Consulta si falta aceptar la versión vigente. La página que la contiene lo repite al volver a mostrarse. */
  async check() {
    if (this.open() || this.busy()) return;
    try {
      this.open.set(await this.consent.needsPolicyAcceptance());
    } catch {
      // Sin red o sin sesión: no se molesta; se vuelve a consultar al volver a entrar.
      this.open.set(false);
    }
  }

  async accept() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.consent.acceptPolicy();
      this.open.set(false);
    } catch {
      this.error.set('No se pudo guardar. Revisa tu internet.');
    } finally {
      this.busy.set(false);
    }
  }

  async view() {
    // La hoja se cierra para no quedar encima del texto; al volver a Inicio se consulta de nuevo.
    this.open.set(false);
    await this.router.navigateByUrl('/privacidad');
  }
}
