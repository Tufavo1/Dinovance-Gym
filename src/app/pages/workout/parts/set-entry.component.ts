import { Component, computed, input, output, signal, viewChild, type ElementRef } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';

import type { LoadSettings } from '../../../core/progression/load-units';
import { DROP_LABEL_BASIC } from '../../../core/training/training-mode';
import { LoadInputComponent } from '../../../shared/load-input.component';
import { DoneSetsComponent } from './done-sets.component';
import { ExplainComponent } from './explain.component';

const KIND_HELP: Record<string, string> = {
  aproximacion: 'Series ligeras para entrar en calor. No cuentan como trabajo del día.',
  top: 'Tu serie más pesada. Las siguientes serán más livianas.',
  backoff: 'Bajas un poco el peso para sumar más repeticiones con buena técnica.',
  /** Drop set tal como se nombra cuando no se muestran las siglas ni los tipos de serie. */
  drop_basico: DROP_LABEL_BASIC,
  drop: 'Bajas el peso y sigues sin descansar para terminar de cansar el músculo.',
};

/** Serie en curso: qué hacer, con qué carga y registro rápido de las repeticiones hechas. */
@Component({
  selector: 'app-set-entry',
  imports: [IonButton, IonIcon, LoadInputComponent, ExplainComponent, DoneSetsComponent],
  template: `
    <div class="head">
      @if (frame(); as src) {
        <img class="thumb" [src]="src" [alt]="name()" width="84" height="63" />
      }
      <div class="head-text">
        <p class="set-name">{{ name() }}</p>
        <h2 class="big">{{ title() }}</h2>
      </div>
    </div>
    <section class="goal pz-fill-pink pz-sticker">
      <p class="goal-line strong">Haz {{ repsText() }} repeticiones{{ withLoad() }}.</p>
      @if (showRir()) {
        @if (effortGoal(); as g) {
          <p class="goal-line">Esfuerzo ideal hoy: {{ g }}.</p>
        } @else {
          <p class="goal-line">Para cuando sientas que te quedan {{ target()[0] }} o {{ target()[1] }} más.</p>
        }
      }
      @if (lastTime(); as last) {
        <p class="goal-line last">La vez pasada: {{ last }}</p>
      }
    </section>
    <app-done-sets [lines]="doneSets()"></app-done-sets>
    @if (help(); as h) {
      <app-explain>{{ h }}</app-explain>
    }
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
    <p class="load-label" id="reps-label">¿Cuántas repeticiones hiciste?</p>
    <div class="stepper">
      <ion-button fill="outline" (click)="bump.emit(-1)" aria-label="Menos repeticiones">
        <ion-icon slot="icon-only" name="remove"></ion-icon>
      </ion-button>
      @if (editing()) {
        <input
          #field
          class="value field"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          aria-label="Repeticiones hechas"
          [value]="reps()"
          (input)="typed($any($event.target).value)"
          (blur)="editing.set(false)"
          (keydown.enter)="$any($event.target).blur()"
        />
      } @else {
        <button
          type="button"
          class="value"
          [attr.aria-label]="'Repeticiones hechas: ' + reps() + '. Toca para escribir otro número'"
          (click)="edit()"
        >
          {{ reps() }}
        </button>
      }
      <ion-button fill="outline" (click)="bump.emit(1)" aria-label="Más repeticiones">
        <ion-icon slot="icon-only" name="add"></ion-icon>
      </ion-button>
    </div>
    <p class="hint center-text tap">Toca el número para escribirlo.</p>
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
      font-size: var(--pz-text-md);
      margin: 0;
    }
    .head-text {
      min-width: 0;
    }
    .head .big {
      margin: var(--pz-space-1) 0 0;
      text-align: left;
      font-size: var(--pz-display-1);
      overflow-wrap: break-word;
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
    .goal-line.strong {
      font-size: var(--pz-text-lg);
      font-weight: 700;
    }
    .goal-line.last {
      color: var(--pz-ink-2);
      font-size: var(--pz-text-sm);
    }
    .load-label {
      text-align: center;
      font-weight: 700;
      margin: var(--pz-space-4) 0 var(--pz-space-2);
    }
    .stepper {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--pz-space-3);
    }
    .stepper ion-button {
      width: 64px;
      height: 64px;
      margin: 0;
      --padding-start: 0;
      --padding-end: 0;
    }
    .stepper ion-button::part(native) {
      min-height: 64px;
    }
    .stepper ion-icon {
      font-size: 2rem;
    }
    .stepper .value {
      min-width: 120px;
      min-height: 64px;
      border: 0;
      border-bottom: 3px solid var(--pz-line-strong);
      border-radius: 0;
      background: transparent;
      color: var(--pz-text);
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-3);
      font-weight: 700;
      line-height: 1;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .stepper input.value {
      width: 120px;
      border-bottom-color: var(--pz-accent);
    }
    .tap {
      margin-top: var(--pz-space-1);
    }
    /* Ancho mínimo (zoom al 200 %): botones de 48 px y el valor ocupa el resto. */
    @media (max-width: 260px) {
      .stepper {
        gap: var(--pz-space-1);
      }
      .stepper ion-button {
        width: var(--pz-target);
        height: var(--pz-target);
      }
      .stepper ion-button::part(native) {
        min-height: var(--pz-target);
      }
      .stepper .value,
      .stepper input.value {
        flex: 1 1 0;
        min-width: 0;
        width: auto;
      }
    }
  `,
})
export class SetEntryComponent {
  readonly name = input.required<string>();
  readonly frame = input<string | null>(null);
  /** Encabezado de la serie ('Serie 1 de 3', 'Calentamiento 1 de 2'...). */
  readonly title = input.required<string>();
  /** Tipo de serie del plan (aproximacion, top, backoff, drop) para explicarlo en palabras simples. */
  readonly kind = input<string | null>(null);
  /** Las aproximaciones no piden el esfuerzo. */
  readonly showRir = input(true);
  /** Esfuerzo ideal con las palabras del registro simple ("Justo"); si viene, reemplaza la meta en repeticiones. */
  readonly effortGoal = input<string | null>(null);
  /** Repeticiones objetivo ya redactadas ("8 a 10"). */
  readonly repsText = input.required<string>();
  /** " con 80 kg" o vacío. */
  readonly withLoad = input('');
  /** "8 × 40 kg" de la última vez, si hay historial. */
  readonly lastTime = input<string | null>(null);
  /** Series ya hechas de este ejercicio hoy ("Serie 1: 10 con 40 kg"). */
  readonly doneSets = input<readonly string[]>([]);
  readonly target = input.required<readonly [number, number]>();
  readonly loadable = input(false);
  readonly weight = input<number | null>(null);
  readonly settings = input.required<LoadSettings>();
  readonly step = input<number | null>(null);
  readonly reps = input.required<number>();
  readonly weightChange = output<number | null>();
  readonly configure = output();
  readonly bump = output<number>();
  /** Número escrito a mano. */
  readonly setReps = output<number>();

  readonly editing = signal(false);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  readonly help = computed(() => KIND_HELP[this.kind() ?? ''] ?? null);

  edit() {
    this.editing.set(true);
    setTimeout(() => {
      const el = this.field()?.nativeElement;
      el?.focus();
      el?.select();
    });
  }

  typed(raw: string) {
    const n = Number.parseInt(raw.replace(/\D/g, ''), 10);
    if (Number.isFinite(n)) this.setReps.emit(Math.min(100, n));
  }
}
