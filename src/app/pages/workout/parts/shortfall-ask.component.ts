import { Component, output, viewChild, type AfterViewInit, type ElementRef } from '@angular/core';

import type { IncompleteReason } from '../../../core/adaptation/analyze';

export const SHORTFALL_OPTIONS: { value: IncompleteReason; label: string }[] = [
  { value: 'fuerza', label: 'Me faltó fuerza' },
  { value: 'fatiga', label: 'Cansancio' },
  { value: 'tecnica', label: 'Técnica' },
  { value: 'dolor', label: 'Dolor' },
  { value: 'descanso', label: 'Descanso corto' },
  { value: 'tiempo', label: 'Sin tiempo' },
];

/** Pregunta opcional cuando una serie queda bajo el mínimo de repeticiones. Recibe el foco al aparecer. */
@Component({
  selector: 'app-shortfall-ask',
  template: `
    <div #box class="ask" role="group" aria-labelledby="shortfall-title" tabindex="-1">
      <p id="shortfall-title" class="title">¿Qué pasó?</p>
      <p class="hint">Hiciste menos repeticiones de las previstas. Es opcional y ayuda a ajustar tu plan.</p>
      <div class="opts">
        @for (o of options; track o.value) {
          <button type="button" class="opt" (click)="chosen.emit(o.value)">{{ o.label }}</button>
        }
      </div>
      <button type="button" class="skip" (click)="skipped.emit()">Omitir</button>
    </div>
  `,
  styles: `
    .ask {
      margin: 16px 0;
    }
    .ask:focus-visible {
      outline: 2px solid var(--ion-color-primary);
      outline-offset: 4px;
      border-radius: var(--dv-radius);
    }
    .title {
      text-align: center;
      font-size: 1.5rem;
      font-weight: 700;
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
      border: 2px solid var(--ion-color-light-shade);
      background: transparent;
      color: inherit;
      border-radius: 999px;
      padding: 8px 14px;
      min-height: 48px;
    }
    .skip {
      display: block;
      margin: 0 auto;
      min-height: 48px;
      min-width: 120px;
      border: 0;
      background: transparent;
      color: var(--ion-color-primary);
      text-decoration: underline;
    }
  `,
})
export class ShortfallAskComponent implements AfterViewInit {
  readonly options = SHORTFALL_OPTIONS;
  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  readonly chosen = output<IncompleteReason>();
  readonly skipped = output();

  ngAfterViewInit() {
    this.box().nativeElement.focus();
  }
}
