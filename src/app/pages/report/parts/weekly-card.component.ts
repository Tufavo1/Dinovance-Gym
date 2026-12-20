import { Component, computed, inject, input, output, signal } from '@angular/core';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  checkmarkCircleOutline,
  helpCircleOutline,
  leafOutline,
  removeCircleOutline,
  repeatOutline,
  swapHorizontalOutline,
  trendingDownOutline,
  trendingUpOutline,
} from 'ionicons/icons';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';
import { ModalController } from '@ionic/angular/modal-controller';

import type { WeeklyAction } from '../../../core/analysis/weekly-plan';
import { weeklySummary, type SummaryLine } from '../../../core/analysis/weekly-summary';
import { REFERENCE_BY_ID, shortCite } from '../../../core/evidence/references';
import type { WeeklyPlan } from '../../../core/report.service';
import { PlainPipe } from '../../../shared/plain-symbols';
import { SkeletonComponent } from '../../../shared/skeleton.component';
import { askApply } from './apply-sheet.component';

/** Frases visibles antes de «Ver todas». */
export const VISIBLE_LINES = 6;

type Tone = 'up' | 'down' | 'keep' | 'rest' | 'info';
const LOOK: Record<string, { icon: string; tone: Tone }> = {
  subir_peso: { icon: 'trending-up-outline', tone: 'up' },
  subir_reps: { icon: 'repeat-outline', tone: 'up' },
  subir_series: { icon: 'add-circle-outline', tone: 'up' },
  bajar_series: { icon: 'remove-circle-outline', tone: 'down' },
  bajar_peso: { icon: 'trending-down-outline', tone: 'down' },
  mantener: { icon: 'checkmark-circle-outline', tone: 'keep' },
  cambiar_ejercicio: { icon: 'swap-horizontal-outline', tone: 'info' },
  descarga: { icon: 'leaf-outline', tone: 'rest' },
  sin_datos: { icon: 'help-circle-outline', tone: 'info' },
};
const lookOf = (action: WeeklyAction) => LOOK[action] ?? LOOK['sin_datos'];

/**
 * Tarjeta «Esta semana»: qué subir, mantener o bajar, en frases cortas. Cada frase se abre con un toque y muestra su
 * explicación y la evidencia. Aplicar a la rutina siempre pasa por una hoja de confirmación.
 */
@Component({
  selector: 'app-weekly-card',
  imports: [PlainPipe, IonButton, IonIcon, SkeletonComponent],
  template: `
    <section class="week pz-fill-section" aria-labelledby="week-title">
      <h2 id="week-title">Esta semana</h2>
      @if (loading()) {
        <app-skeleton [rows]="2" label="Preparando tus sugerencias"></app-skeleton>
      } @else if (failed()) {
        <p class="sub">No pudimos preparar las sugerencias.</p>
      } @else {
        @if (deload(); as d) {
          <details class="line deload">
            <summary>
              <ion-icon name="leaf-outline" aria-hidden="true"></ion-icon>
              <span class="text">{{ d.text | plain }}</span>
            </summary>
            <p class="detail">{{ d.detail | plain }}</p>
          </details>
        } @else if (lines().length === 0 || onlyNoData()) {
          <p class="sub">Anota cuántas repeticiones te sobraron en cada serie.</p>
        } @else {
          <p class="sub">Toca una frase para ver el motivo.</p>
        }
        @if (!deload()) {
          <ul class="lines">
            @for (l of shown(); track l.key) {
              <li>
                <details class="line" [attr.data-tone]="look(l).tone">
                  <summary>
                    <ion-icon [name]="look(l).icon" aria-hidden="true"></ion-icon>
                    <span class="text">{{ l.text | plain }}</span>
                  </summary>
                  <p class="detail">{{ l.detail | plain }}</p>
                  @if (cites(l); as c) {
                    <details class="why">
                      <summary>Por qué</summary>
                      <p>{{ c }}</p>
                    </details>
                  }
                </details>
              </li>
            }
          </ul>
          @if (hidden() > 0) {
            <button type="button" class="more" (click)="expanded.set(!expanded())" [attr.aria-expanded]="expanded()">
              {{ expanded() ? 'Ver menos' : 'Ver todas (' + lines().length + ')' }}
            </button>
          }
        }
        @if (canApply()) {
          <ion-button class="apply" expand="block" (click)="openApply()">Aplicar a mi rutina</ion-button>
        }
      }
    </section>
  `,
  styles: `
    .week {
      margin: var(--pz-space-4) 0;
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      box-shadow: var(--pz-shadow);
      background: var(--pz-fill, var(--pz-surface));
    }
    h2 {
      margin: 0 0 var(--pz-space-1);
    }
    .sub {
      margin: 0 0 var(--pz-space-3);
      font-size: var(--pz-text-sm);
    }
    .lines {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--pz-space-2);
    }
    .line {
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      background: var(--pz-paper);
      color: var(--pz-ink);
      padding: 0 var(--pz-space-3);
    }
    .line > summary {
      display: flex;
      align-items: center;
      gap: var(--pz-space-2);
      min-height: var(--pz-target);
      padding: var(--pz-space-2) 0;
      cursor: pointer;
      list-style: none;
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .line > summary::-webkit-details-marker {
      display: none;
    }
    .line > summary ion-icon {
      flex: none;
      font-size: 1.4rem;
      padding: 4px;
      border-radius: var(--pz-radius-pill);
      border: var(--pz-border-control) solid var(--pz-ink);
      background: var(--pz-lav);
    }
    .line[data-tone='up'] > summary ion-icon {
      background: var(--pz-mint);
    }
    .line[data-tone='down'] > summary ion-icon {
      background: var(--pz-yellow);
    }
    .line[data-tone='rest'] > summary ion-icon,
    .deload > summary ion-icon {
      background: var(--pz-pink);
    }
    .line > summary .text {
      flex: 1;
      min-width: 0;
    }
    .line > summary::after {
      content: '';
      flex: none;
      width: 9px;
      height: 9px;
      border-right: 3px solid var(--pz-ink);
      border-bottom: 3px solid var(--pz-ink);
      transform: rotate(45deg);
      transition: transform var(--pz-dur-2) var(--pz-ease);
    }
    .line[open] > summary::after {
      transform: rotate(-135deg);
    }
    .deload > summary {
      font-size: var(--pz-text-lg);
    }
    .detail,
    .why p {
      margin: 0 0 var(--pz-space-3);
      font-size: var(--pz-text-sm);
      line-height: 1.45;
    }
    .why {
      margin: 0 0 var(--pz-space-3);
    }
    .why summary {
      min-height: var(--pz-target);
      display: flex;
      align-items: center;
      font-weight: 700;
      font-size: var(--pz-text-sm);
      text-decoration: underline;
      text-underline-offset: 4px;
      cursor: pointer;
    }
    .more {
      display: block;
      width: 100%;
      min-height: var(--pz-target);
      margin-top: var(--pz-space-2);
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 4px;
    }
    .apply {
      margin: var(--pz-space-3) 0 0;
    }
  `,
})
export class WeeklyCardComponent {
  constructor() {
    addIcons({
      addCircleOutline,
      checkmarkCircleOutline,
      helpCircleOutline,
      leafOutline,
      removeCircleOutline,
      repeatOutline,
      swapHorizontalOutline,
      trendingDownOutline,
      trendingUpOutline,
    });
  }

  private readonly modals = inject(ModalController);

  readonly plan = input<WeeklyPlan | null>(null);
  readonly loading = input(false);
  readonly failed = input(false);
  /** Se guardaron cambios en la rutina. */
  readonly applied = output<void>();

  readonly expanded = signal(false);

  readonly deload = computed(() => (this.plan()?.recs.deload ? (weeklySummary(this.plan()!.recs)[0] ?? null) : null));
  readonly lines = computed<SummaryLine[]>(() => {
    const p = this.plan();
    return p && !p.recs.deload ? weeklySummary(p.recs) : [];
  });
  readonly onlyNoData = computed(() => this.lines().length > 0 && this.lines().every((l) => l.action === 'sin_datos'));
  readonly shown = computed(() => (this.expanded() ? this.lines() : this.lines().slice(0, VISIBLE_LINES)));
  readonly hidden = computed(() => Math.max(0, this.lines().length - VISIBLE_LINES));

  /** Cambios que sí se pueden guardar en la rutina (frase y clave). */
  private readonly applicable = computed(() => {
    const p = this.plan();
    if (!p?.apply || !p.routineId || p.recs.deload) return [];
    const all = new Set(this.lines().map((l) => l.key));
    return p.apply(all).diff.map((d) => ({ key: d.key, text: d.text }));
  });
  readonly canApply = computed(() => this.applicable().length > 0);

  look = (l: SummaryLine) => lookOf(l.action);

  /** Fuentes de la regla, en «Autor año». */
  cites(l: SummaryLine): string {
    const recs = this.plan()?.recs;
    if (!recs) return '';
    const ids =
      recs.exercises.find((e) => `ex:${e.exerciseId}` === l.key)?.evidence ??
      recs.muscles.find((m) => `mu:${m.muscleKey}` === l.key)?.evidence ??
      [];
    const names = ids.map((id) => REFERENCE_BY_ID.get(id)).filter((r) => !!r);
    return names.length ? `Respaldo: ${names.map((r) => shortCite(r)).join(', ')}.` : '';
  }

  async openApply() {
    const p = this.plan();
    if (!p?.apply || !p.routineId) return;
    const saved = await askApply(this.modals, p.routineId, p.apply, this.applicable());
    if (saved) this.applied.emit();
  }
}
