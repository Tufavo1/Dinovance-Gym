import { Component, input, output } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular';

export interface PrimaryAction {
  label: string;
  run: () => void;
  disabled?: boolean;
}

/** Contenido de la barra inferior: anterior · acción principal · siguiente (Ley de Fitts). */
@Component({
  selector: 'app-action-bar',
  imports: [IonButton, IonIcon],
  template: `
    @if (saveError(); as msg) {
      <div class="save-error" role="alert">
        <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
        <p>
          <strong>{{ msg.title }}</strong> {{ msg.body }}
        </p>
      </div>
    }
    <div class="actions">
      @if (showNav()) {
        <ion-button
          color="primary"
          class="nav"
          fill="outline"
          [disabled]="atStart() || locked()"
          (click)="previous.emit()"
          aria-label="Ejercicio anterior"
        >
          <ion-icon slot="icon-only" name="chevron-back"></ion-icon>
        </ion-button>
      }
      @if (action(); as a) {
        <ion-button color="primary" class="main" size="large" [disabled]="a.disabled" (click)="a.run()">{{
          a.label
        }}</ion-button>
      } @else {
        <span class="main hint center-text">{{ idleText() }}</span>
      }
      @if (showNav()) {
        <ion-button
          color="primary"
          class="nav"
          fill="outline"
          [disabled]="locked()"
          (click)="next.emit()"
          aria-label="Ejercicio siguiente"
        >
          <ion-icon slot="icon-only" name="chevron-forward"></ion-icon>
        </ion-button>
      }
    </div>
  `,
  styles: `
    .actions {
      display: flex;
      gap: 8px;
      padding: 8px 16px;
      max-width: 480px;
      margin: 0 auto;
    }
    .actions .nav {
      margin: 0;
      width: 56px;
      min-height: 56px;
      --padding-start: 0;
      --padding-end: 0;
    }
    .center-text {
      text-align: center;
    }
    span.main {
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .save-error {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      max-width: 480px;
      margin: 8px auto 0;
      padding: 10px 12px;
      border-radius: var(--dv-radius);
      background: color-mix(in srgb, var(--ion-color-warning) 18%, var(--ion-card-background));
      border: 1px solid color-mix(in srgb, var(--ion-color-warning) 60%, transparent);
      color: var(--ion-text-color);
      font-size: 0.9rem;
      line-height: 1.4;
    }
    .save-error p {
      margin: 0;
    }
    .save-error ion-icon {
      flex: none;
      font-size: 1.3rem;
      margin-top: 1px;
    }
    .actions .main {
      flex: 1;
      margin: 0;
      min-height: 56px;
    }
  `,
})
export class ActionBarComponent {
  readonly action = input<PrimaryAction | null>(null);
  readonly showNav = input(false);
  readonly atStart = input(false);
  /** Cuenta regresiva en curso: la navegación se bloquea. */
  readonly locked = input(false);
  readonly idleText = input('Elige una opción');
  readonly saveError = input<{ title: string; body: string } | null>(null);
  readonly previous = output();
  readonly next = output();
}
