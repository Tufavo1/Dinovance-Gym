import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { addIcons } from 'ionicons';
import { warningOutline } from 'ionicons/icons';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonCard } from '@ionic/angular/ion-card';
import { IonCardContent } from '@ionic/angular/ion-card-content';
import { IonCardHeader } from '@ionic/angular/ion-card-header';
import { IonCardTitle } from '@ionic/angular/ion-card-title';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonSelect } from '@ionic/angular/ion-select';
import { IonSelectOption } from '@ionic/angular/ion-select-option';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ToastController } from '@ionic/angular/toast-controller';
import type { ViewDidEnter } from '@ionic/angular';

import { mondayOfWeek, type WeeklyReport } from '../../core/analysis/weekly-report';
import { ExerciseService } from '../../core/exercise.service';
import { BODY_AREA_OPTIONS, labelOf } from '../../core/models';
import { ProgressionService, type StoredRecommendation } from '../../core/progression.service';
import { formatLoad } from '../../core/progression/load-units';
import type { ProgressionAction } from '../../core/progression/progression';
import { ReportService, type ReportSummary, type WeeklyPlan } from '../../core/report.service';
import { TrainingModeService } from '../../core/training-mode.service';
import { LOAD_CUE_LABELS, loadCue } from '../../core/training/training-mode';
import { exerciseName } from '../../core/routine/exercise-names';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { formatDay, formatNumber } from '../../shared/format';
import { ProgressSwitcherComponent } from '../../shared/plan-switcher.component';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { ExplainComponent } from '../workout/parts/explain.component';
import { WeeklyCardComponent } from './parts/weekly-card.component';
import { PlainPipe } from '../../shared/plain-symbols';
import { TabBarComponent } from '../../shared/tab-bar.component';

const ACTION_LABEL: Record<string, string> = {
  subir: 'Subir la carga',
  bajar: 'Bajar la carga',
  mantener: 'Mantener la carga',
  progresar_reps: 'Mantener y sumar repeticiones',
  sin_datos: 'Sin datos',
};

const STATUS_LABEL: Record<string, string> = {
  pendiente: 'Pendiente',
  aceptada: 'Aceptada',
  rechazada: 'Mantenida',
};

const TREND_LABEL: Record<string, string> = {
  mejoro: 'Mejoró',
  igual: 'Igual',
  empeoro: 'Empeoró',
  nuevo: 'Sin comparación',
};

/**
 * Informe semanal: qué se entrenó, cómo evolucionó cada ejercicio y qué se recomienda, siempre con
 * el dato que lo justifica. Las recomendaciones de carga se aceptan o rechazan aquí.
 */
@Component({
  selector: 'app-report',
  imports: [
    PlainPipe,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonButton,
    IonIcon,
    IonSelect,
    IonSelectOption,
    TabBarComponent,
    ProgressSwitcherComponent,
    ExplainComponent,
    NgTemplateOutlet,
    SkeletonComponent,
    StateMessageComponent,
    WeeklyCardComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Tu semana</ion-title>
      </ion-toolbar>
      <ion-toolbar>
        <app-progress-switcher active="semana"></app-progress-switcher>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="3" label="Preparando tu informe"></app-skeleton>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No pudimos preparar el informe"
            [text]="error()"
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else {
          <ion-select
            class="big"
            label="Semana"
            labelPlacement="stacked"
            fill="outline"
            interface="action-sheet"
            [value]="selected()"
            (ionChange)="selected.set($event.detail.value)"
          >
            @for (o of options(); track o.value) {
              <ion-select-option [value]="o.value">{{ o.label }}</ion-select-option>
            }
          </ion-select>

          <app-weekly-card
            [plan]="weekPlan()"
            [loading]="planLoading()"
            [failed]="planFailed()"
            (applied)="loadPlan()"
          ></app-weekly-card>

          <section class="decisions" aria-labelledby="t-dec">
            <h2 id="t-dec">Decisiones de carga</h2>
            <app-explain label="¿Qué pasa si mantengo?">
              Se guarda tu decisión. Si tus registros piden ajustar la carga, la app recalcula.
            </app-explain>
            @if (notice(); as n) {
              <p class="notice" [class.err]="n.kind === 'error'" [attr.role]="n.kind === 'error' ? 'alert' : 'status'">
                {{ n.text }}
              </p>
            }
            @if (recs().length === 0) {
              <p class="empty">Sin decisiones aún. Salen al cerrar la semana.</p>
            }
            @for (x of recs(); track x.id) {
              <article class="rec" [class.pz-fill-section]="x.status === 'pendiente'">
                <p class="ex-head">
                  <strong>{{ exercise(x.exercise_id) }}</strong>
                  <span class="tag" [class]="x.status">{{ statusText(x.status) }}</span>
                </p>
                <p class="proposal">{{ proposal(x) }}</p>
                <p class="small">Semana del {{ day(x.week_start) }}</p>
                <app-explain label="¿Por qué?">{{ x.reason | plain }}</app-explain>
                @if (x.status === 'pendiente') {
                  <div class="row">
                    <ion-button [disabled]="busy()" (click)="decide(x, true)">Aceptar</ion-button>
                    <ion-button fill="outline" [disabled]="busy()" (click)="decide(x, false)"
                      >Mantener como está</ion-button
                    >
                  </div>
                }
              </article>
            }
          </section>

          @if (report(); as r) {
            @if (selected() === 'actual') {
              <p class="hint">Avance parcial de la semana.</p>
            }
            <ion-card class="pz-fill-section">
              <ion-card-header><ion-card-title>Resumen</ion-card-title></ion-card-header>
              <ion-card-content>
                <p class="summary">{{ r.summary | plain }}</p>
                @if (r.hasData) {
                  <dl class="facts">
                    <dt>Entrenamientos</dt>
                    <dd>
                      {{ r.sessions.done }}{{ r.sessions.planned ? ' de ' + r.sessions.planned : '' }}
                      {{ r.sessions.adherencePct !== null ? '(' + r.sessions.adherencePct + ' %)' : '' }}
                    </dd>
                    <dt>Tiempo total</dt>
                    <dd>{{ r.sessions.minutes }} min</dd>
                    <dt>Series cerca de tu límite</dt>
                    <dd>{{ r.sessions.effectiveSets }}</dd>
                    <dt>Sesiones terminadas antes</dt>
                    <dd>{{ r.sessions.endedEarly }}</dd>
                  </dl>
                }
                @if (r.dataNotes.length) {
                  <p class="sub">Lo que no se pudo analizar</p>
                  <ul>
                    @for (n of r.dataNotes; track n) {
                      <li>{{ n | plain }}</li>
                    }
                  </ul>
                }
              </ion-card-content>
            </ion-card>

            <ion-card>
              <ion-card-header><ion-card-title>Recomendaciones para la próxima semana</ion-card-title></ion-card-header>
              <ion-card-content>
                <ul>
                  @for (x of r.recommendations; track x) {
                    <li>{{ x | plain }}</li>
                  }
                </ul>
                @if (r.routineChanges.length) {
                  <p class="sub">Cambios sugeridos en la rutina</p>
                  <ul>
                    @for (c of r.routineChanges; track c.change) {
                      <li>
                        {{ c.change | plain }} <small>Motivo: {{ c.reason | plain }}</small>
                      </li>
                    }
                  </ul>
                  <p class="hint">La rutina solo cambia si tú la editas.</p>
                }
              </ion-card-content>
            </ion-card>

            <ng-template #warnings>
              @for (i of r.imbalances; track i) {
                <p class="alert pz-fill-danger">
                  <ion-icon name="warning-outline" aria-hidden="true"></ion-icon><span>{{ i }}</span>
                </p>
              }
              @for (v of r.volumeSpikes; track v) {
                <p class="alert pz-fill-danger">
                  <ion-icon name="warning-outline" aria-hidden="true"></ion-icon><span>Aumento brusco: {{ v }}</span>
                </p>
              }
            </ng-template>

            @if (r.hasData) {
              @if (tm.showWeeklyVolume()) {
                <details class="pz-fold">
                  <summary>Músculos trabajados</summary>
                  <div class="fold-body">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Grupo</th>
                          <th scope="col">Directas</th>
                          <th scope="col">Indirectas</th>
                          <th scope="col">Rango</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (m of r.muscles; track m.key) {
                          <tr [class]="m.status">
                            <th scope="row">{{ m.name }}</th>
                            <td>{{ m.directSets }}</td>
                            <td>{{ m.indirectSets }}</td>
                            <td>{{ m.range ? m.range[0] + '-' + m.range[1] : 'sin referencia' }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                    <p class="hint">Series de la semana. Las indirectas cuentan la mitad.</p>
                    <app-explain label="¿Qué es “sin referencia”?">
                      No hay un rango respaldado por la evidencia para ese grupo.
                    </app-explain>
                    <ng-container *ngTemplateOutlet="warnings"></ng-container>
                  </div>
                </details>
              } @else {
                <!-- Sin el detalle por músculo, los avisos de desequilibrio y de aumento brusco siguen a la vista. -->
                <ng-container *ngTemplateOutlet="warnings"></ng-container>
              }

              <details class="pz-fold">
                <summary>Rendimiento por ejercicio</summary>
                <div class="fold-body">
                  @if (r.exercises.length === 0) {
                    <p>No hay series de fuerza registradas esta semana.</p>
                  }
                  @for (e of r.exercises; track e.exercise_id) {
                    <div class="ex">
                      <p class="ex-head">
                        <strong>{{ e.name }}</strong>
                        @if (e.load !== null) {
                          <span class="tag" [class]="e.trend">{{ trend(e.trend) }}</span>
                        }
                      </p>
                      <p>{{ loadText(e.load, e.unit) }} · {{ e.reps.join(', ') }} repeticiones</p>
                      <p class="small">{{ e.detail }}</p>
                      @if (e.planned && tm.showRir()) {
                        <p class="small">{{ e.planned }}</p>
                      }
                      @if (tm.showFullReport() ? e.effort : null; as effort) {
                        <dl class="facts">
                          <dt>
                            RPE de fuerza promedio ({{ effort.ratedSets - effort.reserveFourOrMore }} con RIR exacto)
                          </dt>
                          <dd>
                            {{ effort.averageRpe === null ? 'Sin RIR exacto' : number(effort.averageRpe, 1) + ' / 10' }}
                          </dd>
                          <dt>Series con esfuerzo informado</dt>
                          <dd>{{ effort.ratedSets }}</dd>
                          @if (effort.reserveFourOrMore) {
                            <dt>Series con 4 o más repeticiones en reserva</dt>
                            <dd>{{ effort.reserveFourOrMore }}</dd>
                          }
                          @if (effort.atLimit) {
                            <dt>Series con 0 repeticiones en reserva declaradas</dt>
                            <dd>{{ effort.atLimit }}</dd>
                          }
                          @if (effort.strength; as strength) {
                            <dt>1RM estimado de esta semana</dt>
                            <dd>
                              {{ loadText(strength.estimatedMax, strength.unit) }} ({{ strength.estimateSessions }}
                              sesiones)
                            </dd>
                            @if (strength.reference; as reference) {
                              <dt>Carga reciente respecto a tu 1RM estimado previo</dt>
                              <dd>{{ loadText(reference.recentLoad, strength.unit) }} · {{ reference.percent }} %</dd>
                              @if (reference.percent > 100) {
                                <dt>Referencia previa</dt>
                                <dd>
                                  Tu carga reciente supera la estimación. Revisa que las sesiones sean comparables.
                                </dd>
                              }
                              <dt>8RM y 10RM estimados</dt>
                              <dd>
                                {{ loadText(reference.estimated8Rm, strength.unit) }} y
                                {{ loadText(reference.estimated10Rm, strength.unit) }}
                              </dd>
                            }
                          }
                        </dl>
                      }
                      @if (tm.loadAdvice() === 'cue') {
                        <p class="small">
                          <strong>{{ cueText(e.advice) }}.</strong>
                        </p>
                      } @else {
                        <p class="small">
                          <strong>{{ action(e.advice.action) }}.</strong> {{ e.advice.reason }} {{ e.advice.nextGoal }}
                        </p>
                      }
                    </div>
                  }
                  @if (tm.showFullReport()) {
                    <details>
                      <summary>Cuándo usar cada métrica</summary>
                      <ul>
                        <li>
                          <strong>RPE de fuerza y RIR.</strong> Úsalos para ajustar el esfuerzo del día. RPE 8 equivale
                          a unas 2 repeticiones en reserva. El promedio usa series con un RIR exacto.
                        </li>
                        <li>
                          <strong>% de 1RM.</strong> Sirve como referencia de carga en fuerza cuando hay al menos dos
                          sesiones anteriores comparables. Usa el mismo ejercicio, equipo y forma de registrar la carga.
                        </li>
                        <li>
                          <strong>8RM y 10RM.</strong> Sirven para entender cómo cambia la carga con las repeticiones.
                          Son estimaciones de capacidad, nunca metas de carga ni pruebas máximas.
                        </li>
                        <li>
                          <strong>Cercanía al fallo.</strong> RIR 0 indica que declaraste no tener otra repetición
                          disponible. Detén la serie si la técnica se deteriora o aparece dolor.
                        </li>
                        <li>
                          <strong>VBT.</strong> Requiere un sensor que mida la velocidad de cada repetición. La app
                          todavía no registra esa señal.
                        </li>
                      </ul>
                    </details>
                  }
                </div>
              </details>

              <details class="pz-fold">
                <summary>Recuperación y molestias</summary>
                <div class="fold-body">
                  <dl class="facts">
                    <dt>Recuperación declarada</dt>
                    <dd>{{ r.recovery.avgReadiness !== null ? r.recovery.avgReadiness + ' / 5' : 'sin declarar' }}</dd>
                    <dt>Fatiga percibida</dt>
                    <dd>{{ r.recovery.avgFatigue !== null ? r.recovery.avgFatigue + ' / 5' : 'sin declarar' }}</dd>
                    @if (tm.showRpe()) {
                      <dt>Esfuerzo de las sesiones</dt>
                      <dd>
                        {{ r.recovery.avgSessionRpe !== null ? r.recovery.avgSessionRpe + ' / 10' : 'sin declarar' }}
                      </dd>
                    }
                    @if (tm.showRir()) {
                      <dt>Repeticiones que te sobraron (promedio)</dt>
                      <dd>{{ r.recovery.avgRir !== null ? r.recovery.avgRir : 'sin registrar' }}</dd>
                    }
                    <dt>Molestias</dt>
                    <dd>
                      @if (r.recovery.discomfortAreas.length === 0) {
                        ninguna declarada
                      }
                      @for (d of r.recovery.discomfortAreas; track d.area) {
                        {{ area(d.area) }} ({{ d.times }})
                      }
                    </dd>
                  </dl>
                  @for (n of r.recovery.notes; track n) {
                    <p class="small">“{{ n }}”</p>
                  }
                </div>
              </details>
            }
          }
        }
      </div>
    </ion-content>

    <app-tab-bar active="progreso"></app-tab-bar>
  `,
  styles: `
    ion-card {
      margin: var(--pz-space-3) 0;
    }
    ion-select.big {
      min-height: 60px;
      font-size: var(--pz-text-lg);
    }
    ul {
      padding-left: 18px;
      margin: 6px 0;
    }
    li {
      margin-bottom: 6px;
    }
    li small {
      display: block;
      color: var(--pz-text-2);
    }
    .sub {
      font-weight: 700;
      margin: 12px 0 4px;
    }
    .summary {
      font-size: var(--pz-text-lg);
      line-height: 1.35;
      margin: 0 0 var(--pz-space-2);
    }
    .facts {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 4px 12px;
      margin: 8px 0 0;
    }
    .facts dt {
      color: var(--pz-text-2);
    }
    .facts dd {
      margin: 0;
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      line-height: 1.1;
      text-align: right;
    }
    @media (max-width: 260px) {
      .facts {
        grid-template-columns: minmax(0, 1fr);
      }
      .facts dd {
        text-align: left;
      }
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--pz-text-sm);
    }
    @media (max-width: 260px) {
      table {
        table-layout: fixed;
      }
      th,
      td {
        overflow-wrap: anywhere;
      }
    }
    th,
    td {
      text-align: left;
      padding: 6px 4px;
      border-bottom: var(--pz-border-control) dashed var(--pz-line);
    }
    tr.bajo td:nth-child(2) {
      color: var(--pz-warn);
      font-weight: 700;
    }
    tr.alto td:nth-child(2) {
      color: var(--pz-danger);
      font-weight: 700;
    }
    .alert {
      display: flex;
      gap: var(--pz-space-2);
      align-items: flex-start;
      margin: var(--pz-space-2) 0 0;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      font-weight: 700;
    }
    .alert ion-icon {
      flex: none;
      margin-top: 3px;
      font-size: 1.2rem;
    }
    .ex {
      padding: 10px 0;
      border-bottom: var(--pz-border-control) dashed var(--pz-line);
    }
    .ex:last-child {
      border-bottom: 0;
    }
    .ex p,
    .rec p {
      margin: 2px 0;
    }
    .ex-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      align-items: baseline;
    }
    .small {
      font-size: var(--pz-text-sm);
    }
    .tag {
      flex: none;
      font-size: var(--pz-text-xs);
      font-weight: 700;
      padding: 2px 10px;
      border-radius: var(--pz-radius-pill);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      background: var(--pz-lav);
      color: var(--pz-ink);
      text-transform: capitalize;
    }
    .tag.mejoro,
    .tag.aceptada {
      background: var(--pz-mint);
    }
    .tag.empeoro {
      background: var(--pz-danger-fill);
    }
    .tag.pendiente {
      background: var(--pz-yellow);
    }
    .decisions {
      margin: var(--pz-space-4) 0 0;
    }
    .decisions h2 {
      margin-top: 0;
    }
    .rec {
      margin: var(--pz-space-3) 0;
      padding: var(--pz-space-3) var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-fill, var(--pz-surface));
      box-shadow: var(--pz-shadow);
    }
    .empty {
      margin: var(--pz-space-2) 0;
      color: var(--pz-text-2);
    }
    .proposal {
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      letter-spacing: 0.02em;
    }
    .rec app-explain {
      text-align: left;
      margin-left: calc(var(--pz-space-3) * -1);
    }
    .notice {
      margin: var(--pz-space-2) 0;
      padding: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-mint);
      color: var(--pz-ink);
      font-weight: 700;
    }
    .notice.err {
      background: var(--pz-danger-fill);
    }
    .row {
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-1);
      margin-top: var(--pz-space-2);
    }
    .row ion-button {
      margin: 0;
    }
  `,
})
export class ReportPage implements ViewDidEnter {
  constructor() {
    addIcons({ warningOutline });
    // El informe completo de una semana cerrada se pide al elegirla (la lista solo trae el resumen).
    effect(() => {
      const week = this.selected();
      if (week !== 'actual' && !this.fullReports()[week]) void this.openStored(week);
    });
    // «Esta semana» se calcula aparte para la semana elegida y no frena el resto del informe.
    effect(() => {
      const week = this.selected();
      if (!this.loading() && !this.error()) void this.loadPlan(week);
    });
  }

  readonly tm = inject(TrainingModeService);
  private readonly reports = inject(ReportService);
  private readonly progression = inject(ProgressionService);
  private readonly catalog = inject(ExerciseService);
  private readonly toasts = inject(ToastController);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly busy = signal(false);
  /** Resultado visible de la última decisión (además del aviso emergente). */
  readonly notice = signal<{ kind: 'ok' | 'error'; text: string } | null>(null);
  readonly selected = signal('actual');
  readonly recs = signal<StoredRecommendation[]>([]);
  private readonly currentWeek = signal<WeeklyReport | null>(null);
  private readonly stored = signal<{ week_start: string; report: ReportSummary }[]>([]);
  /** Informes completos de semanas cerradas, pedidos al abrirlos (la lista solo trae el resumen). */
  private readonly fullReports = signal<Record<string, WeeklyReport>>({});

  readonly weekPlan = signal<WeeklyPlan | null>(null);
  readonly planLoading = signal(false);
  readonly planFailed = signal(false);

  readonly options = computed(() => [
    { value: 'actual', label: 'Semana en curso' },
    ...this.stored().map((s) => ({
      value: s.week_start,
      label: `${formatDay(s.report.weekStart)} al ${formatDay(s.report.weekEnd)}`,
    })),
  ]);

  readonly report = computed(() =>
    this.selected() === 'actual' ? this.currentWeek() : (this.fullReports()[this.selected()] ?? null),
  );

  ionViewDidEnter() {
    void this.load();
  }

  private readonly requested = new Set<string>();

  async loadPlan(week: string = this.selected()): Promise<void> {
    this.planLoading.set(true);
    this.planFailed.set(false);
    try {
      const start = week === 'actual' ? mondayOfWeek(new Date()) : new Date(week + 'T00:00:00');
      const plan = await this.reports.weeklyPlan(start);
      if (week === this.selected()) this.weekPlan.set(plan);
    } catch {
      if (week === this.selected()) {
        this.weekPlan.set(null);
        this.planFailed.set(true);
      }
    } finally {
      if (week === this.selected()) this.planLoading.set(false);
    }
  }

  private async openStored(week: string): Promise<void> {
    if (this.requested.has(week)) return;
    this.requested.add(week);
    try {
      const full = await this.reports.get(week);
      if (full) this.fullReports.update((m) => ({ ...m, [week]: full }));
    } catch {
      this.requested.delete(week);
      this.error.set('Revisa tu internet e inténtalo de nuevo.');
    }
  }

  async load() {
    this.requested.clear();
    this.fullReports.set({});
    this.error.set('');
    this.loading.set(true);
    try {
      await this.catalog.ensureLoaded();
      // Primero se cierran las semanas terminadas que aún no tienen informe.
      await this.reports.ensureReports();
      const [current, stored, recs] = await Promise.all([
        this.reports.current(),
        this.reports.list(),
        this.progression.recommendations(),
      ]);
      this.currentWeek.set(current);
      this.stored.set(stored);
      this.recs.set(recs);
      // Si esta semana aún no hay registros, se muestra el último informe cerrado.
      if (!current.hasData && stored.length > 0 && this.selected() === 'actual')
        this.selected.set(stored[0].week_start);
      if (this.selected() !== 'actual') await this.openStored(this.selected());
    } catch {
      this.error.set('Revisa tu internet e inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  async decide(rec: StoredRecommendation, accepted: boolean) {
    this.busy.set(true);
    try {
      this.notice.set(null);
      await this.progression.decide(rec.id, accepted);
      this.recs.update((list) =>
        list.map((r) => (r.id === rec.id ? { ...r, status: accepted ? 'aceptada' : 'rechazada' } : r)),
      );
      this.notice.set({
        kind: 'ok',
        text: accepted ? 'Guardamos tu aceptación.' : 'Guardamos tu preferencia de mantener la carga.',
      });
    } catch {
      this.notice.set({ kind: 'error', text: 'No se pudo guardar tu decisión. Inténtalo de nuevo.' });
      await presentFeedbackToast(this.toasts, 'No se pudo guardar tu decisión.', 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  /** "Subir la carga: 62 kg → 64,5 kg" (o solo la acción si la carga no cambia). */
  proposal(x: StoredRecommendation): string {
    const head = this.action(x.action);
    if (x.suggested_value === null || x.suggested_value === x.current_value) return head;
    return `${head}: ${this.loadText(x.current_value, x.load_unit)} a ${this.loadText(x.suggested_value, x.load_unit)}`;
  }
  day = (iso: string) => formatDay(iso);
  statusText = (st: string) => STATUS_LABEL[st] ?? st;
  action = (a: string) => ACTION_LABEL[a] ?? a;
  /** Indicación sin kilos ni porcentajes (sube / mantén / baja); sin datos, el nombre de la acción. */
  cueText = (advice: { action: ProgressionAction }) => {
    const cue = loadCue(advice);
    return cue ? LOAD_CUE_LABELS[cue] : this.action(advice.action);
  };
  trend = (t: string) => TREND_LABEL[t] ?? t;
  area = (a: string) => labelOf(BODY_AREA_OPTIONS, a);
  loadText = (v: number | null, unit: StoredRecommendation['load_unit']) => formatLoad(v, unit);
  readonly number = formatNumber;

  exercise(id: string): string {
    const ex = this.catalog.byId().get(id);
    return ex ? exerciseName(ex) : id;
  }
}
