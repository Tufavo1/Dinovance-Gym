import { Component, input, output } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular';

/** Ejercicio por tiempo (estiramientos, plancha, cardio): objetivo, cronómetro y botón de inicio. */
@Component({
  selector: 'app-timed-set',
  imports: [IonButton, IonIcon],
  template: `
    <figure class="media small">
      @if (frame(); as src) {
        <img [src]="src" [alt]="name()" />
      }
    </figure>
    <h2 class="big">{{ name() }}</h2>
    @if (totalSets() > 1) {
      <p class="hint center-text">Serie {{ setNumber() }} de {{ totalSets() }}</p>
    }
    <section class="goal">
      @for (line of objective(); track line) {
        <p class="goal-line">{{ line }}</p>
      }
    </section>
    <p class="timer">{{ timeText() }}</p>
    @if (!running()) {
      <ion-button expand="block" fill="outline" (click)="start.emit()">
        <ion-icon slot="start" name="play"></ion-icon> Iniciar cronómetro
      </ion-button>
    }
    <p class="todo">
      <ion-icon name="arrow-forward-outline" aria-hidden="true"></ion-icon> Inicia el cronómetro, mantén hasta que
      termine y toca <strong>Listo</strong>.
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
    .timer {
      text-align: center;
      font-size: 4rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      margin: 16px 0;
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
export class TimedSetComponent {
  readonly name = input.required<string>();
  readonly frame = input<string | null>(null);
  readonly setNumber = input.required<number>();
  readonly totalSets = input.required<number>();
  readonly objective = input.required<string[]>();
  readonly timeText = input.required<string>();
  /** Cronómetro ya iniciado: se oculta el botón de inicio. */
  readonly running = input(false);
  readonly start = output();
}
