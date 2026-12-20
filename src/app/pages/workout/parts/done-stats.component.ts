import { Component, input } from '@angular/core';
import { clock } from '../../../core/training/session-time';

export interface DoneTime {
  exercise_id: string;
  name: string;
  sets: number;
  workS: number;
  restS: number;
  totalS: number;
}

/** Resumen del día: cifras clave con su explicación y el tiempo por ejercicio. Solo presentación. */
@Component({
  selector: 'app-done-stats',
  template: `
    <div class="stats">
      <div class="pz-fill-sky pz-sticker">
        <strong>{{ minutes() }} min</strong>
        <span>de entrenamiento</span>
      </div>
      <div class="pz-fill-mint pz-sticker">
        <strong>{{ effectiveSets() }}</strong>
        <span>{{ effectiveSets() === 1 ? 'serie efectiva' : 'series efectivas' }}</span>
        <small>Hechas cerca de tu límite (te quedaban 3 o menos). Son las que más te hacen progresar.</small>
      </div>
      <div class="pz-fill-yellow pz-sticker">
        <strong>{{ tonnage() }} kg</strong>
        <span>movidos</span>
        <small
          >Peso por repeticiones de todo el día. Si sube con las semanas, progresas.
          @if (nonMassSets() > 0) {
            No incluye {{ nonMassSets() }} series registradas en niveles o placas: no tienen equivalencia en kilos.
          }
        </small>
      </div>
      @if (effort(); as r) {
        <div class="pz-fill-lav pz-sticker">
          <strong>{{ r }}/10</strong>
          <span>esfuerzo: {{ effortText().toLowerCase() }}</span>
          <small>Cómo sentiste el día completo.</small>
        </div>
      }
    </div>
    @if (times().length > 0) {
      <p class="block-title">⏱ Tiempo por ejercicio</p>
      <div class="times">
        @for (t of times(); track t.exercise_id) {
          <div class="time-row">
            <div>
              <strong>{{ t.name }}</strong>
              <small
                >{{ t.sets }} {{ t.sets === 1 ? 'serie' : 'series' }} · trabajo {{ clock(t.workS) }} · descanso
                {{ clock(t.restS) }}</small
              >
            </div>
            <span class="time-total">{{ clock(t.totalS) }}</span>
          </div>
        }
      </div>
    }
  `,
  styles: `
    .stats {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--pz-space-3);
      margin: var(--pz-space-4) 0;
    }
    .stats div {
      padding: var(--pz-space-3);
      text-align: center;
      display: flex;
      flex-direction: column;
    }
    .stats strong {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
    }
    .stats small {
      display: block;
      margin-top: var(--pz-space-2);
      font-size: var(--pz-text-xs);
      color: var(--pz-ink-2);
      line-height: 1.3;
    }
    .block-title {
      font-weight: 700;
      margin: var(--pz-space-4) 0 var(--pz-space-1);
    }
    .times {
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-2);
    }
    .time-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: var(--pz-space-3);
      padding: var(--pz-space-3);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      box-shadow: var(--pz-shadow-btn);
    }
    .time-row small {
      display: block;
      color: var(--pz-text-2);
      font-size: var(--pz-text-xs);
    }
    .time-total {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class DoneStatsComponent {
  readonly minutes = input.required<number>();
  readonly effectiveSets = input.required<number>();
  readonly tonnage = input.required<number>();
  readonly nonMassSets = input.required<number>();
  readonly effort = input<number | null>(null);
  readonly effortText = input('');
  readonly times = input<readonly DoneTime[]>([]);
  protected readonly clock = clock;
}
