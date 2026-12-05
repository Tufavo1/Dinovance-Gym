import { Component, input, output } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { alertCircleOutline, barbellOutline } from 'ionicons/icons';

/**
 * Estado vacío o de error, con voz amable y una acción clara (por ejemplo "Reintentar").
 * El error se anuncia a lectores de pantalla (role="alert"); el vacío es informativo.
 */
@Component({
  selector: 'app-state-message',
  imports: [IonButton, IonIcon],
  template: `
    <div class="state" [class.error]="kind() === 'error'" [attr.role]="kind() === 'error' ? 'alert' : null">
      <ion-icon [name]="kind() === 'error' ? 'alert-circle-outline' : 'barbell-outline'" aria-hidden="true"></ion-icon>
      <h2 class="state-title">{{ title() }}</h2>
      @if (text()) {
        <p class="state-text">{{ text() }}</p>
      }
      @if (actionLabel()) {
        <ion-button expand="block" (click)="action.emit()">{{ actionLabel() }}</ion-button>
      }
      <ng-content></ng-content>
    </div>
  `,
  styles: `
    .state {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: var(--pz-space-2);
      padding: var(--pz-space-6) var(--pz-space-4);
      border: 2px dashed var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
    }
    .state.error {
      border-style: solid;
      border-color: var(--pz-danger);
    }
    ion-icon {
      font-size: 40px;
      color: var(--pz-text-2);
    }
    .error ion-icon {
      color: var(--pz-danger);
    }
    .state-title {
      margin: 0;
      padding: 0;
      font-size: var(--pz-display-1);
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .state-title::after {
      display: none;
    }
    .state-text {
      margin: 0 0 var(--pz-space-2);
      color: var(--pz-text-2);
    }
    ion-button {
      align-self: stretch;
    }
  `,
})
export class StateMessageComponent {
  readonly kind = input<'empty' | 'error'>('empty');
  readonly title = input.required<string>();
  readonly text = input('');
  readonly actionLabel = input('');
  readonly action = output<void>();

  constructor() {
    addIcons({ alertCircleOutline, barbellOutline });
  }
}
