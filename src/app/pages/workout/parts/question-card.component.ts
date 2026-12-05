import { Component, computed, input } from '@angular/core';

let nextId = 0;

/**
 * Pregunta obligatoria del cierre del día: tarjeta sticker numerada. El propio elemento es el contenedor
 * `[data-question]`: lleva el foco (tabindex -1) cuando falta responderla y se marca con aria-invalid.
 * Solo presentación: la respuesta y su validación viven en la página.
 */
@Component({
  selector: 'app-question-card',
  host: {
    role: 'group',
    tabindex: '-1',
    '[attr.data-question]': 'key()',
    '[attr.aria-labelledby]': 'titleId',
    '[attr.aria-describedby]': 'describedBy()',
    '[attr.aria-invalid]': "invalid() ? 'true' : null",
    '[class.invalid]': 'invalid()',
    '[class.answered]': 'answered()',
  },
  template: `
    <div class="head">
      <span class="num" aria-hidden="true">{{ answered() ? '✓' : number() }}</span>
      <h2 class="title" [id]="titleId">{{ title() }}</h2>
    </div>
    @if (hint()) {
      <p class="hint" [id]="hintId">{{ hint() }}</p>
    }
    <ng-content></ng-content>
    @if (invalid()) {
      <p class="err" [id]="errorId">Falta responder</p>
    }
  `,
  styles: `
    :host {
      display: block;
      margin: var(--pz-space-4) 0;
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
      /* Lo elegido en esta tarjeta se rellena en menta (celebración del cierre). */
      --pz-pick: var(--pz-mint);
    }
    :host(:focus-visible) {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 4px;
    }
    :host(.invalid) {
      border-color: var(--pz-danger);
    }
    @media (max-width: 260px) {
      :host {
        padding: var(--pz-space-3);
      }
      .num {
        width: 32px;
        height: 32px;
      }
      .title {
        font-size: var(--pz-text-lg);
      }
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--pz-space-3);
      margin-bottom: var(--pz-space-2);
    }
    .num {
      flex: none;
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      box-sizing: border-box;
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: 50%;
      background: var(--pz-yellow);
      color: var(--pz-ink);
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      line-height: 1;
    }
    :host(.answered) .num {
      background: var(--pz-mint);
    }
    /* El título de la tarjeta no lleva la pastilla de los títulos de sección. */
    .title,
    .title::after {
      all: unset;
    }
    .title {
      display: block;
      min-width: 0;
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      line-height: 1.1;
      color: var(--pz-text);
    }
    .hint {
      margin: 0 0 var(--pz-space-3);
    }
    .err {
      margin: var(--pz-space-2) 0 0;
      color: var(--pz-danger);
      font-size: var(--pz-text-sm);
      font-weight: 700;
    }
  `,
})
export class QuestionCardComponent {
  /** Clave de la pregunta (`rating:<id>`, `session_rpe`...). */
  readonly key = input.required<string>();
  readonly number = input.required<number>();
  readonly title = input.required<string>();
  readonly hint = input('');
  readonly answered = input(false);
  /** Se marca como pendiente solo tras intentar guardar. */
  readonly invalid = input(false);

  private readonly uid = nextId++;
  readonly titleId = `q-title-${this.uid}`;
  readonly hintId = `q-hint-${this.uid}`;
  readonly errorId = `q-err-${this.uid}`;
  readonly describedBy = computed(
    () => [this.hint() ? this.hintId : '', this.invalid() ? this.errorId : ''].filter(Boolean).join(' ') || null,
  );
}
