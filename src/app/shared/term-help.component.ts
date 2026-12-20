import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ExplainComponent } from '../pages/workout/parts/explain.component';
import { TrainingModeService } from '../core/training-mode.service';
import { glossaryEntry, type GlossaryId } from './glossary';
import { PlainPipe } from './plain-symbols';

/**
 * "¿Qué es RIR?": explica un término del glosario justo donde aparece (Reconocer antes que recordar). Reutiliza el
 * panel desplegable `app-explain` y toma el texto del glosario, así la definición vive en un solo lugar.
 */
/** Cómo se nombra cada término en "¿Qué es …?": con artículo y minúscula natural. */
const ASKED: Record<string, string> = {
  rir: 'el RIR',
  rpe: 'el RPE',
  dropset: 'un drop set',
  rm: 'el 1RM',
  porcentaje_rm: 'el % de 1RM',
  aproximacion: 'una serie de aproximación',
  movilidad: 'la movilidad',
  por_pierna: '"por pierna"',
  descanso: 'el descanso',
  tempo: 'el tempo',
  serie: 'una serie',
  repeticion: 'una repetición',
  autorizacion: 'la autorización de tu profesional',
};

@Component({
  selector: 'app-term-help',
  imports: [PlainPipe, ExplainComponent, RouterLink],
  template: `
    <app-explain [label]="label() || (basic() ? '¿Qué significa?' : '¿Qué es ' + asked() + '?')">
      <strong>{{ basic() ? entry().plain : entry().term }}:</strong> {{ entry().simple | plain }}
      @if (detail()) {
        {{ entry().detail | plain }}
      }
      <a class="more" routerLink="/glosario" [fragment]="entry().id">Ver el glosario</a>
    </app-explain>
  `,
  styles: `
    .more {
      display: inline-block;
      margin-top: var(--pz-space-2);
      min-height: var(--pz-target);
      line-height: var(--pz-target);
      color: var(--pz-accent-text);
    }
  `,
})
export class TermHelpComponent {
  readonly term = input.required<GlossaryId>();
  readonly label = input('');
  /** Muestra también el párrafo largo. */
  readonly detail = input(false);
  /** En modo básico se usan palabras simples, sin siglas (RIR, RPE, 1RM). */
  readonly basic = inject(TrainingModeService).isBasic;
  readonly entry = computed(() => glossaryEntry(this.term()));
  readonly asked = computed(() => ASKED[this.term()] ?? this.entry().term);
}
