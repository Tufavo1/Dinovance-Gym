import { Component, computed, effect, inject, input, signal, type OnDestroy, type OnInit } from '@angular/core';
import { Router } from '@angular/router';
import {
  AlertController,
  IonButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonProgressBar,
  IonSpinner,
  IonModal,
  IonTextarea,
  ToastController,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  add,
  alertCircleOutline,
  arrowForwardOutline,
  barbellOutline,
  checkmark,
  checkmarkCircleOutline,
  chevronBack,
  chevronForward,
  close,
  flagOutline,
  happy,
  happyOutline,
  locationOutline,
  pause,
  play,
  remove,
  removeCircleOutline,
  sad,
  sadOutline,
  swapHorizontal,
} from 'ionicons/icons';

import { ExerciseService } from '../../core/exercise.service';
import { DraftService } from '../../core/drafts.service';
import type { Exercise } from '../../core/models';
import { ProfileService } from '../../core/profile.service';
import { buildAthleteProfile } from '../../core/routine/athlete-profile';
import { ExerciseFactsComponent } from '../../shared/exercise-facts.component';
import { exerciseName } from '../../core/routine/exercise-names';
import {
  RoutineService,
  ageFrom,
  type StoredDay,
  type StoredExercise,
  type StoredRoutine,
  type SwapReason,
} from '../../core/routine.service';
import type { Alternative } from '../../core/routine/generator';
import { BODY_AREA_OPTIONS } from '../../core/models';
import { AdaptationService } from '../../core/adaptation.service';
import type { IncompleteReason } from '../../core/adaptation/analyze';
import type { PlannedExercise } from '../../core/engine/session-plan';
import type { SetSpec } from '../../core/prescription/set-plan';
import { ProgressionService } from '../../core/progression.service';
import {
  formatLoad,
  harderDirection,
  nextAvailableLoad,
  toKg,
  type LoadSettings,
} from '../../core/progression/load-units';
import type { ExerciseSession } from '../../core/progression/progression';
import { adviseSession, type SessionAdvice } from '../../core/progression/session-advice';
import type { LoadAthlete } from '../../core/training/load-advisor';
import { rpeFromRir, sessionMetrics } from '../../core/training/strength-math';
import { clock, exerciseTimes, secondsBetween } from '../../core/training/session-time';
import { setupCues, techniqueCues } from '../../core/training/technique';
import {
  WorkoutRejectedError,
  WorkoutService,
  type EndReason,
  type SessionSetPayload,
} from '../../core/workout.service';
import { ActionBarComponent } from './parts/action-bar.component';
import { RestPanelComponent } from './parts/rest-panel.component';
import { RirPickerComponent } from './parts/rir-picker.component';
import { ExerciseRatingComponent } from './parts/exercise-rating.component';
import { SetEntryComponent } from './parts/set-entry.component';
import { TimedSetComponent } from './parts/timed-set.component';
import { DiscomfortIntensityComponent } from './parts/discomfort-intensity.component';
import { EngineNotesComponent } from './parts/engine-notes.component';
import { ShortfallAskComponent } from './parts/shortfall-ask.component';
import { HelpButtonComponent } from '../../shared/help-button.component';
import { LoadInputComponent } from '../../shared/load-input.component';
import { LoadSettingsModalComponent } from '../../shared/load-settings-modal.component';
import { beep, buzz } from '../../shared/sound';

type Phase = 'loading' | 'error' | 'exercise' | 'set' | 'timed' | 'rir' | 'rest' | 'finish' | 'done';

/** Estado del entrenamiento en curso: se guarda en el teléfono para poder retomarlo. */
interface Draft {
  dayId: string;
  startedAt: string;
  index: number;
  setNumber: number;
  phase: Phase;
  sets: SessionSetPayload[];
  weights: Record<string, number | null>;
  /** Identificador del entrenamiento: reenviarlo no lo duplica. */
  clientId?: string;
  /** La serie en curso ya está registrada y falta el RIR (o la calificación del ejercicio). */
  rirPending?: boolean;
}

/** Sin datos propios: no se propone carga ni se pide. */
const NO_ADVICE: SessionAdvice = {
  settings: {
    unit: 'kg',
    unitLabel: null,
    kind: 'corporal',
    minIncrement: null,
    scaleMin: null,
    scaleMax: null,
    startLoad: null,
    machineName: null,
  },
  configured: false,
  loadable: false,
  mode: 'corporal',
  suggested: null,
  basis: 'ninguna',
  reference: null,
  step: null,
  reason: '',
  nextGoal: '',
  progression: null,
};

const SCALE_5 = [1, 2, 3, 4, 5];

const RIR_OPTIONS = [
  { rir: 0, label: '0', text: 'No podía ni una más', rpe: 'RPE 10' },
  { rir: 1, label: '1', text: 'Me quedaba 1', rpe: 'RPE 9' },
  { rir: 2, label: '2', text: 'Me quedaban 2', rpe: 'RPE 8' },
  { rir: 3, label: '3', text: 'Me quedaban 3', rpe: 'RPE 7' },
  { rir: 4, label: '4+', text: 'Me sobraban 4 o más', rpe: 'RPE 6 o menos' },
];

/** sRPE de Foster (esfuerzo de toda la sesión). */
const SRPE_LABELS: Record<number, string> = {
  1: 'Muy suave',
  2: 'Muy suave',
  3: 'Suave',
  4: 'Suave',
  5: 'Moderado',
  6: 'Moderado',
  7: 'Duro',
  8: 'Duro',
  9: 'Muy duro',
  10: 'Máximo',
};

const GUIDE_OPTIONS = [
  { value: 1, icon: 'sad', label: 'Mala' },
  { value: 2, icon: 'sad-outline', label: 'Regular' },
  { value: 3, icon: 'remove-circle-outline', label: 'Normal' },
  { value: 4, icon: 'happy-outline', label: 'Buena' },
  { value: 5, icon: 'happy', label: 'Excelente' },
];

@Component({
  selector: 'app-workout',
  imports: [
    ExerciseFactsComponent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonFooter,
    IonProgressBar,
    IonSpinner,
    IonModal,
    IonTextarea,
    HelpButtonComponent,
    LoadInputComponent,
    LoadSettingsModalComponent,
    ActionBarComponent,
    DiscomfortIntensityComponent,
    EngineNotesComponent,
    ShortfallAskComponent,
    TimedSetComponent,
    SetEntryComponent,
    RestPanelComponent,
    RirPickerComponent,
    ExerciseRatingComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-button (click)="exit()" aria-label="Salir del entrenamiento">
            <ion-icon slot="icon-only" name="close"></ion-icon>
          </ion-button>
        </ion-buttons>
        <ion-title
          ><span class="t-long">{{ title() }}</span
          ><span class="t-short" aria-hidden="true">{{ shortTitle() }}</span></ion-title
        >
        <ion-buttons slot="end">
          @if (canPause()) {
            <ion-button (click)="pauseWorkout()" aria-label="Pausar entrenamiento">
              <ion-icon slot="start" name="pause"></ion-icon><span class="pause-label">Pausar</span>
            </ion-button>
          }
          <app-help-button></app-help-button>
        </ion-buttons>
      </ion-toolbar>
      <ion-progress-bar [value]="progressValue()"></ion-progress-bar>
    </ion-header>

    <ion-content>
      <div class="page">
        @if (showClocks()) {
          <div class="clock-bar">
            <span
              >⏱ Este ejercicio <strong>{{ clock(exerciseElapsed()) }}</strong></span
            >
            @if (phase() === 'set' || phase() === 'timed') {
              <span
                >Serie <strong>{{ clock(setElapsed()) }}</strong></span
              >
            }
          </div>
        }
        @switch (phase()) {
          @case ('loading') {
            <div class="center"><ion-spinner></ion-spinner></div>
          }
          @case ('error') {
            <p class="hint">{{ error() }}</p>
            <ion-button expand="block" (click)="init()">Reintentar</ion-button>
          }

          <!-- 1. Presentación del ejercicio: objetivo, cómo colocarse, cómo hacerlo y peso -->
          @case ('exercise') {
            @if (current(); as c) {
              <figure class="media">
                @if (frame(); as src) {
                  <img [src]="src" [alt]="c.name" />
                } @else {
                  <div class="no-img">Sin imagen</div>
                }
              </figure>
              <h1 class="ex-name">{{ c.name }}</h1>
              <ion-button fill="clear" size="small" class="swap-btn" (click)="openSwap()">
                <ion-icon slot="start" name="swap-horizontal"></ion-icon> No me gusta, cambiar ejercicio
              </ion-button>

              <section class="goal">
                <p class="goal-title"><ion-icon name="flag-outline" aria-hidden="true"></ion-icon> Tu objetivo</p>
                @for (line of c.objective; track line) {
                  <p class="goal-line">{{ line }}</p>
                }
              </section>

              <app-exercise-facts [exercise]="c.ex"></app-exercise-facts>

              <p class="block-title"><ion-icon name="location-outline" aria-hidden="true"></ion-icon> Cómo colocarte</p>
              <ul class="cues">
                @for (cue of c.setup; track cue) {
                  <li>{{ cue }}</li>
                }
              </ul>

              <p class="block-title">
                <ion-icon name="checkmark-circle-outline" aria-hidden="true"></ion-icon> Cómo hacerlo
              </p>
              <ul class="cues">
                @for (cue of c.cues; track cue) {
                  <li>{{ cue }}</li>
                }
              </ul>

              @if (c.item.rationale) {
                <details class="why">
                  <summary>¿Por qué este ejercicio?</summary>
                  <p>{{ c.item.rationale }}</p>
                </details>
              }

              @if (c.planned; as p) {
                <app-engine-notes
                  [explanation]="p.explanation"
                  [progressionBlocked]="p.progression_blocked"
                  [swapSuggested]="p.swap_suggested"
                  (swap)="openSwap()"
                ></app-engine-notes>
              }

              @if (c.advice.loadable) {
                <section class="load">
                  <app-load-input
                    [value]="weight()"
                    [settings]="c.advice.settings"
                    [step]="c.advice.step"
                    (valueChange)="weight.set($event)"
                    (configure)="settingsOpen.set(true)"
                  ></app-load-input>
                  <p class="hint">
                    @if (c.advice.suggested !== null) {
                      Propuesta: <strong>{{ loadText(c.advice.suggested, c.advice.settings) }}</strong
                      >.
                    }
                    {{ c.advice.reason }}
                  </p>
                  @if (c.advice.nextGoal) {
                    <p class="hint"><strong>Hoy:</strong> {{ c.advice.nextGoal }}</p>
                  }
                  @if (c.advice.reference) {
                    <p class="hint ref">{{ c.advice.reference }}</p>
                  }
                  @if (c.advice.settings.kind === 'asistido') {
                    <p class="hint">Más asistencia = más fácil.</p>
                  }
                  <p class="hint">Tú decides la carga: se guarda exactamente lo que registres.</p>
                </section>
              } @else if (c.advice.reason) {
                <p class="hint">{{ c.advice.reason }}</p>
                <button type="button" class="link" (click)="settingsOpen.set(true)">
                  ¿Usas lastre o asistencia? Configurar carga
                </button>
              }

              @if (doneSetsFor(c.item.exercise_id); as done) {
                <p class="todo">
                  <ion-icon name="checkmark" aria-hidden="true"></ion-icon> Ya hiciste {{ done }} de
                  {{ c.totalSets }} series de este ejercicio.
                  {{
                    done >= c.totalSets
                      ? 'Puedes hacer una serie extra o pasar al siguiente.'
                      : 'Toca Continuar para seguir.'
                  }}
                </p>
              } @else {
                <p class="todo">
                  <ion-icon name="arrow-forward-outline" aria-hidden="true"></ion-icon> Colócate, prepara el peso y toca
                  <strong>Empezar</strong>. Con las flechas cambias de ejercicio.
                </p>
              }
            }
          }

          <!-- 2. Serie en curso: qué hacer, con qué peso y cuántas repeticiones -->
          @case ('set') {
            @if (current(); as c) {
              <app-set-entry
                [name]="c.name"
                [frame]="frame()"
                [title]="setTitle()"
                [showRir]="step()?.spec?.kind !== 'aproximacion'"
                [repsText]="step() ? repsOf(step()!.spec.reps) : repsWords(c.item)"
                [withLoad]="
                  weight() !== null && c.advice.loadable ? ' con ' + loadText(weight(), c.advice.settings) : ''
                "
                [target]="target"
                [loadable]="c.advice.loadable"
                [weight]="weight()"
                [settings]="c.advice.settings"
                [step]="c.advice.step"
                [reps]="reps()"
                (weightChange)="weight.set($event)"
                (configure)="settingsOpen.set(true)"
                (bump)="bumpReps($event)"
              ></app-set-entry>
            }
          }

          <!-- 2b. Ejercicios por tiempo (estiramientos, plancha, cardio) -->
          @case ('timed') {
            @if (current(); as c) {
              <app-timed-set
                [name]="c.name"
                [frame]="frame()"
                [setNumber]="setNumber()"
                [totalSets]="c.item.sets"
                [objective]="c.objective"
                [timeText]="timerLeft() === null ? fmt(c.seconds) : fmt(timerLeft()!)"
                [running]="timerLeft() !== null"
                (start)="startTimedWithCountdown(c.seconds)"
              ></app-timed-set>
            }
          }

          <!-- 3. RIR de la serie (la "calificación" de cuánto costó) -->
          @case ('rir') {
            @if (current(); as c) {
              @if (shortfallPending()) {
                <app-shortfall-ask
                  (chosen)="answerShortfall($event)"
                  (skipped)="answerShortfall(null)"
                ></app-shortfall-ask>
              } @else if (rirChosen() === null) {
                <app-rir-picker
                  [options]="rirOptions"
                  [target]="target"
                  [context]="setTitle()"
                  (chosen)="chooseRir($event)"
                ></app-rir-picker>
              } @else {
                <app-exercise-rating
                  [feedback]="exerciseFeedback()"
                  [scale]="srpeScale"
                  [rating]="ratingFor(c.item.exercise_id)"
                  [next]="nextItem()"
                  (rate)="rate(c.item.exercise_id, $event)"
                  (swap)="openSwap()"
                ></app-exercise-rating>
              }
            }
          }

          <!-- 4. Descanso entre series -->
          @case ('rest') {
            <app-rest-panel
              [timeText]="fmt(timerLeft() ?? 0)"
              [setNumber]="setNumber()"
              [totalSets]="current()?.totalSets"
              [nextTitle]="step()?.title ?? null"
              [reason]="restReason()"
              [loadText]="restLoadText()"
              [suggestion]="suggestion()"
              (useSuggestion)="applySuggestion()"
              (more)="addRest($event)"
              (skip)="endRest()"
            ></app-rest-panel>
          }

          <!-- 5. Fin del día: esfuerzo y opinión de la guía -->
          @case ('finish') {
            <h1 class="center-text">{{ incomplete() ? 'Fin del día' : '¡Terminaste!' }}</h1>
            @if (incomplete()) {
              <p class="done-note">Hiciste {{ exercisesDone() }} de {{ items().length }} ejercicios.</p>
              <p class="q">¿Por qué terminaste antes? (puedes elegir varios)</p>
              <p class="hint">Con esto ajustamos tus próximas rutinas.</p>
              <div class="reasons">
                @for (r of endReasonOptions; track r.value) {
                  <button class="reason" [class.on]="endReasons().includes(r.value)" (click)="toggleEndReason(r.value)">
                    {{ r.label }}
                  </button>
                }
              </div>
              @if (endReasons().includes('otro') || endReasons().length > 0) {
                <ion-textarea
                  label="Cuéntanos más (opcional)"
                  labelPlacement="floating"
                  fill="outline"
                  [maxlength]="300"
                  [autoGrow]="true"
                  [value]="endNote()"
                  (ionInput)="endNote.set($event.detail.value ?? '')"
                ></ion-textarea>
              }
              <ion-button expand="block" fill="clear" (click)="keepTraining()"
                >Me equivoqué, seguir entrenando</ion-button
              >
            }
            <p class="q">¿Qué tan duro fue el entrenamiento de hoy?</p>
            <p class="hint">1 = muy suave, como caminar · 10 = lo más duro que puedes.</p>
            <div class="scale">
              @for (n of srpeScale; track n) {
                <button class="dot" [class.on]="sessionRpe() === n" (click)="sessionRpe.set(n)">{{ n }}</button>
              }
            </div>
            <p class="hint center-text">{{ sessionRpe() ? srpeLabel(sessionRpe()!) : '' }}</p>

            <p class="q">¿Cómo llegaste hoy? (recuperación)</p>
            <p class="hint">1 = muy cansado/a o adolorido/a · 5 = totalmente recuperado/a. Opcional.</p>
            <div class="scale">
              @for (n of scale5; track n) {
                <button
                  class="dot"
                  [class.on]="readiness() === n"
                  (click)="readiness.set(readiness() === n ? null : n)"
                >
                  {{ n }}
                </button>
              }
            </div>
            <p class="q">¿Qué tan fatigado/a quedaste?</p>
            <p class="hint">1 = nada · 5 = agotado/a. Opcional.</p>
            <div class="scale">
              @for (n of scale5; track n) {
                <button class="dot" [class.on]="fatigue() === n" (click)="fatigue.set(fatigue() === n ? null : n)">
                  {{ n }}
                </button>
              }
            </div>
            <p class="q">¿Sentiste dolor o molestia en alguna zona?</p>
            <p class="hint">Si no marcas nada, no se asume nada. Con molestias no se recomiendan aumentos de carga.</p>
            <div class="reasons">
              @for (a of bodyAreas; track a.value) {
                <button class="reason" [class.on]="discomfort().includes(a.value)" (click)="toggleDiscomfort(a.value)">
                  {{ a.label }}
                </button>
              }
            </div>
            @if (discomfort().length > 0) {
              <app-discomfort-intensity
                [value]="discomfortScore()"
                (picked)="setDiscomfortScore($event)"
              ></app-discomfort-intensity>
              <ion-textarea
                label="¿Qué sentiste? (opcional)"
                labelPlacement="floating"
                fill="outline"
                [maxlength]="300"
                [autoGrow]="true"
                [value]="discomfortNote()"
                (ionInput)="discomfortNote.set($event.detail.value ?? '')"
              ></ion-textarea>
            }

            <p class="q">¿Te sirvió la guía de hoy?</p>
            <p class="hint">Las indicaciones, el peso recomendado y el orden de los ejercicios.</p>
            <div class="grid5">
              @for (g of guideOptions; track g.value) {
                <button class="pick" [class.on]="guideRating() === g.value" (click)="guideRating.set(g.value)">
                  <ion-icon class="pick-main" [name]="g.icon" aria-hidden="true"></ion-icon>
                  <span class="pick-sub">{{ g.label }}</span>
                </button>
              }
            </div>
            <ion-textarea
              class="ion-margin-top"
              label="¿Algo que mejorar? (opcional)"
              labelPlacement="floating"
              fill="outline"
              [maxlength]="300"
              [autoGrow]="true"
              [value]="feedback()"
              (ionInput)="feedback.set($event.detail.value ?? '')"
            ></ion-textarea>
            <p class="todo">
              <ion-icon name="arrow-forward-outline" aria-hidden="true"></ion-icon> Toca <strong>Guardar</strong>: así
              mejoramos tu próxima rutina.
            </p>
          }

          <!-- 6. Resumen: cada número con su explicación -->
          @case ('done') {
            <h1 class="center-text">¡Buen trabajo!</h1>
            @if (incomplete()) {
              <p class="done-note">Hiciste {{ exercisesDone() }} de {{ items().length }} ejercicios. ¡Igual suma!</p>
            }
            <div class="stats">
              <div>
                <strong>{{ summary().minutes }} min</strong>
                <span>de entrenamiento</span>
              </div>
              <div>
                <strong>{{ summary().effectiveSets }}</strong>
                <span>series efectivas</span>
                <small>Hechas cerca de tu límite (te quedaban 3 o menos). Son las que más te hacen progresar.</small>
              </div>
              <div>
                <strong>{{ summary().tonnage }} kg</strong>
                <span>movidos</span>
                <small
                  >Peso × repeticiones de todo el día. Si sube con las semanas, progresas.
                  @if (summary().nonMassSets > 0) {
                    No incluye {{ summary().nonMassSets }} series registradas en niveles o placas: no tienen
                    equivalencia en kilos.
                  }
                </small>
              </div>
              @if (sessionRpe(); as r) {
                <div>
                  <strong>{{ r }}/10</strong>
                  <span>esfuerzo: {{ srpeLabel(r).toLowerCase() }}</span>
                  <small>Cómo sentiste el día completo.</small>
                </div>
              }
            </div>
            @if (summary().times.length > 0) {
              <p class="block-title">⏱ Tiempo por ejercicio</p>
              <div class="times">
                @for (t of summary().times; track t.exercise_id) {
                  <div class="time-row">
                    <div>
                      <strong>{{ t.name }}</strong>
                      <small>{{ t.sets }} series · trabajo {{ clock(t.workS) }} · descanso {{ clock(t.restS) }}</small>
                    </div>
                    <span class="time-total">{{ clock(t.totalS) }}</span>
                  </div>
                }
              </div>
            }
            <p class="hint center-text">
              {{
                saved() === 'pending'
                  ? 'Sin conexión: lo guardamos en tu teléfono y se enviará solo.'
                  : 'Guardado. La próxima recomendación saldrá de estos registros; nunca se modifican solos.'
              }}
            </p>
          }
        }
      </div>
    </ion-content>

    <!-- Cuenta regresiva a pantalla completa: 3, 2, 1, ¡Vamos! -->
    @if (countdown() !== null) {
      <div class="countdown" role="status" aria-live="assertive">
        @if (frame(); as src) {
          <figure class="cd-media"><img [src]="src" [alt]="current()?.name ?? ''" /></figure>
          <p class="cd-name">{{ current()?.name }}</p>
        }
        @if (countdown() === 0) {
          <span class="cd-num go">¡Vamos!</span>
        } @else {
          <span class="cd-sub">Prepárate</span>
          @let n = countdown();
          <span class="cd-num">{{ n }}</span>
        }
      </div>
    }

    <!-- Pausa: congela todos los cronómetros -->
    @if (paused()) {
      <div class="paused" role="dialog" aria-label="Entrenamiento en pausa">
        <p class="paused-icon">⏸</p>
        <h2>Entrenamiento en pausa</h2>
        <p>Los cronómetros están detenidos. Tómate tu tiempo.</p>
        <p class="paused-time">{{ clock(pausedElapsed()) }}</p>
        <ion-button size="large" color="light" (click)="resumeWorkout()">
          <ion-icon slot="start" name="play"></ion-icon> Reanudar
        </ion-button>
        <ion-button fill="outline" color="light" (click)="askEndDay()">Terminar el día</ion-button>
        <ion-button fill="clear" color="light" (click)="exit()">Salir y seguir después</ion-button>
      </div>
    }

    <!-- Cambiar ejercicio: alternativas seguras del mismo músculo -->
    <ion-modal
      [isOpen]="swapOpen()"
      (didDismiss)="swapOpen.set(false)"
      [initialBreakpoint]="0.9"
      [breakpoints]="[0, 0.9, 1]"
    >
      <ng-template>
        <ion-content class="ion-padding">
          <h2 class="sheet-title">Cambiar {{ current()?.name }}</h2>
          <p class="hint">¿Por qué? (así no te lo volvemos a proponer)</p>
          <div class="reasons">
            @for (r of swapReasons; track r.value) {
              <button class="reason" [class.on]="swapReason() === r.value" (click)="swapReason.set(r.value)">
                {{ r.label }}
              </button>
            }
          </div>
          @if (alternativesLoading()) {
            <div class="center"><ion-spinner></ion-spinner></div>
          } @else if (alternatives().length === 0) {
            <p>
              No hay en el catálogo otro ejercicio equivalente (mismo músculo principal y mismo patrón de movimiento)
              que puedas hacer con tu equipamiento y limitaciones. No te ofrecemos uno "parecido": pide ayuda al
              profesor de sala.
            </p>
          } @else {
            <p class="block-title">Elige uno equivalente (mismo músculo y mismo movimiento):</p>
            @for (a of alternatives(); track a.exercise.id) {
              <button class="alt" [disabled]="swapping()" (click)="chooseAlternative(a)">
                @if (catalogImage(a); as img) {
                  <img [src]="img" alt="" />
                }
                <span>
                  <strong>{{ altName(a) }}</strong>
                  <small>{{ a.item.sets }} × {{ repsText(a.item) }} · {{ equipmentLabel(a) }}</small>
                  @if (a.why) {
                    <small class="alt-why">Equivalente por: {{ a.why }}</small>
                  }
                </span>
              </button>
            }
          }
          <ion-button expand="block" fill="clear" (click)="swapOpen.set(false)">Cancelar</ion-button>
        </ion-content>
      </ng-template>
    </ion-modal>

    <app-load-settings-modal
      [open]="settingsOpen()"
      [exerciseName]="current()?.name ?? ''"
      [settings]="current()?.advice?.settings ?? noAdvice.settings"
      (saved)="saveLoadSettings($event)"
      (closed)="settingsOpen.set(false)"
    ></app-load-settings-modal>

    <!-- Barra inferior: anterior · acción principal · siguiente (Ley de Fitts) -->
    @if (primaryAction() || showNav()) {
      <ion-footer>
        <ion-toolbar>
          <app-action-bar
            [action]="primaryAction()"
            [showNav]="showNav()"
            [atStart]="index() === 0"
            [locked]="countdown() !== null"
            [idleText]="phase() === 'rest' ? 'Descansando…' : 'Elige una opción'"
            [saveError]="phase() === 'finish' ? saveError() : null"
            (previous)="goTo(index() - 1)"
            (next)="goNext()"
          ></app-action-bar>
        </ion-toolbar>
      </ion-footer>
    }
  `,
  styles: `
    .center {
      display: flex;
      justify-content: center;
      padding: 48px 0;
    }
    .t-short {
      display: none;
    }
    @media (max-width: 360px) {
      .pause-label {
        display: none;
      }
      /* El título completo sigue leyéndose (solo oculto a la vista); se muestra el abreviado. */
      .t-long {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      .t-short {
        display: inline;
      }
    }
    .center-text {
      text-align: center;
    }
    .media {
      margin: 0 0 12px;
      background: #fff;
      border-radius: 16px;
      overflow: hidden;
      aspect-ratio: 4 / 3;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .media.small {
      aspect-ratio: 16 / 9;
    }
    .media img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .no-img {
      color: var(--ion-color-medium);
    }
    .ex-name {
      font-size: 1.4rem;
      margin: 4px 0 8px;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 8px;
    }
    .chip {
      background: var(--ion-color-light);
      color: var(--ion-color-dark);
      border: 0;
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 0.9rem;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .info {
      font-size: 0.85rem;
      background: var(--ion-color-light);
      padding: 10px 12px;
      border-radius: 12px;
    }
    .cues {
      padding-left: 18px;
      margin: 8px 0 16px;
    }
    .cues li {
      margin: 4px 0;
    }
    .why {
      margin: 8px 0;
      font-size: 0.9rem;
    }
    .why summary {
      color: var(--ion-color-primary);
      min-height: 44px;
      display: flex;
      align-items: center;
      cursor: pointer;
    }
    .why p {
      margin: 0 0 8px;
    }
    .ref {
      font-style: italic;
    }
    .link {
      background: transparent;
      border: 0;
      padding: 0;
      min-height: 44px;
      color: var(--ion-color-primary);
      text-align: left;
    }
    .alt-why {
      display: block;
      opacity: 0.85;
    }
    .load {
      border-top: 1px solid var(--ion-color-light);
      padding-top: 12px;
    }
    .mini {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .mini img {
      width: 64px;
      height: 48px;
      object-fit: contain;
      background: #fff;
      border-radius: 8px;
    }
    .big {
      text-align: center;
      font-size: 1.5rem;
      margin: 20px 0 6px;
    }
    .timer {
      text-align: center;
      font-size: 4rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      margin: 16px 0;
    }
    .grid5 {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 8px;
      margin: 16px 0;
    }
    .pick {
      border: 2px solid var(--ion-color-light-shade);
      background: var(--ion-background-color, #fff);
      color: inherit;
      border-radius: 14px;
      min-height: 72px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
    }
    .pick.on,
    .dot.on {
      border-color: var(--ion-color-primary);
      background: var(--ion-color-primary);
      color: var(--ion-color-primary-contrast);
    }
    .pick-main {
      font-size: 1.5rem;
      font-weight: 700;
    }
    .pick-sub {
      font-size: 0.7rem;
    }
    .q {
      font-weight: 600;
      margin: 24px 0 8px;
    }
    .scale {
      display: grid;
      grid-template-columns: repeat(10, 1fr);
      gap: 4px;
    }
    .dot {
      border: 2px solid var(--ion-color-light-shade);
      background: transparent;
      color: inherit;
      border-radius: 10px;
      min-height: 44px;
      font-weight: 700;
    }
    .stats {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin: 20px 0;
    }
    .stats div {
      background: var(--ion-color-light);
      border-radius: 14px;
      padding: 14px;
      text-align: center;
      display: flex;
      flex-direction: column;
    }
    .stats strong {
      font-size: 1.6rem;
    }
    .goal {
      background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
      border: 2px solid var(--ion-color-primary);
      border-radius: 16px;
      padding: 12px 16px;
      margin: 12px 0 16px;
    }
    .goal-title {
      font-weight: 700;
      font-size: 1.05rem;
      margin: 0 0 6px;
    }
    .goal-line {
      font-size: 1.05rem;
      margin: 4px 0;
      line-height: 1.35;
    }
    .goal-line.strong {
      font-size: 1.2rem;
      font-weight: 700;
    }
    .block-title {
      font-weight: 700;
      margin: 16px 0 4px;
    }
    .todo {
      margin: 20px 0 8px;
      padding: 10px 12px;
      border-radius: 12px;
      background: var(--ion-color-light);
      text-align: center;
    }
    .stats small {
      display: block;
      margin-top: 6px;
      font-size: 0.75rem;
      color: var(--ion-color-medium);
      line-height: 1.3;
    }
    .swap-btn {
      margin: -4px 0 4px -8px;
      font-size: 0.85rem;
    }
    .cd-media {
      width: min(80vw, 360px);
      aspect-ratio: 4 / 3;
      margin: 0 0 8px;
      background: #fff;
      border-radius: 16px;
      overflow: hidden;
    }
    .cd-media img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .cd-name {
      font-size: 1.2rem;
      font-weight: 700;
      margin: 0 0 8px;
      text-align: center;
    }
    .paused {
      position: fixed;
      inset: 0;
      z-index: 10000;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 24px;
      text-align: center;
      background: var(--ion-color-dark);
      color: var(--ion-color-dark-contrast);
    }
    .paused-icon {
      font-size: 4rem;
      margin: 0;
    }
    .paused-time {
      font-size: 2.5rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .sheet-title {
      margin-top: 8px;
    }
    .reasons {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 8px;
    }
    .reason {
      border: 2px solid var(--ion-color-light-shade);
      background: transparent;
      color: inherit;
      border-radius: 999px;
      padding: 8px 14px;
      min-height: 44px;
    }
    .reason.on {
      border-color: var(--ion-color-primary);
      background: var(--ion-color-primary);
      color: var(--ion-color-primary-contrast);
    }
    .alt {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-height: 72px;
      margin: 8px 0;
      padding: 8px;
      border: 2px solid var(--ion-color-light-shade);
      border-radius: 14px;
      background: transparent;
      color: inherit;
      text-align: left;
    }
    .alt img {
      width: 72px;
      height: 54px;
      object-fit: contain;
      background: #fff;
      border-radius: 8px;
    }
    .alt small {
      display: block;
      color: var(--ion-color-medium);
    }
    .clock-bar {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      margin-bottom: 8px;
      border-radius: 12px;
      background: var(--ion-color-light);
      font-variant-numeric: tabular-nums;
    }
    .countdown {
      position: fixed;
      inset: 0;
      z-index: 10000;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      background: var(--ion-color-primary);
      color: var(--ion-color-primary-contrast);
    }
    .cd-num {
      font-size: 9rem;
      font-weight: 800;
      line-height: 1;
      animation: pop 1s ease-out;
    }
    .cd-num.go {
      font-size: 4.5rem;
    }
    .cd-sub {
      font-size: 1.4rem;
      margin-bottom: 12px;
    }
    @keyframes pop {
      from {
        transform: scale(1.4);
        opacity: 0.4;
      }
      to {
        transform: scale(1);
        opacity: 1;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .cd-num {
        animation: none;
      }
    }
    .times {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .time-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 12px;
      background: var(--ion-color-light);
    }
    .time-row small {
      display: block;
      color: var(--ion-color-medium);
    }
    .time-total {
      font-size: 1.2rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .done-note {
      text-align: center;
      font-weight: 600;
    }
  `,
})
export class WorkoutPage implements OnInit, OnDestroy {
  /** Id del día de la rutina (ruta /entrenar/:dayId). */
  readonly dayId = input.required<string>();

  private readonly catalog = inject(ExerciseService);
  private readonly routines = inject(RoutineService);
  private readonly workouts = inject(WorkoutService);
  private readonly profiles = inject(ProfileService);
  private readonly progression = inject(ProgressionService);
  private readonly adaptation = inject(AdaptationService);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  /** Borrador del entrenamiento en curso, ligado a la persona con sesión al abrir la pantalla. */
  private readonly drafts = inject(DraftService).forCurrentUser();

  readonly rirOptions = RIR_OPTIONS;
  readonly guideOptions = GUIDE_OPTIONS;
  readonly srpeScale = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  readonly phase = signal<Phase>('loading');
  readonly error = signal('');
  readonly day = signal<StoredDay | null>(null);
  readonly index = signal(0);
  readonly setNumber = signal(1);
  readonly weight = signal<number | null>(null);
  readonly reps = signal(10);
  readonly sets = signal<SessionSetPayload[]>([]);
  readonly weights = signal<Record<string, number | null>>({});
  readonly rirChosen = signal<number | null>(null);
  readonly timerEndsAt = signal<number | null>(null);
  /** Cuenta regresiva antes de empezar: 3, 2, 1 y 0 (= "¡Vamos!"). */
  readonly countdown = signal<number | null>(null);
  /** Momento en que empezó el ejercicio actual y la serie actual (ms). */
  readonly exerciseStartedAt = signal<number | null>(null);
  readonly setStartedAt = signal<number | null>(null);
  readonly clock = clock;
  /** Pausa: congela cronómetros; el tiempo en pausa no cuenta en las métricas. */
  readonly paused = signal(false);
  readonly pausedAt = signal<number | null>(null);
  private pausedTotalMs = 0;
  private pausedRemaining: number | null = null;
  /** Calificación 1-10 de cada ejercicio. */
  readonly ratings = signal<Record<string, number>>({});
  /** Cambio de ejercicio. */
  readonly swapOpen = signal(false);
  readonly swapReason = signal<SwapReason>('no_me_gusta');
  readonly alternatives = signal<Alternative[]>([]);
  readonly alternativesLoading = signal(false);
  readonly swapping = signal(false);
  readonly swapReasons: { value: SwapReason; label: string }[] = [
    { value: 'no_me_gusta', label: 'No me gusta' },
    { value: 'molestia', label: 'Me molesta o duele' },
    { value: 'no_hay_maquina', label: 'No hay máquina' },
    { value: 'muy_dificil', label: 'Muy difícil' },
  ];
  private routine: StoredRoutine | null = null;
  /** Terminar el día antes: motivos para mejorar las rutinas. */
  readonly endedEarly = signal(false);
  readonly endReasons = signal<EndReason[]>([]);
  readonly endNote = signal('');
  readonly endReasonOptions: { value: EndReason; label: string }[] = [
    { value: 'cansancio', label: 'Me cansé / sin energía' },
    { value: 'sin_tiempo', label: 'Me faltó tiempo' },
    { value: 'dolor', label: 'Dolor o molestia' },
    { value: 'sin_equipo', label: 'Máquina ocupada o sin equipo' },
    { value: 'muy_dificil', label: 'Muy difícil' },
    { value: 'muy_facil', label: 'Muy fácil o aburrido' },
    { value: 'no_entendi', label: 'No entendí algún ejercicio' },
    { value: 'otro', label: 'Otro' },
  ];
  readonly now = signal(Date.now());
  readonly frameIndex = signal(0);
  readonly suggestion = signal<{ text: string; value: number; label: string } | null>(null);
  /** Configuración de carga por ejercicio (propia de la persona con sesión). */
  readonly loadSettings = signal<Map<string, LoadSettings>>(new Map());
  readonly settingsOpen = signal(false);
  /** Estado declarado por la persona al cerrar la sesión (todo opcional). */
  readonly readiness = signal<number | null>(null);
  readonly fatigue = signal<number | null>(null);
  readonly discomfort = signal<string[]>([]);
  readonly discomfortNote = signal('');
  readonly scale5 = SCALE_5;
  readonly bodyAreas = BODY_AREA_OPTIONS;
  readonly noAdvice = NO_ADVICE;
  readonly sessionRpe = signal<number | null>(null);
  readonly guideRating = signal<number | null>(null);
  readonly feedback = signal('');
  readonly saving = signal(false);
  readonly saved = signal<'saved' | 'pending' | null>(null);
  /** Aviso cuando no se pudo guardar: el borrador sigue en el teléfono y se puede reintentar. */
  readonly saveError = signal<{ title: string; body: string } | null>(null);
  readonly finishedAt = signal<string | null>(null);

  private startedAt = new Date().toISOString();
  private restStartedAt: number | null = null;
  /** Descanso real (s) que se tomó antes de la serie actual. */
  private pendingRest = 0;
  private lastBeep: number | null = null;
  private athlete: LoadAthlete | null = null;
  /** RIR objetivo según el perfil (principiante 2-3, resto 1-2). */
  target: [number, number] = [2, 3];
  /** Sesiones anteriores por ejercicio: solo de la persona con sesión (RLS). */
  private readonly history = signal<Map<string, ExerciseSession[]>>(new Map());
  /** Cambios de carga que la persona rechazó. */
  private rejected = new Map<string, number>();
  /** Plan del motor adaptativo por ejercicio (semana del mesociclo incluida). Vacío si no se pudo calcular. */
  private plans = new Map<string, PlannedExercise>();
  /** Carga de trabajo del ejercicio: a ella se vuelve tras aproximaciones, back-off o drop. */
  private lastFinishAt = 0;
  private baseWeight: number | null = null;
  /** Carga registrada en la última serie hecha (base del drop set). */
  private lastUsedWeight: number | null = null;
  /** Carga registrada en el top set (base de los back-off). */
  private topWeight: number | null = null;
  /** Pregunta "¿Qué pasó?" pendiente tras una serie corta. */
  readonly shortfallPending = signal(false);
  /** Intensidad de la molestia (0-10); sin valor por defecto. */
  readonly discomfortScore = signal<number | null>(null);
  private clientId: string = crypto.randomUUID();
  private ticker: ReturnType<typeof setInterval> | null = null;
  private wakeLock: { release: () => Promise<void> } | null = null;
  private readonly reducedMotion =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    addIcons({
      alertCircleOutline,
      flagOutline,
      locationOutline,
      checkmarkCircleOutline,
      barbellOutline,
      checkmark,
      arrowForwardOutline,
      sad,
      sadOutline,
      removeCircleOutline,
      happyOutline,
      happy,
      add,
      chevronBack,
      chevronForward,
      close,
      pause,
      play,
      remove,
      swapHorizontal,
    });
    // Guarda el avance en cada cambio para poder retomarlo si se cierra la app.
    effect(() => {
      const phase = this.phase();
      if (phase === 'loading' || phase === 'error' || phase === 'done') return;
      const draft: Draft = {
        dayId: this.dayId(),
        startedAt: this.startedAt,
        index: this.index(),
        setNumber: this.setNumber(),
        phase: phase === 'rest' || phase === 'rir' ? 'set' : phase,
        // En 'rir' la serie ya está registrada: al restaurar se continúa en el RIR, sin repetirla.
        ...(phase === 'rir' ? { rirPending: true } : {}),
        sets: this.sets(),
        weights: this.weights(),
        clientId: this.clientId,
      };
      this.drafts.set(this.draftKey(), draft);
    });
  }

  // ---------- Datos derivados ----------

  readonly items = computed(() => this.day()?.routine_exercises ?? []);

  readonly current = computed(() => {
    const item = this.items()[this.index()];
    if (!item) return null;
    const ex = this.catalog.byId().get(item.exercise_id);
    const timed = item.reps_min === 1 && item.reps_max === 1;
    const advice = ex ? this.adviceFor(ex, item, timed) : NO_ADVICE;
    const planned = timed ? null : (this.plans.get(item.exercise_id) ?? null);
    const plan = planned && planned.set_plan.length > 0 ? planned : null;
    return {
      item,
      plan,
      planned,
      totalSets: plan ? plan.set_plan.length : item.sets,
      ex,
      timed,
      advice,
      name: ex ? exerciseName(ex) : 'Ejercicio',
      cues: ex ? techniqueCues(ex) : [],
      setup: ex ? setupCues(ex) : [],
      objective: this.objectiveFor(ex, item, timed),
      images: this.catalog.imageUrls(ex),
      seconds: timed ? secondsFrom(item.notes) : 0,
      target: timed
        ? item.sets > 1
          ? `${item.sets} × ${this.fmt(secondsFrom(item.notes))}`
          : this.fmt(secondsFrom(item.notes))
        : `${item.sets} × ${this.repsText(item)}`,
    };
  });

  readonly frame = computed(() => {
    const imgs = this.current()?.images ?? [];
    if (imgs.length === 0) return null;
    return imgs[this.frameIndex() % imgs.length];
  });

  readonly timerLeft = computed(() => {
    const end = this.timerEndsAt();
    return end === null ? null : Math.max(0, Math.ceil((end - this.now()) / 1000));
  });

  readonly title = computed(() => {
    const total = this.items().length;
    if (this.phase() === 'finish' || this.phase() === 'done') return 'Resumen';
    return total ? `Ejercicio ${Math.min(this.index() + 1, total)} de ${total}` : 'Entrenamiento';
  });

  /** Título abreviado para pantallas muy angostas ("1 de 2"); el completo sigue disponible para lectores. */
  readonly shortTitle = computed(() => {
    const total = this.items().length;
    if (this.phase() === 'finish' || this.phase() === 'done') return 'Resumen';
    return total ? `${Math.min(this.index() + 1, total)} de ${total}` : 'Entrenamiento';
  });

  readonly progressValue = computed(() => {
    const total = this.items().length || 1;
    if (this.phase() === 'finish' || this.phase() === 'done') return 1;
    return this.index() / total;
  });

  /** Serie estructurada actual según el plan del motor (null sin plan o fuera de él: serie extra). */
  readonly step = computed<{ spec: SetSpec; title: string; short: string } | null>(() => {
    const c = this.current();
    if (!c?.plan) return null;
    const specs = c.plan.set_plan;
    const spec = specs[this.setNumber() - 1];
    if (!spec) return null;
    const nth = specs.slice(0, this.setNumber() - 1).filter((x) => x.kind === spec.kind).length + 1;
    const total = specs.filter((x) => x.kind === spec.kind).length;
    switch (spec.kind) {
      case 'aproximacion':
        return { spec, title: `Aproximación ${nth} de ${total}`, short: `Aproximación ${nth}` };
      case 'top':
        return { spec, title: 'Serie top', short: 'Serie top' };
      case 'backoff': {
        const t = total > 1 ? `Back-off ${nth} de ${total}` : 'Back-off';
        return { spec, title: t, short: t };
      }
      case 'drop':
        return { spec, title: 'Drop set', short: 'Drop set' };
      default:
        return { spec, title: `Serie ${nth} de ${total}`, short: `Serie ${nth}` };
    }
  });

  /** Motivo de la carga del motor: no se muestra antes de aproximaciones, back-off ni drop (hablaría de otra carga). */
  readonly restReason = computed(() => {
    const kind = this.step()?.spec.kind;
    if (kind === 'aproximacion' || kind === 'backoff' || kind === 'drop') return null;
    return this.current()?.plan?.load_explanation ?? null;
  });

  /** Encabezado de la serie en curso. */
  readonly setTitle = computed(() => {
    const c = this.current();
    return this.step()?.title ?? `Serie ${this.setNumber()} de ${c?.totalSets ?? ''}`;
  });

  readonly nextItem = computed(() => {
    const next = this.items()[this.index() + 1];
    if (!next) return null;
    const ex = this.catalog.byId().get(next.exercise_id);
    return ex ? exerciseName(ex) : 'Siguiente ejercicio';
  });

  readonly exerciseFeedback = computed(() => {
    const rir = this.rirChosen();
    if (rir === null) return '';
    if (rir < this.target[0]) return 'Fue más pesado de lo ideal. La próxima vez ajustaremos el peso.';
    if (rir > this.target[1]) return 'Te sobró margen. La próxima vez subiremos un poco.';
    return '¡Justo en el objetivo!';
  });

  readonly showNav = computed(
    () => ['exercise', 'set', 'timed', 'rir', 'rest'].includes(this.phase()) && !this.paused(),
  );
  /** Ejercicios del día con al menos una serie hecha. */
  readonly exercisesDone = computed(() => {
    const done = new Set(this.sets().map((s) => s.exercise_id));
    return this.items().filter((i) => done.has(i.exercise_id)).length;
  });
  readonly incomplete = computed(() => this.endedEarly() || this.exercisesDone() < this.items().length);
  readonly pausedElapsed = computed(() => secondsBetween(this.pausedAt(), this.now()));
  readonly canPause = computed(
    () => ['exercise', 'set', 'timed', 'rir', 'rest'].includes(this.phase()) && !this.paused(),
  );
  readonly exerciseElapsed = computed(() => secondsBetween(this.exerciseStartedAt(), this.now()));
  readonly setElapsed = computed(() => secondsBetween(this.setStartedAt(), this.now()));
  readonly showClocks = computed(
    () => this.exerciseStartedAt() !== null && ['set', 'timed', 'rest', 'rir'].includes(this.phase()),
  );

  readonly summary = computed(() => {
    const m = sessionMetrics(this.sets());
    const end = this.finishedAt() ? new Date(this.finishedAt()!).getTime() : Date.now();
    return {
      nonMassSets: this.sets().filter((x) => typeof x.load_value === 'number' && x.weight_kg === null).length,
      minutes: Math.max(1, Math.round((end - new Date(this.startedAt).getTime() - this.pausedTotalMs) / 60000)),
      effectiveSets: m.effectiveSets,
      tonnage: m.tonnage,
      inol: m.inol,
      times: exerciseTimes(this.sets()).map((t) => {
        const ex = this.catalog.byId().get(t.exercise_id);
        return { ...t, name: ex ? exerciseName(ex) : 'Ejercicio' };
      }),
    };
  });

  /** Botón principal según la fase. */
  readonly primaryAction = computed<{ label: string; run: () => void; disabled?: boolean } | null>(() => {
    switch (this.phase()) {
      case 'exercise':
        return {
          label: this.introLabel(),
          run: () => void this.startExercise(),
          disabled: this.countdown() !== null,
        };
      case 'set':
        return { label: `${this.step()?.short ?? 'Serie ' + this.setNumber()} lista`, run: () => this.finishSet() };
      case 'timed':
        return { label: 'Listo', run: () => this.finishTimed() };
      case 'rir':
        return this.rirChosen() === null
          ? null
          : { label: this.nextItem() ? 'Siguiente ejercicio' : 'Terminar el día', run: () => this.nextExercise() };
      case 'rest':
        return null;
      case 'finish':
        return {
          label: this.saving() ? 'Guardando…' : 'Guardar',
          run: () => void this.save(),
          disabled: this.saving(),
        };
      case 'done':
        return { label: 'Volver al inicio', run: () => void this.router.navigateByUrl('/home', { replaceUrl: true }) };
      default:
        return null;
    }
  });

  // ---------- Ciclo de vida ----------

  ngOnInit() {
    void this.init();
    this.ticker = setInterval(() => this.tick(), 1000);
    void this.keepScreenOn();
  }

  ngOnDestroy() {
    if (this.ticker) clearInterval(this.ticker);
    void this.wakeLock?.release().catch(() => undefined);
  }

  async init() {
    this.phase.set('loading');
    try {
      await this.profiles.load().catch(() => undefined);
      await this.catalog.ensureLoaded().catch(() => undefined);
      const { routine } = await this.routines.loadActive();
      this.routine = routine;
      const day = routine?.routine_days.find((d) => d.id === this.dayId()) ?? null;
      if (!day) {
        this.error.set('Este día ya no está en tu rutina actual.');
        this.phase.set('error');
        return;
      }
      // Perfil e historial ANTES de publicar el día: la recomendación de peso depende de ambos.
      this.buildAthlete();
      const ids = [...new Set(day.routine_exercises.map((e) => e.exercise_id))];
      const [sessions, settings, rejected, plans] = await Promise.all([
        this.progression.sessions(ids).catch(() => new Map<string, ExerciseSession[]>()),
        this.progression.loadSettings().catch(() => new Map<string, LoadSettings>()),
        this.progression.rejectedLoads().catch(() => new Map<string, number>()),
        this.adaptation.planFor(day.id).catch(() => new Map<string, PlannedExercise>()),
      ]);
      this.plans = plans;
      this.history.set(sessions);
      this.loadSettings.set(settings);
      this.rejected = rejected;
      this.day.set(day);

      const draft = this.drafts.get<Draft>(this.draftKey());
      const fresh = draft && Date.now() - new Date(draft.startedAt).getTime() < 12 * 3600_000;
      if (draft && fresh) {
        this.startedAt = draft.startedAt;
        this.clientId = draft.clientId ?? this.clientId;
        this.sets.set(draft.sets);
        this.weights.set(draft.weights);
        this.index.set(Math.min(draft.index, day.routine_exercises.length));
        this.setNumber.set(draft.setNumber);
        const last = draft.sets[draft.sets.length - 1];
        if (draft.rirPending && last) {
          // Recargó entre "Serie lista" y el RIR (o ante la calificación): sigue ahí, sin repetir la serie.
          this.prepareExercise('set');
          this.shortfallPending.set(false);
          this.rirChosen.set(last.rir);
          this.phase.set('rir');
        } else {
          this.prepareExercise(draft.phase === 'set' || draft.phase === 'timed' ? draft.phase : 'exercise');
        }
        if (this.index() >= day.routine_exercises.length) this.phase.set('finish');
      } else {
        this.startedAt = new Date().toISOString();
        this.prepareExercise('exercise');
      }
    } catch {
      this.error.set('No se pudo cargar el entrenamiento. Revisa tu internet.');
      this.phase.set('error');
    }
  }

  // ---------- Acciones ----------

  /** Empezar: cuenta regresiva 3-2-1 y arranca el cronómetro del ejercicio. */
  async startExercise() {
    const c = this.current();
    if (!c || this.countdown() !== null) return;
    await this.runCountdown();
    const now = Date.now();
    // Si vuelve a un ejercicio, sigue desde la serie que falta.
    this.setNumber.set(Math.min(20, this.doneSetsFor(c.item.exercise_id) + 1));
    this.exerciseStartedAt.set(now);
    this.setStartedAt.set(now);
    this.pendingRest = 0;
    this.baseWeight = this.weight() ?? c.plan?.load ?? null;
    this.applyStep();
    this.phase.set(c.timed ? 'timed' : 'set');
    // Ejercicios por tiempo: el cronómetro arranca solo después del "¡Vamos!".
    if (c.timed) this.startTimer(c.seconds);
  }

  /** Iniciar el cronómetro de un ejercicio por tiempo, con cuenta regresiva. */
  async startTimedWithCountdown(seconds: number) {
    if (this.countdown() !== null) return;
    await this.runCountdown();
    this.setStartedAt.set(Date.now());
    this.startTimer(seconds);
  }

  private async runCountdown() {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (const n of [3, 2, 1]) {
      this.countdown.set(n);
      beep(660);
      buzz(60);
      await wait(1000);
    }
    this.countdown.set(0);
    beep(1040, 320);
    buzz(200);
    await wait(700);
    this.countdown.set(null);
  }

  finishSet() {
    const c = this.current();
    // Guarda contra el doble toque: sin cuenta regresiva y, si la serie ya se registró hace un instante
    // (la fase ya cambió), el segundo toque se ignora.
    if (!c || this.countdown() !== null) return;
    if (this.phase() !== 'set' && Date.now() - this.lastFinishAt < 600) return;
    this.lastFinishAt = Date.now();
    const st = this.step();
    const short = !!st && st.spec.kind !== 'aproximacion' && this.reps() < st.spec.reps[0];
    this.sets.update((list) => [
      ...list,
      {
        exercise_id: c.item.exercise_id,
        set_number: this.setNumber(),
        reps: this.reps(),
        ...this.loadFields(c.advice),
        rir: null,
        duration_s: secondsBetween(this.setStartedAt(), Date.now()),
        rest_s: this.pendingRest,
        ...(st ? { set_kind: st.spec.kind } : {}),
      },
    ]);
    this.setStartedAt.set(null);
    this.lastUsedWeight = this.weight();
    if (st?.spec.kind === 'top') this.topWeight = this.weight();
    if (!st?.spec.load_pct) {
      this.weights.update((w) => ({ ...w, [c.item.exercise_id]: this.weight() }));
      this.baseWeight = this.weight();
    }
    // Las aproximaciones no piden RIR: se pasa directo al descanso.
    if (st?.spec.kind === 'aproximacion' && this.setNumber() < c.totalSets) {
      this.suggestion.set(null);
      this.advance(c, st.spec);
      return;
    }
    this.rirChosen.set(null);
    this.shortfallPending.set(short);
    this.phase.set('rir');
  }

  /** Responde (o se omite) la pregunta de serie corta; no bloquea el flujo. */
  answerShortfall(reason: IncompleteReason | null) {
    if (reason) {
      this.sets.update((list) => {
        const copy = [...list];
        const last = copy[copy.length - 1];
        if (last) copy[copy.length - 1] = { ...last, shortfall_reason: reason };
        return copy;
      });
    }
    this.shortfallPending.set(false);
  }

  setDiscomfortScore(n: number) {
    this.discomfortScore.set(n);
  }

  /** Pasa a la serie siguiente: carga y repeticiones del plan y descanso (ninguno antes de un drop). */
  private advance(c: NonNullable<ReturnType<typeof this.current>>, prev: SetSpec | undefined) {
    this.setNumber.update((n) => n + 1);
    this.applyStep();
    const next = this.step();
    const rest = !c.plan || !prev ? c.item.rest_seconds : next?.spec.kind === 'drop' ? 0 : prev.rest_sec;
    this.startRest(rest);
  }

  /** Carga (x % redondeada al incremento) y repeticiones de la serie actual del plan. */
  private applyStep() {
    const c = this.current();
    const st = this.step();
    if (!c?.plan || !st) return;
    this.reps.set(st.spec.reps[1]);
    if (!c.advice.loadable) return;
    const pct = st.spec.load_pct;
    if (pct) {
      // El drop se calcula sobre la carga realmente usada en la serie anterior; el resto, sobre la del plan.
      const base =
        st.spec.kind === 'drop'
          ? (this.lastUsedWeight ?? c.plan.load)
          : st.spec.kind === 'backoff'
            ? (this.topWeight ?? this.lastUsedWeight ?? c.plan.load)
            : (c.plan.load ?? this.baseWeight);
      if (base === null) return;
      const raw = base * pct;
      const inc = c.advice.step;
      this.weight.set(Math.round((inc ? Math.round(raw / inc) * inc : raw) * 100) / 100);
    } else if (this.baseWeight !== null) {
      this.weight.set(this.baseWeight);
    }
  }

  /** RIR de la serie recién hecha: decide descanso, ajuste de peso o fin del ejercicio. */
  chooseRir(rir: number) {
    const c = this.current();
    if (!c) return;
    this.sets.update((list) => {
      const copy = [...list];
      const last = copy[copy.length - 1];
      if (last) copy[copy.length - 1] = { ...last, rir };
      return copy;
    });
    const lastSet = this.setNumber() >= c.totalSets;
    if (lastSet) {
      this.rirChosen.set(rir);
      return;
    }
    // Autorregulación: si el RIR real se aleja del objetivo, se SUGIERE (no se aplica) el siguiente
    // salto que exista en el equipo. Si no existe (tope de la máquina), no se sugiere nada.
    const [lo, hi] = this.targetFor(c.item);
    const w = this.weight();
    const settings = c.advice.settings;
    const up = harderDirection(settings.kind);
    const dir = rir < lo ? (-up as 1 | -1) : rir > hi ? up : 0;
    const next =
      w === null || dir === 0 || !c.advice.loadable
        ? null
        : nextAvailableLoad(w, settings, c.ex?.mechanic === 'isolation', dir);
    this.suggestion.set(
      next === null
        ? null
        : {
            value: next,
            label: formatLoad(next, settings.unit, settings.unitLabel),
            text:
              rir > hi
                ? `Te sobraron ${rir >= 4 ? '4 o más' : rir}: si quieres, haz la siguiente serie más exigente (RPE ${rpeFromRir(rir)}).`
                : `Fue muy pesado (te quedaban ${rir}): si quieres, haz la siguiente serie más liviana (RPE ${rpeFromRir(rir)}).`,
          },
    );
    const prevSpec = this.step()?.spec;
    if (c.plan) {
      // Con plan estructurado, las series con % de carga fijan su propia carga: no se sugiere otra.
      const nextSpec = c.plan.set_plan[this.setNumber()];
      if (nextSpec?.load_pct) this.suggestion.set(null);
    }
    this.advance(c, prevSpec);
  }

  finishTimed() {
    const c = this.current();
    if (!c) return;
    this.timerEndsAt.set(null);
    // También se registran (sin peso ni repeticiones) para saber cuánto tiempo tomaron.
    this.sets.update((list) => [
      ...list,
      {
        exercise_id: c.item.exercise_id,
        set_number: this.setNumber(),
        reps: null,
        weight_kg: null,
        rir: null,
        duration_s: secondsBetween(this.setStartedAt(), Date.now()),
        rest_s: this.pendingRest,
      },
    ]);
    this.setStartedAt.set(null);
    if (this.setNumber() < c.item.sets) {
      this.setNumber.update((n) => n + 1);
      this.suggestion.set(null);
      this.startRest(c.item.rest_seconds);
      return;
    }
    this.nextExercise();
  }

  nextExercise() {
    this.exerciseStartedAt.set(null);
    this.setStartedAt.set(null);
    this.pendingRest = 0;
    this.rirChosen.set(null);
    this.suggestion.set(null);
    this.timerEndsAt.set(null);
    this.index.update((i) => i + 1);
    if (this.index() >= this.items().length) {
      this.finishedAt.set(new Date().toISOString());
      this.phase.set('finish');
      return;
    }
    this.prepareExercise('exercise');
  }

  // ---------- Navegación entre ejercicios ----------

  doneSetsFor(exerciseId: string): number {
    return this.sets().filter((s) => s.exercise_id === exerciseId).length;
  }

  private introLabel(): string {
    const c = this.current();
    const done = c ? this.doneSetsFor(c.item.exercise_id) : 0;
    if (!c || done === 0) return 'Empezar';
    return done >= c.totalSets ? 'Serie extra' : `Continuar (serie ${done + 1})`;
  }

  /** Ir a otro ejercicio del día. La serie en curso que no se marcó como lista se descarta. */
  goTo(i: number) {
    if (i < 0 || i >= this.items().length || this.countdown() !== null) return;
    this.resetExerciseState();
    this.index.set(i);
    this.prepareExercise('exercise');
  }

  /** Siguiente ejercicio; en el último, cierra el día (y pregunta el motivo si falta algo). */
  goNext() {
    if (this.index() + 1 < this.items().length) {
      this.goTo(this.index() + 1);
      return;
    }
    this.resetExerciseState();
    this.finishedAt.set(new Date().toISOString());
    this.phase.set('finish');
  }

  /** Terminar el día ahora: confirma y lleva al cierre, donde se pregunta el porqué. */
  async askEndDay() {
    const alert = await this.alerts.create({
      header: 'Terminar el día',
      message: 'Guardaremos lo que hiciste y te preguntaremos el motivo para mejorar tu rutina.',
      buttons: [
        { text: 'Seguir entrenando', role: 'cancel' },
        { text: 'Terminar', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'confirm') return;
    if (this.paused()) this.resumeWorkout();
    this.resetExerciseState();
    this.endedEarly.set(true);
    this.finishedAt.set(new Date().toISOString());
    this.phase.set('finish');
  }

  /** Se arrepintió de terminar: vuelve al primer ejercicio sin hacer. */
  keepTraining() {
    this.endedEarly.set(false);
    this.endReasons.set([]);
    this.finishedAt.set(null);
    const done = new Set(this.sets().map((s) => s.exercise_id));
    const next = this.items().findIndex((i) => !done.has(i.exercise_id));
    this.goTo(next < 0 ? Math.max(0, this.items().length - 1) : next);
  }

  toggleEndReason(r: EndReason) {
    this.endReasons.update((list) => (list.includes(r) ? list.filter((x) => x !== r) : [...list, r]));
  }

  private resetExerciseState() {
    this.exerciseStartedAt.set(null);
    this.setStartedAt.set(null);
    this.restStartedAt = null;
    this.pendingRest = 0;
    this.rirChosen.set(null);
    this.suggestion.set(null);
    this.timerEndsAt.set(null);
  }

  toggleDiscomfort(area: string) {
    this.discomfort.update((list) => (list.includes(area) ? list.filter((x) => x !== area) : [...list, area]));
    if (this.discomfort().length === 0) this.discomfortScore.set(null);
  }

  /** Guarda la configuración de carga de este ejercicio para la persona con sesión. */
  async saveLoadSettings(settings: LoadSettings) {
    const c = this.current();
    if (!c) return;
    try {
      await this.progression.saveSettings(c.item.exercise_id, settings);
      this.loadSettings.update((m) => new Map(m).set(c.item.exercise_id, settings));
      this.settingsOpen.set(false);
      // Con otra unidad, la carga anterior deja de tener sentido: se vuelve a la propuesta.
      this.weights.update((w) => ({ ...w, [c.item.exercise_id]: null }));
      this.weight.set(this.current()?.advice.suggested ?? null);
      await this.toast('Configuración guardada. Tu historial no cambió.');
    } catch {
      await this.toast('No se pudo guardar la configuración. Revisa tu internet.');
    }
  }

  bumpReps(delta: number) {
    this.reps.update((r) => Math.min(100, Math.max(0, r + delta)));
  }

  applySuggestion() {
    const s = this.suggestion();
    if (s) this.weight.set(s.value);
    this.suggestion.set(null);
  }

  startTimer(seconds: number) {
    this.timerEndsAt.set(Date.now() + seconds * 1000);
    this.now.set(Date.now());
  }

  addRest(seconds: number) {
    this.timerEndsAt.update((t) => (t ?? Date.now()) + seconds * 1000);
  }

  endRest() {
    const now = Date.now();
    this.timerEndsAt.set(null);
    this.pendingRest = secondsBetween(this.restStartedAt, now);
    this.restStartedAt = null;
    this.setStartedAt.set(now);
    const c = this.current();
    this.phase.set(c?.timed ? 'timed' : 'set');
    if (c?.timed) this.startTimer(c.seconds);
  }

  // ---------- Pausa ----------

  pauseWorkout() {
    if (this.paused()) return;
    const now = Date.now();
    this.pausedAt.set(now);
    this.now.set(now);
    const end = this.timerEndsAt();
    this.pausedRemaining = end === null ? null : Math.max(0, end - now);
    this.timerEndsAt.set(null);
    this.paused.set(true);
  }

  resumeWorkout() {
    const at = this.pausedAt();
    if (!this.paused() || at === null) return;
    const now = Date.now();
    const delta = now - at;
    this.pausedTotalMs += delta;
    // Se corren los inicios para que la pausa no cuente como trabajo ni descanso.
    const shift = (v: number | null) => (v === null ? null : v + delta);
    this.exerciseStartedAt.update(shift);
    this.setStartedAt.update(shift);
    this.restStartedAt = shift(this.restStartedAt);
    if (this.pausedRemaining !== null) this.timerEndsAt.set(now + this.pausedRemaining);
    this.pausedRemaining = null;
    this.pausedAt.set(null);
    this.paused.set(false);
    this.now.set(now);
  }

  // ---------- Calificación ----------

  ratingFor(exerciseId: string): number | null {
    return this.ratings()[exerciseId] ?? null;
  }

  rate(exerciseId: string, value: number) {
    this.ratings.update((r) => ({ ...r, [exerciseId]: value }));
  }

  // ---------- Cambiar ejercicio ----------

  async openSwap() {
    const c = this.current();
    if (!c || !this.routine) return;
    this.swapReason.set((this.ratingFor(c.item.exercise_id) ?? 10) <= 4 ? 'no_me_gusta' : this.swapReason());
    this.swapOpen.set(true);
    this.alternativesLoading.set(true);
    try {
      this.alternatives.set(await this.routines.alternatives(this.routine, c.item.exercise_id));
    } catch {
      this.alternatives.set([]);
    } finally {
      this.alternativesLoading.set(false);
    }
  }

  async chooseAlternative(alt: Alternative) {
    const c = this.current();
    const routine = this.routine;
    if (!c || !routine || this.swapping()) return;
    const oldId = c.item.exercise_id;
    const doneAlready = this.phase() === 'rir';
    this.swapping.set(true);
    try {
      await this.routines.swapExercise(routine.id, oldId, alt.item, this.swapReason());
      // Historial propio del nuevo ejercicio para proponer su carga.
      const hist = await this.progression.sessions([alt.exercise.id]).catch(() => new Map<string, ExerciseSession[]>());
      this.history.update((m) => new Map([...m, ...hist]));
      // Reemplaza en el día actual (misma posición), sin perder lo ya registrado hoy.
      this.day.update((d) =>
        d
          ? {
              ...d,
              routine_exercises: d.routine_exercises.map((e) =>
                e.exercise_id === oldId ? { ...e, ...alt.item, id: e.id, position: e.position } : e,
              ),
            }
          : d,
      );
      this.swapOpen.set(false);
      const name = this.altName(alt);
      if (doneAlready) {
        await this.toast(`Listo: la próxima vez harás ${name}.`);
      } else {
        this.prepareExercise('exercise');
        await this.toast(`Cambiado por ${name} en tu rutina.`);
      }
    } catch {
      await this.toast('No se pudo cambiar el ejercicio. Revisa tu internet.');
    } finally {
      this.swapping.set(false);
    }
  }

  altName(a: Alternative): string {
    return exerciseName(a.exercise);
  }

  catalogImage(a: Alternative): string | null {
    return this.catalog.imageUrl(a.exercise);
  }

  equipmentLabel(a: Alternative): string {
    const e = a.exercise.equipment;
    if (e === 'machine') return 'máquina';
    if (e === 'cable') return 'polea';
    if (e === 'dumbbell') return 'mancuernas';
    if (e === 'barbell') return /smith/i.test(a.exercise.name) ? 'máquina Smith' : 'barra';
    if (!e || e === 'body only') return 'peso corporal';
    return e;
  }

  private async toast(message: string) {
    const t = await this.toasts.create({ message, duration: 2500, position: 'top' });
    await t.present();
  }

  async save() {
    if (this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    try {
      const metrics = sessionMetrics(this.sets());
      const result = await this.workouts.saveSession({
        routine_day_id: this.dayId(),
        started_at: this.startedAt,
        finished_at: this.finishedAt() ?? new Date().toISOString(),
        session_rpe: this.sessionRpe(),
        guide_rating: this.guideRating(),
        notes: this.feedback().trim() || null,
        inol: metrics.inol,
        paused_s: Math.round(this.pausedTotalMs / 1000),
        ratings: Object.entries(this.ratings()).map(([exercise_id, rating]) => ({ exercise_id, rating })),
        ended_early: this.incomplete(),
        end_reasons: this.incomplete() ? this.endReasons() : [],
        end_note: this.incomplete() ? this.endNote().trim() || null : null,
        exercises_planned: this.items().length,
        exercises_done: this.exercisesDone(),
        skipped_exercises: this.items()
          .map((i) => i.exercise_id)
          .filter((id) => this.doneSetsFor(id) === 0),
        client_id: this.clientId,
        readiness: this.readiness(),
        fatigue: this.fatigue(),
        discomfort_areas: this.discomfort(),
        ...(this.discomfort().length && this.discomfortScore() !== null
          ? { discomfort_score: this.discomfortScore() }
          : {}),
        discomfort_note: this.discomfort().length ? this.discomfortNote().trim() || null : null,
        sets: this.sets(),
      });
      this.saved.set(result);
      // Las decisiones del motor para la próxima sesión se calculan tras guardar (si quedó en cola, al sincronizar).
      if (result === 'saved') void this.adaptation.syncDecisions().catch(() => undefined);
      this.drafts.remove(this.draftKey());
      this.phase.set('done');
    } catch (error) {
      // Los fallos de conexión no llegan aquí (se guardan en el teléfono y se envían solos).
      // El borrador NO se borra: sigue en este teléfono y se puede volver a intentar.
      this.saveError.set(
        error instanceof WorkoutRejectedError
          ? {
              title: 'No se pudo guardar el entrenamiento en tu cuenta.',
              body: 'Sigue guardado en este teléfono: no has perdido nada. Revisa tus respuestas y toca Guardar otra vez. Si vuelve a fallar, sal con la X de arriba y elige «Salir y seguir después»; podrás intentarlo más tarde.',
            }
          : {
              title: 'No se pudo guardar el entrenamiento.',
              body: 'Sigue guardado en este teléfono: no has perdido nada. Comprueba que sigues con tu sesión iniciada y toca Guardar otra vez.',
            },
      );
    } finally {
      this.saving.set(false);
    }
  }

  async exit() {
    if (this.phase() === 'done' || this.phase() === 'error') {
      await this.router.navigateByUrl('/rutina', { replaceUrl: true });
      return;
    }
    const alert = await this.alerts.create({
      header: '¿Qué quieres hacer?',
      buttons: [
        { text: 'Terminar el día ahora', role: 'end' },
        { text: 'Salir y seguir después', role: 'leave' },
        { text: 'Seguir entrenando', role: 'cancel' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role === 'end') await this.askEndDay();
    if (role === 'leave') await this.router.navigateByUrl('/rutina', { replaceUrl: true });
  }

  // ---------- Textos ----------

  rirText(): string {
    return `${this.target[0]}-${this.target[1]}`;
  }

  repsText(item: Pick<StoredExercise, 'reps_min' | 'reps_max'>): string {
    return item.reps_min === item.reps_max ? `${item.reps_min}` : `${item.reps_min}-${item.reps_max}`;
  }

  loadText(value: number | null, settings: LoadSettings): string {
    return formatLoad(value, settings.unit, settings.unitLabel);
  }

  restLoadText(): string {
    const c = this.current();
    const w = this.weight();
    return c && c.advice.loadable && w !== null ? `con ${this.loadText(w, c.advice.settings)}` : '';
  }

  /** RIR objetivo del ejercicio: el de la rutina si lo trae; si no, el del perfil. */
  targetFor(item: StoredExercise): [number, number] {
    return typeof item.rir_min === 'number' && typeof item.rir_max === 'number'
      ? [item.rir_min, item.rir_max]
      : this.target;
  }

  /** Campos de carga de una serie: lo que la persona registró, en su unidad, sin convertir niveles. */
  private loadFields(
    advice: SessionAdvice,
  ): Pick<SessionSetPayload, 'weight_kg' | 'load_value' | 'load_unit' | 'load_kind' | 'bodyweight_kg' | 'unit_label'> {
    const s = advice.settings;
    const bodyweight = this.athlete?.bodyweightKg ?? null;
    if (!advice.loadable) {
      return {
        weight_kg: null,
        load_value: null,
        load_unit: 'kg',
        load_kind: 'corporal',
        bodyweight_kg: bodyweight,
        unit_label: null,
      };
    }
    const value = this.weight();
    return {
      weight_kg: toKg(value, s.unit),
      load_value: value,
      load_unit: s.unit,
      unit_label: s.unit === 'otro' ? s.unitLabel : null,
      load_kind: s.kind,
      bodyweight_kg: s.kind === 'lastre' || s.kind === 'asistido' ? bodyweight : null,
    };
  }

  repsOf(reps: readonly [number, number]): string {
    return reps[0] === reps[1] ? `${reps[0]}` : `${reps[0]} a ${reps[1]}`;
  }

  repsWords(item: StoredExercise): string {
    return item.reps_min === item.reps_max ? `${item.reps_min}` : `${item.reps_min} a ${item.reps_max}`;
  }

  /** Tiempo en palabras: "30 segundos", "2 minutos", "1 minuto y 15 segundos". */
  words(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    const min = m ? `${m} ${m === 1 ? 'minuto' : 'minutos'}` : '';
    const sec = s ? `${s} segundos` : '';
    return [min, sec].filter(Boolean).join(' y ');
  }

  /** "Tu objetivo" en frases simples: qué hacer, cuánto descansar y dónde parar. */
  private objectiveFor(ex: Exercise | undefined, item: StoredExercise, timed: boolean): string[] {
    const rest = item.rest_seconds > 0 ? `Descansa ${this.words(item.rest_seconds)} entre series.` : null;
    if (timed) {
      const secs = secondsFrom(item.notes);
      if (ex?.category === 'cardio') return [cleanNote(item.notes) || `${this.words(secs)} a ritmo moderado.`];
      if (ex?.category === 'stretching') {
        return [
          `Mantén la posición ${this.words(secs)} (cada lado si corresponde).`,
          'Tensión suave: nunca debe doler.',
        ];
      }
      return [
        item.sets > 1 ? `Haz ${item.sets} series de ${this.words(secs)}.` : `Mantén ${this.words(secs)}.`,
        ...(rest && item.sets > 1 ? [rest] : []),
      ];
    }
    const [lo, hi] = this.target;
    return [
      `Haz ${item.sets} series de ${this.repsWords(item)} repeticiones.`,
      ...(rest ? [rest] : []),
      `Para cada serie cuando sientas que te quedan ${lo} o ${hi} repeticiones más (RIR ${lo}-${hi}).`,
    ];
  }

  srpeLabel(n: number): string {
    return SRPE_LABELS[n] ?? '';
  }

  fmt(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m ? `${m}:${String(s).padStart(2, '0')}` : `${s} s`;
  }

  // ---------- Internos ----------

  private draftKey() {
    return `session.${this.dayId()}`;
  }

  private buildAthlete() {
    const health = this.profiles.health();
    const profile = this.profiles.profile();
    if (!health) return;
    const p = buildAthleteProfile(
      health,
      this.profiles.injuries(),
      ageFrom(profile?.birth_date ?? null),
      profile?.gender ?? null,
    );
    this.athlete = {
      bodyweightKg: profile?.weight_kg ? Number(profile.weight_kg) : null,
      gender: profile?.gender ?? null,
      rank: p.rank,
      beginner: p.beginner,
      senior: p.senior,
      cautious: p.cautious,
      marks: p.marks,
    };
    // El RIR objetivo sale de la programación (enfoque, nivel y precauciones).
    this.target = p.programme.rir;
  }

  private adviceFor(ex: Exercise, item: StoredExercise, timed: boolean): SessionAdvice {
    const athlete = this.athlete ?? {
      bodyweightKg: null,
      gender: null,
      rank: 0,
      beginner: true,
      senior: false,
      cautious: false,
    };
    const [rirMin, rirMax] = this.targetFor(item);
    return adviseSession(
      ex,
      { sets: item.sets, repsMin: item.reps_min, repsMax: item.reps_max, rirMin, rirMax },
      athlete,
      this.history().get(ex.id) ?? [],
      this.loadSettings().get(ex.id) ?? null,
      {
        timed,
        assisted: /asistida/i.test(item.notes ?? ''),
        rejectedLoad: this.rejected.get(ex.id) ?? null,
        planned: this.plans.get(ex.id) ?? null,
      },
    );
  }

  /** Deja listo el ejercicio actual: peso sugerido (o el que ya usó hoy) y repeticiones objetivo. */
  private prepareExercise(phase: Phase) {
    const c = this.current();
    if (!c) {
      this.phase.set('finish');
      return;
    }
    const usedToday = this.weights()[c.item.exercise_id];
    this.weight.set(usedToday ?? c.advice.suggested);
    this.reps.set(c.item.reps_max);
    this.baseWeight = this.weight() ?? c.plan?.load ?? null;
    this.lastUsedWeight = null;
    this.topWeight = null;
    this.shortfallPending.set(false);
    this.frameIndex.set(0);
    if (phase === 'set') this.applyStep();
    this.phase.set(phase);
  }

  private startRest(seconds: number) {
    if (seconds <= 0) {
      this.endRest();
      return;
    }
    this.restStartedAt = Date.now();
    this.startTimer(seconds);
    this.phase.set('rest');
  }

  private tick() {
    this.now.set(Date.now());
    if (this.paused()) return; // en pausa no avanza nada
    // Animación de 2 cuadros (posición inicial y final) para mostrar el movimiento.
    if (!this.reducedMotion) this.frameIndex.update((i) => i + 1);
    const left = this.timerLeft();
    // Últimos 3 segundos del descanso o del cronómetro: 3, 2, 1 con sonido.
    if (left !== null && left > 0 && left <= 3 && this.lastBeep !== left) {
      this.lastBeep = left;
      beep(660);
      buzz(60);
    }
    if (left === 0) {
      this.lastBeep = null;
      this.timerEndsAt.set(null);
      beep(1040, 320);
      buzz([200, 100, 200]);
      if (this.phase() === 'rest') this.endRest();
    }
  }

  /** PWA: mantiene la pantalla encendida mientras se entrena (si el navegador lo permite). */
  private async keepScreenOn() {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      this.wakeLock = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      this.wakeLock = null;
    }
  }
}

/** Indicación del ejercicio sin la nota de máquina (ej: "En la máquina asistida…"). */
function cleanNote(notes: string | null): string {
  const parts = (notes ?? '').split('. ');
  const last = parts[parts.length - 1] ?? '';
  return last ? last.charAt(0).toUpperCase() + last.slice(1) + '.' : '';
}

/** Segundos de un ejercicio por tiempo, leídos de la indicación ("Mantén 20 a 30 segundos", "15 minutos…"). */
function secondsFrom(notes: string | null): number {
  const m = /(\d+)\s*(?:a\s*(\d+)\s*)?(segundos|minutos)/i.exec(notes ?? '');
  if (!m) return 30;
  const n = Number(m[2] ?? m[1]);
  return /min/i.test(m[3]) ? n * 60 : n;
}
