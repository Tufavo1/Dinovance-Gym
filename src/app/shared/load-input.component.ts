import { Component, computed, input, output, signal } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';
import { addIcons } from 'ionicons';
import { add, remove, settingsOutline } from 'ionicons/icons';

import { fitsScale, parseLoad, unitSuffix, type LoadSettings } from '../core/progression/load-units';

/**
 * Campo de carga libre: la persona escribe cualquier valor (con decimales) en la unidad de su
 * máquina. Los botones + y − son solo un atajo con el salto configurado; nunca limitan lo que se
 * puede escribir. Vacío significa "sin carga registrada".
 */
@Component({
  selector: 'app-load-input',
  imports: [IonButton, IonIcon],
  template: `
    <div class="head">
      <span class="label">{{ label() }}</span>
      <button type="button" class="config" (click)="configure.emit()">
        <ion-icon name="settings-outline" aria-hidden="true"></ion-icon> Ajustar kg / lb
      </button>
    </div>
    <div class="row">
      <ion-button fill="outline" [disabled]="step() === null" (click)="bump(-1)" aria-label="Menos carga">
        <ion-icon slot="icon-only" name="remove"></ion-icon>
      </ion-button>
      <label class="field">
        @if (prefix(); as p) {
          <span class="unit">{{ p }}</span>
        }
        <input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          [attr.aria-label]="label()"
          [value]="text()"
          [attr.aria-invalid]="invalid() ? 'true' : null"
          placeholder="–"
          (input)="typed($any($event.target).value)"
          (blur)="settle()"
        />
        @if (suffix(); as s) {
          <span class="unit">{{ s }}</span>
        }
      </label>
      <ion-button fill="outline" [disabled]="step() === null" (click)="bump(1)" aria-label="Más carga">
        <ion-icon slot="icon-only" name="add"></ion-icon>
      </ion-button>
    </div>
    @if (invalid()) {
      <p class="warn" role="status">
        Valor no válido: usa un número de 0 a 2000 con hasta 2 decimales. Se mantiene el último valor válido.
      </p>
    }
    @if (warning(); as w) {
      <p class="warn">{{ w }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: var(--pz-space-2);
      margin-bottom: var(--pz-space-1);
    }
    .label {
      font-weight: 700;
    }
    .config {
      background: transparent;
      border: 0;
      color: var(--pz-accent-text);
      font-size: var(--pz-text-sm);
      min-height: var(--pz-target);
      display: inline-flex;
      align-items: center;
      gap: var(--pz-space-1);
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--pz-space-3);
    }
    .row ion-button {
      width: 64px;
      height: 64px;
      margin: 0;
      --padding-start: 0;
      --padding-end: 0;
    }
    .row ion-button::part(native) {
      min-height: 64px;
    }
    .row ion-icon {
      font-size: 2rem;
    }
    @media (max-width: 260px) {
      .row {
        gap: var(--pz-space-1);
      }
      .row ion-button {
        width: var(--pz-target);
        height: var(--pz-target);
      }
      .row ion-button::part(native) {
        min-height: var(--pz-target);
      }
      .field {
        min-width: 0;
        padding-inline: var(--pz-space-1);
      }
      input {
        width: 100%;
        flex: 1 1 0;
      }
    }
    .field {
      display: flex;
      justify-content: center;
      gap: var(--pz-space-2);
      flex: 1;
      max-width: 220px;
      min-height: 64px;
      box-sizing: border-box;
      align-items: center;
      padding: var(--pz-space-1) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow-btn);
    }
    /* En edición: relleno amarillo con tinta y borde de tinta de 2,5 px (más el anillo de foco). */
    .field:focus-within {
      --pz-text: var(--pz-ink);
      --pz-text-2: var(--pz-ink-2);
      border: var(--pz-border-card) solid var(--pz-ink);
      background: var(--pz-yellow);
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 2px;
    }
    input {
      min-height: var(--pz-target);
      box-sizing: border-box;
      width: 5ch;
      min-width: 0;
      border: 0;
      outline: 0;
      background: transparent;
      color: var(--pz-text);
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-3);
      font-weight: 700;
      line-height: 1;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .unit {
      font-size: var(--pz-text-md);
      color: var(--pz-text-2);
    }
    .warn {
      margin: var(--pz-space-2) 0 0;
      font-size: var(--pz-text-sm);
      text-align: center;
      color: var(--pz-warn);
    }
  `,
})
export class LoadInputComponent {
  readonly value = input.required<number | null>();
  readonly settings = input.required<LoadSettings>();
  /** Salto de los botones. Null = sin salto definido. */
  readonly step = input<number | null>(null);
  readonly valueChange = output<number | null>();
  readonly configure = output<void>();

  constructor() {
    addIcons({ add, remove, settingsOutline });
  }

  readonly label = computed(() => {
    const s = this.settings();
    switch (s.kind) {
      case 'por_lado':
        return 'Carga por lado';
      case 'lastre':
        return 'Peso añadido (lastre)';
      case 'asistido':
        return 'Asistencia de la máquina';
      default:
        return s.unit === 'nivel' ? 'Nivel de la máquina' : s.unit === 'placas' ? 'Placa' : 'Carga';
    }
  });

  /** "Nivel 5" y "Placa 7" llevan la unidad delante; el resto, detrás. */
  readonly prefix = computed(() => {
    const u = this.settings().unit;
    return u === 'nivel' ? 'Nivel' : u === 'placas' ? 'Placa' : null;
  });
  readonly suffix = computed(() => {
    const s = this.settings();
    return s.unit === 'nivel' || s.unit === 'placas' ? null : unitSuffix(s.unit, s.unitLabel);
  });

  /** Texto crudo mientras la persona teclea (null = no se está editando). */
  private readonly raw = signal<string | null>(null);
  /** El texto tecleado no es una carga válida (ni un estado intermedio como "12,"). */
  readonly invalid = signal(false);

  readonly text = computed(() => {
    const r = this.raw();
    if (r !== null) return r;
    const v = this.value();
    return v === null ? '' : String(v).replace('.', ',');
  });

  readonly warning = computed(() => {
    const v = this.value();
    const s = this.settings();
    if (v === null || fitsScale(v, s)) return null;
    return `Fuera del rango configurado (${s.scaleMin ?? '–'} a ${s.scaleMax ?? '–'}). Se guardará igual: tú decides.`;
  });

  typed(raw: string) {
    // El texto crudo se conserva mientras se teclea: no se reescribe desde el valor.
    this.raw.set(raw);
    const clean = raw.trim();
    if (clean === '') {
      // Vaciar el campo es borrar la carga a propósito.
      this.invalid.set(false);
      this.valueChange.emit(null);
      return;
    }
    // Estados intermedios ("12,", "12.", ","): no se emite nada ni se avisa.
    if (/^\d{0,4}[.,]$/.test(clean)) {
      this.invalid.set(false);
      return;
    }
    const parsed = parseLoad(clean);
    if (parsed === null) {
      // Inválido: se avisa y se conserva el último valor válido (no se vacía la serie).
      this.invalid.set(true);
      return;
    }
    this.invalid.set(false);
    this.valueChange.emit(parsed);
  }

  /** Al salir del campo el texto vuelve a la forma normalizada del último valor válido. */
  settle() {
    this.raw.set(null);
    this.invalid.set(false);
  }

  bump(dir: 1 | -1) {
    const step = this.step();
    if (step === null) return;
    this.raw.set(null);
    this.invalid.set(false);
    const s = this.settings();
    const current = this.value() ?? (dir === 1 ? (s.scaleMin ?? 0) - step : 0);
    const next = Math.max(s.scaleMin ?? 0, Math.round((current + dir * step) * 100) / 100);
    this.valueChange.emit(s.scaleMax !== null ? Math.min(s.scaleMax, next) : next);
  }
}
