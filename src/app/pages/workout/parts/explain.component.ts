import { Component, input, signal } from '@angular/core';

let nextId = 0;

/** Botón pequeño "¿Qué significa?" que despliega una explicación breve con el contenido proyectado. */
@Component({
  selector: 'app-explain',
  template: `
    <button
      type="button"
      class="toggle"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="id"
      (click)="open.set(!open())"
    >
      {{ label() }}
    </button>
    <div class="body" [id]="id" [hidden]="!open()"><ng-content></ng-content></div>
  `,
  styles: `
    :host {
      display: block;
      text-align: center;
    }
    .toggle {
      min-height: var(--pz-target);
      min-width: var(--pz-target);
      padding: 0 var(--pz-space-3);
      border: 0;
      background: transparent;
      color: var(--pz-accent-text);
      font: inherit;
      font-size: var(--pz-text-sm);
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 4px;
    }
    .body {
      margin: 0 0 var(--pz-space-3);
      padding: var(--pz-space-3) var(--pz-space-4);
      border-radius: var(--pz-radius-control);
      border: 1px solid var(--pz-line);
      background: var(--pz-surface);
      color: var(--pz-text);
      font-size: var(--pz-text-sm);
      line-height: 1.45;
      text-align: left;
    }
  `,
})
export class ExplainComponent {
  readonly label = input('¿Qué significa?');
  readonly open = signal(false);
  readonly id = `explain-${nextId++}`;
}
