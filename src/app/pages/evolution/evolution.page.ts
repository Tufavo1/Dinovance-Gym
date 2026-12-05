import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonInput,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
  ToastController,
  type ViewDidEnter,
} from '@ionic/angular';

import { exerciseSeries, sparkPoints, unitsOf } from '../../core/analysis/exercise-series';
import type { WeeklyReport } from '../../core/analysis/weekly-report';
import { ExerciseService } from '../../core/exercise.service';
import { ProgressionService } from '../../core/progression.service';
import { formatLoad, parseLoad, type LoadUnit } from '../../core/progression/load-units';
import type { ExerciseSession } from '../../core/progression/progression';
import { ReportService } from '../../core/report.service';
import { exerciseName } from '../../core/routine/exercise-names';
import { StatsService } from '../../core/stats.service';
import {
  MEASURE_OPTIONS,
  TrackingService,
  goalProgress,
  type Goal,
  type GoalKind,
  type MeasureKind,
  type Measurement,
} from '../../core/tracking.service';
import { formatDay, formatKg, formatNumber, formatSigned } from '../../shared/format';
import { ProgressSwitcherComponent } from '../../shared/plan-switcher.component';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { TabBarComponent } from '../../shared/tab-bar.component';

const DAY = 86_400_000;
const today = () => new Date().toLocaleDateString('en-CA');

const GOAL_KINDS: { value: GoalKind; label: string }[] = [
  { value: 'peso_corporal', label: 'Peso corporal' },
  { value: 'carga_ejercicio', label: 'Carga en un ejercicio' },
  { value: 'repeticiones_ejercicio', label: 'Repeticiones en un ejercicio' },
  { value: 'entrenos_semana', label: 'Entrenamientos por semana' },
  { value: 'medida', label: 'Medida corporal' },
];

/**
 * Evolución de la persona con sesión: progresión por ejercicio con filtro de fechas, comparación
 * entre semanas, mediciones corporales y metas. Todo sale de sus propios registros.
 */
@Component({
  selector: 'app-evolution',
  imports: [
    NgTemplateOutlet,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButton,
    IonInput,
    IonSelect,
    IonSelectOption,
    TabBarComponent,
    ProgressSwitcherComponent,
    SkeletonComponent,
    StateMessageComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Mi evolución</ion-title>
      </ion-toolbar>
      <ion-toolbar>
        <app-progress-switcher active="evolucion"></app-progress-switcher>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="3" label="Cargando tu evolución"></app-skeleton>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No pudimos cargar tu evolución"
            [text]="error()"
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else {
          <section class="prog" aria-labelledby="t-prog">
            <h2 id="t-prog">Progresión por ejercicio</h2>
            @if (exerciseOptions().length === 0) {
              <app-state-message
                title="Aún no hay cargas registradas"
                text="Tus ejercicios con carga aparecerán aquí después de tu primer entrenamiento."
              ></app-state-message>
            } @else {
              <ion-select
                class="big"
                label="Ejercicio"
                labelPlacement="stacked"
                fill="outline"
                interface="action-sheet"
                [value]="exerciseId()"
                (ionChange)="pickExercise($event.detail.value)"
              >
                @for (o of exerciseOptions(); track o.value) {
                  <ion-select-option [value]="o.value">{{ o.label }}</ion-select-option>
                }
              </ion-select>

              @if (allPoints().length > 0) {
                <div class="kpis" aria-label="Cifras clave">
                  <div class="pz-fill-yellow">
                    <strong>{{ show(best()) }}</strong
                    ><span>mejor marca</span>
                  </div>
                  <div class="pz-fill-section">
                    <strong>{{ show(allPoints()[allPoints().length - 1].load) }}</strong
                    ><span>última carga</span>
                  </div>
                  <div class="pz-fill-sky">
                    <strong>{{ change4w() }}</strong
                    ><span>cambio en 4 semanas</span>
                  </div>
                </div>
              }

              @if (units().length > 1) {
                <ion-select
                  label="Unidad registrada"
                  labelPlacement="stacked"
                  fill="outline"
                  interface="action-sheet"
                  [value]="unit()"
                  (ionChange)="unit.set($event.detail.value)"
                >
                  @for (u of units(); track u) {
                    <ion-select-option [value]="u">{{ u }}</ion-select-option>
                  }
                </ion-select>
                <p class="hint">Este ejercicio tiene registros en más de una unidad: se muestran por separado.</p>
              }

              <div class="chips" role="group" aria-label="Rango de fechas">
                <button type="button" (click)="range(28)">4 semanas</button>
                <button type="button" (click)="range(84)">12 semanas</button>
                <button type="button" (click)="range(null)">Todo</button>
              </div>

              @if (points().length === 0) {
                <p>No hay sesiones con carga registrada en ese rango de fechas.</p>
              } @else {
                @if (points().length > 1) {
                  <p class="sub">Carga por sesión</p>
                  <ng-container
                    *ngTemplateOutlet="
                      lineTpl;
                      context: { line: loadLine(), top: show(loadRange().max), bottom: show(loadRange().min), cls: '' }
                    "
                  ></ng-container>
                  <p class="sub">Repeticiones totales por sesión</p>
                  <ng-container
                    *ngTemplateOutlet="
                      lineTpl;
                      context: { line: repsLine(), top: repsRange().max, bottom: repsRange().min, cls: 'alt' }
                    "
                  ></ng-container>
                } @else {
                  <p class="hint">Con una sola sesión en el rango no hay tendencia que mostrar.</p>
                }

                <p class="sub">Sesiones</p>
                <table class="sessions">
                  <caption class="pz-sr-only">
                    Sesiones del ejercicio, de la más reciente a la más antigua
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Fecha</th>
                      <th scope="col">Carga</th>
                      <th scope="col">Repeticiones</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of reversed(); track p.date) {
                      <tr>
                        <td>{{ date(p.date) }}</td>
                        <td>{{ show(p.load) }}</td>
                        <td>{{ p.reps.join(', ') }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
                @if (last().e1rmKg !== null && points()[0].e1rmKg !== null) {
                  <p class="hint">Fuerza máxima estimada: {{ num(points()[0].e1rmKg!) }} → {{ kg(last().e1rmKg!) }}.</p>
                }
                @if (unit() === 'nivel' || unit() === 'placas' || unit() === 'otro') {
                  <p class="hint">Sin fuerza estimada: los niveles y placas no tienen equivalencia en kilos.</p>
                }
              }
            }
          </section>

          <details class="pz-fold">
            <summary>Comparar dos semanas</summary>
            <div class="fold-body">
              @if (weeks().length < 2) {
                <p>Se necesitan al menos dos semanas cerradas con entrenamientos para comparar.</p>
              } @else {
                <div class="pair">
                  <ion-select
                    label="Semana A"
                    labelPlacement="stacked"
                    fill="outline"
                    interface="action-sheet"
                    [value]="weekA()"
                    (ionChange)="weekA.set($event.detail.value)"
                  >
                    @for (w of weeks(); track w.weekStart) {
                      <ion-select-option [value]="w.weekStart">{{ day(w.weekStart) }}</ion-select-option>
                    }
                  </ion-select>
                  <ion-select
                    label="Semana B"
                    labelPlacement="stacked"
                    fill="outline"
                    interface="action-sheet"
                    [value]="weekB()"
                    (ionChange)="weekB.set($event.detail.value)"
                  >
                    @for (w of weeks(); track w.weekStart) {
                      <ion-select-option [value]="w.weekStart">{{ day(w.weekStart) }}</ion-select-option>
                    }
                  </ion-select>
                </div>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Dato</th>
                      <th scope="col">A</th>
                      <th scope="col">B</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of comparison(); track row.label) {
                      <tr>
                        <th scope="row">{{ row.label }}</th>
                        <td>{{ row.a }}</td>
                        <td>{{ row.b }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            </div>
          </details>

          <details class="pz-fold">
            <summary>Mediciones corporales</summary>
            <div class="fold-body">
              @if (latestMeasures().length === 0) {
                <p>Aún no registras mediciones.</p>
              }
              @for (m of latestMeasures(); track m.kind) {
                <p class="measure">
                  <span>{{ m.label }}</span>
                  <strong>{{ num(m.value) }} {{ m.unit }}</strong>
                  <small>{{ m.delta }} · {{ m.count }} {{ m.count === 1 ? 'registro' : 'registros' }}</small>
                </p>
              }
              <ion-select
                label="Qué mides"
                labelPlacement="stacked"
                fill="outline"
                interface="action-sheet"
                [value]="measureKind()"
                (ionChange)="measureKind.set($event.detail.value)"
              >
                @for (o of measureOptions; track o.value) {
                  <ion-select-option [value]="o.value">{{ o.label }} ({{ o.unit }})</ion-select-option>
                }
              </ion-select>
              <div class="pair">
                <ion-input
                  label="Valor"
                  labelPlacement="stacked"
                  fill="outline"
                  inputmode="decimal"
                  [value]="measureValue()"
                  (ionInput)="measureValue.set($event.detail.value ?? '')"
                ></ion-input>
                <ion-input
                  label="Fecha"
                  labelPlacement="stacked"
                  fill="outline"
                  type="date"
                  [value]="measureDate()"
                  (ionChange)="measureDate.set(text($event.detail.value))"
                ></ion-input>
              </div>
              <ion-button expand="block" [disabled]="saving()" (click)="saveMeasure()">Guardar medición</ion-button>
            </div>
          </details>

          <details class="pz-fold">
            <summary>Metas</summary>
            <div class="fold-body">
              @if (goals().length === 0) {
                <p>Aún no tienes metas.</p>
              }
              @for (g of goalRows(); track g.goal.id) {
                <div class="goal" [class.pz-fill-yellow]="g.goal.status === 'lograda'">
                  <p class="goal-head">
                    <strong>{{ g.goal.title }}</strong>
                    <span class="tag" [class]="g.goal.status">{{ statusLabel(g.goal.status) }}</span>
                  </p>
                  <p class="small">
                    Objetivo: {{ num(g.goal.target_value) }} {{ unitLabel(g.goal.unit)
                    }}{{ g.goal.target_date ? ' para el ' + day(g.goal.target_date) : '' }}.
                    {{
                      g.current !== null
                        ? 'Último registro: ' + num(g.current) + ' ' + unitLabel(g.goal.unit) + '.'
                        : 'Sin registro actual para medir el avance.'
                    }}
                  </p>
                  @if (g.progress !== null) {
                    <div class="bar pz-meter" role="img" [attr.aria-label]="'Avance ' + g.progress + ' %'">
                      <div class="pz-meter-fill" [style.width.%]="g.progress"></div>
                    </div>
                    <p class="small">
                      {{ g.progress }} % del camino desde
                      {{ g.goal.start_value !== null ? num(g.goal.start_value) : '' }} {{ unitLabel(g.goal.unit) }}.
                    </p>
                  }
                  @if (g.goal.status === 'en_curso') {
                    <div class="row">
                      <ion-button size="small" fill="outline" (click)="setGoal(g.goal, 'lograda')">Lograda</ion-button>
                      <ion-button size="small" fill="clear" (click)="setGoal(g.goal, 'abandonada')"
                        >Abandonar</ion-button
                      >
                    </div>
                  }
                </div>
              }
              <p class="sub">Nueva meta</p>
              <ion-select
                label="Tipo"
                labelPlacement="stacked"
                fill="outline"
                interface="action-sheet"
                [value]="goalKind()"
                (ionChange)="goalKind.set($event.detail.value)"
              >
                @for (k of goalKinds; track k.value) {
                  <ion-select-option [value]="k.value">{{ k.label }}</ion-select-option>
                }
              </ion-select>
              @if (goalKind() === 'carga_ejercicio' || goalKind() === 'repeticiones_ejercicio') {
                <ion-select
                  label="Ejercicio"
                  labelPlacement="stacked"
                  fill="outline"
                  interface="action-sheet"
                  [value]="goalExercise()"
                  (ionChange)="goalExercise.set($event.detail.value)"
                >
                  @for (o of exerciseOptions(); track o.value) {
                    <ion-select-option [value]="o.value">{{ o.label }}</ion-select-option>
                  }
                </ion-select>
              }
              @if (goalKind() === 'medida') {
                <ion-select
                  label="Medida"
                  labelPlacement="stacked"
                  fill="outline"
                  interface="action-sheet"
                  [value]="goalMeasure()"
                  (ionChange)="goalMeasure.set($event.detail.value)"
                >
                  @for (o of measureOptions; track o.value) {
                    <ion-select-option [value]="o.value">{{ o.label }}</ion-select-option>
                  }
                </ion-select>
              }
              <div class="pair">
                <ion-input
                  label="Valor objetivo"
                  labelPlacement="stacked"
                  fill="outline"
                  inputmode="decimal"
                  [value]="goalTarget()"
                  (ionInput)="goalTarget.set($event.detail.value ?? '')"
                ></ion-input>
                <ion-input
                  label="Fecha límite (opcional)"
                  labelPlacement="stacked"
                  fill="outline"
                  type="date"
                  [value]="goalDate()"
                  (ionChange)="goalDate.set(text($event.detail.value))"
                ></ion-input>
              </div>
              <ion-button expand="block" [disabled]="saving()" (click)="saveGoal()">Crear meta</ion-button>
              <p class="hint">El inicio sale de tu último registro. Sin registro, no se calcula el avance.</p>
            </div>
          </details>
        }
      </div>
    </ion-content>

    <app-tab-bar active="progreso"></app-tab-bar>

    <!-- Gráfico de línea con ejes legibles; el dibujo se oculta porque la tabla de sesiones lo describe -->
    <ng-template #lineTpl let-line="line" let-top="top" let-bottom="bottom" let-cls="cls">
      <div class="chart" aria-hidden="true">
        <div class="yaxis">
          <span>{{ top }}</span>
          <span>{{ bottom }}</span>
        </div>
        <svg class="spark" [class]="cls" viewBox="0 0 100 28" preserveAspectRatio="none">
          <polyline
            [attr.points]="line"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            stroke-linecap="round"
            stroke-linejoin="round"
            vector-effect="non-scaling-stroke"
          />
        </svg>
        <div class="xaxis">
          <span>{{ date(points()[0].date) }}</span>
          <span>{{ date(last().date) }}</span>
        </div>
      </div>
    </ng-template>
  `,
  styles: `
    ion-select,
    ion-input {
      margin-top: var(--pz-space-3);
    }
    ion-button {
      margin-top: var(--pz-space-3);
    }
    .prog h2 {
      margin-top: var(--pz-space-2);
    }
    ion-select.big {
      min-height: 60px;
      font-size: var(--pz-text-lg);
    }
    .fold-body ion-select:first-child,
    .fold-body ion-input:first-child {
      margin-top: 0;
    }
    .pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--pz-space-3);
    }
    .chips {
      display: flex;
      gap: var(--pz-space-2);
      margin-top: var(--pz-space-3);
      flex-wrap: wrap;
    }
    .chips button {
      min-height: var(--pz-target);
      padding: 0 var(--pz-space-4);
      border-radius: 999px;
      border: var(--pz-border-control) solid var(--pz-line-strong);
      background: var(--pz-surface);
      color: var(--pz-text);
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      box-shadow: var(--pz-shadow-btn);
    }
    .chips button:active {
      transform: translate(var(--pz-press), var(--pz-press));
      box-shadow: none;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: var(--pz-space-2);
      margin: var(--pz-space-3) 0 var(--pz-space-1);
    }
    .kpis div {
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-fill, var(--pz-surface));
      box-shadow: var(--pz-shadow);
      padding: var(--pz-space-3) var(--pz-space-1);
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    /* Zoom al 200 %: las cifras y los campos se apilan en vez de salirse de la pantalla. */
    @media (max-width: 260px) {
      .kpis,
      .pair {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .kpis strong {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      line-height: 1.05;
    }
    .kpis span {
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
      line-height: 1.2;
    }
    .sub {
      font-weight: 700;
      margin: var(--pz-space-4) 0 var(--pz-space-1);
    }
    .chart {
      display: grid;
      grid-template-columns: auto 1fr;
      grid-template-rows: 80px auto;
      column-gap: var(--pz-space-2);
      padding: var(--pz-space-2);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
    }
    .yaxis {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      font-size: var(--pz-text-xs);
      color: var(--pz-text-2);
      text-align: right;
    }
    .xaxis {
      grid-column: 2;
      display: flex;
      justify-content: space-between;
      font-size: var(--pz-text-xs);
      color: var(--pz-text-2);
      margin-top: var(--pz-space-1);
    }
    .spark {
      width: 100%;
      height: 80px;
      color: var(--pz-section-deep);
    }
    .spark.alt {
      color: var(--pz-lav-deep);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--pz-text-sm);
      margin-top: var(--pz-space-2);
      table-layout: fixed;
    }
    th,
    td {
      text-align: left;
      padding: var(--pz-space-2) var(--pz-space-1);
      border-bottom: var(--pz-border-control) dashed var(--pz-line);
      overflow-wrap: anywhere;
    }
    .measure {
      display: grid;
      grid-template-columns: 1fr auto;
      margin: 0 0 var(--pz-space-2);
    }
    .measure small {
      grid-column: 1 / -1;
      color: var(--pz-text-2);
    }
    .goal {
      padding: var(--pz-space-3) 0;
      border-bottom: var(--pz-border-control) dashed var(--pz-line);
    }
    .goal.pz-fill-yellow {
      margin: var(--pz-space-2) 0;
      padding: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
    }
    .goal p {
      margin: 2px 0;
    }
    .goal-head {
      display: flex;
      justify-content: space-between;
      gap: var(--pz-space-2);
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
    }
    .tag.lograda {
      background: var(--pz-mint);
    }
    .tag.en_curso {
      background: var(--pz-yellow);
    }
    .bar {
      margin: var(--pz-space-2) 0;
    }
    .bar div {
      border-width: 0 var(--pz-border-control) 0 0;
      border-radius: 0;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
    }
  `,
})
export class EvolutionPage implements ViewDidEnter {
  private readonly catalog = inject(ExerciseService);
  private readonly progression = inject(ProgressionService);
  private readonly reports = inject(ReportService);
  private readonly tracking = inject(TrackingService);
  private readonly stats = inject(StatsService);
  private readonly toasts = inject(ToastController);

  readonly measureOptions = MEASURE_OPTIONS;
  readonly goalKinds = GOAL_KINDS;

  readonly loading = signal(true);
  readonly error = signal('');
  readonly saving = signal(false);

  private readonly sessions = signal<Map<string, ExerciseSession[]>>(new Map());
  readonly exerciseId = signal<string | null>(null);
  readonly unit = signal<LoadUnit>('kg');
  readonly from = signal('');
  readonly to = signal('');

  readonly weeks = signal<WeeklyReport[]>([]);
  readonly weekA = signal('');
  readonly weekB = signal('');

  readonly measures = signal<Measurement[]>([]);
  readonly measureKind = signal<MeasureKind>('cintura');
  readonly measureValue = signal<string | number>('');
  readonly measureDate = signal(today());

  readonly goals = signal<Goal[]>([]);
  readonly goalKind = signal<GoalKind>('peso_corporal');
  readonly goalExercise = signal<string | null>(null);
  readonly goalMeasure = signal<MeasureKind>('cintura');
  readonly goalTarget = signal<string | number>('');
  readonly goalDate = signal('');
  private readonly bodyWeight = signal<number | null>(null);

  readonly exerciseOptions = computed(() =>
    [...this.sessions().keys()]
      .map((id) => {
        const ex = this.catalog.byId().get(id);
        return { value: id, label: ex ? exerciseName(ex) : id };
      })
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  private readonly current = computed(() => this.sessions().get(this.exerciseId() ?? '') ?? []);
  readonly units = computed(() => unitsOf(this.current()));
  readonly points = computed(() =>
    exerciseSeries(
      this.current(),
      this.unit(),
      this.from() ? new Date(this.from() + 'T00:00:00') : null,
      this.to() ? new Date(this.to() + 'T23:59:59') : null,
    ),
  );
  /** Serie completa del ejercicio (sin filtro de fechas) para las cifras clave. */
  readonly allPoints = computed(() => exerciseSeries(this.current(), this.unit(), null, null));
  readonly best = computed(() => Math.max(0, ...this.allPoints().map((p) => p.load)));
  /** Cambio de carga respecto a hace unas 4 semanas ("+5 kg", "Sin cambio" o "–" si no hay con qué comparar). */
  readonly change4w = computed(() => {
    const pts = this.allPoints();
    const lastP = pts.at(-1);
    if (!lastP || pts.length < 2) return '–';
    const cut = new Date(lastP.date).getTime() - 28 * DAY;
    const before = pts.filter((p) => new Date(p.date).getTime() <= cut).at(-1);
    const ref = before ?? pts.find((p) => new Date(p.date).getTime() > cut && p !== lastP);
    if (!ref) return '–';
    const d = Math.round((lastP.load - ref.load) * 10) / 10;
    if (d === 0) return 'Sin cambio';
    return `${d > 0 ? '+' : '−'}${formatLoad(Math.abs(d), this.unit())}`;
  });
  readonly loadRange = computed(() => {
    const v = this.points().map((p) => p.load);
    return { min: Math.min(...v), max: Math.max(...v) };
  });
  readonly repsRange = computed(() => {
    const v = this.points().map((p) => p.totalReps);
    return { min: Math.min(...v), max: Math.max(...v) };
  });
  readonly last = computed(() => this.points()[this.points().length - 1]);
  readonly reversed = computed(() => [...this.points()].reverse());
  readonly loadLine = computed(() => sparkPoints(this.points().map((p) => p.load)));
  readonly repsLine = computed(() => sparkPoints(this.points().map((p) => p.totalReps)));

  readonly comparison = computed(() => {
    const a = this.weeks().find((w) => w.weekStart === this.weekA());
    const b = this.weeks().find((w) => w.weekStart === this.weekB());
    if (!a || !b) return [];
    const rows: { label: string; a: string | number; b: string | number }[] = [
      { label: 'Entrenamientos', a: a.sessions.done, b: b.sessions.done },
      { label: 'Minutos', a: a.sessions.minutes, b: b.sessions.minutes },
      { label: 'Series efectivas', a: a.sessions.effectiveSets, b: b.sessions.effectiveSets },
      { label: 'Ejercicios que mejoraron', a: a.improved.length, b: b.improved.length },
    ];
    const keys = new Set([...a.muscles, ...b.muscles].map((m) => m.key));
    for (const k of keys) {
      const ma = a.muscles.find((m) => m.key === k);
      const mb = b.muscles.find((m) => m.key === k);
      rows.push({ label: `${(ma ?? mb)!.name} (series directas)`, a: ma?.directSets ?? 0, b: mb?.directSets ?? 0 });
    }
    return rows;
  });

  readonly latestMeasures = computed(() => {
    const out: { kind: string; label: string; unit: string; value: number; delta: string; count: number }[] = [];
    for (const o of MEASURE_OPTIONS) {
      const list = this.measures().filter((m) => m.kind === o.value);
      if (list.length === 0) continue;
      const first = list[0];
      const lastOne = list[list.length - 1];
      const d = Math.round((lastOne.value - first.value) * 10) / 10;
      out.push({
        kind: o.value,
        label: o.label,
        unit: o.unit,
        value: lastOne.value,
        count: list.length,
        delta:
          list.length > 1
            ? `${formatSigned(d, 1)} ${o.unit} desde el ${formatDay(first.measured_on)}`
            : `desde el ${formatDay(first.measured_on)}`,
      });
    }
    return out;
  });

  readonly goalRows = computed(() =>
    this.goals().map((goal) => {
      const current = this.currentValue(goal.kind, goal.exercise_id, goal.measure_kind);
      return { goal, current, progress: goalProgress(goal.start_value, goal.target_value, current) };
    }),
  );

  ionViewDidEnter() {
    void this.load();
  }

  async load() {
    this.error.set('');
    this.loading.set(true);
    try {
      await this.catalog.ensureLoaded();
      const ids = await this.progression.performed();
      const [sessions, stored, measures, goals, stats] = await Promise.all([
        this.progression.sessions(ids, 200),
        this.reports.list(26).catch(() => []),
        this.tracking.measurements().catch(() => []),
        this.tracking.goals().catch(() => []),
        this.stats.load().catch(() => null),
      ]);
      // Solo ejercicios con alguna carga registrada.
      const withLoad = new Map([...sessions].filter(([, list]) => unitsOf(list).length > 0));
      this.sessions.set(withLoad);
      this.weeks.set(stored.map((s) => s.report).filter((r) => r.hasData));
      this.measures.set(measures);
      this.goals.set(goals);
      this.bodyWeight.set(stats?.weights.at(-1)?.weight_kg ?? null);
      if (!this.exerciseId() || !withLoad.has(this.exerciseId()!)) {
        this.pickExercise(this.exerciseOptions()[0]?.value ?? null);
      }
      const w = this.weeks();
      if (w.length >= 2 && !this.weekA()) {
        this.weekA.set(w[1].weekStart);
        this.weekB.set(w[0].weekStart);
      }
    } catch {
      this.error.set('Revisa tu internet e inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  pickExercise(id: string | null) {
    this.exerciseId.set(id);
    this.unit.set(unitsOf(this.sessions().get(id ?? '') ?? [])[0] ?? 'kg');
  }

  range(days: number | null) {
    this.to.set('');
    this.from.set(days === null ? '' : new Date(Date.now() - days * DAY).toLocaleDateString('en-CA'));
  }

  /** Último valor real con el que medir una meta, o null si no existe. */
  private currentValue(kind: GoalKind, exerciseId: string | null, measure: string | null): number | null {
    if (kind === 'peso_corporal') return this.bodyWeight();
    if (kind === 'medida')
      return (
        this.measures()
          .filter((m) => m.kind === measure)
          .at(-1)?.value ?? null
      );
    if (kind === 'entrenos_semana') return this.weeks()[0]?.sessions.done ?? null;
    const list = this.sessions().get(exerciseId ?? '') ?? [];
    const unit = unitsOf(list)[0];
    if (!unit) return null;
    const p = exerciseSeries(list, unit, null, null).at(-1);
    if (!p) return null;
    return kind === 'carga_ejercicio' ? p.load : Math.max(...p.reps);
  }

  async saveMeasure() {
    const value = parseLoad(this.measureValue());
    if (value === null || value <= 0 || !this.measureDate()) {
      await this.toast('Escribe un valor y una fecha válidos.');
      return;
    }
    if (this.measureDate() > today()) {
      await this.toast('La fecha no puede ser futura.');
      return;
    }
    this.saving.set(true);
    try {
      await this.tracking.addMeasurement(this.measureKind(), value, this.measureDate());
      this.measures.set(await this.tracking.measurements());
      this.measureValue.set('');
    } catch {
      await this.toast('No se pudo guardar la medición.');
    } finally {
      this.saving.set(false);
    }
  }

  async saveGoal() {
    const target = parseLoad(this.goalTarget());
    const kind = this.goalKind();
    const needsExercise = kind === 'carga_ejercicio' || kind === 'repeticiones_ejercicio';
    if (target === null) {
      await this.toast('Escribe el valor objetivo.');
      return;
    }
    if (needsExercise && !this.goalExercise()) {
      await this.toast('Elige el ejercicio.');
      return;
    }
    const exerciseId = needsExercise ? this.goalExercise() : null;
    const measure = kind === 'medida' ? this.goalMeasure() : null;
    const ex = exerciseId ? this.catalog.byId().get(exerciseId) : null;
    const unit =
      kind === 'peso_corporal'
        ? 'kg'
        : kind === 'medida'
          ? (MEASURE_OPTIONS.find((o) => o.value === measure)?.unit ?? '')
          : kind === 'carga_ejercicio'
            ? (unitsOf(this.sessions().get(exerciseId ?? '') ?? [])[0] ?? 'kg')
            : kind === 'repeticiones_ejercicio'
              ? 'reps'
              : 'por semana';
    const label = GOAL_KINDS.find((k) => k.value === kind)!.label;
    this.saving.set(true);
    try {
      await this.tracking.addGoal({
        kind,
        exercise_id: exerciseId,
        measure_kind: measure,
        title: ex
          ? `${exerciseName(ex)}: ${target} ${this.unitLabel(unit)}`
          : `${label}: ${target} ${this.unitLabel(unit)}`,
        start_value: this.currentValue(kind, exerciseId, measure),
        target_value: target,
        unit,
        target_date: this.goalDate() || null,
      });
      this.goals.set(await this.tracking.goals());
      this.goalTarget.set('');
    } catch {
      await this.toast('No se pudo crear la meta. Revisa la fecha límite.');
    } finally {
      this.saving.set(false);
    }
  }

  async setGoal(goal: Goal, status: Goal['status']) {
    try {
      await this.tracking.setGoalStatus(goal.id, status);
      this.goals.set(await this.tracking.goals());
    } catch {
      await this.toast('No se pudo actualizar la meta.');
    }
  }

  num = (n: number) => formatNumber(n);
  /** Texto mostrado de la unidad de una meta; el valor guardado ('reps') no cambia. */
  unitLabel = (u: string) => (u === 'reps' ? 'repeticiones' : u);
  kg = (n: number) => formatKg(n);
  day = (iso: string) => formatDay(iso);
  text = (v: unknown): string => (typeof v === 'string' ? v : '');
  show = (v: number) => formatLoad(v, this.unit());
  date = (iso: string) => formatDay(iso, true);
  statusLabel = (s: string) => (s === 'en_curso' ? 'En curso' : s === 'lograda' ? 'Lograda' : 'Abandonada');

  private async toast(message: string) {
    const t = await this.toasts.create({ message, duration: 2500, position: 'top' });
    await t.present();
  }
}
