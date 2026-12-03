import { Component, input, output } from '@angular/core';
import { IonButton } from '@ionic/angular';

/** Avisos y explicaciones reales del motor para el ejercicio (nunca texto propio sobre la decisión). */
@Component({
  selector: 'app-engine-notes',
  imports: [IonButton],
  template: `
    @if (progressionBlocked()) {
      <p class="notice" role="note">Hoy no se subirá la carga de este ejercicio.</p>
    }
    @if (swapSuggested()) {
      <div class="notice" role="note">
        <p>Sugerimos cambiar este ejercicio.</p>
        <ion-button size="small" fill="outline" (click)="swap.emit()">Cambiar ejercicio</ion-button>
      </div>
    }
    @if (explanation().length > 0) {
      <details class="why">
        <summary>¿Por qué esta prescripción?</summary>
        <ul>
          @for (e of explanation(); track $index) {
            <li>{{ e }}</li>
          }
        </ul>
      </details>
    }
  `,
  styles: `
    .notice {
      margin: 8px 0;
      padding: 10px 12px;
      border-radius: var(--dv-radius);
      background: color-mix(in srgb, var(--ion-color-warning) 18%, var(--ion-card-background));
      border: 1px solid color-mix(in srgb, var(--ion-color-warning) 60%, transparent);
    }
    .notice p {
      margin: 0 0 6px;
    }
    .why {
      margin: 8px 0;
      font-size: 0.9rem;
    }
    .why summary {
      color: var(--ion-color-primary);
      min-height: 44px;
      display: flex;
      align-items: center;
      cursor: pointer;
    }
    .why ul {
      padding-left: 18px;
      margin: 0 0 8px;
    }
    .why li {
      margin: 4px 0;
    }
  `,
})
export class EngineNotesComponent {
  readonly explanation = input<readonly string[]>([]);
  readonly progressionBlocked = input(false);
  readonly swapSuggested = input(false);
  readonly swap = output();
}
