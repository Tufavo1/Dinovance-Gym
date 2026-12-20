import { Component, computed, input } from '@angular/core';

export interface WizardStep {
  /** Título completo del paso (el mismo del encabezado de la pantalla). */
  title: string;
}

/**
 * Progreso del asistente: texto "Paso X de N" más una barra. La barra es un progressbar con
 * aria-valuetext, así un lector de pantalla dice "Paso 2 de 4: Ejercicios" sin leer números sueltos.
 */
@Component({
  selector: 'app-wizard-progress',
  template: `
    <div class="wp">
      <p class="now">
        <strong>Paso {{ step() }} de {{ steps().length }}</strong> · {{ current().title }}
      </p>
      <div
        class="track"
        role="progressbar"
        aria-label="Progreso de la rutina"
        aria-valuemin="1"
        [attr.aria-valuemax]="steps().length"
        [attr.aria-valuenow]="step()"
        [attr.aria-valuetext]="'Paso ' + step() + ' de ' + steps().length + ': ' + current().title"
      >
        <div class="fill" [style.width.%]="pct()"></div>
      </div>
    </div>
  `,
  styles: `
    .wp {
      padding: var(--pz-space-2) var(--pz-space-4);
      max-width: 480px;
      margin: 0 auto;
    }
    .now {
      margin: 0 0 var(--pz-space-1);
      font-size: var(--pz-text-sm);
      /* La cabecera lleva el color de la sección en claro y oscuro: el texto va en tinta, como el título. */
      color: var(--pz-ink);
    }
    .now strong {
      font-weight: 700;
    }
    .track {
      height: 10px;
      box-sizing: border-box;
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-paper);
      overflow: hidden;
    }
    .fill {
      height: 100%;
      background: var(--pz-mint);
      transition: width 0.2s ease;
    }
    @media (prefers-reduced-motion: reduce) {
      .fill {
        transition: none;
      }
    }
  `,
})
export class WizardProgressComponent {
  readonly steps = input.required<readonly WizardStep[]>();
  readonly step = input.required<number>();

  readonly current = computed(() => this.steps()[this.step() - 1] ?? { title: '' });
  readonly pct = computed(() => (this.step() / this.steps().length) * 100);
}
