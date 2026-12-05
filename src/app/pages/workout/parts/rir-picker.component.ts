import { Component, input, output } from '@angular/core';

import { ExplainComponent } from './explain.component';

export interface RirOption {
  /** Repeticiones que le quedaban (se guarda tal cual). */
  rir: number;
  /** Frase llana de la opción. */
  text: string;
  /** Pista corta de qué tan duro fue. */
  hint: string;
}

/** Esfuerzo de la serie recién hecha: tarjetas grandes apiladas, una frase llana por opción. */
@Component({
  selector: 'app-rir-picker',
  imports: [ExplainComponent],
  template: `
    @if (context()) {
      <h3 class="ctx">{{ context() }}</h3>
    }
    <h2 class="big">¿Cuántas más podías hacer?</h2>
    <p class="hint center-text">Lo ideal hoy: {{ target()[0] }} o {{ target()[1] }} más.</p>
    <div class="rir-list">
      @for (o of options(); track o.rir) {
        <button class="rir" [class.ideal]="o.rir >= target()[0] && o.rir <= target()[1]" (click)="chosen.emit(o.rir)">
          <span class="rir-text">{{ o.text }}</span>
          <span class="rir-hint">
            {{ o.hint }}
            @if (o.rir >= target()[0] && o.rir <= target()[1]) {
              · <strong>Objetivo de hoy</strong>
            }
          </span>
        </button>
      }
    </div>
    <app-explain label="¿Por qué?">
      Piensa en cuántas repeticiones más te salían con buena técnica. Eso nos dice qué tan cerca del límite trabajaste y
      con eso ajustamos tu peso: si te sobraba mucho, sube; si no podías más, baja o se mantiene.
    </app-explain>
  `,
  styles: `
    .center-text {
      text-align: center;
    }
    .ctx {
      text-align: center;
      font-size: var(--pz-text-md);
      font-weight: 400;
      margin: var(--pz-space-3) 0 0;
      color: var(--pz-text-2);
    }
    .rir-list {
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-2);
      margin: var(--pz-space-4) 0 var(--pz-space-2);
    }
    .rir {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      min-height: 64px;
      padding: var(--pz-space-2) var(--pz-space-4);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      color: var(--pz-text);
      text-align: left;
      box-shadow: var(--pz-shadow-btn);
    }
    /* El objetivo de hoy va en relleno pastel con tinta y borde de 2,5 px. */
    .rir.ideal {
      --pz-text: var(--pz-ink);
      --pz-text-2: var(--pz-ink-2);
      border: var(--pz-border-card) solid var(--pz-ink);
      background: var(--pz-accent);
      color: var(--pz-ink);
    }
    .rir:active {
      transform: translate(var(--pz-press), var(--pz-press));
      box-shadow: none;
    }
    .rir-text {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      line-height: 1.1;
    }
    .rir-hint {
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
    }
  `,
})
export class RirPickerComponent {
  readonly options = input.required<RirOption[]>();
  readonly target = input.required<readonly [number, number]>();
  /** Serie a la que se refiere (útil al retomar tras recargar). */
  readonly context = input('');
  readonly chosen = output<number>();
}
