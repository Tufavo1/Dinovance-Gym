import { Component, input, output } from '@angular/core';
import { IonSelect } from '@ionic/angular/ion-select';
import { IonSelectOption } from '@ionic/angular/ion-select-option';

export interface DayChip {
  /** Texto visible: "Día 1 · 3". */
  text: string;
  /** Nombre accesible (empieza por el texto visible, WCAG 2.5.3). */
  label: string;
  alert: boolean;
}

/**
 * Elige el día con un desplegable (Jakob: el selector nativo del teléfono; Hick: una sola opción visible, sin una
 * fila que se desliza de lado). Mantiene el nombre del componente y sus entradas para no tocar a quien lo usa.
 */
@Component({
  selector: 'app-day-chips',
  imports: [IonSelect, IonSelectOption],
  template: `
    <ion-select
      class="day-select"
      label="Día"
      labelPlacement="floating"
      fill="outline"
      interface="popover"
      [attr.aria-label]="groupLabel()"
      [value]="active()"
      (ionChange)="onChange($event.detail.value)"
    >
      @for (d of chips(); track $index; let i = $index) {
        <ion-select-option [value]="i">{{ d.label }}</ion-select-option>
      }
    </ion-select>
  `,
  styles: `
    .day-select {
      min-height: var(--pz-target);
      margin: var(--pz-space-2) 0;
    }
  `,
})
export class DayChipsComponent {
  readonly chips = input.required<readonly DayChip[]>();
  readonly active = input.required<number>();
  readonly groupLabel = input('Elige el día');
  readonly pick = output<number>();

  onChange(i: unknown) {
    if (typeof i === 'number' && i !== this.active()) this.pick.emit(i);
  }
}
