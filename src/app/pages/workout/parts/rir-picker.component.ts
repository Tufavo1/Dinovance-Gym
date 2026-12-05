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
    <h2 class="big">¿Cuántas repeticiones más podías hacer?</h2>
    <p class="hint center-text">
      Piensa: si hubieras seguido con buena técnica, ¿cuántas más te salían? Lo ideal hoy: {{ target()[0] }} o
      {{ target()[1] }}.
    </p>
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
    <app-explain>
      Contar cuántas repeticiones más habrías podido hacer nos dice qué tan cerca del límite trabajaste. Con eso
      ajustamos tu peso: si te sobraba mucho, sube; si no podías más, baja o se mantiene.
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
      border: 2px solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      color: var(--pz-text);
      text-align: left;
    }
    .rir.ideal {
      border-color: var(--pz-accent);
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
