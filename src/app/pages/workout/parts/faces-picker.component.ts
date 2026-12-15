import { Component, ElementRef, inject, input, output } from '@angular/core';

import { FACE_OPTIONS, type FaceOption } from '../../../core/training/training-mode';

const EMOJI: Record<FaceOption['value'], string> = { 1: '😌', 2: '🙂', 3: '😐', 4: '😓', 5: '🥵' };

/**
 * "¿Cómo te sentiste?": 5 caritas con su palabra visible (el emoji es solo decoración, el nombre accesible es el
 * texto). Radiogroup con flechas del teclado. Emite la carita (1-5); la conversión a sRPE la hace quien la usa.
 */
@Component({
  selector: 'app-faces-picker',
  template: `
    <div class="faces" role="radiogroup" [attr.aria-label]="label()">
      @for (f of faces; track f.value; let i = $index) {
        <button
          type="button"
          class="face"
          role="radio"
          [class.on]="value() === f.value"
          [attr.aria-checked]="value() === f.value"
          [attr.tabindex]="tabbable(f.value, i) ? 0 : -1"
          (click)="picked.emit(f.value)"
          (keydown)="key($event, i)"
        >
          <span class="emoji" aria-hidden="true">{{ emoji[f.value] }}</span>
          <span class="word">{{ f.label }}</span>
        </button>
      }
    </div>
  `,
  styles: `
    .faces {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: var(--pz-space-2);
    }
    .face {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-start;
      gap: var(--pz-space-1);
      min-height: 84px;
      padding: var(--pz-space-2) 0;
      border: 2px solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
      color: var(--pz-text);
    }
    .face.on {
      border: var(--pz-border-card) solid var(--pz-ink);
      background: var(--pz-accent);
      color: var(--pz-ink);
      box-shadow: var(--pz-shadow-btn);
    }
    .emoji {
      font-size: 1.75rem;
      line-height: 1;
    }
    .word {
      font-size: var(--pz-text-sm);
      line-height: 1.15;
      text-align: center;
    }
    /* Teléfonos y zoom: tres por fila para que ninguna palabra se parta ni se salga de su casilla. */
    @media (max-width: 440px) {
      .faces {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
  `,
})
export class FacesPickerComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly faces = FACE_OPTIONS;
  protected readonly emoji = EMOJI;
  /** Carita elegida (1-5) o null. */
  readonly value = input<number | null>(null);
  /** Nombre accesible del grupo (la pregunta). */
  readonly label = input.required<string>();
  readonly picked = output<FaceOption['value']>();

  /** Sin valor, la primera recibe el Tab; con valor, la elegida. */
  tabbable(n: number, i: number): boolean {
    const v = this.value();
    return v === null ? i === 0 : v === n;
  }

  /** Flechas: mueven y eligen, como un radiogroup nativo. */
  key(event: KeyboardEvent, i: number) {
    const last = this.faces.length - 1;
    let to = i;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        to = Math.min(last, i + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        to = Math.max(0, i - 1);
        break;
      case 'Home':
        to = 0;
        break;
      case 'End':
        to = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    this.picked.emit(this.faces[to].value);
    const buttons = this.host.nativeElement.querySelectorAll<HTMLElement>('.face');
    setTimeout(() => buttons[to]?.focus());
  }
}
