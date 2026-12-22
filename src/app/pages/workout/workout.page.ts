import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
  ElementRef,
  type OnDestroy,
  type OnInit,
} from '@angular/core';
import { Router } from '@angular/router';
import { PlainPipe } from '../../shared/plain-symbols';
import { AlertController } from '@ionic/angular/alert-controller';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonSpinner } from '@ionic/angular/ion-spinner';
import { IonModal } from '@ionic/angular/ion-modal';
import { IonTextarea } from '@ionic/angular/ion-textarea';
import { ToastController } from '@ionic/angular/toast-controller';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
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
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { WorkoutPresenceService } from '../../core/background/workout-presence.service';
import { GuestModeService } from '../../core/guest-mode.service';
import type { Exercise } from '../../core/models';
import { estimateMinutesFor } from '../../core/routine/estimate';
import { APPROACH_SETS } from '../../core/training/mobility-protocol';
import { mobilityFor } from '../../core/training/mobility';
import { fitToTime, type FitResult } from '../../core/training/time-fit';
import { ProfileService } from '../../core/profile.service';
import { buildAthleteProfile } from '../../core/routine/athlete-profile';
import { presentFeedbackToast } from '../../shared/feedback-toast';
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
import { TrainingModeService } from '../../core/training-mode.service';
import type { LoadAthlete } from '../../core/training/load-advisor';
import {
  LOAD_CUE_LABELS,
  faceFromSrpe,
  loadCue,
  loadCueFromDelta,
  srpeFromFace,
} from '../../core/training/training-mode';
import { sessionMetrics } from '../../core/training/strength-math';
import { clock, exerciseTimes, secondsBetween } from '../../core/training/session-time';
import { setupCues, techniqueCues } from '../../core/training/technique';
import {
  WorkoutNotStoredError,
  WorkoutRejectedError,
  WorkoutService,
  type EndReason,
  type SessionSetPayload,
} from '../../core/workout.service';
import { ActionBarComponent } from './parts/action-bar.component';
import { DoneStatsComponent } from './parts/done-stats.component';
import { ScalePickerComponent } from './parts/scale-picker.component';
import { SegmentProgressComponent } from './parts/segment-progress.component';
import { RestPanelComponent } from './parts/rest-panel.component';
import { FacesPickerComponent } from './parts/faces-picker.component';
import { effortRangeLabel, effortScaleOptions, type EffortScale } from '../../core/training/effort-scale';
import { TermHelpComponent } from '../../shared/term-help.component';
import { OneRmService, type OneRm } from '../../core/one-rm.service';
import { isRecentManualOneRm, percentOfOneRm } from '../../core/training/one-rm';
import { formatDay, formatKg } from '../../shared/format';
import { PrestartComponent, type PrestartDone, type PrestartRow } from './parts/prestart.component';
import { RirPickerComponent, idealEffortLabels } from './parts/rir-picker.component';
import { QuestionCardComponent } from './parts/question-card.component';
import { ExplainComponent } from './parts/explain.component';
import { ExerciseRatingComponent } from './parts/exercise-rating.component';
import { SetEntryComponent } from './parts/set-entry.component';
import { TimedSetComponent } from './parts/timed-set.component';
import { DiscomfortIntensityComponent } from './parts/discomfort-intensity.component';
import { EngineNotesComponent } from './parts/engine-notes.component';
import { ShortfallAskComponent } from './parts/shortfall-ask.component';
import { HelpButtonComponent } from '../../shared/help-button.component';
import { LoadInputComponent } from '../../shared/load-input.component';
import { OwnExerciseUi } from '../../shared/own-exercise-ui.service';
import { StateMessageComponent } from '../../shared/state-message.component';
import { LoadSettingsModalComponent } from '../../shared/load-settings-modal.component';
import { sectionOf, TU_SECTION, type SectionVars } from '../../shared/section-vars';
import { beep, buzz } from '../../shared/sound';

/** Deja solo las primeras `sets` series del plan estructurado (al recortar el día se quitan las del final). */
function trimPlanned(p: PlannedExercise, sets: number): PlannedExercise {
  return p.set_plan.length <= sets ? p : { ...p, sets, set_plan: p.set_plan.slice(0, sets) };
}

type Phase = 'loading' | 'error' | 'prep' | 'exercise' | 'set' | 'timed' | 'rir' | 'rest' | 'finish' | 'done';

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
  /** Movilidad previa ya resuelta (para no volver a pedirla al retomar). */
  mobility?: 'hecha' | 'omitida';
  availableMinutes?: number | null;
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
  { value: 5, icon: 'happy', label: 'Genial' },
];

@Component({
  selector: 'app-workout',
  imports: [
    PlainPipe,
    ExerciseFactsComponent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonFooter,
    IonSpinner,
    IonModal,
    IonTextarea,
    HelpButtonComponent,
    LoadInputComponent,
    LoadSettingsModalComponent,
    StateMessageComponent,
    ActionBarComponent,
    DiscomfortIntensityComponent,
    EngineNotesComponent,
    ShortfallAskComponent,
    TimedSetComponent,
    SetEntryComponent,
    RestPanelComponent,
    PrestartComponent,
    TermHelpComponent,
    RirPickerComponent,
    FacesPickerComponent,
    ExerciseRatingComponent,
    ScalePickerComponent,
    DoneStatsComponent,
    SegmentProgressComponent,
    QuestionCardComponent,
    ExplainComponent,
  ],
  host: {
    '[class.ph-rest]': "phase() === 'rest'",
    '[class.ph-finish]': "phase() === 'finish'",
    '[class.ph-done]': "phase() === 'done'",
  },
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
              <ion-icon slot="icon-only" name="pause"></ion-icon>
            </ion-button>
          }
          <app-help-button></app-help-button>
        </ion-buttons>
      </ion-toolbar>
      @if (phase() !== 'prep') {
        <app-segment-progress
          [total]="items().length"
          [current]="index()"
          [complete]="phase() === 'finish' || phase() === 'done'"
        ></app-segment-progress>
      }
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

          <!-- 0. Antes de empezar: resumen del día, tiempo, movilidad y ▶ Empezar -->
          @case ('prep') {
            <app-prestart
              [dayName]="day()?.name ?? ''"
              [guest]="isGuest()"
              [rows]="prestartRows()"
              [trainingMinutes]="trainingMinutes()"
              [mobility]="mobilityPlan()"
              [fitFn]="fitFn"
              (fit)="applyFit($event)"
              [resumeAt]="mobilityResume()"
              (mobilityProgress)="onMobilityProgress($event)"
              (ready)="onPrestartReady($event)"
            ></app-prestart>
          }

          <!-- 1. Presentación del ejercicio: objetivo, cómo colocarse, cómo hacerlo y peso -->
          @case ('exercise') {
            @if (current(); as c) {
              <h1 class="ex-name">{{ c.name }}</h1>

              @if (approachLines(); as lines) {
                @if (lines.length) {
                  <section class="approach pz-box" aria-labelledby="appr-title">
                    <h2 id="appr-title">Antes del peso de trabajo</h2>
                    <p>Haz 2-3 series livianas de aproximación, con pocas repeticiones:</p>
                    <ul>
                      @for (l of lines; track l) {
                        <li>{{ l }}</li>
                      }
                    </ul>
                    <app-term-help term="aproximacion"></app-term-help>
                  </section>
                }
              }

              <section class="goal pz-fill-pink pz-sticker">
                <p class="goal-title"><ion-icon name="flag-outline" aria-hidden="true"></ion-icon> Tu objetivo</p>
                @for (line of c.objective; track line) {
                  <p class="goal-line">{{ line }}</p>
                }
              </section>

              @if (frame(); as src) {
                <button
                  type="button"
                  class="media"
                  [attr.aria-label]="'Toca para ampliar la imagen de ' + c.name"
                  (click)="zoom.set(true)"
                >
                  <img [src]="src" alt="" width="640" height="480" decoding="async" />
                </button>
              } @else {
                <div class="media"><span class="no-img">Sin imagen</span></div>
              }
              <ion-button fill="clear" size="small" class="swap-btn" (click)="openSwap()">
                <ion-icon slot="start" name="swap-horizontal"></ion-icon> Cambiar ejercicio
              </ion-button>

              <app-exercise-facts
                [exercise]="c.ex"
                [showOneRm]="!isGuest()"
                (oneRmChanged)="reloadOneRms()"
              ></app-exercise-facts>

              <details class="why how">
                <summary>Cómo hacerlo</summary>
                <p class="block-title">
                  <ion-icon name="location-outline" aria-hidden="true"></ion-icon> Cómo colocarte
                </p>
                <ul class="cues">
                  @for (cue of c.setup; track cue) {
                    <li>{{ cue | plain }}</li>
                  }
                </ul>
                <p class="block-title">
                  <ion-icon name="checkmark-circle-outline" aria-hidden="true"></ion-icon> Movimiento
                </p>
                <ul class="cues">
                  @for (cue of c.cues; track cue) {
                    <li>{{ cue | plain }}</li>
                  }
                </ul>
              </details>

              @if (!c.timed && c.item.notes) {
                <p class="block-title">Nota del ejercicio</p>
                <p class="item-note">{{ c.item.notes | plain }}</p>
              }

              @if (c.item.rationale) {
                <details class="why">
                  <summary>¿Por qué este ejercicio?</summary>
                  <p>{{ c.item.rationale | plain }}</p>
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
                      Propuesta: <strong>{{ loadText(c.advice.suggested, c.advice.settings) }}</strong>.
                    }
                    @if (adviceCue(); as cue) {
                      <strong>{{ cue | plain }}.</strong>
                    } @else {
                      {{ c.advice.reason | plain }}
                    }
                  </p>
                  @if (c.advice.nextGoal && !adviceCue()) {
                    <p class="hint"><strong>Hoy:</strong> {{ c.advice.nextGoal | plain }}</p>
                  }
                  @if (oneRmLine(c); as rm) {
                    <p class="hint rm-line">{{ rm }}</p>
                  }
                  @if (c.advice.reference) {
                    <p class="hint ref">{{ c.advice.reference | plain }}</p>
                  }
                  @if (c.advice.settings.kind === 'asistido') {
                    <p class="hint">Más asistencia = más fácil.</p>
                  }
                </section>
              } @else if (c.advice.reason) {
                <p class="hint">{{ c.advice.reason | plain }}</p>
                <button type="button" class="link" (click)="settingsOpen.set(true)">
                  ¿Usas lastre o asistencia? Configurar carga
                </button>
              }

              @if (doneSetsFor(c.item.exercise_id); as done) {
                <p class="todo">
                  <ion-icon name="checkmark" aria-hidden="true"></ion-icon> Ya hiciste {{ done }} de
                  {{ c.totalSets }} series.
                  {{ done >= c.totalSets ? 'Puedes hacer una extra o seguir.' : 'Toca Continuar para seguir.' }}
                </p>
              } @else {
                <p class="todo">
                  <ion-icon name="arrow-forward-outline" aria-hidden="true"></ion-icon>
                  Toca <strong>Empezar</strong>.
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
                [kind]="helpKind()"
                [effortGoal]="effortGoal()"
                [lastTime]="lastTime()"
                [doneSets]="doneSetLines()"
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
                (setReps)="reps.set($event)"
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
                <app-shortfall-ask (chosen)="answerShortfall($event)"></app-shortfall-ask>
              } @else if (rirChosen() === null && !c.timed) {
                <app-rir-picker
                  [options]="rirOptions()"
                  [simple]="tm.effortInput() === 'simple'"
                  [showRpe]="false"
                  [scale]="effortScale()"
                  [idealText]="idealEffortText()"
                  [required]="requireEffort()"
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
              [secondsLeft]="timerLeft() ?? 0"
              [totalSeconds]="restTotal()"
              [exerciseName]="current()?.name ?? ''"
              [setNumber]="setNumber()"
              [totalSets]="current()?.totalSets"
              [nextTitle]="restBetween() ? null : (step()?.title ?? null)"
              [betweenExercises]="restBetween()"
              [doneSets]="doneSetLines()"
              [reason]="restBetween() ? null : restReason()"
              [loadText]="restBetween() ? '' : restLoadText()"
              [suggestion]="restBetween() ? null : suggestion()"
              (useSuggestion)="applySuggestion()"
              (more)="addRest($event)"
              (skip)="endRest()"
            ></app-rest-panel>
          }

          <!-- 5. Fin del día: celebración y una tarjeta numerada por cada respuesta obligatoria -->
          @case ('finish') {
            <section class="celebrate-card pz-fill-mint pz-sticker">
              <h1 class="celebrate">{{ incomplete() ? 'Fin del día' : '¡Terminaste!' }}</h1>
              <div class="big-stats">
                <div>
                  <strong>{{ summary().minutes }}</strong>
                  <span>{{ summary().minutes === 1 ? 'minuto' : 'minutos' }}</span>
                </div>
                <div>
                  <strong>{{ sets().length }}</strong>
                  <span>{{ sets().length === 1 ? 'serie hecha' : 'series hechas' }}</span>
                </div>
                <div>
                  <strong>{{ exercisesDone() }}</strong>
                  <span>{{ exercisesDone() === 1 ? 'ejercicio' : 'ejercicios' }}</span>
                </div>
              </div>
              @if (incomplete()) {
                <p class="done-note">Hiciste {{ exercisesDone() }} de {{ items().length }} ejercicios.</p>
              }
            </section>
            <p class="counter" data-testid="answer-counter">
              <strong>{{ answeredCount() }} de {{ questions().length }}</strong> respondidas
            </p>
            @if (missing().length > 0) {
              <ion-button
                expand="block"
                fill="outline"
                class="go-missing"
                data-testid="go-missing"
                (click)="goToMissing()"
                >Ir a la que falta</ion-button
              >
            }

            @for (id of ratedIds(); track id) {
              <app-question-card
                [key]="'rating:' + id"
                [number]="num('rating:' + id)"
                [title]="exerciseLabel(id)"
                hint="De 1 a 10."
                [answered]="isAnswered('rating:' + id)"
                [invalid]="isInvalid('rating:' + id)"
              >
                <app-scale-picker
                  [label]="'¿Qué tal te pareció ' + exerciseLabel(id) + '?'"
                  low="No me gustó"
                  high="Excelente"
                  [values]="srpeScale"
                  [value]="ratingFor(id)"
                  (picked)="$event !== null && rate(id, $event)"
                ></app-scale-picker>
              </app-question-card>
            }

            @if (incomplete()) {
              <app-question-card
                key="end_reasons"
                [number]="num('end_reasons')"
                title="¿Por qué terminaste antes?"
                hint="Puedes elegir varios. Así ajustamos tu rutina."
                [answered]="isAnswered('end_reasons')"
                [invalid]="isInvalid('end_reasons')"
              >
                <div class="reasons">
                  @for (r of endReasonOptions; track r.value) {
                    <button
                      type="button"
                      class="reason"
                      [class.on]="endReasons().includes(r.value)"
                      [attr.aria-pressed]="endReasons().includes(r.value)"
                      (click)="toggleEndReason(r.value)"
                    >
                      {{ r.label }}
                    </button>
                  }
                </div>
                @if (endReasons().length > 0) {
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
              </app-question-card>
            }

            <app-question-card
              key="session_rpe"
              [number]="num('session_rpe')"
              [title]="tm.sessionFeel() === 'faces' ? '¿Cómo te sentiste?' : '¿Qué tan duro fue hoy?'"
              [hint]="
                tm.sessionFeel() === 'faces'
                  ? 'Elige la carita que mejor describe cómo fue el entrenamiento de hoy.'
                  : '1 es muy suave, como caminar. 10 es lo más duro que puedes.'
              "
              [answered]="isAnswered('session_rpe')"
              [invalid]="isInvalid('session_rpe')"
            >
              @if (tm.sessionFeel() === 'faces') {
                <app-faces-picker
                  label="¿Cómo te sentiste en el entrenamiento de hoy?"
                  [value]="sessionFace()"
                  (picked)="sessionRpe.set(srpeFromFace($event))"
                ></app-faces-picker>
              } @else {
                <app-scale-picker
                  label="¿Qué tan duro fue el entrenamiento de hoy?"
                  low="Muy fácil"
                  high="Al límite"
                  [values]="srpeScale"
                  [value]="sessionRpe()"
                  (picked)="sessionRpe.set($event)"
                ></app-scale-picker>
              }
              <p class="hint center-text effort">{{ sessionRpe() ? srpeLabel(sessionRpe()!) : '' }}</p>
            </app-question-card>

            <app-question-card
              key="readiness"
              [number]="num('readiness')"
              title="¿Cómo llegaste hoy?"
              hint="1 es muy cansado y 5 recuperado."
              [answered]="isAnswered('readiness')"
              [invalid]="isInvalid('readiness')"
            >
              <app-scale-picker
                label="¿Cómo llegaste hoy? (recuperación)"
                low="Muy cansado/a"
                high="Recuperado/a"
                [clearable]="true"
                [values]="scale5"
                [value]="readiness()"
                (picked)="readiness.set($event)"
              ></app-scale-picker>
            </app-question-card>

            <app-question-card
              key="fatigue"
              [number]="num('fatigue')"
              title="¿Qué tan fatigado/a quedaste?"
              [answered]="isAnswered('fatigue')"
              [invalid]="isInvalid('fatigue')"
            >
              <app-scale-picker
                label="¿Qué tan fatigado/a quedaste?"
                low="Nada"
                high="Agotado/a"
                [clearable]="true"
                [values]="scale5"
                [value]="fatigue()"
                (picked)="fatigue.set($event)"
              ></app-scale-picker>
            </app-question-card>

            <app-question-card
              key="discomfort"
              [number]="num('discomfort')"
              title="¿Sentiste dolor o molestia?"
              hint="Con molestias no se recomiendan aumentos de carga."
              [answered]="isAnswered('discomfort')"
              [invalid]="isInvalid('discomfort')"
            >
              <div class="reasons">
                <button
                  type="button"
                  class="reason"
                  [class.on]="noDiscomfort()"
                  [attr.aria-pressed]="noDiscomfort()"
                  (click)="setNoDiscomfort()"
                >
                  Sin molestias
                </button>
              </div>
              <p class="hint">O marca la zona:</p>
              <div class="reasons">
                @for (a of bodyAreas; track a.value) {
                  <button
                    type="button"
                    class="reason"
                    [class.on]="discomfort().includes(a.value)"
                    [attr.aria-pressed]="discomfort().includes(a.value)"
                    (click)="toggleDiscomfort(a.value)"
                  >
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
            </app-question-card>

            <app-question-card
              key="guide_rating"
              [number]="num('guide_rating')"
              title="¿Te sirvió la guía de hoy?"
              hint="Indicaciones, pesos y orden."
              [answered]="isAnswered('guide_rating')"
              [invalid]="isInvalid('guide_rating')"
            >
              <div class="grid5">
                @for (g of guideOptions; track g.value) {
                  <button
                    type="button"
                    class="pick"
                    [class.on]="guideRating() === g.value"
                    [attr.aria-pressed]="guideRating() === g.value"
                    (click)="guideRating.set(g.value)"
                  >
                    <ion-icon class="pick-main" [name]="g.icon" aria-hidden="true"></ion-icon>
                    <span class="pick-sub">{{ g.label }}</span>
                  </button>
                }
              </div>
              <ion-textarea
                label="¿Algo que mejorar? (opcional)"
                labelPlacement="floating"
                fill="outline"
                [maxlength]="300"
                [autoGrow]="true"
                [value]="feedback()"
                (ionInput)="feedback.set($event.detail.value ?? '')"
              ></ion-textarea>
            </app-question-card>
            @if (isGuest()) {
              <p class="hint center-text save-hint">Toca <strong>Ver resumen</strong>. No se guarda.</p>
            } @else {
              <p class="hint center-text save-hint">Toca <strong>Guardar</strong>: así mejoramos tu próxima rutina.</p>
            }
          }

          <!-- 6. Resumen: cada número con su explicación -->
          @case ('done') {
            <h1 class="celebrate">¡Buen trabajo!</h1>
            <p class="center-text motive">Cada sesión suma. Descansa y vuelve fuerte.</p>
            @if (incomplete()) {
              <p class="done-note">Hiciste {{ exercisesDone() }} de {{ items().length }} ejercicios. ¡Igual suma!</p>
            }
            <app-done-stats
              [minutes]="summary().minutes"
              [effectiveSets]="summary().effectiveSets"
              [tonnage]="summary().tonnage"
              [nonMassSets]="summary().nonMassSets"
              [effort]="sessionRpe()"
              [effortText]="sessionRpe() ? srpeLabel(sessionRpe()!) : ''"
              [times]="summary().times"
            />
            @if (isGuest()) {
              <p class="hint center-text" role="status">Este resumen se ve una sola vez.</p>
              <ion-button expand="block" fill="outline" (click)="leaveGuest()">Salir</ion-button>
            } @else {
              <ion-button expand="block" fill="outline" (click)="goProgress()">Ver mi progreso</ion-button>
              <p class="hint center-text">
                {{
                  saved() === 'pending'
                    ? 'Sin conexión: lo guardamos en tu teléfono y se enviará solo.'
                    : 'Guardado. La próxima recomendación saldrá de estos registros; nunca se modifican solos.'
                }}
              </p>
            }
          }
        }
      </div>
    </ion-content>

    <!-- Cuenta regresiva a pantalla completa: 3, 2, 1, ¡Vamos! -->
    @if (countdown() !== null) {
      <div class="countdown" role="status" aria-live="assertive">
        @if (frame(); as src) {
          <figure class="cd-media"><img [src]="src" [alt]="current()?.name ?? ''" width="360" height="270" /></figure>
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

    <!-- Imagen ampliada: se cierra con el botón, tocando fuera o con Escape -->
    @if (zoom() && frame(); as src) {
      <div
        class="zoomed"
        role="dialog"
        aria-modal="true"
        aria-label="Imagen ampliada"
        (keydown.escape)="zoom.set(false)"
      >
        <img [src]="src" [alt]="current()?.name ?? ''" width="640" height="480" />
        <button type="button" class="zoom-close" #zoomClose (click)="zoom.set(false)">Cerrar</button>
      </div>
    }

    <!-- Permiso de avisos: una explicación corta antes de pedirlo -->
    @if (presenceAsk()) {
      <div class="perm-backdrop">
        <div class="perm-sheet" role="dialog" aria-modal="true" aria-labelledby="perm-title">
          <h2 id="perm-title">Avisos de descanso</h2>
          <p>Para ver el descanso con la pantalla apagada.</p>
          <ion-button expand="block" #presenceBtn (click)="allowPresence()">Permitir</ion-button>
          <ion-button expand="block" fill="clear" (click)="declinePresence()">Ahora no</ion-button>
        </div>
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
        <ion-button fill="clear" color="light" (click)="exit()">{{
          isGuest() ? 'Salir' : 'Salir y seguir después'
        }}</ion-button>
      </div>
    }

    <!-- Cambiar ejercicio: alternativas seguras del mismo músculo -->
    <ion-modal
      aria-label="Cambiar ejercicio"
      [style.--pz-section]="sec().fill"
      [style.--pz-section-deep]="sec().deep"
      [isOpen]="swapOpen()"
      (didDismiss)="swapOpen.set(false)"
      [initialBreakpoint]="0.9"
      [breakpoints]="[0, 0.9, 1]"
    >
      <ng-template>
        <ion-content class="ion-padding">
          <h2 class="sheet-title">Cambiar {{ current()?.name }}</h2>
          <p class="hint">¿Por qué lo cambias? Así no te lo volvemos a proponer.</p>
          <div class="reasons">
            @for (r of swapReasons; track r.value) {
              <button class="reason" [class.on]="swapReason() === r.value" (click)="swapReason.set(r.value)">
                {{ r.label }}
              </button>
            }
          </div>
          @if (alternativesLoading()) {
            <div class="center"><ion-spinner></ion-spinner></div>
          } @else if (alternativesError()) {
            <app-state-message
              kind="error"
              title="No se pudieron buscar alternativas"
              text="Revisa tu internet e inténtalo de nuevo."
              actionLabel="Reintentar"
              (action)="openSwap()"
            ></app-state-message>
          } @else if (alternatives().length === 0) {
            <p>No hay otro ejercicio parecido para tu equipo.</p>
            <app-explain label="¿Por qué?"
              >Solo ofrecemos ejercicios con el mismo músculo principal y el mismo movimiento que puedas hacer con tu
              equipo y tus limitaciones. No proponemos uno "parecido": pide ayuda al profesor de sala.</app-explain
            >
          } @else {
            <p class="block-title">Elige uno equivalente:</p>
            @for (a of alternatives(); track a.exercise.id) {
              <button class="alt" [disabled]="swapping()" (click)="chooseAlternative(a)">
                @if (catalogImage(a); as img) {
                  <img [src]="img" alt="" width="72" height="54" loading="lazy" decoding="async" />
                }
                <span>
                  <strong>{{ altName(a) }}</strong>
                  <small>{{ setsText(a.item.sets) }} de {{ repsText(a.item) }} · {{ equipmentLabel(a) }}</small>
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
      [saving]="savingSettings()"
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
            [nextDisabled]="rirPending()"
            [notice]="phase() === 'finish' ? missingNotice() : null"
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
    ion-toolbar {
      --min-height: 56px;
    }
    ion-buttons[slot='start'],
    ion-buttons[slot='end'] {
      min-width: 104px;
    }
    ion-buttons[slot='start'] {
      justify-content: flex-start;
    }
    @media (max-width: 260px) {
      ion-buttons[slot='start'],
      ion-buttons[slot='end'] {
        min-width: 0;
      }
    }
    ion-buttons[slot='end'] {
      justify-content: flex-end;
    }
    ion-title {
      padding-inline: 0;
      text-align: center;
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    /* "Ejercicio 1 de 6" queda solo para lectores de pantalla; a la vista va "1 / 6". */
    .t-long {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .center {
      display: flex;
      justify-content: center;
      padding: var(--pz-space-7) 0;
    }
    .center-text {
      text-align: center;
    }
    .media {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      max-height: 35vh;
      margin: var(--pz-space-3) 0;
      padding: 0;
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      box-shadow: var(--pz-shadow);
      background: var(--pz-paper);
      color: var(--pz-ink);
      overflow: hidden;
    }
    .media img {
      width: 100%;
      aspect-ratio: 4 / 3;
      max-height: 35vh;
      object-fit: contain;
    }
    .zoom-hint {
      position: absolute;
      right: var(--pz-space-2);
      bottom: var(--pz-space-2);
      padding: 2px var(--pz-space-2);
      border-radius: 4px;
      background: var(--pz-night);
      color: var(--pz-night-text);
      font-size: var(--pz-text-xs);
    }
    .no-img {
      padding: var(--pz-space-5);
      color: var(--pz-text-2);
    }
    .ex-name {
      font-size: var(--pz-display-2);
      line-height: 1.05;
      margin: var(--pz-space-2) 0 var(--pz-space-3);
    }
    .cues {
      padding-left: 18px;
      margin: var(--pz-space-2) 0 var(--pz-space-4);
    }
    .cues li {
      margin: var(--pz-space-1) 0;
    }
    .why {
      margin: var(--pz-space-2) 0;
      font-size: var(--pz-text-sm);
    }
    .why summary {
      color: var(--pz-accent-text);
      min-height: var(--pz-target);
      display: flex;
      align-items: center;
      cursor: pointer;
      font-weight: 700;
    }
    .why p {
      margin: 0 0 var(--pz-space-2);
    }
    .ref {
      font-style: italic;
    }
    .link {
      background: transparent;
      border: 0;
      padding: 0;
      min-height: var(--pz-target);
      color: var(--pz-accent-text);
      text-align: left;
      text-decoration: underline;
    }
    .alt-why {
      display: block;
    }
    .load {
      border-top: 1px solid var(--pz-line);
      padding-top: var(--pz-space-3);
      margin-top: var(--pz-space-3);
    }
    .grid5 {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: var(--pz-space-2);
      margin: var(--pz-space-4) 0;
    }
    @media (max-width: 260px) {
      .grid5 {
        grid-template-columns: repeat(auto-fill, minmax(var(--pz-target), 1fr));
      }
    }
    .pick {
      min-width: 0;
      border: var(--pz-border-control) solid var(--pz-line-strong);
      background: var(--pz-surface);
      color: var(--pz-text);
      border-radius: var(--pz-radius-control);
      min-height: 72px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
    }
    .pick.on {
      border: var(--pz-border-card) solid var(--pz-ink);
      background: var(--pz-pick, var(--pz-accent));
      color: var(--pz-ink);
      box-shadow: var(--pz-shadow-btn);
    }
    .pick-main {
      font-size: 1.5rem;
    }
    .pick-sub {
      font-size: var(--pz-text-xs);
    }
    .q {
      font-weight: 700;
      margin: var(--pz-space-5) 0 var(--pz-space-1);
    }
    .effort {
      margin: var(--pz-space-2) 0 0;
      min-height: 1.5em;
      font-weight: 700;
      color: var(--pz-text);
    }
    .celebrate {
      font-size: var(--pz-display-3);
      text-align: center;
      margin: var(--pz-space-4) 0 var(--pz-space-2);
    }
    .motive {
      margin: 0 0 var(--pz-space-3);
    }
    .big-stats {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: var(--pz-space-2);
      margin: var(--pz-space-3) 0 var(--pz-space-4);
    }
    .celebrate-card {
      padding: var(--pz-space-3) var(--pz-space-4) var(--pz-space-4);
      margin-bottom: var(--pz-space-3);
    }
    .big-stats div {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: var(--pz-space-3) var(--pz-space-2);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      background: var(--pz-paper);
    }
    .go-missing {
      min-height: var(--pz-target);
      margin: var(--pz-space-2) 0 0;
    }
    .counter {
      margin: 0;
      text-align: center;
      font-size: var(--pz-text-md);
    }
    .big-stats strong {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-3);
      line-height: 1;
    }
    .big-stats span {
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
      text-align: center;
    }
    .goal {
      padding: var(--pz-space-3) var(--pz-space-4);
      margin: var(--pz-space-3) 0;
    }
    .approach {
      padding: var(--pz-space-3) var(--pz-space-4);
      margin-bottom: var(--pz-space-3);
    }
    .approach h2 {
      margin: 0 0 var(--pz-space-1);
      font-size: var(--pz-text-lg);
    }
    .goal-title {
      font-family: var(--pz-font-display);
      font-weight: 700;
      font-size: var(--pz-text-lg);
      letter-spacing: 0.06em;
      text-transform: uppercase;
      margin: 0 0 var(--pz-space-2);
    }
    .goal-line {
      font-size: var(--pz-text-md);
      margin: var(--pz-space-1) 0;
      line-height: 1.35;
    }
    .block-title {
      font-weight: 700;
      margin: var(--pz-space-4) 0 var(--pz-space-1);
    }
    .todo {
      margin: var(--pz-space-5) 0 var(--pz-space-2);
      padding: var(--pz-space-3);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      box-shadow: var(--pz-shadow-btn);
      text-align: center;
    }
    .swap-btn {
      margin: 0 0 var(--pz-space-1) calc(var(--pz-space-2) * -1);
    }
    .save-hint {
      margin-top: var(--pz-space-3);
    }
    .zoomed {
      position: fixed;
      inset: 0;
      z-index: 10000;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--pz-space-4);
      padding: var(--pz-space-4);
      background: var(--pz-night);
    }
    .zoomed img {
      width: 100%;
      max-width: 640px;
      aspect-ratio: 4 / 3;
      max-height: 70vh;
      object-fit: contain;
      background: var(--pz-surface);
      border-radius: var(--pz-radius-card);
    }
    .zoom-close {
      min-height: 56px;
      min-width: 160px;
      border: 2px solid var(--pz-night-text);
      border-radius: var(--pz-radius-control);
      background: transparent;
      color: var(--pz-night-text);
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .cd-media {
      width: min(80vw, 360px);
      aspect-ratio: 4 / 3;
      margin: 0 0 var(--pz-space-2);
      background: var(--pz-surface);
      border-radius: var(--pz-radius-card);
      overflow: hidden;
    }
    .cd-media img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .cd-name {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      margin: 0 0 var(--pz-space-2);
      text-align: center;
    }
    .perm-backdrop {
      position: fixed;
      inset: 0;
      z-index: 10000;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      background: var(--pz-scrim, rgb(0 0 0 / 55%));
    }
    .perm-sheet {
      width: 100%;
      max-width: 32rem;
      box-sizing: border-box;
      padding: var(--pz-space-5) var(--pz-space-4) calc(var(--pz-space-4) + env(safe-area-inset-bottom));
      border-radius: var(--pz-radius-card) var(--pz-radius-card) 0 0;
      background: var(--pz-surface);
      color: var(--pz-text);
      border: var(--pz-border-control) solid var(--pz-line-strong);
    }
    .perm-sheet h2 {
      margin: 0 0 var(--pz-space-2);
    }
    .perm-sheet p {
      margin: 0 0 var(--pz-space-4);
      color: var(--pz-text);
    }
    .paused {
      position: fixed;
      inset: 0;
      z-index: 10000;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--pz-space-2);
      padding: var(--pz-space-5);
      text-align: center;
      background: var(--pz-night);
      color: var(--pz-night-text);
    }
    .paused h2,
    .paused p {
      color: var(--pz-night-text);
    }
    .paused-icon {
      font-size: 4rem;
      margin: 0;
    }
    .paused-time {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-3);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .sheet-title {
      margin-top: var(--pz-space-2);
    }
    .reasons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
      margin-bottom: var(--pz-space-2);
    }
    .reason {
      border: var(--pz-border-control) solid var(--pz-line-strong);
      background: var(--pz-surface);
      color: var(--pz-text);
      border-radius: 999px;
      padding: var(--pz-space-2) var(--pz-space-4);
      min-height: var(--pz-target);
    }
    .reason.on {
      border: var(--pz-border-card) solid var(--pz-ink);
      background: var(--pz-pick, var(--pz-accent));
      color: var(--pz-ink);
      box-shadow: var(--pz-shadow-btn);
    }
    .alt {
      display: flex;
      align-items: center;
      gap: var(--pz-space-3);
      width: 100%;
      min-height: 72px;
      margin: var(--pz-space-2) 0;
      padding: var(--pz-space-2);
      border: 2px solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      color: var(--pz-text);
      text-align: left;
    }
    .alt img {
      width: 72px;
      height: 54px;
      object-fit: contain;
      background: var(--pz-surface);
      border-radius: 8px;
    }
    .alt small {
      display: block;
      color: var(--pz-text-2);
      font-size: var(--pz-text-xs);
    }
    .clock-bar {
      display: flex;
      justify-content: space-between;
      gap: var(--pz-space-2);
      padding: var(--pz-space-2) var(--pz-space-3);
      margin-bottom: var(--pz-space-2);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
      border: 1px solid var(--pz-line);
      font-size: var(--pz-text-sm);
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
      background: var(--pz-accent);
      color: var(--pz-on-accent);
    }
    .cd-num {
      font-family: var(--pz-font-display);
      font-size: 9rem;
      font-weight: 700;
      line-height: 1;
      animation: pop 1s ease-out;
    }
    .cd-num.go {
      font-size: 4.5rem;
    }
    .cd-sub {
      font-size: var(--pz-text-lg);
      margin-bottom: var(--pz-space-3);
    }
    .countdown .cd-name {
      color: var(--pz-on-accent);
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
    .done-note {
      text-align: center;
      font-weight: 700;
    }
  `,
})
export class WorkoutPage implements OnInit, OnDestroy {
  /** Id del día de la rutina (ruta /entrenar/:dayId). */
  readonly dayId = input.required<string>();

  private readonly catalog = inject(ExerciseService);
  private readonly ownUi = inject(OwnExerciseUi);
  private readonly routines = inject(RoutineService);
  private readonly workouts = inject(WorkoutService);
  private readonly profiles = inject(ProfileService);
  private readonly oneRmSvc = inject(OneRmService);
  private readonly progression = inject(ProgressionService);
  private readonly adaptation = inject(AdaptationService);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  /** Qué se muestra y cómo se registra el esfuerzo según el modo de entrenamiento (nunca se compara el modo). */
  readonly tm = inject(TrainingModeService);
  /** Borrador del entrenamiento en curso, ligado a la persona con sesión al abrir la pantalla. */
  private readonly drafts = inject(DraftService).forCurrentUser();
  /** Modo invitado: mismo entrenamiento con fuentes en memoria (ver GUEST_TRAINING_PROVIDERS); nada se guarda. */
  private readonly guest = inject(GuestModeService);
  private readonly presence = inject(WorkoutPresenceService);
  /** Explicación previa al permiso de avisos (una sola vez). */
  readonly presenceAsk = signal(false);
  /** Ya se empezó a entrenar: la app se mantiene activa fuera de pantalla. */
  private readonly presenceArmed = signal(false);
  private presenceRunning = false;
  private readonly presenceBtn = viewChild('presenceBtn', { read: ElementRef<HTMLElement> });
  readonly isGuest = computed(() => this.guest.active());

  /** Escala de esfuerzo que eligió la persona (RIR por defecto) y opciones del registro en esa escala. */
  readonly effortScale = computed<EffortScale>(() => this.profiles.health()?.effort_scale ?? 'rir');
  readonly rirOptions = computed(() =>
    effortScaleOptions(this.effortScale(), this.tm.mode()).map((o) => ({
      rir: o.rir,
      text: o.text,
      hint: o.hint === o.label || o.hint === o.text ? o.label : `${o.hint} · ${o.label}`,
    })),
  );
  /** La rutina exige anotar el esfuerzo en cada serie (p. ej. la plantilla "Vuelta al Primer"). */
  readonly requireEffort = signal(false);
  /** 1RM anotados a mano (marca vigente por ejercicio). */
  readonly oneRms = signal<ReadonlyMap<string, OneRm>>(new Map());

  async reloadOneRms() {
    this.oneRms.set(await this.oneRmSvc.latestMap().catch(() => new Map<string, OneRm>()));
  }

  /** "Según tu 1RM del 12 dic · ≈ 72 % de tu 1RM": de dónde sale la carga y qué porcentaje del máximo es. */
  oneRmLine(c: { ex?: Exercise | null; advice: SessionAdvice }): string | null {
    const manual = c.ex ? this.oneRms().get(c.ex.id) : undefined;
    if (!manual || !isRecentManualOneRm(manual, new Date()) || c.advice.settings.kind !== 'total') return null;
    const load = this.weight() ?? c.advice.suggested;
    const pct = load === null ? null : percentOfOneRm(load, manual.kg);
    const rm = this.tm.isBasic() ? 'máximo' : '1RM';
    return `Según tu ${rm} del ${formatDay(manual.measured_on)}${pct !== null ? ` · esta carga es un ${pct} % de tu ${rm}` : ''}.`;
  }

  // ---------- Antes de empezar (resumen, tiempo y movilidad) ----------
  readonly mobilityStatus = signal<'hecha' | 'omitida' | null>(null);
  /** Minutos que la persona dijo tener hoy; solo si eligió recortar el día. */
  readonly availableMinutes = signal<number | null>(null);
  /** El día tal como venía en la rutina, para poder volver atrás si se deshace el recorte. */
  private fullDay: StoredDay | null = null;
  private fullPlans: Map<string, PlannedExercise> | null = null;

  readonly mobilityPlan = computed(() =>
    mobilityFor(this.items(), this.catalog.byId(), { injuries: this.profiles.injuries() }),
  );
  readonly trainingMinutes = computed(() =>
    estimateMinutesFor(
      this.items().map((i) => ({ ...i, notes: i.notes ?? null })),
      this.catalog.byId() as Map<string, Exercise>,
    ),
  );
  readonly prestartRows = computed<PrestartRow[]>(() =>
    this.items().map((i) => {
      const ex = this.catalog.byId().get(i.exercise_id);
      return {
        name: ex ? exerciseName(ex) : 'Ejercicio no disponible',
        detail: `${this.setsText(i.sets)} de ${this.repsText(i)}`,
      };
    }),
  );

  /** Qué se recortaría para caber en N minutos (la movilidad cuenta y no se recorta). */
  readonly fitFn = (minutes: number): FitResult | null => {
    const day = this.fullDay ?? this.day();
    if (!day) return null;
    return fitToTime({ exercises: day.routine_exercises.map((e) => ({ ...e, notes: e.notes ?? null })) }, minutes, {
      catalog: this.catalog.byId(),
      mobilityMinutes: this.mobilityPlan().minutes,
    }) as FitResult;
  };

  /** Aplica el recorte que la persona confirmó (o vuelve al día completo con null). */
  applyFit(result: FitResult | null) {
    if (!this.fullDay) {
      this.fullDay = this.day();
      this.fullPlans = this.plans;
    }
    const full = this.fullDay;
    if (!full) return;
    if (result === null) {
      this.plans = this.fullPlans ?? this.plans;
      this.day.set(full);
      this.fullDay = null;
      this.fullPlans = null;
      return;
    }
    const kept = new Map(result.items.map((i) => [i.exercise_id, i.sets]));
    this.plans = new Map(
      [...(this.fullPlans ?? this.plans)]
        .filter(([id]) => kept.has(id))
        .map(([id, p]) => [id, trimPlanned(p, kept.get(id)!)]),
    );
    this.day.set({
      ...full,
      routine_exercises: full.routine_exercises
        .filter((e) => kept.has(e.exercise_id))
        .map((e) => ({ ...e, sets: kept.get(e.exercise_id)! })),
    });
  }

  /** ▶ Empezar: guarda cómo quedó la movilidad y el tiempo, y abre el primer ejercicio. */
  /** Movimiento de movilidad donde se quedó la última vez (borrador del teléfono, como el del entrenamiento). */
  readonly mobilityResume = signal<number | null>(null);

  /** Guarda el movimiento en curso para retomarlo si se cierra la app; null lo borra. */
  onMobilityProgress(index: number | null) {
    const key = this.mobilityDraftKey();
    if (index === null) this.drafts.remove(key);
    else this.drafts.set(key, { index, at: Date.now() });
  }

  onPrestartReady(done: PrestartDone) {
    this.drafts.remove(this.mobilityDraftKey());
    this.mobilityStatus.set(done.mobility);
    this.availableMinutes.set(done.availableMinutes);
    this.index.set(0);
    this.startedAt = new Date().toISOString();
    this.prepareExercise('exercise');
    void this.beginPresence();
  }

  /** Empezó el entrenamiento: activa la presencia y, si falta, explica el permiso de avisos. */
  private async beginPresence() {
    // La notificación (y la PWA al tocarla) vuelve a esta misma ruta.
    this.presence.setResumeUrl(`${this.isGuest() ? '/invitado' : ''}/entrenar/${this.dayId()}`);
    this.presenceArmed.set(true);
    if (await this.presence.needsPrompt()) this.presenceAsk.set(true);
  }

  /** El invitado no deja rastro: su respuesta al permiso no se guarda. */
  private presenceOptions() {
    return { remember: !this.isGuest() };
  }

  async allowPresence() {
    this.presenceAsk.set(false);
    await this.presence.ensurePermissions(this.presenceOptions());
    // Con el permiso ya dado, vuelve a mostrar el estado actual (descanso en curso, etc.).
    this.syncPresence(
      this.presenceArmed(),
      this.phase(),
      this.paused(),
      this.timerEndsAt(),
      this.current()?.name ?? '',
    );
  }

  declinePresence() {
    this.presenceAsk.set(false);
    this.presence.decline(this.presenceOptions());
  }

  /** Refleja la fase fuera de la app: descanso con su hora de fin, ejercicio, o nada al terminar. */
  private syncPresence(armed: boolean, phase: Phase, paused: boolean, end: number | null, title: string) {
    const active = armed && ['exercise', 'set', 'timed', 'rir', 'rest'].includes(phase);
    if (!active) {
      if (this.presenceRunning) {
        this.presenceRunning = false;
        void this.presence.stop();
      }
      return;
    }
    const resting = phase === 'rest' && !paused && end !== null;
    const state = resting ? { phase: 'rest' as const, restEndsAt: end, title } : { phase: 'exercise' as const, title };
    if (this.presenceRunning) void this.presence.update(state);
    else {
      this.presenceRunning = true;
      void this.presence.start(state);
    }
  }

  /** Series de aproximación sugeridas antes del primer ejercicio fuerte (50, 70 y 85 % del peso de trabajo). */
  approachLines(): string[] {
    const w = this.weight();
    // Si el plan del motor ya trae sus series de aproximación, esas mandan: no se repiten.
    if (this.current()?.plan?.set_plan.some((x) => x.kind === 'aproximacion')) return [];
    if (this.index() !== 0 || w === null || w <= 0) return [];
    return APPROACH_SETS.percents.map((p) => `${p} %: ${formatKg(Math.round(((w * p) / 100) * 2) / 2, 1)}`);
  }

  /** Objetivo de hoy en la escala elegida ("RPE 8-9"). */
  idealEffortText(): string {
    return effortRangeLabel(this.effortScale(), this.target);
  }
  protected readonly srpeFromFace = srpeFromFace;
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
  /** Color de sección del modal (un ion-modal se mueve a ion-app y pierde el de la pantalla). */
  protected readonly sec = signal<SectionVars>(TU_SECTION);
  /** Imagen del ejercicio ampliada. */
  readonly zoom = signal(false);
  private readonly zoomClose = viewChild<ElementRef<HTMLElement>>('zoomClose');
  /** Duración total del descanso en curso (el anillo se vacía respecto a ella). */
  readonly restTotal = signal(0);
  readonly swapReason = signal<SwapReason>('no_me_gusta');
  readonly alternatives = signal<Alternative[]>([]);
  readonly alternativesLoading = signal(false);
  /** La búsqueda falló: se distingue de "no hay alternativas" para no dar un vacío falso. */
  readonly alternativesError = signal(false);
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
  /** Descanso real (s) entre el ejercicio anterior y el actual: pasa a la primera serie al empezar. */
  private carriedRest = 0;
  /** El descanso en curso es el que hay entre dos ejercicios (no entre series). */
  readonly restBetween = signal(false);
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
  /** "Sin molestias" elegido: es una respuesta, distinta de no haber contestado. */
  readonly noDiscomfort = signal(false);
  /** Ya se intentó guardar: las preguntas pendientes se marcan. */
  readonly tried = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private clientId: string = crypto.randomUUID();
  private ticker: ReturnType<typeof setInterval> | null = null;
  private wakeLock: { release: () => Promise<void> } | null = null;
  private readonly reducedMotion =
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    // Fotos de un ejercicio propio (Storage): se descargan al llegar a él.
    effect(() => {
      const ex = this.current()?.ex;
      if (ex) untracked(() => this.ownUi.preloadImages([ex]));
    });
    effect(() => {
      if (this.swapOpen()) this.sec.set(sectionOf(this.host.nativeElement));
    });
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
    // Mantiene la app activa fuera de pantalla según la fase (ver WorkoutPresenceService).
    effect(() => {
      const armed = this.presenceArmed();
      const phase = this.phase();
      const paused = this.paused();
      const end = this.timerEndsAt();
      const title = this.current()?.name ?? '';
      untracked(() => this.syncPresence(armed, phase, paused, end, title));
    });
    // El foco va al botón principal de la hoja de permiso.
    effect(() => {
      if (this.presenceAsk()) setTimeout(() => this.presenceBtn()?.nativeElement.focus());
    });
    // La imagen ampliada recibe el foco para poder cerrarla con teclado.
    effect(() => {
      if (this.zoom()) setTimeout(() => this.zoomClose()?.nativeElement.focus());
    });
    // Guarda el avance en cada cambio para poder retomarlo si se cierra la app.
    effect(() => {
      const phase = this.phase();
      if (phase === 'loading' || phase === 'error' || phase === 'prep' || phase === 'done') return;
      const draft: Draft = {
        dayId: this.dayId(),
        startedAt: this.startedAt,
        index: this.index(),
        setNumber: this.setNumber(),
        // El descanso entre ejercicios ya apunta al ejercicio que viene: se restaura en su presentación, sin series perdidas.
        phase:
          phase === 'rest' && this.restBetween() ? 'exercise' : phase === 'rest' || phase === 'rir' ? 'set' : phase,
        // En 'rir' la serie ya está registrada: al restaurar se continúa en el RIR, sin repetirla.
        ...(phase === 'rir' ? { rirPending: true } : {}),
        sets: this.sets(),
        weights: this.weights(),
        clientId: this.clientId,
        ...(this.mobilityStatus() ? { mobility: this.mobilityStatus()! } : {}),
        availableMinutes: this.availableMinutes(),
      };
      if (!this.drafts.set(this.draftKey(), draft) && !this.draftWarned) {
        // Almacenamiento lleno o bloqueado: se avisa una sola vez, sin interrumpir el entrenamiento.
        this.draftWarned = true;
        untracked(() => void this.toast('No se pudo guardar el avance en este teléfono. Libera espacio.', 'warning'));
      }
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
      name: ex ? exerciseName(ex) : 'Ejercicio no disponible',
      cues: ex ? techniqueCues(ex) : [],
      setup: ex ? setupCues(ex) : [],
      objective: this.objectiveFor(ex, item, timed),
      images: this.catalog.imageUrls(ex),
      seconds: timed ? secondsFrom(item.notes) : 0,
      target: timed
        ? item.sets > 1
          ? `${this.setsText(item.sets)} de ${this.fmt(secondsFrom(item.notes))}`
          : this.fmt(secondsFrom(item.notes))
        : `${this.setsText(item.sets)} de ${this.repsText(item)}`,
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
    if (this.phase() === 'prep') return 'Antes de empezar';
    if (this.phase() === 'finish' || this.phase() === 'done') return 'Resumen';
    return total ? `Ejercicio ${Math.min(this.index() + 1, total)} de ${total}` : 'Entrenamiento';
  });

  /** Título visible en la cabecera ("1 / 6"); el completo ("Ejercicio 1 de 6") queda para lectores de pantalla. */
  readonly shortTitle = computed(() => {
    const total = this.items().length;
    if (this.phase() === 'prep') return 'Previa';
    if (this.phase() === 'finish' || this.phase() === 'done') return 'Resumen';
    return total ? `${Math.min(this.index() + 1, total)} / ${total}` : 'Entrenamiento';
  });

  /** Serie estructurada actual según el plan del motor (null sin plan o fuera de él: serie extra). */
  readonly step = computed<{ spec: SetSpec; title: string; short: string } | null>(() => {
    const c = this.current();
    if (!c?.plan) return null;
    const specs = c.plan.set_plan;
    const spec = specs[this.setNumber() - 1];
    if (!spec) return null;
    // Sin tipos de serie a la vista: las series de trabajo se numeran juntas y el drop set se llama "Serie extra".
    const plain = (k: string) => k !== 'aproximacion' && k !== 'drop';
    const hideKinds = !this.tm.showSetKinds() && plain(spec.kind);
    const nth = hideKinds
      ? specs.slice(0, this.setNumber() - 1).filter((x) => plain(x.kind)).length + 1
      : specs.slice(0, this.setNumber() - 1).filter((x) => x.kind === spec.kind).length + 1;
    const total = hideKinds
      ? specs.filter((x) => plain(x.kind)).length
      : specs.filter((x) => x.kind === spec.kind).length;
    if (hideKinds) return { spec, title: `Serie ${nth} de ${total}`, short: `Serie ${nth}` };
    if (!this.tm.showSetKinds() && spec.kind === 'drop') return { spec, title: 'Serie extra', short: 'Serie extra' };
    switch (spec.kind) {
      case 'aproximacion':
        return { spec, title: `Calentamiento ${nth} de ${total}`, short: `Calentamiento ${nth}` };
      case 'top':
        return { spec, title: 'Serie principal', short: 'Serie principal' };
      case 'backoff': {
        const t = total > 1 ? `Serie más liviana ${nth} de ${total}` : 'Serie más liviana';
        return { spec, title: t, short: t };
      }
      case 'drop':
        return { spec, title: 'Bajada de peso', short: 'Bajada de peso' };
      default:
        return { spec, title: `Serie ${nth} de ${total}`, short: `Serie ${nth}` };
    }
  });

  /** Tipo de serie que explica la ayuda de la serie en curso: sin tipos a la vista solo el calentamiento y la serie extra. */
  readonly helpKind = computed(() => {
    const kind = this.step()?.spec.kind ?? null;
    if (this.tm.showSetKinds()) return kind;
    return kind === 'aproximacion' ? kind : kind === 'drop' ? 'drop_basico' : null;
  });

  /** Esfuerzo ideal de hoy con las palabras del registro simple; null cuando se muestra el objetivo en repeticiones. */
  effortGoal(): string | null {
    return this.tm.effortInput() === 'simple' ? idealEffortLabels(this.target).join(' o ') : null;
  }

  /** Indicación de carga sin kilos ni porcentajes (sube / mantén / baja); null si se muestra el detalle o no hay datos. */
  readonly adviceCue = computed(() => {
    if (this.tm.loadAdvice() !== 'cue') return null;
    const cue = loadCue(this.current()?.advice.progression);
    return cue ? LOAD_CUE_LABELS[cue] : null;
  });

  /** Carita (1-5) de la calificación de la sesión, si ya se eligió. */
  readonly sessionFace = computed(() => faceFromSrpe(this.sessionRpe()));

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

  /**
   * "8 × 40 kg": la serie equivalente de la sesión anterior (mismo tipo de serie y misma posición dentro de ese tipo:
   * calentamiento con calentamiento, principal con principal). Sin equivalente no se muestra nada.
   * Sin plan del motor (serie extra) se usa la última serie de trabajo.
   */
  readonly lastTime = computed<string | null>(() => {
    const c = this.current();
    if (!c || c.timed) return null;
    const sessions = this.history().get(c.item.exercise_id) ?? [];
    const last = sessions[sessions.length - 1];
    if (!last) return null;
    const valid = last.sets.filter((x) => typeof x.reps === 'number' && x.reps > 0);
    const st = this.step();
    let set: (typeof valid)[number] | undefined;
    if (st) {
      const kindOf = (x: (typeof valid)[number]) => x.kind ?? 'efectiva';
      const nth = c.plan!.set_plan.slice(0, this.setNumber() - 1).filter((x) => x.kind === st.spec.kind).length;
      set = valid.filter((x) => kindOf(x) === st.spec.kind)[nth];
    } else {
      const work = valid.filter((x) => x.kind !== 'aproximacion');
      set = work[work.length - 1];
    }
    if (!set) return null;
    return set.load === null
      ? `${set.reps} repeticiones`
      : `${set.reps} repeticiones con ${formatLoad(set.load, last.unit, c.advice.settings.unitLabel)}`;
  });

  /**
   * Series ya hechas de ESTE ejercicio hoy, con los datos reales registrados: "Serie 1: 10 con 40 kg".
   * Los calentamientos van aparte ("Calentamiento 1") y las series por tiempo muestran su duración.
   */
  readonly doneSetLines = computed<string[]>(() => {
    const c = this.current();
    if (!c) return [];
    let warm = 0;
    let work = 0;
    const out: string[] = [];
    for (const s of this.sets()) {
      if (s.exercise_id !== c.item.exercise_id) continue;
      const label = s.set_kind === 'aproximacion' ? `Calentamiento ${++warm}` : `Serie ${++work}`;
      if (s.reps === null) {
        out.push(`${label}: ${this.fmt(s.duration_s ?? 0)}`);
        continue;
      }
      const value = s.load_value ?? s.weight_kg;
      out.push(
        value === null
          ? `${label}: ${s.reps} ${s.reps === 1 ? 'repetición' : 'repeticiones'}`
          : `${label}: ${s.reps} con ${formatLoad(value, s.load_unit ?? 'kg', s.unit_label ?? c.advice.settings.unitLabel)}`,
      );
    }
    return out;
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
        return { ...t, name: ex ? exerciseName(ex) : 'Ejercicio no disponible' };
      }),
    };
  });

  /** La serie recién hecha espera su RIR (o el motivo de serie corta): no se avanza sin responder. */
  readonly rirPending = computed(
    () => this.phase() === 'rir' && (this.shortfallPending() || (this.rirChosen() === null && !this.current()?.timed)),
  );

  /** Pantalla de calificación del ejercicio sin calificar: "Siguiente ejercicio" queda bloqueado. */
  readonly ratingPending = computed(() => {
    const c = this.current();
    return this.phase() === 'rir' && !this.rirPending() && !!c && this.ratingFor(c.item.exercise_id) === null;
  });

  /** Ejercicios con al menos una serie de trabajo: cada uno se califica (en el flujo o al cierre). */
  readonly ratedIds = computed(() => {
    const withWork = new Set(
      this.sets()
        .filter((s) => s.set_kind !== 'aproximacion')
        .map((s) => s.exercise_id),
    );
    const ordered = this.items()
      .map((i) => i.exercise_id)
      .filter((id) => withWork.has(id));
    return [...ordered, ...[...withWork].filter((id) => !ordered.includes(id))];
  });

  /** Preguntas obligatorias del cierre, en el orden en que se muestran. */
  readonly questions = computed<{ key: string; answered: boolean }[]>(() => {
    const list: { key: string; answered: boolean }[] = this.ratedIds().map((id) => ({
      key: `rating:${id}`,
      answered: this.ratingFor(id) !== null,
    }));
    if (this.incomplete()) list.push({ key: 'end_reasons', answered: this.endReasons().length > 0 });
    list.push(
      { key: 'session_rpe', answered: this.sessionRpe() !== null },
      { key: 'readiness', answered: this.readiness() !== null },
      { key: 'fatigue', answered: this.fatigue() !== null },
      {
        key: 'discomfort',
        answered: this.noDiscomfort() || (this.discomfort().length > 0 && this.discomfortScore() !== null),
      },
      { key: 'guide_rating', answered: this.guideRating() !== null },
    );
    return list;
  });
  readonly missing = computed(() => this.questions().filter((q) => !q.answered));
  readonly answeredCount = computed(() => this.questions().length - this.missing().length);
  /** Aviso bajo el botón Guardar, solo tras intentar guardar y mientras falte algo. */
  readonly missingNotice = computed(() => {
    const n = this.missing().length;
    if (!this.tried() || n === 0) return null;
    return n === 1 ? 'Te falta 1 respuesta' : `Te faltan ${n} respuestas`;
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
      case 'rir': {
        const id = this.current()?.item.exercise_id;
        if (this.rirPending() || !id) return null;
        return {
          label: this.nextItem() ? 'Siguiente ejercicio' : 'Terminar el día',
          run: () => this.nextExercise(),
          disabled: this.ratingFor(id) === null,
        };
      }
      case 'rest':
        return null;
      case 'finish':
        return {
          label: this.saving()
            ? this.isGuest()
              ? 'Un momento…'
              : 'Guardando…'
            : this.isGuest()
              ? 'Ver resumen'
              : 'Guardar',
          run: () => void this.save(),
          disabled: this.saving(),
        };
      case 'done':
        return this.isGuest()
          ? { label: 'Crear cuenta para guardarlo', run: () => void this.createAccount() }
          : { label: 'Volver a Hoy', run: () => void this.router.navigateByUrl('/home', { replaceUrl: true }) };
      default:
        return null;
    }
  });

  // ---------- Ciclo de vida ----------

  ngOnInit() {
    void this.init();
    this.ticker = setInterval(() => this.tick(), 1000);
    void this.keepScreenOn();
    document.addEventListener('visibilitychange', this.onVisible);
    // APK: el WebView no siempre emite visibilitychange al volver; el estado de la app de Capacitor sí.
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', (s) => {
        if (s.isActive) this.resumeFromBackground();
      })
        .then((h) => {
          if (this.destroyed) void h.remove();
          else this.appStateHandle = h;
        })
        .catch(() => undefined);
    }
  }

  private destroyed = false;
  private draftWarned = false;
  private appStateHandle: { remove: () => Promise<void> } | null = null;
  private lastResumeAt = 0;

  /** Al volver a la app se recalcula todo de inmediato: si el descanso terminó afuera, se refleja ya. */
  private readonly onVisible = () => {
    if (document.visibilityState === 'visible') this.resumeFromBackground();
  };

  /**
   * Vuelta a primer plano. Llegan varios avisos a la vez (visibilitychange y appStateChange): el segundo,
   * en menos de 300 ms, se descarta. Recalcula la fase y vuelve a reflejarla fuera de la app (si la presencia
   * se detuvo por inactividad, se retoma). No pide permisos.
   */
  private resumeFromBackground() {
    const t = Date.now();
    if (t - this.lastResumeAt < 300) return;
    this.lastResumeAt = t;
    this.tick();
    this.syncPresence(
      this.presenceArmed(),
      this.phase(),
      this.paused(),
      this.timerEndsAt(),
      this.current()?.name ?? '',
    );
  }

  ngOnDestroy() {
    this.destroyed = true;
    void this.appStateHandle?.remove().catch(() => undefined);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.presenceRunning = false;
    void this.presence.stop();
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
      this.requireEffort.set(routine?.require_effort === true);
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
      await this.reloadOneRms();
      this.history.set(sessions);
      this.loadSettings.set(settings);
      this.rejected = rejected;
      this.day.set(day);

      const draft = this.drafts.get<Draft>(this.draftKey());
      const fresh = draft && Date.now() - new Date(draft.startedAt).getTime() < 12 * 3600_000;
      if (draft && fresh) {
        this.startedAt = draft.startedAt;
        this.mobilityStatus.set(draft.mobility ?? null);
        this.availableMinutes.set(draft.availableMinutes ?? null);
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
        else void this.beginPresence();
      } else {
        this.startedAt = new Date().toISOString();
        this.prepareExercise('exercise');
        // Sin borrador activo no hay entrenamiento que mostrar: un servicio nativo huérfano se detiene.
        void this.presence.stopOrphan();
        // Si se cerró la app a mitad de la movilidad, se retoma en el mismo movimiento.
        const mob = this.drafts.get<{ index: number; at: number }>(this.mobilityDraftKey());
        this.mobilityResume.set(mob && Date.now() - mob.at < 12 * 3600_000 ? mob.index : null);
        // Antes del primer ejercicio: resumen, tiempo y movilidad (▶ Empezar).
        this.phase.set('prep');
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
    this.pendingRest = this.carriedRest;
    this.carriedRest = 0;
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

  /** Motivo de la serie corta: obligatorio para seguir. */
  answerShortfall(reason: IncompleteReason) {
    this.sets.update((list) => {
      const copy = [...list];
      const last = copy[copy.length - 1];
      if (last) copy[copy.length - 1] = { ...last, shortfall_reason: reason };
      return copy;
    });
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
              this.tm.loadAdvice() === 'cue'
                ? `${LOAD_CUE_LABELS[loadCueFromDelta(next - (w ?? 0), c.advice.mode)]} en la siguiente serie, si quieres.`
                : rir > hi
                  ? `Te sobraron ${rir >= 4 ? '4 o más' : rir}: si quieres, haz la siguiente serie más exigente.`
                  : `Fue muy pesado (te quedaban ${rir}): si quieres, haz la siguiente serie más liviana.`,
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
    // Tras la última serie se califica el ejercicio (sin pregunta de RIR: no aplica al tiempo).
    if (this.ratingFor(c.item.exercise_id) !== null) {
      this.nextExercise();
      return;
    }
    this.rirChosen.set(null);
    this.shortfallPending.set(false);
    this.phase.set('rir');
  }

  /**
   * Pasa al siguiente ejercicio tras calificar el actual. Si hay otro ejercicio, primero viene un descanso entre
   * ejercicios (con "Saltar") y al terminar se abre la presentación del que sigue. Tras el último no hay descanso.
   * La duración es la del ejercicio que VIENE, porque el descanso lo prepara para esa carga; si ese no trae dato
   * (0), se usa la del que acaba de terminar; si ninguno trae, no hay descanso.
   */
  nextExercise() {
    if (this.rirPending() || this.ratingPending()) return;
    const finished = this.current();
    this.exerciseStartedAt.set(null);
    this.setStartedAt.set(null);
    this.restStartedAt = null;
    this.restBetween.set(false);
    this.carriedRest = 0;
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
    const upcoming = this.current();
    const seconds =
      upcoming && upcoming.item.rest_seconds > 0 ? upcoming.item.rest_seconds : (finished?.item.rest_seconds ?? 0);
    if (seconds > 0) {
      this.restBetween.set(true);
      this.startRest(seconds);
    }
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
    if (this.rirPending()) {
      // Con la serie sin RIR solo se puede volver atrás, y esa serie se descarta: hay que registrarla de nuevo.
      if (i >= this.index()) return;
      this.discardPendingSet();
    }
    this.resetExerciseState();
    this.index.set(i);
    this.prepareExercise('exercise');
  }

  /** Siguiente ejercicio; en el último, cierra el día (y pregunta el motivo si falta algo). */
  goNext() {
    if (this.rirPending()) return;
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
    this.discardPendingSet();
    this.resetExerciseState();
    this.endedEarly.set(true);
    this.finishedAt.set(new Date().toISOString());
    this.phase.set('finish');
  }

  /** Se arrepintió de terminar: vuelve al primer ejercicio sin hacer. */
  keepTraining() {
    this.endedEarly.set(false);
    this.tried.set(false);
    this.endReasons.set([]);
    this.finishedAt.set(null);
    const done = new Set(this.sets().map((s) => s.exercise_id));
    const next = this.items().findIndex((i) => !done.has(i.exercise_id));
    this.goTo(next < 0 ? Math.max(0, this.items().length - 1) : next);
  }

  toggleEndReason(r: EndReason) {
    this.endReasons.update((list) => (list.includes(r) ? list.filter((x) => x !== r) : [...list, r]));
  }

  /** Descarta la serie registrada que aún no tiene RIR (nunca se guardan series de trabajo con rir null). */
  private discardPendingSet() {
    if (!this.rirPending()) return;
    const list = this.sets();
    const last = list[list.length - 1];
    if (last && last.rir === null && last.reps !== null) this.sets.set(list.slice(0, -1));
    this.shortfallPending.set(false);
  }

  private resetExerciseState() {
    this.exerciseStartedAt.set(null);
    this.setStartedAt.set(null);
    this.restStartedAt = null;
    this.restBetween.set(false);
    this.carriedRest = 0;
    this.pendingRest = 0;
    this.rirChosen.set(null);
    this.suggestion.set(null);
    this.timerEndsAt.set(null);
  }

  toggleDiscomfort(area: string) {
    this.discomfort.update((list) => (list.includes(area) ? list.filter((x) => x !== area) : [...list, area]));
    if (this.discomfort().length === 0) this.discomfortScore.set(null);
    else this.noDiscomfort.set(false);
  }

  /** "Sin molestias": borra zonas e intensidad. Elegir una zona lo desmarca. */
  setNoDiscomfort() {
    this.discomfort.set([]);
    this.discomfortScore.set(null);
    this.discomfortNote.set('');
    this.noDiscomfort.set(true);
  }

  exerciseLabel(id: string): string {
    const ex = this.catalog.byId().get(id);
    return ex ? exerciseName(ex) : 'Ejercicio no disponible';
  }

  /** Número (1…) de la pregunta en el cierre. */
  num(key: string): number {
    return this.questions().findIndex((q) => q.key === key) + 1;
  }

  isAnswered(key: string): boolean {
    return this.questions().find((q) => q.key === key)?.answered ?? false;
  }

  isInvalid(key: string): boolean {
    return this.tried() && !this.isAnswered(key);
  }

  /** Guarda la configuración de carga de este ejercicio para la persona con sesión. */
  readonly savingSettings = signal(false);

  async saveLoadSettings(settings: LoadSettings) {
    const c = this.current();
    if (!c || this.savingSettings()) return;
    this.savingSettings.set(true);
    try {
      await this.progression.saveSettings(c.item.exercise_id, settings);
      this.loadSettings.update((m) => new Map(m).set(c.item.exercise_id, settings));
      this.settingsOpen.set(false);
      // Con otra unidad, la carga anterior deja de tener sentido: se vuelve a la propuesta.
      this.weights.update((w) => ({ ...w, [c.item.exercise_id]: null }));
      this.weight.set(this.current()?.advice.suggested ?? null);
      await this.toast('Configuración guardada. Tu historial no cambió.');
    } catch {
      await this.toast('No se pudo guardar la configuración. Revisa tu internet.', 'warning');
    } finally {
      this.savingSettings.set(false);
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
    const now = Date.now();
    // Restar nunca deja el final en el pasado: como mucho el descanso termina ahora.
    this.timerEndsAt.update((t) => Math.max(now, (t ?? now) + seconds * 1000));
    this.restTotal.update((total) => Math.max(1, total + seconds));
  }

  endRest() {
    const now = Date.now();
    this.timerEndsAt.set(null);
    if (this.restBetween()) {
      // Descanso entre ejercicios: lo tomado se anota como descanso de la primera serie del que sigue.
      this.carriedRest = secondsBetween(this.restStartedAt, now);
      this.restStartedAt = null;
      this.restBetween.set(false);
      this.phase.set('exercise');
      return;
    }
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
    this.alternativesError.set(false);
    try {
      this.alternatives.set(await this.routines.alternatives(this.routine, c.item.exercise_id));
    } catch {
      this.alternatives.set([]);
      this.alternativesError.set(true);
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
      await this.toast('No se pudo cambiar el ejercicio. Revisa tu internet.', 'warning');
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

  private toast(message: string, tone: 'success' | 'warning' = 'success') {
    return presentFeedbackToast(this.toasts, message, tone);
  }

  /** Marca lo pendiente y lleva el foco a la primera pregunta sin responder. */
  goToMissing() {
    const first = this.missing()[0];
    if (!first) return;
    this.tried.set(true);
    const key = first.key;
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-question="${key}"]`)?.focus(), 0);
  }

  async save() {
    if (this.saving()) return;
    const missing = this.missing();
    if (missing.length > 0) {
      // Sin respuestas completas no se guarda: se marca lo pendiente y el foco va a la primera.
      this.goToMissing();
      return;
    }
    this.saving.set(true);
    this.saveError.set(null);
    try {
      const metrics = sessionMetrics(this.sets());
      const result = await this.workouts.saveSession({
        routine_day_id: this.dayId(),
        day_name: this.day()?.name ?? null,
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
        ...(this.mobilityStatus() ? { mobility_status: this.mobilityStatus() } : {}),
        ...(this.availableMinutes() !== null ? { available_minutes: this.availableMinutes() } : {}),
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
        error instanceof WorkoutNotStoredError
          ? {
              title: 'No hay espacio para guardar tu entrenamiento.',
              body: 'Tu entrenamiento sigue en pantalla, no lo cierres. Libera espacio en el teléfono (borra fotos, videos o apps que no uses) y toca Guardar otra vez.',
            }
          : error instanceof WorkoutRejectedError && error.quotaMessage
            ? {
                title: 'No se pudo guardar en tu cuenta.',
                body: `${error.quotaMessage} Tu entrenamiento sigue en este teléfono.`,
              }
            : error instanceof WorkoutRejectedError
              ? {
                  title: 'No se pudo guardar en tu cuenta.',
                  body: 'Sigue en este teléfono, no perdiste nada. Revisa tus respuestas y toca Guardar otra vez.',
                }
              : {
                  title: 'No se pudo guardar.',
                  body: 'Sigue en este teléfono, no perdiste nada. Revisa que tu sesión esté iniciada y toca Guardar otra vez.',
                },
      );
    } finally {
      this.saving.set(false);
    }
  }

  goProgress() {
    void this.router.navigateByUrl('/progreso', { replaceUrl: true });
  }

  /** Invitado: sale del resumen. El resumen no se guarda, así que no se puede volver a verlo. */
  leaveGuest() {
    this.guest.selected.set(null);
    void this.router.navigateByUrl('/invitado', { replaceUrl: true });
  }

  /** Invitado: borra todo lo temporal y va al registro. */
  createAccount() {
    this.guest.exit();
    void this.router.navigateByUrl('/registro', { replaceUrl: true });
  }

  async exit() {
    const home = this.isGuest() ? '/invitado' : '/rutina';
    if (this.phase() === 'done' || this.phase() === 'error') {
      await this.router.navigateByUrl(home, { replaceUrl: true });
      return;
    }
    const alert = await this.alerts.create({
      header: '¿Qué quieres hacer?',
      // El borrador de la sesión se guarda en el teléfono en cada cambio de fase (ver el effect de drafts).
      message: this.isGuest() ? 'Si sales, pierdes tu avance.' : 'Tu avance queda guardado en este teléfono.',
      buttons: [
        // Con más de dos botones Ionic 9.1 manda al final el que tiene role 'cancel': para que "Seguir entrenando"
        // (la opción segura) siga primero usa un rol propio. Cerrar tocando fuera o con Escape (rol 'backdrop') no hace nada.
        { text: 'Seguir entrenando', role: 'keep' },
        { text: this.isGuest() ? 'Salir' : 'Salir y seguir después', role: 'leave' },
        { text: 'Terminar el día ahora', role: 'end' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role === 'end') await this.askEndDay();
    if (role === 'leave') await this.router.navigateByUrl(home, { replaceUrl: true });
  }

  // ---------- Textos ----------

  rirText(): string {
    return `${this.target[0]}-${this.target[1]}`;
  }

  /** «3 series» o «1 serie». */
  setsText(n: number): string {
    return `${n} ${n === 1 ? 'serie' : 'series'}`;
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
      lo === hi ? `Deja ${lo} repeticiones de margen.` : `Deja ${lo} o ${hi} repeticiones de margen.`,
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

  private mobilityDraftKey() {
    return `mobility.${this.dayId()}`;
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
        manualOneRm: this.oneRms().get(ex.id) ?? null,
        today: new Date(),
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
    this.restTotal.set(seconds);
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
      const lock = (await nav.wakeLock?.request('screen')) ?? null;
      if (lock && this.destroyed) {
        // La persona salió antes de que el sistema lo concediera: se libera y no se retiene.
        void lock.release().catch(() => undefined);
        return;
      }
      this.wakeLock = lock;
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
