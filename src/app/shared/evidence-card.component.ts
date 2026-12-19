import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton } from '@ionic/angular/ion-button';
import { IonCard } from '@ionic/angular/ion-card';
import { IonCardContent } from '@ionic/angular/ion-card-content';
import { IonIcon } from '@ionic/angular/ion-icon';
import { addIcons } from 'ionicons';
import { chevronDown, chevronUp, flaskOutline } from 'ionicons/icons';

import { ExerciseService } from '../core/exercise.service';
import { principlesFor, weeklyVolume } from '../core/evidence/explain';
import { REFERENCE_BY_ID, shortCite } from '../core/evidence/references';
import { ProfileService } from '../core/profile.service';
import { ageFrom, type StoredRoutine } from '../core/routine.service';
import { buildAthleteProfile } from '../core/routine/athlete-profile';

/** "Por qué esta rutina": volumen semanal por músculo y las referencias científicas detrás. */
@Component({
  selector: 'app-evidence-card',
  imports: [RouterLink, IonCard, IonCardContent, IonButton, IonIcon],
  template: `
    @if (data(); as d) {
      <ion-card class="ev">
        <ion-card-content>
          @if (!hideTitle()) {
            <p class="title"><ion-icon name="flask-outline" aria-hidden="true"></ion-icon> Por qué esta rutina</p>
          }
          <p class="sub">Series por semana y músculo</p>

          @for (r of d.rows; track r.muscle) {
            <div class="row">
              <span class="lbl">{{ r.label }}</span>
              <div
                class="bar"
                role="img"
                [attr.aria-label]="r.label + ': ' + r.sets + ' series, rango ' + r.min + ' a ' + r.max"
              >
                <div class="band" [style.left.%]="pct(r.min)" [style.width.%]="pct(r.max) - pct(r.min)"></div>
                <div class="fill" [class]="r.status" [style.width.%]="pct(r.sets)"></div>
              </div>
              <span class="num"
                >{{ r.sets }}<small> · {{ r.frequency }}×</small></span
              >
            </div>
          }
          <p class="legend">Banda verde = rango ideal · 2× = veces por semana</p>

          <ion-button fill="clear" size="small" (click)="open.set(!open())">
            {{ open() ? 'Ocultar la ciencia' : 'Ver la ciencia detrás' }}
            <ion-icon slot="end" [name]="open() ? 'chevron-up' : 'chevron-down'"></ion-icon>
          </ion-button>

          @if (open()) {
            @for (pr of d.principles; track pr.title) {
              <div class="principle">
                <h4>{{ pr.title }}</h4>
                <p>{{ pr.text }}</p>
                <p class="cites">
                  @for (id of pr.refs; track id) {
                    <span class="chip">{{ cite(id) }}</span>
                  }
                </p>
              </div>
            }
            <ion-button fill="outline" size="small" routerLink="/ciencia">Ver estudios</ion-button>
            <p class="legend">No reemplaza a un profesional de la salud.</p>
          }
        </ion-card-content>
      </ion-card>
    }
  `,
  styles: `
    .title {
      margin: 0 0 2px;
      display: flex;
      gap: var(--pz-space-2);
      align-items: center;
      font-family: var(--pz-font-display);
      font-size: 1.4rem;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .title ion-icon {
      padding: 4px;
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: 50%;
      background: var(--pz-section);
      color: var(--pz-ink);
    }
    .sub,
    .legend {
      font-size: var(--pz-text-xs);
      color: var(--pz-text-2);
      margin: 2px 0 10px;
    }
    .row {
      display: grid;
      grid-template-columns: 96px 1fr 56px;
      gap: 8px;
      align-items: center;
      margin: 6px 0;
      font-size: var(--pz-text-sm);
    }
    @media (max-width: 260px) {
      .row {
        grid-template-columns: 1fr 56px;
      }
      .bar {
        grid-column: 1 / -1;
        order: 3;
      }
    }
    /* Barra con borde de tinta: el relleno va dentro y la banda ideal se ve como franja. */
    .bar {
      position: relative;
      height: 16px;
      box-sizing: border-box;
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-surface);
      overflow: hidden;
    }
    .band {
      position: absolute;
      top: 0;
      bottom: 0;
      background: rgba(var(--pz-ok-rgb), 0.3);
    }
    .fill {
      position: absolute;
      left: 0;
      top: 2px;
      bottom: 2px;
      border-radius: 3px;
      max-width: 100%;
    }
    .fill.optimo {
      background: var(--pz-ok);
    }
    .fill.bajo {
      background: var(--pz-warn);
    }
    .fill.alto {
      background: var(--pz-danger);
    }
    .num {
      text-align: right;
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
    }
    .num small {
      font-family: var(--pz-font-text);
      font-weight: 400;
      color: var(--pz-text-2);
    }
    .principle h4 {
      margin: 14px 0 2px;
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .principle p {
      margin: 2px 0;
      font-size: var(--pz-text-sm);
      white-space: normal;
    }
    .cites {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin-top: 6px !important;
    }
    .chip {
      border: var(--pz-border-control) solid var(--pz-ink);
      background: var(--pz-lav);
      color: var(--pz-ink);
      border-radius: var(--pz-radius-pill);
      padding: 0 var(--pz-space-2);
      font-size: var(--pz-text-xs);
    }
  `,
})
export class EvidenceCardComponent {
  readonly routine = input.required<StoredRoutine>();
  /** Cuando la tarjeta va dentro de una sección plegable que ya lleva el título. */
  readonly hideTitle = input(false);
  private readonly catalog = inject(ExerciseService);
  private readonly profiles = inject(ProfileService);
  readonly open = signal(false);

  constructor() {
    addIcons({ flaskOutline, chevronDown, chevronUp });
  }

  readonly data = computed(() => {
    const h = this.profiles.health();
    if (!h) return null;
    const p = buildAthleteProfile(
      h,
      this.profiles.injuries(),
      ageFrom(this.profiles.profile()?.birth_date ?? null),
      this.profiles.profile()?.gender ?? null,
      this.profiles.profile()?.weight_kg ? Number(this.profiles.profile()?.weight_kg) : null,
    );
    const rows = weeklyVolume(this.routine(), this.catalog.byId(), p);
    if (rows.length === 0) return null;
    return { rows, principles: principlesFor(p, rows) };
  });

  /** Escala de las barras: hasta 24 series. */
  pct(n: number): number {
    return Math.min(100, (n / 24) * 100);
  }

  cite(id: string): string {
    const r = REFERENCE_BY_ID.get(id);
    return r ? shortCite(r) : id;
  }
}
