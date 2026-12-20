import { Component, computed, input, output, signal } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonSelect } from '@ionic/angular/ion-select';
import { IonSelectOption } from '@ionic/angular/ion-select-option';

import type { MobilityPlan } from '../../../core/training/mobility';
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

/** Minutos que se ofrecen en "Hoy tengo menos tiempo". */
export const TIME_CHOICES = [30, 45, 60, 75, 90, 105] as const;

/**
 * Lo que pasa antes de ▶ Empezar: resumen del día con el tiempo real (movilidad incluida), opción de recortar si hoy hay
 * menos tiempo, movilidad guiada bloque a bloque y, por último, el botón grande. La movilidad no se salta de un toque:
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
          <p class="big">≈ {{ totalMinutes() }} min</p>
          <p class="hint">
            {{ shownMinutes() }} min de entrenamiento + ≈ {{ mobility().minutes }} min de movilidad. Entrenar bien vale
            más que entrenar rápido: no recortamos nada si no lo pides.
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
          <app-term-help term="serie"></app-term-help>
          <app-term-help term="descanso"></app-term-help>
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
            <p class="hint">
              Dinos cuántos minutos tienes en total (con la movilidad). Te mostramos qué se recorta y por qué, y tú
              decides.
            </p>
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
                  <p>Con {{ minutes() }} min te alcanza el día completo. No hay que recortar nada.</p>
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
                    <p class="warn">
                      Ni así cabe en {{ minutes() }} min: es lo mínimo que se puede dejar sin quedarse corto de trabajo.
                    </p>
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
        <p class="hint">
          Bloque {{ blockIdx() + 1 }} de {{ mobility().blocks.length }} ·
          <app-term-help term="movilidad" label="¿Para qué sirve?"></app-term-help>
        </p>
        @if (blockIdx() === 0) {
          <section class="box">
            @if (mobility().notice; as n) {
              <p class="notice" role="alert">
                <strong>{{ n }}</strong>
              </p>
            }
            <p>{{ mobility().intro.recommendation }}</p>
            <p class="hint">{{ mobility().intro.howToRead }}</p>
            <details class="pz-fold">
              <summary>Por qué todo es dinámico y no son estiramientos largos</summary>
              <p>{{ mobility().intro.risk }}</p>
            </details>
          </section>
        }
        @if (block(); as b) {
          <section class="box" [attr.aria-label]="b.title">
            <h2>
              {{ b.title }} <small>({{ b.minutesLabel }})</small>
            </h2>
            <ol class="steps">
              @for (s of b.steps; track s.n) {
                <li>
                  <strong>{{ s.name }}</strong> · <span class="dose">{{ s.dose }}</span>
                  <span class="note">{{ s.note }}</span>
                  @if (s.caution) {
                    <span class="caution">{{ s.caution }}</span>
                  }
                </li>
              }
            </ol>
          </section>
        }
        @if (isLastBlock()) {
          <section class="box">
            <h2>Antes del primer ejercicio fuerte</h2>
            <p>{{ mobility().approachSets.text }}</p>
            <app-term-help term="aproximacion"></app-term-help>
            <h2>Reglas</h2>
            <ul>
              @for (r of mobility().rules; track r) {
                <li>{{ r }}</li>
              }
            </ul>
            <details class="pz-fold">
              <summary>Qué tan seguros estamos de esto</summary>
              <ul>
                @for (c of mobility().evidence.confidence; track c) {
                  <li>{{ c }}</li>
                }
              </ul>
            </details>
          </section>
        }
        <div class="nav">
          <ion-button fill="outline" [disabled]="blockIdx() === 0" (click)="blockIdx.set(blockIdx() - 1)"
            >Bloque anterior</ion-button
          >
          @if (isLastBlock()) {
            <ion-button (click)="finishMobility('hecha')">Terminé la movilidad</ion-button>
          } @else {
            <ion-button (click)="blockIdx.set(blockIdx() + 1)">Siguiente bloque</ion-button>
          }
        </div>
        <ion-button fill="clear" (click)="stage.set('omit')">Omitir la movilidad</ion-button>
      }

      @case ('omit') {
        <h1 class="title">¿Omitir la movilidad?</h1>
        <section class="box" role="alert">
          <p>
            La movilidad prepara tus articulaciones y baja el riesgo de molestias en el entrenamiento. Es lo que más
            ayuda a que hoy salga bien.
          </p>
          <p>Si la omites, queda registrado y entrenas bajo tu responsabilidad.</p>
        </section>
        <ion-button expand="block" fill="outline" (click)="finishMobility('omitida')"
          >Omito la movilidad bajo mi responsabilidad</ion-button
        >
        <ion-button expand="block" class="main" (click)="stage.set('mobility')">Volver a la movilidad</ion-button>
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
export class PrestartComponent {
  readonly dayName = input('');
  readonly rows = input.required<PrestartRow[]>();
  /** Minutos estimados del entrenamiento (sin movilidad). */
  readonly trainingMinutes = input.required<number>();
  readonly mobility = input.required<MobilityPlan>();
  /** Calcula qué se recortaría para caber en N minutos (no cambia nada hasta que se aplica). */
  readonly fitFn = input.required<(minutes: number) => FitResult | null>();
  /** Aplica (o deshace, con null) el recorte en el día. */
  readonly fit = output<FitResult | null>();
  readonly ready = output<PrestartDone>();

  readonly choices = TIME_CHOICES;
  readonly stage = signal<Stage>('summary');
  readonly lessTime = signal(false);
  readonly minutes = signal<number>(60);
  readonly blockIdx = signal(0);
  readonly done = signal<'hecha' | 'omitida'>('hecha');
  readonly fitApplied = signal<{ minutes: number; result: FitResult } | null>(null);
  /** Minutos de entrenamiento que se muestran: los del día recortado si se aplicó un ajuste. */
  readonly shownMinutes = computed(() => this.fitApplied()?.result.estimatedMinutes ?? this.trainingMinutes());
  readonly totalMinutes = computed(() => Math.round(this.shownMinutes() + this.mobility().minutes));
  readonly block = computed(() => this.mobility().blocks[this.blockIdx()] ?? null);
  readonly isLastBlock = computed(() => this.blockIdx() >= this.mobility().blocks.length - 1);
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

  finishMobility(status: 'hecha' | 'omitida') {
    this.done.set(status);
    this.stage.set('ready');
  }

  begin() {
    this.ready.emit({ mobility: this.done(), availableMinutes: this.fitApplied()?.minutes ?? null });
  }
}
