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
      gap: 6px;
      margin-bottom: 8px;
    }
    .int {
      border: 2px solid var(--ion-color-light-shade);
      background: transparent;
      color: inherit;
      border-radius: 10px;
      min-height: 44px;
      font-weight: 700;
    }
    .int.on {
      border-color: var(--ion-color-primary);
      background: var(--ion-color-primary);
      color: var(--ion-color-primary-contrast);
    }
  `,
})
export class DiscomfortIntensityComponent {
  readonly values = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  readonly value = input<number | null>(null);
  readonly picked = output<number>();
}
