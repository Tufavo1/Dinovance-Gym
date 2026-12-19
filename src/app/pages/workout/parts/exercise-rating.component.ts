import { Component, input, output } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';

import { ScalePickerComponent } from './scale-picker.component';

/** Cierre del ejercicio: opinión 1-10 y, si fue mala, atajo para cambiarlo. */
@Component({
  selector: 'app-exercise-rating',
  imports: [IonButton, IonIcon, ScalePickerComponent],
  template: `
    <h2 class="big">¡Listo!</h2>
    <p class="center-text">{{ feedback() }}</p>
    <p class="q" id="rating-q">¿Qué tal te pareció este ejercicio?</p>
    <p class="hint">Es tu opinión: nos ayuda a elegir tus ejercicios.</p>
    <app-scale-picker
      label="¿Qué tal te pareció este ejercicio?"
      low="No me gustó"
      high="Excelente"
      [values]="scale()"
      [value]="rating()"
      (picked)="onPick($event)"
    ></app-scale-picker>
    @if (rating() === null) {
      <p class="hint center-text required" role="status">Califica para poder seguir.</p>
    }
    @if ((rating() ?? 10) <= 4) {
      <ion-button expand="block" fill="outline" (click)="swap.emit()">
        <ion-icon slot="start" name="swap-horizontal"></ion-icon> Cambiarlo por otro la próxima vez
      </ion-button>
    }
    @if (next(); as n) {
      <p class="hint center-text next">
        Siguiente: <strong>{{ n }}</strong>
      </p>
    }
  `,
  styles: `
    .center-text {
      text-align: center;
    }
    .q {
      font-weight: 700;
      margin: var(--pz-space-5) 0 var(--pz-space-1);
    }
    .next {
      margin-top: var(--pz-space-4);
    }
    .required {
      margin-top: var(--pz-space-3);
      font-weight: 700;
      color: var(--pz-text);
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

  onPick(n: number | null) {
    if (n !== null) this.rate.emit(n);
  }
}
