import { Component, input, output } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular';

/** Descanso entre series: cuenta regresiva, siguiente serie y sugerencia de carga. */
@Component({
  selector: 'app-rest-panel',
  imports: [IonButton, IonIcon],
  template: `
    <h2 class="big">Descansa</h2>
    <p class="timer">{{ timeText() }}</p>
    <p class="center-text">
      Recupera el aire. Siguiente:
      @if (nextTitle(); as t) {
        <strong>{{ t }}</strong>
      } @else {
        <strong>serie {{ setNumber() }} de {{ totalSets() }}</strong>
      }
      {{ loadText() }}.
    </p>
    @if (reason(); as r) {
      <p class="rest-reason" data-testid="rest-reason">{{ r }}</p>
    }
    @if (suggestion(); as s) {
      <div class="suggest">
        <p>{{ s.text }}</p>
        <ion-button size="small" (click)="useSuggestion.emit()">Usar {{ s.label }}</ion-button>
      </div>
    }
    <div class="row">
      <ion-button fill="outline" (click)="more.emit(30)">+30 s</ion-button>
      <ion-button fill="clear" (click)="skip.emit()">Saltar descanso</ion-button>
    </div>
    <p class="todo">
      <ion-icon name="arrow-forward-outline" aria-hidden="true"></ion-icon> Cuando suene el cronómetro, haz la siguiente
      serie.
    </p>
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
    .timer {
      text-align: center;
      font-size: 4rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      margin: 16px 0;
    }
    .rest-reason {
      text-align: center;
      margin: 8px 0;
    }
    .suggest {
      background: var(--ion-color-light);
      border-radius: 12px;
      padding: 12px;
      text-align: center;
      margin: 12px 0;
    }
    .suggest p {
      margin: 0 0 8px;
    }
    .row {
      display: flex;
      justify-content: center;
      gap: 8px;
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
export class RestPanelComponent {
  readonly timeText = input.required<string>();
  readonly setNumber = input.required<number>();
  readonly totalSets = input<number | undefined>(undefined);
  /** Texto "con X kg" (puede ir vacío). */
  readonly loadText = input('');
  /** Título de la siguiente serie estructurada (si hay plan del motor). */
  readonly nextTitle = input<string | null>(null);
  /** Justificación textual de la carga, tal como la entrega el motor. */
  readonly reason = input<string | null>(null);
  readonly suggestion = input<{ text: string; value: number; label: string } | null>(null);
  readonly useSuggestion = output();
  readonly more = output<number>();
  readonly skip = output();
}
