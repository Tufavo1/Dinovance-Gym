import { Component, input } from '@angular/core';

/** Series ya hechas de este ejercicio en esta sesión: "Serie 1: 10 con 40 kg". Lista corta y legible a 320 px. */
@Component({
  selector: 'app-done-sets',
  template: `
    @if (lines().length) {
      <section class="done" aria-label="Series hechas de este ejercicio" data-testid="done-sets">
        <p class="title" aria-hidden="true">Ya hiciste</p>
        <ul>
          @for (l of lines(); track $index) {
            <li>{{ l }}</li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    .done {
      margin: var(--pz-space-3) 0;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
    }
    .title {
      margin: 0 0 var(--pz-space-1);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
      font-weight: 700;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      margin: 0;
      padding: 2px 0;
      overflow-wrap: anywhere;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class DoneSetsComponent {
  /** Una línea por serie, ya redactada. */
  readonly lines = input<readonly string[]>([]);
}
