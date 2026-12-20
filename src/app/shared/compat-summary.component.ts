import { Component, computed, input } from '@angular/core';
import { IonIcon } from '@ionic/angular/ion-icon';
import { addIcons } from 'ionicons';
import { alertCircle, checkmarkCircle, warning } from 'ionicons/icons';

import type { CompatibilityResult, CompatVerdict } from '../core/library/compatibility';
import type { Exercise } from '../core/models';
import { exerciseName } from '../core/routine/exercise-names';

const VERDICT: Record<CompatVerdict, { title: string; icon: string; tone: string; help: string }> = {
  recomendable: {
    title: 'Recomendable para ti',
    icon: 'checkmark-circle',
    tone: 'ok',
    help: 'No vemos nada en tu perfil que choque con esta rutina.',
  },
  con_ajustes: {
    title: 'Recomendable con ajustes',
    icon: 'warning',
    tone: 'warn',
    help: 'Sirve, pero conviene cambiar algo antes de usarla.',
  },
  no_recomendable: {
    title: 'No recomendable para ti',
    icon: 'alert-circle',
    tone: 'bad',
    help: 'Por tu salud, mejor elige otra rutina. Si un profesional te la indicó, consúltale.',
  },
};

/**
 * "¿Es recomendable para mí?": el veredicto de compatibilidad con sus motivos y las diferencias con quien la creó.
 * El veredicto lleva icono y texto (no depende del color). Las advertencias de salud nunca se ocultan.
 */
@Component({
  selector: 'app-compat-summary',
  imports: [IonIcon],
  template: `
    <section class="box" [class]="'box ' + v().tone" [attr.aria-labelledby]="'compat-' + uid">
      <h3 [id]="'compat-' + uid">
        <ion-icon [name]="v().icon" aria-hidden="true"></ion-icon>
        <span><span class="q">¿Es recomendable para mí?</span> {{ v().title }}</span>
      </h3>
      <p class="help">{{ v().help }}</p>
      @if (result().reasons.length) {
        <ul>
          @for (r of result().reasons; track r.text) {
            <li>{{ r.text }}</li>
          }
        </ul>
      }
      @if (result().blocked.length) {
        <p class="sub">Ejercicios que hoy no te convienen:</p>
        <ul>
          @for (b of result().blocked; track b.exerciseId + b.dayIndex) {
            <li>
              <strong>{{ nameOf(b.exerciseId) }}</strong> (día {{ b.dayIndex }}): {{ b.reason }}
            </li>
          }
        </ul>
      }
    </section>
  `,
  styles: `
    .box {
      padding: var(--pz-space-4);
      margin: var(--pz-space-3) 0;
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
    }
    .box.ok {
      border-left-width: 10px;
    }
    .box.warn {
      border-left-width: 10px;
      border-style: solid dashed solid solid;
    }
    .box.bad {
      border-left-width: 10px;
      border-style: dashed;
    }
    h3 {
      display: flex;
      gap: var(--pz-space-2);
      margin: 0;
      font-size: var(--pz-text-lg);
    }
    h3 ion-icon {
      flex: none;
      font-size: 1.6rem;
    }
    .q {
      display: block;
      font-size: var(--pz-text-sm);
      font-weight: 400;
      color: var(--pz-text-2);
    }
    .help {
      margin: var(--pz-space-2) 0;
    }
    ul {
      margin: var(--pz-space-2) 0 0;
      padding-left: 1.2em;
    }
    li + li {
      margin-top: var(--pz-space-1);
    }
    .sub {
      margin: var(--pz-space-3) 0 0;
      font-weight: 700;
    }
  `,
})
export class CompatSummaryComponent {
  private static n = 0;
  readonly uid = CompatSummaryComponent.n++;
  readonly result = input.required<CompatibilityResult>();
  readonly catalog = input.required<ReadonlyMap<string, Exercise>>();
  readonly v = computed(() => VERDICT[this.result().verdict]);

  constructor() {
    addIcons({ checkmarkCircle, warning, alertCircle });
  }

  nameOf(id: string): string {
    const ex = this.catalog().get(id);
    return ex ? exerciseName(ex) : id;
  }
}
