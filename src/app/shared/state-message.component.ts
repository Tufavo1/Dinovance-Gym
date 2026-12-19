import { Component, input, output } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';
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
      <span class="blob" aria-hidden="true">
        <ion-icon [name]="kind() === 'error' ? 'alert-circle-outline' : 'barbell-outline'"></ion-icon>
      </span>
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
    /* Sticker con una mancha pastel y un ícono grande: el vacío tiene personalidad, el error pide atención. */
    .state {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: var(--pz-space-2);
      padding: var(--pz-space-5) var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      box-shadow: var(--pz-shadow);
      background: var(--pz-surface);
    }
    .blob {
      display: grid;
      place-items: center;
      width: 88px;
      height: 88px;
      margin-bottom: var(--pz-space-2);
      box-sizing: border-box;
      border: var(--pz-border-card) solid var(--pz-ink);
      border-radius: 50% 46% 54% 48% / 52% 50% 48% 50%;
      background: var(--pz-section);
      color: var(--pz-ink);
      transform: rotate(-4deg);
    }
    .error .blob {
      background: var(--pz-danger-fill);
    }
    ion-icon {
      font-size: 3rem;
    }
    .state-title {
      margin: 0;
      padding: 0;
      font-size: var(--pz-display-1);
      letter-spacing: 0.04em;
      text-transform: uppercase;
      overflow-wrap: anywhere;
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
    @media (max-width: 260px) {
      .blob {
        width: 64px;
        height: 64px;
      }
      ion-icon {
        font-size: 2.25rem;
      }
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
