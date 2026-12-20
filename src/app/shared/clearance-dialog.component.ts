import { Component, Input, computed, inject, signal } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonCheckbox } from '@ionic/angular/ion-checkbox';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ModalController } from '@ionic/angular/modal-controller';

import { CLEARANCE_NOTE_MAX } from '../core/exercise-clearance.service';

export interface ClearanceReason {
  kind: string;
  text: string;
}

/** ¿Alguno de los motivos del bloqueo es el embarazo o el posparto? Entonces la confirmación pide más. */
export const hasPregnancyReason = (reasons: readonly ClearanceReason[]): boolean =>
  reasons.some((r) => r.kind === 'embarazo');

/**
 * Confirmación de "mi profesional lo autorizó". Explica el motivo original del bloqueo, que la autorización es
 * autodeclarada y queda registrada. Si el bloqueo es por embarazo o posparto, destaca un aviso y exige marcar que lo
 * conversó con su profesional antes de habilitar "Autorizar" (la decisión es de la persona, pero informada).
 */
@Component({
  selector: 'app-clearance-dialog',
  imports: [IonButton, IonButtons, IonCheckbox, IonContent, IonFooter, IonHeader, IonTitle, IonToolbar],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Autorización de tu profesional</ion-title>
        <ion-buttons slot="end"><ion-button (click)="cancel()">Cancelar</ion-button></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="body">
        <h2>{{ exerciseName }}</h2>
        <p>
          <strong>Motivo del bloqueo:</strong>
          {{ reasonText() }}.
        </p>
        @if (pregnancy()) {
          <p class="strong" role="alert">
            Este ejercicio está bloqueado porque estás embarazada o en posparto. Autorízalo solo si tu matrón/a o médico
            lo aprobó para tu etapa. La decisión y la responsabilidad son tuyas.
          </p>
        }
        <p>
          Solo continúa si tu entrenador, médico o kinesiólogo te dijo que puedes hacer este ejercicio. La autorización
          es autodeclarada: la app no puede comprobarla. Queda registrada en tu cuenta y puedes retirarla cuando
          quieras.
        </p>
        @if (pregnancy()) {
          <div class="check">
            <ion-checkbox
              labelPlacement="end"
              justify="start"
              [checked]="talked()"
              (ionChange)="talked.set($event.detail.checked)"
            >
              Lo conversé con mi profesional de salud
            </ion-checkbox>
          </div>
        }
        <div class="pz-field">
          <label class="pz-label" for="clr-note">Nota <small>(opcional)</small></label>
          <textarea
            id="clr-note"
            class="pz-input"
            rows="3"
            [maxLength]="noteMax"
            placeholder="Por ejemplo, quién lo autorizó"
            [value]="note()"
            (input)="note.set($any($event.target).value)"
          ></textarea>
        </div>
      </div>
    </ion-content>
    <ion-footer>
      <ion-toolbar>
        <div class="foot">
          <ion-button expand="block" [disabled]="!canConfirm()" (click)="confirm()">Autorizar</ion-button>
        </div>
      </ion-toolbar>
    </ion-footer>
  `,
  styles: `
    .body {
      padding: var(--pz-space-4);
      display: grid;
      gap: var(--pz-space-3);
    }
    h2 {
      margin: 0;
      font-size: var(--pz-text-lg);
    }
    p {
      margin: 0;
    }
    .strong {
      padding: var(--pz-space-3);
      border: var(--pz-border-card) solid var(--pz-danger);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
      font-weight: 700;
    }
    .check {
      min-height: var(--pz-target);
    }
    .foot {
      padding: var(--pz-space-2) var(--pz-space-4);
    }
  `,
})
export class ClearanceDialogComponent {
  private readonly modalCtrl = inject(ModalController);
  @Input({ required: true }) exerciseName!: string;
  @Input({ required: true }) reasons!: ClearanceReason[];

  readonly noteMax = CLEARANCE_NOTE_MAX;
  readonly note = signal('');
  readonly talked = signal(false);
  protected pregnancy() {
    return hasPregnancyReason(this.reasons);
  }
  readonly canConfirm = computed(() => !hasPregnancyReason(this.reasons ?? []) || this.talked());
  protected reasonText() {
    return this.reasons.map((r) => r.text).join('. ');
  }

  cancel() {
    void this.modalCtrl.dismiss(null, 'cancel');
  }

  confirm() {
    if (!this.canConfirm()) return;
    void this.modalCtrl.dismiss({ note: this.note() }, 'confirm');
  }
}
