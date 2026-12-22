import { NgTemplateOutlet } from '@angular/common';
import { quotaMessage } from '../../core/quota-error';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonInput } from '@ionic/angular/ion-input';
import { IonRefresher } from '@ionic/angular/ion-refresher';
import { IonRefresherContent } from '@ionic/angular/ion-refresher-content';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ToastController } from '@ionic/angular/toast-controller';
import type { RefresherCustomEvent, ViewWillEnter } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { trendingDownOutline, trendingUpOutline } from 'ionicons/icons';

import { MUSCLE_LABEL_ES, TRACKED_MUSCLES, weeklyRange } from '../../core/evidence/programming';
import { ExerciseService } from '../../core/exercise.service';
import { isAccessDenied } from '../../core/postgrest-failure';
import { TrainingModeService } from '../../core/training-mode.service';
import { ProfileService } from '../../core/profile.service';
import { ageFrom } from '../../core/routine.service';
import { buildAthleteProfile } from '../../core/routine/athlete-profile';
import { exerciseName } from '../../core/routine/exercise-names';
import { StatsService, type Stats } from '../../core/stats.service';
import { formatKg, formatNumber, formatSigned } from '../../shared/format';
import { HeaderActionsComponent } from '../../shared/header-actions.component';
import { HelpButtonComponent } from '../../shared/help-button.component';
import { ProgressSwitcherComponent } from '../../shared/plan-switcher.component';
import { requestErrorText } from '../../shared/request-feedback';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { StateMessageComponent } from '../../shared/state-message.component';
import { TabBarComponent } from '../../shared/tab-bar.component';
import { ExplainComponent } from '../workout/parts/explain.component';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Métricas del usuario: constancia, volumen por músculo, fuerza, carga de entrenamiento y peso. */
@Component({
  selector: 'app-progress',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonIcon,
    IonButton,
    IonButtons,
    IonInput,
    IonRefresher,
    IonRefresherContent,
    TabBarComponent,
    ProgressSwitcherComponent,
    HeaderActionsComponent,
    HelpButtonComponent,
    SkeletonComponent,
    StateMessageComponent,
    ExplainComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Mi progreso</ion-title>
        <ion-buttons slot="end">
          <app-help-button></app-help-button>
          <app-header-actions></app-header-actions>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <app-progress-switcher active="resumen"></app-progress-switcher>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>

      <div class="page">
        @if (error()) {
          <app-state-message
            kind="error"
            title="No pudimos cargar tu progreso"
            [text]="error()"
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        }
        @if (loading() && !s()) {
          <app-skeleton [rows]="4" label="Cargando tu progreso"></app-skeleton>
        } @else if (s(); as st) {
          <section class="kpis" aria-label="Resumen">
            <div class="kpi pz-fill-yellow">
              <strong>{{ st.streakWeeks }}</strong>
              <span>{{ st.streakWeeks === 1 ? 'semana seguida' : 'semanas seguidas' }}</span>
            </div>
            <div class="kpi pz-fill-section">
              <strong>{{ st.last30 }}</strong>
              <span>{{ st.last30 === 1 ? 'entreno en 30 días' : 'entrenos en 30 días' }}</span>
            </div>
            <div class="kpi pz-fill-sky">
              <strong>{{ st.minutesTotal }}</strong>
              <span>{{ st.minutesTotal === 1 ? 'minuto en total' : 'minutos en total' }}</span>
            </div>
          </section>
          @if (st.avgRpe && tm.showRpe()) {
            <p class="effort">Esfuerzo promedio: {{ effortText(st.avgRpe) }} de 10</p>
          }

          @if (st.total === 0) {
            <app-state-message
              title="Aún no hay entrenamientos"
              text="Termina tu primer día y verás aquí tu progreso."
            ></app-state-message>
          } @else {
            <section class="chart-card" aria-labelledby="t-sem">
              <h2 id="t-sem">Entrenamientos por semana</h2>
              <ng-container
                *ngTemplateOutlet="barsTpl; context: { $implicit: charts().sessions, cls: '' }"
              ></ng-container>
            </section>

            @if (records().length > 0) {
              <section class="records pz-fill-yellow" aria-labelledby="t-rec">
                <h2 id="t-rec">Récords recientes</h2>
                <ul>
                  @for (r of records(); track r.id) {
                    <li>
                      <span class="r-name">{{ r.name }}</span>
                      <span class="r-val"
                        >{{ r.last }} kg <small>desde {{ r.first }} kg</small></span
                      >
                    </li>
                  }
                </ul>
              </section>
            }

            <details class="pz-fold">
              <summary>Kilos movidos por semana</summary>
              <p class="pz-fold-sub">Peso por repeticiones de todas tus series. Si sube, avanzas.</p>
              <ng-container
                *ngTemplateOutlet="barsTpl; context: { $implicit: charts().tonnage, cls: 'alt' }"
              ></ng-container>
            </details>

            @if (muscles().length > 0 && tm.showWeeklyVolume()) {
              <details class="pz-fold">
                <summary>Series por músculo (7 días)</summary>
                <p class="pz-fold-sub">
                  La banda verde es tu rango recomendado. Barra amarilla: te falta. Roja: te pasaste.
                </p>
                @for (m of muscles(); track m.key) {
                  <div class="mrow">
                    <span class="lbl">{{ m.label }}</span>
                    <div class="track pz-meter" aria-hidden="true">
                      <div
                        class="band"
                        [style.left.%]="(m.lo / 24) * 100"
                        [style.width.%]="((m.hi - m.lo) / 24) * 100"
                      ></div>
                      @if (m.sets > 0) {
                        <div
                          class="fill pz-meter-fill"
                          [class]="m.status"
                          [style.width.%]="(Math.min(m.sets, 24) / 24) * 100"
                        ></div>
                      }
                    </div>
                    <span class="num">{{ m.sets }}</span>
                    <span class="pz-sr-only">
                      {{ m.sets }} {{ m.sets === 1 ? 'serie' : 'series' }}; rango recomendado de {{ m.lo }} a
                      {{ m.hi }}.
                    </span>
                  </div>
                }
              </details>
            }

            @if (st.strength.length > 0 && tm.showOneRm()) {
              <details class="pz-fold">
                <summary>Fuerza por ejercicio</summary>
                <p class="pz-fold-sub">La carga máxima que podrías mover una vez, estimada con tus series.</p>
                @for (t of st.strength; track t.exercise.id) {
                  <div class="srow">
                    <div class="sname">
                      <span>{{ name(t.exercise) }}</span>
                      <small>de {{ num(t.first) }} a {{ kg(t.last) }}</small>
                    </div>
                    <svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
                      <polyline
                        [attr.points]="spark(t.points)"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        vector-effect="non-scaling-stroke"
                      />
                    </svg>
                    <span class="delta" [class.up]="t.last >= t.first" [class.down]="t.last < t.first">
                      <ion-icon
                        [name]="t.last >= t.first ? 'trending-up-outline' : 'trending-down-outline'"
                        aria-hidden="true"
                      ></ion-icon>
                      {{ pct(t.first, t.last) }}
                    </span>
                  </div>
                }
              </details>
            }

            @if (tm.showRpe()) {
              <details class="pz-fold">
                <summary>Carga de entrenamiento</summary>
                <p class="pz-fold-sub">Esfuerzo por minutos. Evita saltos bruscos entre semanas.</p>
                <ng-container
                  *ngTemplateOutlet="barsTpl; context: { $implicit: charts().load, cls: 'warn' }"
                ></ng-container>
              </details>
            }
          }

          <details class="pz-fold">
            <summary>Cuerpo y peso</summary>
            @if (st.weightAvailable) {
              <div class="body-head">
                <div class="kpi flat">
                  <strong>{{ lastWeight() !== null ? num(lastWeight()!) : '–' }}</strong><span>kg</span>
                </div>
                <div class="kpi flat">
                  <strong>{{ bmi() ?? '–' }}</strong><span
                    >IMC<span class="pz-sr-only"> (índice de masa corporal)</span></span
                  >
                </div>
                <div class="kpi flat">
                  <strong>{{ weightDelta() }}</strong><span>en 30 días</span>
                </div>
              </div>
              @if (st.weights.length > 1) {
                <svg
                  class="spark wide"
                  viewBox="0 0 100 28"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label="Evolución de tu peso"
                >
                  <polyline
                    [attr.points]="spark(weightPoints())"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    vector-effect="non-scaling-stroke"
                  />
                </svg>
              }
              <div class="weigh">
                <ion-input
                  label="Peso de hoy (kg)"
                  labelPlacement="floating"
                  fill="outline"
                  type="number"
                  inputmode="decimal"
                  [(ngModel)]="weightInput"
                ></ion-input>
                <ion-button (click)="saveWeight()" [disabled]="savingWeight()">Guardar</ion-button>
              </div>
              <p class="hint">Pésate una vez por semana, a la misma hora.</p>
              <app-explain label="¿Qué es el IMC?">
                Es solo una referencia: no distingue músculo de grasa.
              </app-explain>
            } @else {
              <p class="hint">El registro de peso aún no está disponible.</p>
            }
          </details>
        }
      </div>
    </ion-content>

    <!-- Gráfico de barras con alternativa accesible: el dibujo se oculta y una tabla lo describe -->
    <ng-template #barsTpl let-rows let-cls="cls">
      <div class="bars" aria-hidden="true">
        @for (w of rows; track w.key) {
          <div class="col">
            <span class="val">{{ w.display }}</span>
            <div class="b" [class]="cls" [style.height.%]="w.pct"></div>
            <span class="lab" [class.skip]="!w.showLabel">{{ w.label }}</span>
          </div>
        }
      </div>
      <table class="pz-sr-only">
        <caption>
          Datos del gráfico por semana
        </caption>
        <thead>
          <tr>
            <th scope="col">Semana</th>
            <th scope="col">Valor</th>
          </tr>
        </thead>
        <tbody>
          @for (w of rows; track w.key) {
            <tr>
              <th scope="row">{{ w.label }}</th>
              <td>{{ w.display || 0 }}</td>
            </tr>
          }
        </tbody>
      </table>
    </ng-template>

    <app-tab-bar active="progreso"></app-tab-bar>
  `,
  styles: `
    .kpis {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--pz-space-2);
    }
    /* Zoom al 200 %: las tarjetas se apilan en vez de salirse de la pantalla. */
    @media (max-width: 260px) {
      .kpis {
        grid-template-columns: minmax(0, 1fr);
      }
      .kpi {
        min-width: 0;
      }
    }
    .kpi {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-start;
      gap: var(--pz-space-1);
      padding: var(--pz-space-3) var(--pz-space-1);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-fill, var(--pz-surface));
      box-shadow: var(--pz-shadow);
      text-align: center;
    }
    .kpi strong {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-3);
      line-height: 1;
    }
    .kpi span {
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
      line-height: 1.2;
    }
    .kpi.flat {
      border: 0;
      background: transparent;
      box-shadow: none;
      padding: 0;
    }
    .kpi.flat strong {
      font-size: var(--pz-display-1);
    }
    .effort {
      margin: var(--pz-space-3) 0 0;
      text-align: center;
      font-weight: 700;
    }
    .chart-card,
    .records {
      margin: var(--pz-space-4) 0 0;
      padding: var(--pz-space-3) var(--pz-space-4) var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-fill, var(--pz-surface));
      box-shadow: var(--pz-shadow);
    }
    .chart-card h2,
    .records h2 {
      margin-top: var(--pz-space-1);
    }
    .records ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .records li {
      display: flex;
      justify-content: space-between;
      gap: var(--pz-space-3);
      padding: var(--pz-space-2) 0;
      border-bottom: var(--pz-border-control) dashed var(--pz-line);
    }
    .records li:last-child {
      border-bottom: 0;
    }
    .r-name {
      font-weight: 700;
    }
    .r-val {
      white-space: nowrap;
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
    }
    .r-val small {
      font-family: var(--pz-font-text);
      font-weight: 400;
      color: var(--pz-text-2);
      font-size: var(--pz-text-xs);
    }
    .body-head {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: var(--pz-space-2);
      margin-bottom: var(--pz-space-2);
    }
    .bars {
      display: flex;
      align-items: flex-end;
      gap: var(--pz-space-1);
      height: 160px;
    }
    .col {
      flex: 1;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      align-items: center;
      min-width: 0;
    }
    .b {
      width: 100%;
      max-width: 28px;
      min-height: 4px;
      box-sizing: border-box;
      background: var(--pz-section);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: 6px 6px 0 0;
    }
    .b.alt {
      background: var(--pz-lav);
    }
    .b.warn {
      background: var(--pz-yellow);
    }
    .val {
      font-size: var(--pz-text-xs);
      font-weight: 700;
      color: var(--pz-text);
      height: 18px;
    }
    .lab {
      font-size: var(--pz-text-xs);
      color: var(--pz-text-2);
      margin-top: var(--pz-space-1);
      white-space: nowrap;
    }
    .lab.skip {
      visibility: hidden;
    }
    .mrow {
      display: grid;
      grid-template-columns: 96px 1fr 28px;
      gap: var(--pz-space-2);
      align-items: center;
      margin: var(--pz-space-2) 0;
      font-size: var(--pz-text-sm);
    }
    .track {
      position: relative;
    }
    /* Banda del rango recomendado: menta sólido (igual en claro y oscuro). */
    .band {
      position: absolute;
      top: 0;
      bottom: 0;
      background: var(--pz-mint);
    }
    .fill {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
    }
    .fill.optimo {
      background: var(--pz-paper);
    }
    .num {
      text-align: right;
      font-weight: 700;
    }
    .srow {
      display: grid;
      grid-template-columns: 1fr 80px 72px;
      gap: var(--pz-space-2);
      align-items: center;
      margin: var(--pz-space-3) 0;
    }
    .sname {
      display: flex;
      flex-direction: column;
      font-size: var(--pz-text-sm);
    }
    .sname small {
      color: var(--pz-text-2);
      font-size: var(--pz-text-xs);
    }
    .spark {
      width: 80px;
      height: 28px;
      color: var(--pz-section-deep);
    }
    .spark.wide {
      width: 100%;
      height: 56px;
      margin-bottom: var(--pz-space-2);
    }
    .delta {
      font-size: var(--pz-text-xs);
      text-align: right;
      font-weight: 700;
    }
    .delta.up {
      color: var(--pz-ok);
    }
    .delta.down {
      color: var(--pz-danger);
    }
    @media (max-width: 260px) {
      .srow,
      .body-head {
        grid-template-columns: minmax(0, 1fr);
      }
      .spark {
        width: 100%;
      }
      .delta {
        text-align: left;
      }
    }
    .weigh {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
      align-items: flex-start;
    }
    .weigh ion-input {
      flex: 1 1 120px;
      margin-bottom: 0;
    }
    .weigh ion-button {
      margin: 0;
    }
  `,
})
export class ProgressPage implements ViewWillEnter {
  readonly tm = inject(TrainingModeService);
  private readonly stats = inject(StatsService);
  private readonly profiles = inject(ProfileService);
  private readonly catalog = inject(ExerciseService);
  private readonly toasts = inject(ToastController);

  readonly Math = Math;
  readonly num = (n: number) => formatNumber(n);
  readonly kg = (n: number) => formatKg(n);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly s = signal<Stats | null>(null);
  readonly savingWeight = signal(false);
  weightInput: number | null = null;
  readonly name = exerciseName;

  constructor() {
    addIcons({
      trendingDownOutline,
      trendingUpOutline,
    });
  }

  ionViewWillEnter() {
    void this.load();
  }

  async refresh(ev: RefresherCustomEvent) {
    await this.load();
    await ev.target.complete();
  }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      // Auxiliar: sin perfil solo faltan las metas por músculo; el catálogo y las estadísticas sí muestran error.
      await this.profiles.load().catch(() => undefined);
      await this.catalog.ensureLoaded();
      this.s.set(await this.stats.load());
    } catch (error) {
      if (isAccessDenied(error)) this.s.set(null);
      this.error.set(requestErrorText(error));
    } finally {
      this.loading.set(false);
    }
  }

  readonly maxSessions = computed(() => Math.max(1, ...(this.s()?.weeks.map((w) => w.sessions) ?? [1])));
  readonly maxTonnage = computed(() => Math.max(1, ...(this.s()?.weeks.map((w) => w.tonnage) ?? [1])));
  readonly maxLoad = computed(() => Math.max(1, ...(this.s()?.weeks.map((w) => w.load) ?? [1])));

  readonly muscles = computed(() => {
    const st = this.s();
    const h = this.profiles.health();
    if (!st || !h) return [];
    const p = buildAthleteProfile(
      h,
      this.profiles.injuries(),
      ageFrom(this.profiles.profile()?.birth_date ?? null),
      this.profiles.profile()?.gender ?? null,
    );
    return TRACKED_MUSCLES.filter((m) => st.muscleSets.has(m)).map((m) => {
      const [lo, hi] = weeklyRange(m, p.programme)!;
      const sets = st.muscleSets.get(m)!;
      return {
        key: m,
        label: MUSCLE_LABEL_ES[m],
        sets,
        lo,
        hi,
        status: sets < lo ? 'bajo' : sets > hi ? 'alto' : 'optimo',
      };
    });
  });

  /** Filas de los tres gráficos semanales: etiqueta, texto del valor y altura relativa. */
  readonly charts = computed(() => {
    const weeks = this.s()?.weeks ?? [];
    const rows = (value: (w: (typeof weeks)[number]) => number, max: number, show: (n: number) => string) =>
      weeks.map((w, i) => ({
        key: w.start.getTime(),
        /** Etiquetas de semana alternas: con las 8 juntas no caben a 14 px. */
        showLabel: (weeks.length - 1 - i) % 2 === 0,
        label: this.weekLabel(w.start),
        display: value(w) ? show(value(w)) : '',
        pct: (value(w) / max) * 100,
      }));
    return {
      sessions: rows((w) => w.sessions, this.maxSessions(), String),
      tonnage: rows(
        (w) => w.tonnage,
        this.maxTonnage(),
        (n) => this.kilo(n),
      ),
      load: rows(
        (w) => w.load,
        this.maxLoad(),
        (n) => String(Math.round(n)),
      ),
    };
  });

  /** Ejercicios cuya última marca es la mejor de su serie y supera la primera (récord reciente). */
  readonly records = computed(() =>
    (this.s()?.strength ?? [])
      .filter((t) => t.points.length > 1 && t.last >= Math.max(...t.points) && t.last > t.first)
      .slice(0, 3)
      .map((t) => ({ id: t.exercise.id, name: exerciseName(t.exercise), first: t.first, last: t.last })),
  );

  readonly weightPoints = computed(() => (this.s()?.weights ?? []).slice(-30).map((w) => w.weight_kg));
  readonly lastWeight = computed(
    () =>
      this.s()?.weights.at(-1)?.weight_kg ??
      (this.profiles.profile()?.weight_kg ? Number(this.profiles.profile()!.weight_kg) : null),
  );
  readonly bmi = computed(() => {
    const kg = this.lastWeight();
    const cm = this.profiles.profile()?.height_cm;
    if (!kg || !cm) return null;
    return formatNumber(kg / Math.pow(Number(cm) / 100, 2), 1);
  });
  readonly weightDelta = computed(() => {
    const w = this.s()?.weights ?? [];
    if (w.length < 2) return '–';
    const last = w.at(-1)!;
    const ref =
      [...w]
        .reverse()
        .find((x) => new Date(last.measured_on).getTime() - new Date(x.measured_on).getTime() >= 25 * 86_400_000) ??
      w[0];
    const d = last.weight_kg - ref.weight_kg;
    return `${formatSigned(d, 1)} kg`;
  });

  /** "7" si es entero, "7,4" si no. */
  effortText(n: number): string {
    return formatNumber(n, 1);
  }
  weekLabel(d: Date): string {
    return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  }
  kilo(n: number): string {
    return n >= 1000 ? `${formatNumber(n / 1000, 1)} t` : formatNumber(n, 0);
  }
  hours(min: number): string {
    return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
  }
  pct(a: number, b: number): string {
    const d = ((b - a) / a) * 100;
    return (d > 0 ? '+' : '') + d.toFixed(0) + '%';
  }
  spark(points: number[]): string {
    if (points.length === 0) return '';
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = max - min || 1;
    return points
      .map((v, i) => `${(i / Math.max(1, points.length - 1)) * 100},${26 - ((v - min) / span) * 24}`)
      .join(' ');
  }

  async saveWeight() {
    const kg = Number(this.weightInput);
    if (!Number.isFinite(kg) || kg < 20 || kg > 400) {
      await presentFeedbackToast(this.toasts, 'Escribe un peso entre 20 y 400 kg.', 'warning');
      return;
    }
    this.savingWeight.set(true);
    try {
      await this.stats.addWeight(Math.round(kg * 10) / 10);
      this.weightInput = null;
      await this.load();
      await presentFeedbackToast(this.toasts, 'Peso guardado.');
    } catch (error) {
      await presentFeedbackToast(
        this.toasts,
        quotaMessage(error) ?? `No se pudo guardar. ${requestErrorText(error)}`,
        'warning',
      );
    } finally {
      this.savingWeight.set(false);
    }
  }
}
