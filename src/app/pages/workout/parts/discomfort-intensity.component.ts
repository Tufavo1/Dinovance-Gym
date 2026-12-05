import { Component, input, output } from '@angular/core';

/** Intensidad de la molestia (0-10). Sin valor por defecto y sin robar el foco. */
@Component({
  selector: 'app-discomfort-intensity',
  template: `
    <p class="label" id="intensity-label">Intensidad de la molestia (0 = ninguna, 10 = máxima)</p>
    <div class="intensity" role="group" aria-label="Intensidad de la molestia, de 0 a 10">
      @for (n of values; track n) {
        <button
          type="button"
          class="int"
          [class.on]="value() === n"
          [attr.aria-pressed]="value() === n"
          (click)="picked.emit(n)"
        >
          {{ n }}
        </button>
      }
    </div>
  `,
  styles: `
    .label {
      font-weight: 600;
      margin: 12px 0 6px;
    }
    .intensity {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: var(--pz-space-2);
      margin-bottom: 8px;
    }
    .int {
      border: 2px solid var(--pz-line-strong);
      background: var(--pz-surface);
      color: var(--pz-text);
      border-radius: var(--pz-radius-control);
      min-height: 56px;
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
    }
    .int.on {
      border-color: var(--pz-accent);
      background: var(--pz-accent);
      color: var(--pz-on-accent);
    }
  `,
})
export class DiscomfortIntensityComponent {
  readonly values = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  readonly value = input<number | null>(null);
  readonly picked = output<number>();
}
