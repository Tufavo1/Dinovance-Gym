import { Component, input, output } from '@angular/core';

export interface DayChip {
  /** Texto visible: "Día 1 · 3". */
  text: string;
  /** Nombre accesible (empieza por el texto visible, WCAG 2.5.3). */
  label: string;
  alert: boolean;
}

/** Chips de día (Jakob: como los de un calendario). Uno elegido a la vez. */
@Component({
  selector: 'app-day-chips',
  template: `
    <div class="days" role="group" [attr.aria-label]="groupLabel()">
      @for (d of chips(); track $index; let i = $index) {
        <button
          class="day-card"
          type="button"
          [attr.aria-pressed]="active() === i"
          [attr.aria-label]="d.label"
          [class.on]="active() === i"
          [class.pz-fill-yellow]="active() === i"
          (click)="pick.emit(i)"
        >
          <span class="d-num">{{ d.text }}</span>
          @if (d.alert) {
            <i class="d-alert" aria-hidden="true">●</i>
          }
        </button>
      }
    </div>
  `,
  styles: `
    .days {
      display: flex;
      gap: var(--pz-space-2);
      overflow-x: auto;
      padding: var(--pz-space-1) var(--pz-space-1) var(--pz-space-2) 0;
    }
    .day-card {
      flex: 0 0 auto;
      min-width: 84px;
      min-height: var(--pz-target);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      padding: 4px 12px;
      border-radius: var(--pz-radius-control);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      background: var(--pz-surface);
      color: var(--pz-text);
      font: inherit;
      white-space: nowrap;
    }
    .day-card.on {
      color: var(--pz-ink);
      border-color: var(--pz-ink);
      box-shadow: var(--pz-shadow-btn);
    }
    .day-card:focus-visible {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 2px;
    }
    .d-num {
      font-weight: 700;
    }
    .d-alert {
      font-style: normal;
    }
  `,
})
export class DayChipsComponent {
  readonly chips = input.required<readonly DayChip[]>();
  readonly active = input.required<number>();
  readonly groupLabel = input('Elige el día');
  readonly pick = output<number>();
}
