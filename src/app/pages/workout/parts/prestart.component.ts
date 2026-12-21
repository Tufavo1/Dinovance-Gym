import { Component, computed, input, output, signal, type OnDestroy, type OnInit } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonSelect } from '@ionic/angular/ion-select';
import { IonSelectOption } from '@ionic/angular/ion-select-option';

import type { MobilityPlan } from '../../../core/training/mobility';
import { parseMobilityDose } from '../../../core/training/mobility-dose';
import type { FitResult } from '../../../core/training/time-fit';
import { TermHelpComponent } from '../../../shared/term-help.component';

export interface PrestartRow {
  name: string;
  detail: string;
}

export interface PrestartDone {
  mobility: 'hecha' | 'omitida';
  /** Minutos que eligió tener hoy; null si no recortó nada. */
  availableMinutes: number | null;
}

type Stage = 'summary' | 'mobility' | 'omit' | 'ready';

/** Segundos de pausa entre un movimiento y el siguiente. */
const GAP_SECONDS = 8;

/** Minutos que se ofrecen en "Hoy tengo menos tiempo". */
export const TIME_CHOICES = [30, 45, 60, 75, 90, 105] as const;

/**
 * Lo que pasa antes de ▶ Empezar: resumen del día con el tiempo real (movilidad incluida), opción de recortar si hoy hay
 * menos tiempo, movilidad guiada movimiento a movimiento (como los ejercicios: pausa corta, Empezar, cuenta regresiva o Listo) y, por último, el botón grande. La movilidad no se salta de un toque:
 * omitirla pide una confirmación que explica por qué importa. Nada se recorta salvo que la persona lo pida.
 */
@Component({
  selector: 'app-prestart',
  imports: [IonButton, IonSelect, IonSelectOption, TermHelpComponent],
  template: `
    @switch (stage()) {
      @case ('summary') {
        <h1 class="title">Antes de empezar</h1>
        <p class="day">{{ dayName() }}</p>
        <section class="box" aria-labelledby="ps-time">
          <h2 id="ps-time">Cuánto dura</h2>
          <p class="big">unos {{ totalMinutes() }} min</p>
          <p class="hint">
            {{ shownMinutes() }} min de entrenamiento y unos {{ mobility().minutes }} min de movilidad.
          </p>
        </section>

        <section class="box" aria-labelledby="ps-ex">
          <h2 id="ps-ex">Lo que harás hoy ({{ rows().length }})</h2>
          <ol>
            @for (r of rows(); track r.name) {
              <li>
                <strong>{{ r.name }}</strong>&ngsp;<span>{{ r.detail }}</span>
              </li>
            }
          </ol>
        </section>

        @if (fitApplied(); as f) {
          <section class="box" role="status">
            <h2>Ajustado para {{ f.minutes }} min</h2>
            <ul>
              @for (l of f.result.explanation; track l) {
                <li>{{ l }}</li>
              }
            </ul>
            <ion-button fill="outline" (click)="undoFit()">Volver al día completo</ion-button>
          </section>
        } @else if (!lessTime()) {
          <ion-button fill="clear" class="less" (click)="lessTime.set(true)">Hoy tengo menos tiempo</ion-button>
        } @else {
          <section class="box" aria-labelledby="ps-less">
            <h2 id="ps-less">Hoy tengo menos tiempo</h2>
            <p class="hint">¿Cuántos minutos tienes en total, con la movilidad?</p>
            <ion-select
              label="Minutos disponibles"
              labelPlacement="floating"
              fill="outline"
              interface="popover"
              [value]="minutes()"
              (ionChange)="setMinutes($event.detail.value)"
            >
              @for (m of choices; track m) {
                <ion-select-option [value]="m">{{ m }} min</ion-select-option>
              }
            </ion-select>
            @if (preview(); as p) {
              <div class="preview" role="status">
                @if (p.fits && !p.removed.length && !p.reducedSets.length) {
                  <p>Con {{ minutes() }} min te alcanza el día completo.</p>
                } @else {
                  <p>
                    <strong>Qué se recorta:</strong>
                  </p>
                  <ul>
                    @for (l of p.explanation; track l) {
                      <li>{{ l }}</li>
                    }
                  </ul>
                  @if (!p.fits) {
                    <p class="warn">Ni así cabe en {{ minutes() }} min: es el mínimo útil.</p>
                  }
                  <ion-button (click)="applyFit(p)">Aplicar este ajuste</ion-button>
                }
              </div>
            }
            <ion-button fill="clear" (click)="lessTime.set(false)">Mejor hago el día completo</ion-button>
          </section>
        }

        <ion-button expand="block" class="main" (click)="stage.set('mobility')">Seguir con la movilidad</ion-button>
      }

      @case ('mobility') {
        <h1 class="title">Movilidad</h1>
        <p class="sr-only" aria-live="polite" role="status">{{ announcement() }}</p>
        @if (mPhase() === 'intro') {
          <div class="hint head">
            <span>{{ steps().length }} movimientos</span>
            <app-term-help term="movilidad" label="¿Para qué sirve?"></app-term-help>
          </div>
          <section class="box">
            @if (mobility().notice; as n) {
              <p class="notice" role="alert">
                <strong>{{ n }}</strong>
              </p>
            }
            <p>{{ mobility().intro.recommendation }}</p>
            <details class="pz-fold">
              <summary>Más sobre la movilidad</summary>
              <p>{{ mobility().intro.howToRead }}</p>
              <p>{{ mobility().intro.risk }}</p>
            </details>
          </section>
          <ion-button expand="block" size="large" class="main" (click)="startMobility()">Empezar</ion-button>
        } @else if (step(); as st) {
          <div class="hint head">
            <span class="count" data-testid="mobility-progress">{{ stepIdx() + 1 }} de {{ steps().length }}</span>
            <span>{{ st.blockTitle }}</span>
          </div>
          <div class="bar" aria-hidden="true">
            <div
              class="bar-fill"
              [style.width.%]="((stepIdx() + (mPhase() === 'doing' ? 0.5 : 0)) / steps().length) * 100"
            ></div>
          </div>
          @if (mobility().notice; as n) {
            <p class="notice" role="alert">
              <strong>{{ n }}</strong>
            </p>
          }
          <section class="box move" [attr.aria-label]="st.name">
            @if (mPhase() === 'gap') {
              <p class="phase-label">Prepárate</p>
            }
            <h2>{{ st.name }}</h2>
            <p class="goal">{{ dose().goal }}</p>
            @if (st.caution) {
              <p class="caution">{{ st.caution }}</p>
            }
            @if (mPhase() === 'gap' || dose().kind === 'time') {
              <p
                class="timer"
                role="timer"
                [attr.aria-label]="mPhase() === 'gap' ? 'Pausa corta' : 'Tiempo del movimiento'"
              >
                {{ fmtTime(timeLeft() ?? 0) }}
              </p>
            }
            <details class="step-note">
              <summary>Cómo</summary>
              <span class="note">{{ st.note }}</span>
            </details>
          </section>
          @if (isLastStep() && mPhase() !== 'gap') {
            <p class="hint">{{ mobility().approachSets.text }}</p>
          }
          <div class="nav">
            @if (mPhase() === 'gap') {
              <ion-button class="main" (click)="beginStep()">Empezar ya</ion-button>
            } @else if (dose().kind === 'reps') {
              <ion-button class="main" (click)="nextStep()">Listo</ion-button>
            }
            @if (mPhase() === 'gap' || dose().kind === 'time') {
              <ion-button fill="outline" (click)="togglePause()">{{ paused() ? 'Seguir' : 'Pausa' }}</ion-button>
            }
            <ion-button fill="outline" (click)="nextStep()">Saltar este</ion-button>
          </div>
        }
        <details class="pz-fold">
          <summary>Reglas</summary>
          <ul>
            @for (r of mobility().rules; track r) {
              <li>{{ r }}</li>
            }
          </ul>
        </details>
        <details class="pz-fold">
          <summary>Qué tan seguros estamos</summary>
          <ul>
            @for (c of mobility().evidence.confidence; track c) {
              <li>{{ c }}</li>
            }
          </ul>
        </details>
        <ion-button fill="clear" (click)="omit()">Omitir la movilidad</ion-button>
      }

      @case ('omit') {
        <h1 class="title">¿Omitir la movilidad?</h1>
        <section class="box" role="alert">
          <p>Prepara tus articulaciones y baja el riesgo de molestias.</p>
          @if (guest()) {
            <p>Si la omites, entrenas bajo tu responsabilidad.</p>
          } @else {
            <p>Si la omites, queda registrado y entrenas bajo tu responsabilidad.</p>
          }
        </section>
        <ion-button expand="block" fill="outline" (click)="finishMobility('omitida')"
          >Omito la movilidad bajo mi responsabilidad</ion-button
        >
        <ion-button expand="block" class="main" (click)="backToMobility()">Volver a la movilidad</ion-button>
      }

      @case ('ready') {
        <h1 class="title">Todo listo</h1>
        <section class="box" role="status">
          <p>
            @if (done() === 'hecha') {
              Movilidad hecha.
            } @else {
              Movilidad omitida bajo tu responsabilidad.
            }
          </p>
          <p>{{ mobility().approachSets.text }}</p>
        </section>
        <ion-button expand="block" size="large" class="play" (click)="begin()">
          <span aria-hidden="true">▶</span>&nbsp;Empezar
        </ion-button>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .title {
      margin: 0 0 var(--pz-space-1);
    }
    .day {
      margin: 0 0 var(--pz-space-3);
      color: var(--pz-text-2);
    }
    .box {
      margin: 0 0 var(--pz-space-3);
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
    }
    .box h2 {
      margin: 0 0 var(--pz-space-2);
      font-size: var(--pz-text-lg);
    }
    .big {
      margin: 0;
      font-family: var(--pz-font-display);
      font-size: 2.4rem;
      font-weight: 700;
    }
    ol,
    ul {
      margin: 0;
      padding-left: 1.3em;
    }
    li {
      margin-bottom: var(--pz-space-2);
    }
    li span {
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    /* «Cómo» se ve como un enlace con flecha: se nota que se toca. */
    .step-note summary {
      min-height: var(--pz-target);
      display: flex;
      align-items: center;
      gap: var(--pz-space-2);
      cursor: pointer;
      list-style: none;
      color: var(--pz-accent-text);
      font-size: var(--pz-text-sm);
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 4px;
    }
    .step-note summary::-webkit-details-marker {
      display: none;
    }
    .step-note summary::after {
      content: '';
      width: 8px;
      height: 8px;
      border-right: 2.5px solid currentColor;
      border-bottom: 2.5px solid currentColor;
      transform: rotate(45deg);
      transition: transform var(--pz-dur-2) var(--pz-ease);
    }
    .step-note[open] summary::after {
      transform: rotate(-135deg);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--pz-space-2);
    }
    .steps .dose {
      color: var(--pz-text);
      font-weight: 700;
    }
    .steps .note,
    .steps .caution {
      display: block;
    }
    .steps .caution {
      color: var(--pz-danger);
      font-weight: 700;
    }
    .notice {
      margin: 0 0 var(--pz-space-2);
      padding: var(--pz-space-3);
      border: var(--pz-border-control) dashed var(--pz-danger);
      border-radius: var(--pz-radius-control);
    }
    .warn {
      font-weight: 700;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .count {
      font-weight: 700;
      color: var(--pz-text);
    }
    .bar {
      height: 8px;
      margin: 0 0 var(--pz-space-3);
      border-radius: var(--pz-radius-control);
      background: var(--pz-paper);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      overflow: hidden;
    }
    .bar-fill {
      height: 100%;
      background: var(--pz-ink);
    }
    .move h2 {
      overflow-wrap: anywhere;
    }
    .phase-label {
      margin: 0 0 var(--pz-space-1);
      color: var(--pz-text-2);
      font-weight: 700;
    }
    .goal {
      margin: 0 0 var(--pz-space-2);
      font-size: var(--pz-text-lg);
      font-weight: 700;
    }
    .caution {
      margin: 0 0 var(--pz-space-2);
      color: var(--pz-danger);
      font-weight: 700;
    }
    .timer {
      margin: var(--pz-space-2) 0;
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-3);
      font-weight: 700;
      line-height: 1;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .nav {
      display: flex;
      gap: var(--pz-space-2);
      flex-wrap: wrap;
    }
    .nav ion-button {
      flex: 1 1 8rem;
    }
    ion-button {
      min-height: var(--pz-target);
    }
    .main,
    .less {
      margin-top: var(--pz-space-2);
    }
    .play {
      --padding-top: 1.1rem;
      --padding-bottom: 1.1rem;
      min-height: 0;
      font-size: var(--pz-text-lg);
      margin-top: var(--pz-space-4);
    }
  `,
})
export class PrestartComponent implements OnInit, OnDestroy {
  readonly dayName = input('');
  /** Invitado: no se registra nada. */
  readonly guest = input(false);
  readonly rows = input.required<PrestartRow[]>();
  /** Minutos estimados del entrenamiento (sin movilidad). */
  readonly trainingMinutes = input.required<number>();
  readonly mobility = input.required<MobilityPlan>();
  /** Calcula qué se recortaría para caber en N minutos (no cambia nada hasta que se aplica). */
  readonly fitFn = input.required<(minutes: number) => FitResult | null>();
  /** Aplica (o deshace, con null) el recorte en el día. */
  readonly fit = output<FitResult | null>();
  readonly ready = output<PrestartDone>();
  /** Movimiento de movilidad en curso (0...), para retomarlo si la app se cierra; null al terminar u omitir. */
  readonly mobilityProgress = output<number | null>();
  /** Movimiento donde se quedó la última vez (si la app se cerró a mitad de la movilidad). */
  readonly resumeAt = input<number | null>(null);

  readonly choices = TIME_CHOICES;
  readonly stage = signal<Stage>('summary');
  readonly lessTime = signal(false);
  readonly minutes = signal<number>(60);
  /** Movilidad guiada: 'intro', pausa corta con el que viene ('gap') o el movimiento en curso ('doing'). */
  readonly mPhase = signal<'intro' | 'gap' | 'doing'>('intro');
  readonly stepIdx = signal(0);
  readonly paused = signal(false);
  private readonly endsAt = signal<number | null>(null);
  private readonly now = signal(Date.now());
  private pausedLeftMs = 0;
  private ticker: ReturnType<typeof setInterval> | null = null;
  readonly announcement = signal('');
  readonly done = signal<'hecha' | 'omitida'>('hecha');
  readonly fitApplied = signal<{ minutes: number; result: FitResult } | null>(null);
  /** Minutos de entrenamiento que se muestran: los del día recortado si se aplicó un ajuste. */
  readonly shownMinutes = computed(() => this.fitApplied()?.result.estimatedMinutes ?? this.trainingMinutes());
  readonly totalMinutes = computed(() => Math.round(this.shownMinutes() + this.mobility().minutes));
  /** Todos los movimientos del día, en orden, uno tras otro. */
  readonly steps = computed(() =>
    this.mobility().blocks.flatMap((b) => b.steps.map((st) => ({ ...st, blockTitle: b.title }))),
  );
  readonly step = computed(() => this.steps()[this.stepIdx()] ?? null);
  readonly isLastStep = computed(() => this.stepIdx() >= this.steps().length - 1);
  readonly dose = computed(() => parseMobilityDose(this.step()?.dose ?? ''));
  /** Segundos que faltan de la pausa o del movimiento por tiempo (null si no hay cuenta). */
  readonly timeLeft = computed<number | null>(() => {
    if (this.paused()) return Math.ceil(this.pausedLeftMs / 1000);
    const end = this.endsAt();
    return end === null ? null : Math.max(0, Math.ceil((end - this.now()) / 1000));
  });
  readonly preview = computed(() => (this.lessTime() ? this.fitFn()(this.minutes()) : null));

  setMinutes(v: unknown) {
    if (typeof v === 'number') this.minutes.set(v);
  }

  applyFit(result: FitResult) {
    this.fit.emit(result);
    this.fitApplied.set({ minutes: this.minutes(), result });
    this.lessTime.set(false);
  }

  undoFit() {
    this.fit.emit(null);
    this.fitApplied.set(null);
  }

  ngOnInit() {
    const at = this.resumeAt();
    if (at !== null && at >= 0 && at < this.steps().length) {
      this.stage.set('mobility');
      this.enterGap(at);
    }
  }

  ngOnDestroy() {
    this.stopTicker();
  }

  /** "3:05" o "45 s", como en el resto de la app. */
  fmtTime(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m ? `${m}:${String(s).padStart(2, '0')}` : `${s} s`;
  }

  startMobility() {
    this.enterGap(0);
  }

  /** Pausa corta antes de cada movimiento: muestra el que viene y empieza solo al terminar. */
  private enterGap(idx: number) {
    this.stepIdx.set(idx);
    this.mPhase.set('gap');
    this.paused.set(false);
    this.startCount(GAP_SECONDS);
    this.mobilityProgress.emit(idx);
    const st = this.step();
    if (st) this.announcement.set(`Movimiento ${idx + 1} de ${this.steps().length}: ${st.name}. ${this.dose().goal}.`);
  }

  /** Empieza el movimiento: por tiempo corre la cuenta regresiva, por repeticiones espera "Listo". */
  beginStep() {
    this.mPhase.set('doing');
    this.paused.set(false);
    const d = this.dose();
    if (d.kind === 'time') this.startCount(d.seconds);
    else this.endsAt.set(null);
    const st = this.step();
    this.announcement.set(`${st?.name ?? ''}. ${d.goal}.`);
  }

  /** Listo o Saltar este: pasa al siguiente movimiento, o termina si era el último. */
  nextStep() {
    if (this.isLastStep()) {
      this.finishMobility('hecha');
      return;
    }
    this.enterGap(this.stepIdx() + 1);
  }

  togglePause() {
    if (this.paused()) {
      this.paused.set(false);
      this.endsAt.set(Date.now() + this.pausedLeftMs);
      this.now.set(Date.now());
    } else {
      const end = this.endsAt();
      this.pausedLeftMs = end === null ? 0 : Math.max(0, end - Date.now());
      this.paused.set(true);
    }
  }

  omit() {
    this.endsAt.set(null);
    this.stage.set('omit');
  }

  /** Desde el aviso de omitir: vuelve al mismo movimiento (o al inicio si aún no empezaba). */
  backToMobility() {
    this.stage.set('mobility');
    if (this.mPhase() === 'intro') return;
    this.enterGap(this.stepIdx());
  }

  private startCount(seconds: number) {
    this.endsAt.set(Date.now() + seconds * 1000);
    this.now.set(Date.now());
    this.ticker ??= setInterval(() => this.tick(), 250);
  }

  private stopTicker() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  private tick() {
    this.now.set(Date.now());
    const end = this.endsAt();
    if (this.paused() || end === null || Date.now() < end) return;
    this.endsAt.set(null);
    if (this.mPhase() === 'gap') this.beginStep();
    else this.nextStep();
  }

  finishMobility(status: 'hecha' | 'omitida') {
    this.stopTicker();
    this.endsAt.set(null);
    this.done.set(status);
    this.stage.set('ready');
    this.mobilityProgress.emit(null);
  }

  begin() {
    this.ready.emit({ mobility: this.done(), availableMinutes: this.fitApplied()?.minutes ?? null });
  }
}
