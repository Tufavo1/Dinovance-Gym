import { Component, computed, input, output } from '@angular/core';

export interface ChoiceOption {
  value: string;
  label: string;
  hint?: string;
}

let nextId = 0;

/**
 * Pregunta con opciones como tarjetas grandes (≥56 px): una respuesta (radio) o varias (casilla).
 * Usa controles nativos, así el teclado, los lectores de pantalla y el foco funcionan sin código extra.
 * El error se asocia con aria-describedby: la página pasa el id del párrafo `.field-error`.
 */
@Component({
  selector: 'app-choice-cards',
  template: `
    <fieldset class="q" [attr.aria-describedby]="describedBy() || null" [attr.aria-invalid]="invalid() ? 'true' : null">
      <legend class="legend">{{ legend() }}</legend>
      @if (error()) {
        <p class="field-error" [id]="errorId()" role="alert">{{ error() }}</p>
      }
      @if (hint()) {
        <p class="hint" [id]="uid + '-hint'">{{ hint() }}</p>
      }
      <div class="cards" [class.two]="columns() === 2">
        @for (o of options(); track o.value) {
          <label class="card" [class.on]="isOn(o.value)">
            <input
              [type]="multiple() ? 'checkbox' : 'radio'"
              [name]="uid"
              [value]="o.value"
              [checked]="isOn(o.value)"
              (change)="pick(o.value, $any($event.target).checked)"
            />
            <span class="mark" [class.round]="!multiple()" aria-hidden="true"></span>
            <span class="txt">
              <span class="t">{{ o.label }}</span>
              @if (o.hint) {
                <span class="h">{{ o.hint }}</span>
              }
            </span>
          </label>
        }
      </div>
    </fieldset>
  `,
  styles: `
    :host {
      display: block;
    }
    .q {
      min-width: 0;
      margin: 0 0 var(--pz-space-4);
      padding: 0;
      border: 0;
    }
    .legend {
      padding: 0;
      margin: 0 0 var(--pz-space-2);
      font-weight: 700;
      font-size: var(--pz-text-md);
      color: var(--pz-text);
    }
    .field-error {
      margin: 0 0 var(--pz-space-2);
      padding: 0;
    }
    .hint {
      margin: 0 0 var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .cards {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--pz-space-2);
    }
    .cards.two {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    @media (max-width: 260px) {
      .cards.two {
        grid-template-columns: 1fr;
      }
    }
    .card {
      position: relative;
      display: flex;
      align-items: center;
      gap: var(--pz-space-3);
      min-height: 56px;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: 2px solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
      color: var(--pz-text);
      cursor: pointer;
    }
    /* Elegida: relleno pastel con tinta encima y borde de tinta de 2,5 px (el padding cede 0,5 px: no salta). */
    .card.on {
      --pz-text: var(--pz-ink);
      --pz-text-2: var(--pz-ink-2);
      padding: calc(var(--pz-space-2) - 0.5px) calc(var(--pz-space-3) - 0.5px);
      border: var(--pz-border-card) solid var(--pz-ink);
      background: var(--pz-accent);
      color: var(--pz-ink);
      box-shadow: var(--pz-shadow-btn);
    }
    .card:has(input:focus-visible) {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 2px;
    }
    input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }
    .mark {
      flex: none;
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      box-sizing: border-box;
      border: 2px solid var(--pz-line-strong);
      border-radius: 6px;
      background: var(--pz-surface);
    }
    .mark.round {
      border-radius: 50%;
    }
    .on .mark {
      border-color: var(--pz-ink);
      background: var(--pz-paper);
    }
    .on .mark::after {
      content: '';
      width: 10px;
      height: 6px;
      margin-top: -2px;
      border-left: 3px solid var(--pz-ink);
      border-bottom: 3px solid var(--pz-ink);
      transform: rotate(-45deg);
    }
    .on .mark.round::after {
      width: 8px;
      height: 8px;
      margin: 0;
      border: 0;
      border-radius: 50%;
      background: var(--pz-ink);
      transform: none;
    }
    .txt {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .t {
      overflow-wrap: anywhere;
      font-size: var(--pz-text-md);
      line-height: 1.25;
    }
    .h {
      overflow-wrap: anywhere;
      margin-top: 2px;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
      line-height: 1.3;
    }
  `,
})
export class ChoiceCardsComponent {
  readonly legend = input.required<string>();
  readonly hint = input('');
  readonly options = input.required<readonly ChoiceOption[]>();
  /** Una sola respuesta: el texto elegido. Varias: la lista de textos elegidos. */
  readonly value = input<string | readonly string[]>('');
  readonly multiple = input(false);
  readonly columns = input<1 | 2>(1);
  /** Texto del error de esta pregunta; vacío si no hay. */
  readonly error = input('');
  readonly invalid = computed(() => !!this.error());
  /** Id del párrafo de error (lo usa aria-describedby). */
  readonly errorId = input('');
  readonly choose = output<{ value: string; checked: boolean }>();

  readonly uid = `cc-${nextId++}`;

  readonly describedBy = computed(() =>
    [this.hint() ? `${this.uid}-hint` : '', this.invalid() ? this.errorId() : ''].filter(Boolean).join(' '),
  );

  isOn(v: string): boolean {
    const cur = this.value();
    return typeof cur === 'string' ? cur === v : cur.includes(v);
  }

  pick(value: string, checked: boolean) {
    this.choose.emit({ value, checked });
  }
}
