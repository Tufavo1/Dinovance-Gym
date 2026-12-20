import { Component, input, output } from '@angular/core';
import { PlainPipe } from '../../../shared/plain-symbols';
import { IonButton } from '@ionic/angular/ion-button';

/** Avisos y explicaciones reales del motor para el ejercicio (nunca texto propio sobre la decisión). */
@Component({
  selector: 'app-engine-notes',
  imports: [PlainPipe, IonButton],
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
            <li>{{ e | plain }}</li>
          }
        </ul>
      </details>
    }
  `,
  styles: `
    .notice {
      margin: 8px 0;
      padding: 10px 12px;
      border-radius: var(--pz-radius-control);
      background: color-mix(in srgb, var(--pz-warn) 14%, var(--pz-surface));
      border: 1px solid var(--pz-warn);
    }
    .notice p {
      margin: 0 0 6px;
    }
    .why {
      margin: 8px 0;
      font-size: var(--pz-text-sm);
    }
    .why summary {
      color: var(--pz-accent-text);
      min-height: var(--pz-target);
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
