import { Component, computed, inject, signal } from '@angular/core';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToolbar,
  ToastController,
  type ViewDidEnter,
} from '@ionic/angular';

import type { WeeklyReport } from '../../core/analysis/weekly-report';
import { ExerciseService } from '../../core/exercise.service';
import { BODY_AREA_OPTIONS, labelOf } from '../../core/models';
import { ProgressionService, type StoredRecommendation } from '../../core/progression.service';
import { formatLoad } from '../../core/progression/load-units';
import { ReportService } from '../../core/report.service';
import { exerciseName } from '../../core/routine/exercise-names';
import { formatDay } from '../../shared/format';
import { ProgressSwitcherComponent } from '../../shared/plan-switcher.component';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { ExplainComponent } from '../workout/parts/explain.component';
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
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonButton,
    IonSelect,
    IonSelectOption,
    TabBarComponent,
    ProgressSwitcherComponent,
    ExplainComponent,
    SkeletonComponent,
    StateMessageComponent,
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

          <section class="decisions" aria-labelledby="t-dec">
            <h2 id="t-dec">Decisiones de carga</h2>
            <p class="hint">
              Aceptar o mantener no cambia nada de lo que ya registraste. Si eliges mantener, la app deja tu carga
              actual hasta que tus registros indiquen otra cosa.
            </p>
            @if (notice(); as n) {
              <p class="notice" [class.err]="n.kind === 'error'" [attr.role]="n.kind === 'error' ? 'alert' : 'status'">
                {{ n.text }}
              </p>
            }
            @if (recs().length === 0) {
              <p>Aún no hay decisiones pendientes. Se crean al cerrar cada semana con entrenamientos registrados.</p>
            }
            @for (x of recs(); track x.id) {
              <article class="rec" [class.pending]="x.status === 'pendiente'">
                <p class="ex-head">
                  <strong>{{ exercise(x.exercise_id) }}</strong>
                  <span class="tag" [class]="x.status">{{ statusText(x.status) }}</span>
                </p>
                <p class="proposal">{{ proposal(x) }}</p>
                <p class="small">Semana del {{ day(x.week_start) }}</p>
                <app-explain label="¿Por qué?">{{ x.reason }}</app-explain>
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
              <p class="hint">
                Semana en curso: es un avance con lo registrado hasta hoy. El informe definitivo se guarda cuando la
                semana termina.
              </p>
            }
            <ion-card>
              <ion-card-header><ion-card-title>Resumen</ion-card-title></ion-card-header>
              <ion-card-content>
                <p class="summary">{{ r.summary }}</p>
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
                      <li>{{ n }}</li>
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
                    <li>{{ x }}</li>
                  }
                </ul>
                @if (r.routineChanges.length) {
                  <p class="sub">Cambios sugeridos en la rutina</p>
                  <ul>
                    @for (c of r.routineChanges; track c.change) {
                      <li>
                        {{ c.change }} <small>Motivo: {{ c.reason }}</small>
                      </li>
                    }
                  </ul>
                  <p class="hint">Son sugerencias: la rutina solo cambia si tú la editas.</p>
                }
              </ion-card-content>
            </ion-card>

            @if (r.hasData) {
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
                  <p class="hint">
                    Series de la semana. Las indirectas (músculo secundario) cuentan la mitad al comparar con el rango
                    orientativo. "Sin referencia": no hay un rango respaldado para ese grupo.
                  </p>
                  @for (i of r.imbalances; track i) {
                    <p class="alert">{{ i }}</p>
                  }
                  @for (v of r.volumeSpikes; track v) {
                    <p class="alert">Aumento brusco: {{ v }}</p>
                  }
                </div>
              </details>

              <details class="pz-fold">
                <summary>Rendimiento por ejercicio</summary>
                <div class="fold-body">
                  @if (r.exercises.length === 0) {
                    <p>No hay ejercicios con carga registrada esta semana.</p>
                  }
                  @for (e of r.exercises; track e.exercise_id) {
                    <div class="ex">
                      <p class="ex-head">
                        <strong>{{ e.name }}</strong>
                        <span class="tag" [class]="e.trend">{{ trend(e.trend) }}</span>
                      </p>
                      <p>{{ loadText(e.load, e.unit) }} · {{ e.reps.join(', ') }} repeticiones</p>
                      <p class="small">{{ e.detail }}</p>
                      @if (e.planned) {
                        <p class="small">{{ e.planned }}</p>
                      }
                      <p class="small">
                        <strong>{{ action(e.advice.action) }}.</strong> {{ e.advice.reason }} {{ e.advice.nextGoal }}
                      </p>
                    </div>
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
                    <dt>Esfuerzo de las sesiones</dt>
                    <dd>
                      {{ r.recovery.avgSessionRpe !== null ? r.recovery.avgSessionRpe + ' / 10' : 'sin declarar' }}
                    </dd>
                    <dt>Repeticiones que te sobraron (promedio)</dt>
                    <dd>{{ r.recovery.avgRir !== null ? r.recovery.avgRir : 'sin registrar' }}</dd>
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
      font-weight: 700;
      text-align: right;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--pz-text-sm);
    }
    th,
    td {
      text-align: left;
      padding: 6px 4px;
      border-bottom: 1px solid var(--pz-line);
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
      margin: 8px 0 0;
      padding: 8px 10px;
      border-radius: var(--pz-radius-control);
      border-left: 4px solid var(--pz-warn);
      background: color-mix(in srgb, var(--pz-warn) 14%, var(--pz-surface));
    }
    .ex {
      padding: 10px 0;
      border-bottom: 1px solid var(--pz-line);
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
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid var(--pz-line-strong);
      background: var(--pz-surface);
      color: var(--pz-text);
      text-transform: capitalize;
    }
    .tag.mejoro,
    .tag.aceptada {
      border-color: var(--pz-ok);
      color: var(--pz-ok);
    }
    .tag.empeoro {
      border-color: var(--pz-danger);
      color: var(--pz-danger);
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
      border: 1px solid var(--pz-line);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
    }
    .rec.pending {
      border: 2px solid var(--pz-text);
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
      border-radius: var(--pz-radius-control);
      border-left: 6px solid var(--pz-ok);
      background: var(--pz-surface);
      font-weight: 700;
    }
    .notice.err {
      border-left-color: var(--pz-danger);
      color: var(--pz-danger);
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
  private readonly stored = signal<{ week_start: string; report: WeeklyReport }[]>([]);

  readonly options = computed(() => [
    { value: 'actual', label: 'Semana en curso' },
    ...this.stored().map((s) => ({
      value: s.week_start,
      label: `${formatDay(s.report.weekStart)} al ${formatDay(s.report.weekEnd)}`,
    })),
  ]);

  readonly report = computed(() =>
    this.selected() === 'actual'
      ? this.currentWeek()
      : (this.stored().find((s) => s.week_start === this.selected())?.report ?? null),
  );

  ionViewDidEnter() {
    void this.load();
  }

  async load() {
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
        text: accepted ? 'Listo: aceptaste el cambio de carga.' : 'Listo: mantienes tu carga como está.',
      });
    } catch {
      this.notice.set({ kind: 'error', text: 'No se pudo guardar tu decisión. Inténtalo de nuevo.' });
      const t = await this.toasts.create({
        message: 'No se pudo guardar tu decisión.',
        duration: 2500,
        position: 'top',
      });
      await t.present();
    } finally {
      this.busy.set(false);
    }
  }

  /** "Subir la carga: 62 kg → 64,5 kg" (o solo la acción si la carga no cambia). */
  proposal(x: StoredRecommendation): string {
    const head = this.action(x.action);
    if (x.suggested_value === null || x.suggested_value === x.current_value) return head;
    return `${head}: ${this.loadText(x.current_value, x.load_unit)} → ${this.loadText(x.suggested_value, x.load_unit)}`;
  }
  day = (iso: string) => formatDay(iso);
  statusText = (st: string) => STATUS_LABEL[st] ?? st;
  action = (a: string) => ACTION_LABEL[a] ?? a;
  trend = (t: string) => TREND_LABEL[t] ?? t;
  area = (a: string) => labelOf(BODY_AREA_OPTIONS, a);
  loadText = (v: number | null, unit: StoredRecommendation['load_unit']) => formatLoad(v, unit);

  exercise(id: string): string {
    const ex = this.catalog.byId().get(id);
    return ex ? exerciseName(ex) : id;
  }
}
