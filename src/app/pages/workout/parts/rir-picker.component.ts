import { Component, input, output } from '@angular/core';

export interface RirOption {
  rir: number;
  label: string;
  text: string;
  rpe: string;
}

/** Repeticiones en reserva de la serie recién hecha. */
@Component({
  selector: 'app-rir-picker',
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
          <span class="rir-n">{{ o.label }}</span>
          <span class="rir-text">{{ o.text }}</span>
          <span class="rir-rpe">{{ o.rpe }}</span>
        </button>
      }
    </div>
    <p class="hint center-text">
      Esto se llama <strong>RIR</strong> (repeticiones en reserva). Lo usamos para ajustar tu peso.
    </p>
  `,
  styles: `
    .center-text {
      text-align: center;
    }
    .ctx {
      text-align: center;
      font-size: 1rem;
      margin: 12px 0 0;
      color: var(--ion-color-medium-shade);
    }
    .big {
      text-align: center;
      font-size: 1.5rem;
      margin: 20px 0 6px;
    }
    .rir-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 16px 0;
    }
    .rir {
      display: grid;
      grid-template-columns: 48px 1fr auto;
      align-items: center;
      gap: 8px;
      min-height: 60px;
      padding: 0 14px;
      border: 2px solid var(--ion-color-light-shade);
      border-radius: 14px;
      background: var(--ion-background-color, #fff);
      color: inherit;
      text-align: left;
    }
    .rir.ideal {
      border-color: var(--ion-color-primary);
    }
    .rir-n {
      font-size: 1.6rem;
      font-weight: 700;
      text-align: center;
    }
    .rir-text {
      font-size: 1.05rem;
    }
    .rir-rpe {
      font-size: 0.75rem;
      color: var(--ion-color-medium);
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
