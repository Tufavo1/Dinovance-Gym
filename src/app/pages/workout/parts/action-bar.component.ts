import { Component, input, output } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';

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
    @if (notice(); as n) {
      <p class="notice pz-fill-yellow" role="alert" data-testid="missing-answers">{{ n }}</p>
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
        <ion-button
          color="primary"
          class="main"
          size="large"
          [disabled]="a.disabled"
          [attr.disabled]="a.disabled ? '' : null"
          (click)="a.run()"
          >{{ a.label }}</ion-button
        >
      } @else {
        <span class="main hint center-text">{{ idleText() }}</span>
      }
      @if (showNav()) {
        <ion-button
          color="primary"
          class="nav"
          fill="outline"
          [disabled]="locked() || nextDisabled()"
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
      gap: var(--pz-space-2);
      padding: var(--pz-space-2) var(--pz-space-4);
      max-width: 480px;
      margin: 0 auto;
    }
    .actions .nav {
      margin: 0;
      flex: none;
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
    .notice {
      max-width: 480px;
      margin: var(--pz-space-2) auto 0;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      font-weight: 700;
      text-align: center;
    }
    .save-error {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      max-width: 480px;
      margin: 8px auto 0;
      padding: 10px 12px;
      border-radius: var(--pz-radius-control);
      background: color-mix(in srgb, var(--pz-warn) 14%, var(--pz-surface));
      border: 1px solid var(--pz-warn);
      color: var(--pz-text);
      font-size: var(--pz-text-sm);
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
      flex: 1 1 0;
      min-width: 0;
      margin: 0;
      min-height: 56px;
    }
    .actions ion-button::part(native) {
      min-height: 56px;
    }
    /* Ancho mínimo (zoom al 200 %): la acción principal ocupa toda la fila y las flechas van debajo. */
    @media (max-width: 260px) {
      .actions {
        flex-wrap: wrap;
        padding-inline: var(--pz-space-2);
      }
      .actions .main {
        flex: 1 1 100%;
        order: -1;
      }
      .actions .nav {
        flex: 1 1 0;
        width: auto;
      }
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
  /** Aviso (alert) de respuestas pendientes tras intentar guardar. */
  readonly notice = input<string | null>(null);
  /** Hay una pregunta sin responder: no se puede pasar al siguiente ejercicio. */
  readonly nextDisabled = input(false);
  readonly saveError = input<{ title: string; body: string } | null>(null);
  readonly previous = output();
  readonly next = output();
}
