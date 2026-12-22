import { Component, computed, input, output, signal } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonModal } from '@ionic/angular/ion-modal';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

/** Palabra que hay que escribir para confirmar el borrado. */
export const DELETE_CONFIRM_WORD = 'ELIMINAR';

export function matchesDeleteWord(text: string): boolean {
  return text.trim() === DELETE_CONFIRM_WORD;
}

/**
 * Confirmación fuerte del borrado de la cuenta: explica qué se borra, exige escribir ELIMINAR y volver a poner la
 * contraseña (VULN-004). No borra nada por sí sola: avisa con `confirmed` (con la contraseña escrita) y quien la usa
 * la verifica y llama al servicio.
 */
@Component({
  selector: 'app-delete-account-modal',
  imports: [IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonContent, IonFooter, IonButton],
  template: `
    <ion-modal
      aria-label="Eliminar mi cuenta"
      [isOpen]="open()"
      (didDismiss)="dismissed()"
      [canDismiss]="!busy()"
      [initialBreakpoint]="0.95"
      [breakpoints]="[0, 0.95]"
    >
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-title>Eliminar mi cuenta</ion-title>
            <ion-buttons slot="end"
              ><ion-button [disabled]="busy()" (click)="closed.emit()">Cancelar</ion-button></ion-buttons
            >
          </ion-toolbar>
        </ion-header>
        <ion-content class="ion-padding">
          <p class="warn">Esto no se puede deshacer.</p>
          <p>Se borrarán para siempre:</p>
          <ul>
            <li>Tu perfil y tus datos de salud.</li>
            <li>Tus entrenamientos y tu progreso.</li>
            <li>Tus rutinas y tus ejercicios propios, con sus fotos.</li>
          </ul>
          <p class="hint">Las rutinas que tu pareja ya copió quedan con ella.</p>

          <div class="pz-field">
            <label class="pz-label" for="del-confirm">Para confirmar, escribe {{ word }}</label>
            <input
              id="del-confirm"
              class="pz-input"
              type="text"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              [value]="typed()"
              [disabled]="busy()"
              (input)="typed.set($any($event.target).value)"
              [attr.aria-describedby]="error() ? 'del-error' : null"
              [attr.aria-invalid]="error() ? 'true' : null"
            />
          </div>
          <div class="pz-field">
            <label class="pz-label" for="del-password">Tu contraseña</label>
            <input
              id="del-password"
              class="pz-input"
              type="password"
              autocomplete="current-password"
              [value]="password()"
              [disabled]="busy()"
              (input)="password.set($any($event.target).value)"
              [attr.aria-describedby]="error() ? 'del-error' : null"
              [attr.aria-invalid]="error() ? 'true' : null"
            />
          </div>
          @if (error()) {
            <p class="error" id="del-error" role="alert">{{ error() }}</p>
          }
        </ion-content>
        <ion-footer>
          <div class="actions">
            <ion-button expand="block" color="danger" [disabled]="!ready() || busy()" (click)="submit()">{{
              busy() ? 'Eliminando…' : error() ? 'Reintentar' : 'Eliminar mi cuenta'
            }}</ion-button>
          </div>
        </ion-footer>
      </ng-template>
    </ion-modal>
  `,
  styles: `
    .warn {
      margin: 0 0 var(--pz-space-3);
      font-weight: 700;
      color: var(--pz-danger);
    }
    ul {
      padding-left: 18px;
    }
    .hint {
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
    }
    .error {
      margin: var(--pz-space-3) 0 0;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      background: var(--pz-danger-fill);
      color: var(--pz-ink);
      font-weight: 700;
    }
    .actions {
      padding: var(--pz-space-2) var(--pz-space-4);
    }
    .actions ion-button {
      margin: 0;
    }
  `,
})
export class DeleteAccountModalComponent {
  readonly open = input(false);
  readonly busy = input(false);
  readonly error = input('');
  readonly confirmed = output<string>();
  readonly closed = output<void>();

  readonly word = DELETE_CONFIRM_WORD;
  readonly typed = signal('');
  readonly password = signal('');
  readonly ready = computed(() => matchesDeleteWord(this.typed()) && this.password().trim() !== '');

  submit() {
    if (!this.ready() || this.busy()) return;
    this.confirmed.emit(this.password());
  }

  dismissed() {
    this.typed.set('');
    this.password.set('');
    this.closed.emit();
  }
}
