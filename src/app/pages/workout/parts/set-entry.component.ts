import { Component, input, output } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular';

import type { LoadSettings } from '../../../core/progression/load-units';
import { LoadInputComponent } from '../../../shared/load-input.component';

/** Serie en curso: qué hacer, con qué carga y registro de las repeticiones hechas. */
@Component({
  selector: 'app-set-entry',
  imports: [IonButton, IonIcon, LoadInputComponent],
  template: `
    <figure class="media small">
      @if (frame(); as src) {
        <img [src]="src" [alt]="name()" />
      }
    </figure>
    <p class="set-name">{{ name() }}</p>
    <h2 class="big">{{ title() }}</h2>
    <section class="goal">
      <p class="goal-line strong">Haz {{ repsText() }} repeticiones{{ withLoad() }}.</p>
      @if (showRir()) {
        <p class="goal-line">Para cuando sientas que te quedan {{ target()[0] }} o {{ target()[1] }} más.</p>
      }
    </section>
    @if (loadable()) {
      <app-load-input
        [value]="weight()"
        [settings]="settings()"
        [step]="step()"
        (valueChange)="weightChange.emit($event)"
        (configure)="configure.emit()"
      ></app-load-input>
      <p class="hint center-text">Puedes usar una carga distinta en cada serie.</p>
    }
    <p class="load-label">¿Cuántas repeticiones hiciste?</p>
    <div class="stepper">
      <ion-button fill="outline" (click)="bump.emit(-1)" aria-label="Menos repeticiones">
        <ion-icon slot="icon-only" name="remove"></ion-icon>
      </ion-button>
      <span class="value">{{ reps() }}</span>
      <ion-button fill="outline" (click)="bump.emit(1)" aria-label="Más repeticiones">
        <ion-icon slot="icon-only" name="add"></ion-icon>
      </ion-button>
    </div>
    <p class="todo">
      <ion-icon name="arrow-forward-outline" aria-hidden="true"></ion-icon> Al terminar la serie, ajusta el número si
      hiciste otra cantidad y toca <strong>Serie lista</strong>.
    </p>
  `,
  styles: `
    .center-text {
      text-align: center;
    }
    .media {
      margin: 0 0 12px;
      background: #fff;
      border-radius: 16px;
      overflow: hidden;
      aspect-ratio: 4 / 3;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .media.small {
      aspect-ratio: 16 / 9;
    }
    .media img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .set-name {
      text-align: center;
      font-weight: 700;
      font-size: 1.1rem;
      margin: 4px 0 0;
    }
    .big {
      text-align: center;
      font-size: 1.5rem;
      margin: 20px 0 6px;
    }
    .goal {
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      border: 2px solid var(--ion-color-primary);
      border-radius: 16px;
      padding: 12px 16px;
      margin: 12px 0 16px;
    }
    .goal-line {
      font-size: 1.05rem;
      margin: 4px 0;
      line-height: 1.35;
    }
    .goal-line.strong {
      font-size: 1.2rem;
      font-weight: 700;
    }
    .load-label {
      text-align: center;
      font-weight: 600;
      margin: 16px 0 4px;
    }
    .stepper {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 16px;
    }
    .stepper ion-button {
      width: 56px;
      height: 56px;
      --border-radius: 50%;
    }
    .stepper .value {
      font-size: 2.4rem;
      font-weight: 700;
      min-width: 110px;
      text-align: center;
    }
    .todo {
      margin: 20px 0 8px;
      padding: 10px 12px;
      border-radius: 12px;
      background: var(--ion-color-light);
      text-align: center;
    }
  `,
})
export class SetEntryComponent {
  readonly name = input.required<string>();
  readonly frame = input<string | null>(null);
  /** Encabezado de la serie ('Serie 1 de 3', 'Aproximación 1 de 2'...). */
  readonly title = input.required<string>();
  /** Las aproximaciones no piden RIR. */
  readonly showRir = input(true);
  /** Repeticiones objetivo ya redactadas ("8 a 10"). */
  readonly repsText = input.required<string>();
  /** " con 80 kg" o vacío. */
  readonly withLoad = input('');
  readonly target = input.required<readonly [number, number]>();
  readonly loadable = input(false);
  readonly weight = input<number | null>(null);
  readonly settings = input.required<LoadSettings>();
  readonly step = input<number | null>(null);
  readonly reps = input.required<number>();
  readonly weightChange = output<number | null>();
  readonly configure = output();
  readonly bump = output<number>();
}
