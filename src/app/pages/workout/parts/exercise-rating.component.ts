import { Component, input, output } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular';

/** Cierre del ejercicio: opinión 1-10 y, si fue mala, atajo para cambiarlo. */
@Component({
  selector: 'app-exercise-rating',
  imports: [IonButton, IonIcon],
  template: `
    <h2 class="big">¡Listo!</h2>
    <p class="center-text">{{ feedback() }}</p>
    <p class="q">¿Qué tal te pareció este ejercicio?</p>
    <p class="hint">1 = no me gustó nada · 10 = excelente. Nos ayuda a elegir mejor tus ejercicios.</p>
    <div class="scale">
      @for (n of scale(); track n) {
        <button class="dot" [class.on]="rating() === n" (click)="rate.emit(n)">
          {{ n }}
        </button>
      }
    </div>
    @if ((rating() ?? 10) <= 4) {
      <ion-button expand="block" fill="outline" (click)="swap.emit()">
        <ion-icon slot="start" name="swap-horizontal"></ion-icon> Cambiarlo por otro la próxima vez
      </ion-button>
    }
    @if (next(); as n) {
      <p class="hint center-text">
        Siguiente: <strong>{{ n }}</strong>
      </p>
    }
  `,
  styles: `
    .center-text {
      text-align: center;
    }
    .big {
      text-align: center;
      font-size: 1.5rem;
      margin: 20px 0 6px;
    }
    .q {
      font-weight: 600;
      margin: 24px 0 8px;
    }
    .scale {
      display: grid;
      grid-template-columns: repeat(10, 1fr);
      gap: 4px;
    }
    .dot {
      border: 2px solid var(--ion-color-light-shade);
      background: transparent;
      color: inherit;
      border-radius: 10px;
      min-height: 44px;
      font-weight: 700;
    }
    .dot.on {
      border-color: var(--ion-color-primary);
      background: var(--ion-color-primary);
      color: var(--ion-color-primary-contrast);
    }
  `,
})
export class ExerciseRatingComponent {
  readonly feedback = input('');
  readonly scale = input.required<number[]>();
  readonly rating = input<number | null>(null);
  readonly next = input<string | null>(null);
  readonly rate = output<number>();
  readonly swap = output();
}
