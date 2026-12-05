import { Component, output, viewChild, type AfterViewInit, type ElementRef } from '@angular/core';

import { ExplainComponent } from './explain.component';

import type { IncompleteReason } from '../../../core/adaptation/analyze';

export const SHORTFALL_OPTIONS: { value: IncompleteReason; label: string }[] = [
  { value: 'fuerza', label: 'Me faltó fuerza' },
  { value: 'fatiga', label: 'Cansancio' },
  { value: 'tecnica', label: 'Técnica' },
  { value: 'dolor', label: 'Dolor' },
  { value: 'descanso', label: 'Descanso corto' },
  { value: 'tiempo', label: 'Sin tiempo' },
];

/** Pregunta obligatoria cuando una serie queda bajo el mínimo de repeticiones. Recibe el foco al aparecer. */
@Component({
  selector: 'app-shortfall-ask',
  imports: [ExplainComponent],
  template: `
    <div #box class="ask" role="group" aria-labelledby="shortfall-title" tabindex="-1">
      <p id="shortfall-title" class="title">¿Qué pasó?</p>
      <p class="hint">Hiciste menos repeticiones de las previstas.</p>
      <div class="opts">
        @for (o of options; track o.value) {
          <button type="button" class="opt" (click)="chosen.emit(o.value)">{{ o.label }}</button>
        }
      </div>
      <app-explain label="¿Para qué?"
        >Con tu respuesta ajustamos tu plan: el peso, las series y el descanso.</app-explain
      >
    </div>
  `,
  styles: `
    .ask {
      margin: 16px 0;
    }
    .ask:focus-visible {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 4px;
      border-radius: var(--pz-radius-control);
    }
    .title {
      text-align: center;
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      text-transform: uppercase;
      margin: 20px 0 6px;
    }
    .hint {
      text-align: center;
    }
    .opts {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: center;
      margin: 12px 0;
    }
    .opt {
      border: var(--pz-border-control) solid var(--pz-line-strong);
      background: var(--pz-surface);
      color: var(--pz-text);
      border-radius: var(--pz-radius-pill);
      padding: var(--pz-space-2) var(--pz-space-4);
      min-height: var(--pz-target);
      box-shadow: var(--pz-shadow-btn);
    }
    .opt:active {
      transform: translate(var(--pz-press), var(--pz-press));
      box-shadow: none;
    }
  `,
})
export class ShortfallAskComponent implements AfterViewInit {
  readonly options = SHORTFALL_OPTIONS;
  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  readonly chosen = output<IncompleteReason>();

  ngAfterViewInit() {
    this.box().nativeElement.focus();
  }
}
