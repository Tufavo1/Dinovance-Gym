import { Component, ElementRef, computed, inject, input, output } from '@angular/core';

/**
 * Escala numérica como radiogroup: grilla de botones grandes (≥56 px), con las etiquetas de los
 * extremos y flechas del teclado. Solo cambia la presentación: el valor emitido es el número de la escala.
 * Con `clearable`, volver a elegir el valor activo lo borra (para preguntas opcionales).
 */
@Component({
  selector: 'app-scale-picker',
  template: `
    <div class="scale" role="radiogroup" [attr.aria-label]="groupLabel()" [style.--cols]="columns()">
      @for (n of values(); track n; let i = $index) {
        <button
          type="button"
          class="dot"
          role="radio"
          [class.on]="value() === n"
          [attr.aria-checked]="value() === n"
          [attr.tabindex]="tabbable(n, i) ? 0 : -1"
          (click)="choose(n)"
          (keydown)="key($event, i)"
        >
          {{ n }}
        </button>
      }
    </div>
    <div class="ends" aria-hidden="true">
      <span>{{ low() }}</span>
      <span>{{ high() }}</span>
    </div>
  `,
  styles: `
    .scale {
      display: grid;
      grid-template-columns: repeat(var(--cols, 5), 1fr);
      gap: var(--pz-space-2);
    }
    .dot {
      min-height: 56px;
      min-width: 56px;
      border: 2px solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
      color: var(--pz-text);
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      line-height: 1;
    }
    /* Elegido: relleno pastel, borde de tinta de 2,5 px y sombra de sticker (≥3:1 contra el vecino sin elegir). */
    .dot.on {
      border: var(--pz-border-card) solid var(--pz-ink);
      background: var(--pz-pick, var(--pz-accent));
      color: var(--pz-ink);
      box-shadow: var(--pz-shadow-btn);
    }
    /* Ancho mínimo (zoom al 200 %): las casillas se reparten en las filas que hagan falta, de 48 px. */
    @media (max-width: 260px) {
      .scale {
        grid-template-columns: repeat(auto-fill, minmax(var(--pz-target), 1fr));
      }
      .dot {
        min-width: 0;
        min-height: var(--pz-target);
      }
    }
    .ends {
      display: flex;
      justify-content: space-between;
      gap: var(--pz-space-3);
      margin-top: var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
  `,
})
export class ScalePickerComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly values = input.required<readonly number[]>();
  readonly value = input<number | null>(null);
  /** Nombre accesible del grupo (la pregunta). */
  readonly label = input.required<string>();
  readonly low = input('');
  readonly high = input('');
  /** El nombre del grupo incluye el significado de los extremos, que lo visual muestra aparte. */
  readonly groupLabel = computed(() => {
    const lo = this.low();
    const hi = this.high();
    const first = this.values()[0];
    const last = this.values().at(-1);
    if (!lo && !hi) return this.label();
    const ends = [lo && `de ${first} (${lo})`, hi && `a ${last} (${hi})`].filter(Boolean).join(' ');
    return `${this.label()}, ${ends}`;
  });
  readonly columns = input(5);
  readonly clearable = input(false);
  /** Emite el número elegido, o null si se borra (solo con `clearable`). */
  readonly picked = output<number | null>();

  /** Sin valor, el primero es el que recibe el Tab; con valor, el elegido. */
  tabbable(n: number, i: number): boolean {
    const v = this.value();
    return v === null ? i === 0 : v === n;
  }

  choose(n: number) {
    this.picked.emit(this.clearable() && this.value() === n ? null : n);
  }

  /** Flechas: mueven y eligen, como un radiogroup nativo. */
  key(event: KeyboardEvent, i: number) {
    const vals = this.values();
    const cols = this.columns();
    let to = i;
    switch (event.key) {
      case 'ArrowRight':
        to = Math.min(vals.length - 1, i + 1);
        break;
      case 'ArrowLeft':
        to = Math.max(0, i - 1);
        break;
      case 'ArrowDown':
        to = Math.min(vals.length - 1, i + cols);
        break;
      case 'ArrowUp':
        to = Math.max(0, i - cols);
        break;
      case 'Home':
        to = 0;
        break;
      case 'End':
        to = vals.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    this.picked.emit(vals[to]);
    const buttons = this.host.nativeElement.querySelectorAll<HTMLElement>('.dot');
    setTimeout(() => buttons[to]?.focus());
  }
}
