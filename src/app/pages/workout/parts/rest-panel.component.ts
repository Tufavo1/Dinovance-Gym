import { Component, computed, effect, input, output, signal } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';

import { DoneSetsComponent } from './done-sets.component';

const R = 90;
const CIRCUMFERENCE = 2 * Math.PI * R;

/** Descanso entre series y entre ejercicios: cuenta regresiva en un anillo que se vacía, ajustes de ±15 s y lo que viene. */
@Component({
  selector: 'app-rest-panel',
  imports: [IonButton, DoneSetsComponent],
  template: `
    <h2 class="big">Descansa</h2>
    <section class="phase pz-fill-sky pz-sticker">
      <div class="ring-wrap">
        <svg class="ring" viewBox="0 0 200 200" aria-hidden="true">
          <circle class="track" cx="100" cy="100" [attr.r]="r" />
          <circle
            class="fill"
            cx="100"
            cy="100"
            [attr.r]="r"
            [attr.stroke-dasharray]="circumference"
            [attr.stroke-dashoffset]="offset()"
            transform="rotate(-90 100 100)"
          />
        </svg>
        <p class="timer" role="timer" aria-label="Tiempo de descanso">{{ timeText() }}</p>
      </div>
      <p class="sr-only" aria-live="polite" role="status">{{ announcement() }}</p>
      <div class="adjust">
        <ion-button fill="outline" (click)="more.emit(-15)" aria-label="−15 s: quitar 15 segundos"
          >−15 <span class="u">s</span></ion-button
        >
        <ion-button fill="outline" (click)="more.emit(15)" aria-label="+15 s: sumar 15 segundos"
          >+15 <span class="u">s</span></ion-button
        >
        <ion-button class="skip" (click)="skip.emit()" aria-label="Saltar descanso">Saltar</ion-button>
      </div>
    </section>
    <p class="next" data-testid="rest-next">
      <span class="next-label">Lo que viene:</span>
      <strong>{{ upNext() }}</strong>
      @if (loadText()) {
        <span>{{ loadText() }}</span>
      }
    </p>
    <app-done-sets [lines]="doneSets()"></app-done-sets>
    @if (reason(); as r) {
      <p class="rest-reason" data-testid="rest-reason">{{ r }}</p>
    }
    @if (suggestion(); as s) {
      <div class="suggest">
        <p>{{ s.text }}</p>
        <ion-button size="small" (click)="useSuggestion.emit()">Usar {{ s.label }}</ion-button>
      </div>
    }
  `,
  styles: `
    .phase {
      padding: var(--pz-space-4);
      margin: var(--pz-space-3) 0;
    }
    .ring-wrap {
      position: relative;
      width: min(64vw, 260px);
      aspect-ratio: 1;
      margin: 0 auto;
    }
    .ring {
      width: 100%;
      height: 100%;
    }
    .ring circle {
      fill: none;
      stroke-width: 12;
    }
    .track {
      stroke: var(--pz-paper);
    }
    /* Tinta sobre celeste: más de 12:1; el tramo restante se ve contra el carril blanco (≥3:1). */
    .fill {
      stroke: var(--pz-ink);
      stroke-linecap: round;
      transition: stroke-dashoffset 1s linear;
    }
    .timer {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0;
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-3);
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .adjust {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.4fr);
      gap: var(--pz-space-2);
      margin: var(--pz-space-4) 0 var(--pz-space-3);
    }
    /* La unidad va en minúscula aunque el botón use mayúsculas. */
    .u {
      text-transform: none;
    }
    @media (max-width: 260px) {
      .adjust {
        grid-template-columns: 1fr 1fr;
      }
      .adjust .skip {
        grid-column: 1 / -1;
      }
    }
    .adjust ion-button {
      margin: 0;
      min-height: 56px;
      --padding-start: var(--pz-space-1);
      --padding-end: var(--pz-space-1);
    }
    @media (max-width: 360px) {
      .phase {
        padding: var(--pz-space-3);
      }
    }
    .adjust ion-button::part(native) {
      min-height: 56px;
    }
    .next {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--pz-space-1) var(--pz-space-2);
      margin: var(--pz-space-4) 0;
      padding: var(--pz-space-3) var(--pz-space-4);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      box-shadow: var(--pz-shadow-btn);
      text-align: center;
    }
    .next-label {
      color: var(--pz-text-2);
    }
    .rest-reason {
      text-align: center;
      margin: var(--pz-space-2) 0;
    }
    .suggest {
      background: var(--pz-surface);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      box-shadow: var(--pz-shadow-btn);
      border-radius: var(--pz-radius-card);
      padding: var(--pz-space-3);
      text-align: center;
      margin: var(--pz-space-3) 0;
    }
    .suggest p {
      margin: 0 0 var(--pz-space-2);
    }
  `,
})
export class RestPanelComponent {
  readonly timeText = input.required<string>();
  /** Segundos que faltan y total del descanso: dibujan el anillo y los avisos de hito. */
  readonly secondsLeft = input(0);
  readonly totalSeconds = input(0);
  readonly setNumber = input.required<number>();
  readonly totalSets = input<number | undefined>(undefined);
  /** Texto "con X kg" (puede ir vacío). */
  readonly loadText = input('');
  /** Título de la siguiente serie estructurada (si hay plan del motor). */
  readonly nextTitle = input<string | null>(null);
  /** Nombre del ejercicio que sigue. */
  readonly exerciseName = input('');
  /** Justificación textual de la carga, tal como la entrega el motor. */
  readonly reason = input<string | null>(null);
  readonly suggestion = input<{ text: string; value: number; label: string } | null>(null);
  /** Series ya hechas de este ejercicio, ya redactadas. */
  readonly doneSets = input<readonly string[]>([]);
  /** Descanso entre ejercicios: "lo que viene" es solo el nombre del ejercicio que sigue. */
  readonly betweenExercises = input(false);
  readonly useSuggestion = output();
  /** Segundos a sumar (o restar, si es negativo) al descanso. */
  readonly more = output<number>();
  readonly skip = output();

  readonly r = R;
  readonly circumference = CIRCUMFERENCE;
  readonly offset = computed(() => {
    const total = this.totalSeconds();
    const frac = total > 0 ? Math.min(1, Math.max(0, this.secondsLeft() / total)) : 0;
    return CIRCUMFERENCE * (1 - frac);
  });

  /** "Sentadilla, serie 2 de 3". */
  readonly upNext = computed(() => {
    if (this.betweenExercises()) return this.exerciseName();
    const t = this.nextTitle();
    const what = t
      ? t.charAt(0).toLowerCase() + t.slice(1)
      : `serie ${this.setNumber()} de ${this.totalSets() ?? ''}`.trim();
    return this.exerciseName() ? `${this.exerciseName()}, ${what}` : what;
  });

  /** Solo los hitos (10 s y final) se anuncian: el lector de pantalla no repite cada segundo. */
  readonly announcement = signal('');

  constructor() {
    effect(() => {
      const left = this.secondsLeft();
      if (left === 10) this.announcement.set('Quedan 10 segundos de descanso');
      else if (left === 0) this.announcement.set('Fin del descanso');
      else this.announcement.set('');
    });
  }
}
