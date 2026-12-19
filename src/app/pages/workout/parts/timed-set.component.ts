import { Component, input, output } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';

/** Ejercicio por tiempo (estiramientos, plancha, cardio): objetivo, cronómetro y botón de inicio. */
@Component({
  selector: 'app-timed-set',
  imports: [IonButton, IonIcon],
  template: `
    <div class="head">
      @if (frame(); as src) {
        <img class="thumb" [src]="src" [alt]="name()" width="84" height="63" />
      }
      <div>
        @if (totalSets() > 1) {
          <p class="set-name">Serie {{ setNumber() }} de {{ totalSets() }}</p>
        }
        <h2 class="big">{{ name() }}</h2>
      </div>
    </div>
    <section class="goal pz-fill-pink pz-sticker">
      @for (line of objective(); track line) {
        <p class="goal-line">{{ line }}</p>
      }
    </section>
    <p class="timer" role="timer" aria-label="Tiempo">{{ timeText() }}</p>
    @if (!running()) {
      <ion-button expand="block" fill="outline" (click)="start.emit()">
        <ion-icon slot="start" name="play"></ion-icon> Iniciar cronómetro
      </ion-button>
    }
    <p class="hint center-text">Inicia el cronómetro, mantén hasta que termine y toca Listo.</p>
  `,
  styles: `
    .center-text {
      text-align: center;
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--pz-space-3);
    }
    .thumb {
      flex: none;
      width: 84px;
      height: 63px;
      object-fit: contain;
      background: var(--pz-paper);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      box-shadow: var(--pz-shadow-btn);
    }
    .set-name {
      font-weight: 700;
      margin: 0;
    }
    .head .big {
      margin: var(--pz-space-1) 0 0;
      text-align: left;
    }
    .head .big::after {
      left: 0;
      margin-left: 0;
    }
    .goal {
      padding: var(--pz-space-3) var(--pz-space-4);
      margin: var(--pz-space-4) 0;
    }
    .goal-line {
      font-size: var(--pz-text-md);
      margin: var(--pz-space-1) 0;
      line-height: 1.35;
    }
    .timer {
      text-align: center;
      font-family: var(--pz-font-display);
      font-size: 5rem;
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      margin: var(--pz-space-4) 0;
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
