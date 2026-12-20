import { Component, computed, input, output } from '@angular/core';

import { rpeOf } from '../../../core/prescription/set-plan';
import { EFFORT_OPTIONS } from '../../../core/training/training-mode';
import { TermHelpComponent } from '../../../shared/term-help.component';
import { ExplainComponent } from './explain.component';

const EFFORT_HINTS: Record<number, string> = {
  4: 'Me sobraban varias',
  2: 'Me quedaban un par',
  0: 'No podía hacer otra',
};

/** Distancia de un valor al rango objetivo (0 = dentro). */
const distance = (rir: number, [lo, hi]: readonly [number, number]) => (rir < lo ? lo - rir : rir > hi ? rir - hi : 0);

/**
 * Opciones de esfuerzo ideales para hoy ("Justo"): las que caen en el rango objetivo o, si ninguna, la más cercana.
 * Solo para el registro simple (3 botones).
 */
export function idealEffortLabels(target: readonly [number, number]): string[] {
  const near = Math.min(...EFFORT_OPTIONS.map((o) => distance(o.rir, target)));
  return EFFORT_OPTIONS.filter((o) => distance(o.rir, target) === near).map((o) => o.label);
}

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
  imports: [ExplainComponent, TermHelpComponent],
  template: `
    @if (context()) {
      <h3 class="ctx">{{ context() }}</h3>
    }
    @if (simple()) {
      <h2 class="big">¿Cómo te resultó la serie?</h2>
      <p class="hint center-text">Lo ideal hoy: {{ ideal() }}.</p>
    } @else {
      <h2 class="big">{{ scale() === 'rpe' ? '¿Qué tan duro fue?' : '¿Cuántas más podías hacer?' }}</h2>
      <p class="hint center-text">
        @if (idealText()) {
          Lo ideal hoy: {{ idealText() }}.
        } @else {
          Lo ideal hoy: {{ target()[0] }} o {{ target()[1] }} más.
        }
      </p>
    }
    @if (required()) {
      <p class="required center-text" role="note">
        Esta rutina pide anotar el esfuerzo de cada serie: elige una opción para continuar.
      </p>
    }
    <div
      class="rir-list"
      role="group"
      [attr.aria-label]="simple() ? 'Cómo te resultó la serie' : 'Cuántas más podías hacer'"
    >
      @for (o of shown(); track o.rir) {
        <button type="button" class="rir" [class.ideal]="isIdeal(o.rir)" (click)="chosen.emit(o.rir)">
          <span class="rir-text">{{ o.text }}</span>
          <span class="rir-hint">
            {{ o.hint }}
            @if (isIdeal(o.rir)) {
              · <strong>Objetivo de hoy</strong>
            }
          </span>
          @if (showRpe()) {
            <span class="rir-hint rpe">RIR {{ o.rir }} · RPE {{ rpeOf(o.rir) }}</span>
          }
        </button>
      }
    </div>
    <app-term-help [term]="scale() === 'rpe' ? 'rpe' : 'rir'"></app-term-help>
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
    .required {
      margin: var(--pz-space-2) 0 0;
      font-weight: 700;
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
  /** Opciones del registro con RIR (0-4). En el registro simple se usan las 3 de "Fácil / Justo / Al límite". */
  readonly options = input.required<RirOption[]>();
  /** true = 3 botones Fácil / Justo / Al límite (guardan RIR 4 / 2 / 0). */
  readonly simple = input(false);
  /** Muestra al lado de cada opción su RIR y el RPE equivalente. */
  readonly showRpe = input(false);
  readonly target = input.required<readonly [number, number]>();
  /** Serie a la que se refiere (útil al retomar tras recargar). */
  readonly context = input('');
  /** Escala en que la persona piensa el esfuerzo (RIR o RPE). */
  readonly scale = input<'rir' | 'rpe'>('rir');
  /** Objetivo de hoy en la escala elegida ("RPE 8-9"); vacío = el texto por defecto. */
  readonly idealText = input('');
  /** La rutina exige anotar el esfuerzo en cada serie. */
  readonly required = input(false);
  readonly chosen = output<number>();

  protected readonly rpeOf = rpeOf;
  protected readonly shown = computed<RirOption[]>(() =>
    this.simple()
      ? EFFORT_OPTIONS.map((o) => ({ rir: o.rir, text: o.label, hint: EFFORT_HINTS[o.rir] }))
      : this.options(),
  );
  protected readonly ideal = computed(() => idealEffortLabels(this.target()).join(' o '));

  protected isIdeal(rir: number): boolean {
    return this.simple() ? this.ideal().split(' o ').includes(this.labelOf(rir)) : distance(rir, this.target()) === 0;
  }

  private labelOf(rir: number): string {
    return EFFORT_OPTIONS.find((o) => o.rir === rir)?.label ?? '';
  }
}
