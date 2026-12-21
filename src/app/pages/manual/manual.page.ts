import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  Injector,
  afterNextRender,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
  type OnInit,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ActionSheetController } from '@ionic/angular/action-sheet-controller';
import { AlertController } from '@ionic/angular/alert-controller';
import { ModalController } from '@ionic/angular/modal-controller';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonSelect } from '@ionic/angular/ion-select';
import { IonSelectOption } from '@ionic/angular/ion-select-option';
import { IonTextarea } from '@ionic/angular/ion-textarea';
import { IonToggle } from '@ionic/angular/ion-toggle';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ToastController } from '@ionic/angular/toast-controller';
import { addIcons } from 'ionicons';
import {
  add,
  alertCircle,
  arrowDown,
  arrowUp,
  barbellOutline,
  bulbOutline,
  chevronBack,
  chevronForward,
  ellipsisHorizontal,
  informationCircleOutline,
  locationOutline,
  refresh,
  remove,
  star,
  trash,
  warningOutline,
} from 'ionicons/icons';

import {
  exerciseAvailability,
  type AvailabilityContext,
  type ExerciseAvailability,
} from '../../core/catalog/availability';
import { ExerciseClearanceService } from '../../core/exercise-clearance.service';
import { ExerciseService } from '../../core/exercise.service';
import { OwnGearService } from '../../core/own-gear.service';
import { DraftService } from '../../core/drafts.service';
import {
  MAX_EXERCISES_PER_DAY,
  analyzePlan,
  canAdd,
  minutesWith,
  moveMuscle,
  neighborConflict,
  sortDay,
  suggestDay,
  type PlanAction,
  type PlanDay,
  type PlanItem,
  type PlanWarning,
} from '../../core/manual/manual-plan';
import {
  MAX_NOTES_LENGTH,
  MAX_RIR,
  MIN_RIR,
  canActivateDrop,
  defaultRirFor,
  effectiveRir,
  supportsDrop,
  supportsRir,
} from '../../core/manual/manual-prescription';
import { templateById, templateToRoutine } from '../../core/library/templates';
import { PART_GUIDE } from '../../core/manual/part-guide';
import { storedToPlanDays } from '../../core/manual/stored-routine';
import { MAX_DROPS_PER_SESSION } from '../../core/prescription/set-plan';
import { quotaMessage } from '../../core/quota-error';
import { truncateText } from '../../core/truncate-text';
import { BODY_AREA_OPTIONS, EXPERIENCE_OPTIONS, PLACE_OPTIONS, labelOf, type Exercise } from '../../core/models';
import { ProfileService } from '../../core/profile.service';
import { TrainingModeService } from '../../core/training-mode.service';
import { toManualExerciseForMode } from '../../core/training/training-mode';
import { buildAthleteProfile } from '../../core/routine/athlete-profile';
import { exerciseName } from '../../core/routine/exercise-names';
import {
  exercisesForMuscle,
  prescriptionFor,
  type GeneratedExercise,
  type GeneratedRoutine,
  type GeneratorInput,
} from '../../core/routine/generator';
import { MUSCLE_ES } from '../../core/routine/rules';
import { RoutineService, SafetyBlockError, ageFrom } from '../../core/routine.service';
import { ClearanceUi } from '../../shared/clearance-ui.service';
import { searchExercises } from '../../shared/exercise-search';
import { TemplateCardsComponent } from '../../shared/template-cards.component';
import { TermHelpComponent } from '../../shared/term-help.component';
import { isTimedExercise } from '../../shared/prescription-label';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { askGear } from '../../shared/gear-modal.component';
import { BODY_PARTS, BodyMapComponent, type BodyPart, type BodyView } from '../../shared/body-map.component';
import { HelpButtonComponent } from '../../shared/help-button.component';
import { goalLabel as goalText } from '../../shared/goal-label';
import { count, plural } from '../../shared/plural';
import { OwnExerciseUi } from '../../shared/own-exercise-ui.service';
import { PlanSwitcherComponent } from '../../shared/plan-switcher.component';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { TabBarComponent } from '../../shared/tab-bar.component';
import { DayChipsComponent, type DayChip } from './parts/day-chips.component';
import { WizardProgressComponent, type WizardStep } from './parts/wizard-progress.component';

/** Ejercicio de una zona, con el músculo por el que aparece. */
interface PartOption {
  exercise: Exercise;
  muscle: string;
  /** Prescripción recomendada. Solo la traen los ejercicios que el generador propondría; el resto se calcula al agregar. */
  item?: GeneratedExercise;
  recommended: boolean;
  /** Por qué el ejercicio no encaja (nivel, equipo, salud). Ausente = sin restricciones. */
  availability?: ExerciseAvailability;
}
type Field = 'sets' | 'reps_min' | 'reps_max' | 'rest_seconds';
type Step = 1 | 2 | 3 | 4;

/** Algo que corregir en la revisión: `bloqueo` impide guardar; lo demás es una recomendación. */
interface Issue {
  id: string;
  kind: 'bloqueo' | 'recomendacion';
  level: 'alto' | 'medio' | 'info';
  /** Día (0-based) al que se refiere, si es de uno en particular. */
  day: number | null;
  text: string;
  action?: PlanAction;
}

interface DraftItem {
  exercise_id: string;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  notes: string | null;
  /** Ausentes en borradores anteriores a la Parte B: se leen como "RIR automático" y "sin drop set". */
  rir?: number | null;
  drop?: boolean;
  recommended: PlanItem['recommended'];
}

interface Draft {
  place: string;
  days: DraftItem[][];
  /** Ausentes en borradores anteriores al asistente por pasos. */
  step?: number;
  planName?: string;
  dayNames?: string[];
}

/** Zonas agrupadas por región (Ley de Proximidad), en el orden de los chips. */
const ZONE_IDS = [
  'pecho',
  'espalda',
  'hombros',
  'biceps',
  'triceps',
  'trapecio',
  'antebrazos',
  'abdomen',
  'lumbar',
  'gluteos',
  'cuadriceps',
  'isquiotibiales',
  'cadera',
  'pantorrillas',
];

const SEARCH_LIMIT = 12;
const MAX_DAYS = 7;
export const MAX_PLAN_NAME = 60;
export const MAX_DAY_NAME = 40;

const STEPS: WizardStep[] = [
  { title: 'Tu plan' },
  { title: 'Ejercicios' },
  { title: 'Series y esfuerzo' },
  { title: 'Revisar y guardar' },
];

/** "Día 2 · Pecho" -> "Pecho" (para precargar el nombre propio de un día guardado). */
function stripDayPrefix(name: string): string {
  return name.replace(/^Día\s+\d+\s*[·\-–:]\s*/i, '').trim();
}

@Component({
  selector: 'app-manual',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    IonBackButton,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonFooter,
    IonIcon,
    IonSelect,
    IonSelectOption,
    IonTextarea,
    IonToggle,
    BodyMapComponent,
    DayChipsComponent,
    HelpButtonComponent,
    TermHelpComponent,
    TemplateCardsComponent,
    TabBarComponent,
    PlanSwitcherComponent,
    SkeletonComponent,
    StateMessageComponent,
    WizardProgressComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        @if (editMode) {
          <ion-buttons slot="start">
            <ion-back-button defaultHref="/rutinas" text="Mis rutinas"></ion-back-button>
          </ion-buttons>
        }
        <ion-title>{{ editMode ? 'Editar rutina' : 'Crear mi rutina' }}</ion-title>
        <ion-buttons slot="end">
          <app-help-button></app-help-button>
        </ion-buttons>
      </ion-toolbar>
      @if (!loading() && !loadError()) {
        <ion-toolbar class="progress-bar">
          <app-wizard-progress [steps]="steps" [step]="step()"></app-wizard-progress>
        </ion-toolbar>
      }
    </ion-header>

    <ion-content>
      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="3" label="Cargando tu perfil y el catálogo"></app-skeleton>
        } @else if (loadError()) {
          <app-state-message
            kind="error"
            title="No pudimos abrir esta rutina"
            [text]="loadError()"
            actionLabel="Volver a Mis rutinas"
            (action)="leaveToRoutines()"
          ></app-state-message>
        } @else {
          <p class="pz-sr-only" role="status">{{ announce() }}</p>
          @switch (step()) {
            @case (1) {
              <!-- ========== PASO 1: Tu plan ========== -->
              @if (!editMode) {
                <app-plan-switcher active="crear"></app-plan-switcher>
              }
              <section aria-labelledby="step-title">
                <h2 id="step-title" class="step-title" tabindex="-1">Tu plan</h2>
                <p class="lead">
                  @if (editMode) {
                    Cambia lo que quieras. Tus entrenamientos ya hechos no se tocan.
                  } @else {
                    Cuatro pasos. Puedes volver sin perder nada.
                  }
                </p>

                <div class="pz-field">
                  <label class="pz-label" for="plan-name">Nombre de la rutina (opcional)</label>
                  <input
                    id="plan-name"
                    class="pz-input"
                    type="text"
                    autocomplete="off"
                    placeholder="Ej. Mi rutina de invierno"
                    [maxLength]="maxPlanName"
                    [value]="planName()"
                    (input)="planName.set($any($event.target).value)"
                  />
                </div>

                <div class="pz-field" role="group" aria-labelledby="days-label">
                  <p class="pz-label" id="days-label">¿Cuántos días a la semana entrenas?</p>
                  <div class="stepper">
                    <ion-button
                      fill="outline"
                      [disabled]="days().length <= 1"
                      aria-label="Un día menos"
                      (click)="setDayCount(days().length - 1)"
                    >
                      <ion-icon slot="icon-only" name="remove"></ion-icon>
                    </ion-button>
                    <strong role="status">{{ count(days().length, 'día', 'días') }}</strong>
                    <ion-button
                      fill="outline"
                      [disabled]="days().length >= maxDays"
                      aria-label="Un día más"
                      (click)="setDayCount(days().length + 1)"
                    >
                      <ion-icon slot="icon-only" name="add"></ion-icon>
                    </ion-button>
                  </div>
                </div>

                <div class="pz-field" role="group" aria-labelledby="names-label">
                  <p class="pz-label" id="names-label">Nombre de cada día (opcional)</p>
                  <p class="hint">Vacío: lo nombramos por los músculos.</p>
                  @for (d of days(); track $index; let i = $index) {
                    <div class="day-name">
                      <label [for]="'day-name-' + i">Día {{ i + 1 }}</label>
                      <input
                        [id]="'day-name-' + i"
                        class="pz-input"
                        type="text"
                        autocomplete="off"
                        [placeholder]="d.length ? autoDayName(i) : 'Ej. Pecho y tríceps'"
                        [maxLength]="maxDayName"
                        [value]="dayNames()[i] ?? ''"
                        (input)="setDayName(i, $any($event.target).value)"
                      />
                    </div>
                  }
                </div>

                <section class="place pz-box" aria-labelledby="place-title">
                  <h3 id="place-title" class="sub">
                    <ion-icon name="location-outline" aria-hidden="true"></ion-icon> Lugar y equipo
                  </h3>
                  <p class="hint">{{ goalLabel() }} · {{ levelLabel() }} · {{ minutes() }} min por día</p>
                  @if (injuryText()) {
                    <p class="hurt-text">
                      <ion-icon name="warning-outline" aria-hidden="true"></ion-icon> Lesión activa: {{ injuryText() }}.
                      Esas zonas salen marcadas en rojo.
                    </p>
                  }
                  @if (places().length > 1) {
                    <ion-select
                      label="Lugar"
                      labelPlacement="floating"
                      fill="outline"
                      interface="popover"
                      [value]="place()"
                      (ionChange)="changePlace($event.detail.value)"
                    >
                      @for (p of places(); track p.value) {
                        <ion-select-option [value]="p.value">{{ p.label }}</ion-select-option>
                      }
                    </ion-select>
                  } @else {
                    <p>Lugar: {{ placeLabel(place()) }}</p>
                  }
                  <ion-button fill="outline" (click)="editGear()">
                    <ion-icon slot="start" name="barbell-outline" aria-hidden="true"></ion-icon>Mi equipo disponible
                  </ion-button>
                  <a routerLink="/perfil">Editar mis respuestas</a>
                </section>
                @if (!editMode) {
                  <app-template-cards></app-template-cards>
                }
              </section>
            }
            @case (2) {
              <!-- ========== PASO 2: Ejercicios, día por día ========== -->
              <section aria-labelledby="step-title">
                <h2 id="step-title" class="step-title" tabindex="-1">Ejercicios</h2>
                <p class="lead">Elige un día y agrega ejercicios.</p>
                <app-day-chips
                  [chips]="dayChips()"
                  [active]="dayIdx()"
                  groupLabel="Elige el día al que agregas ejercicios"
                  (pick)="selectDay($event)"
                ></app-day-chips>

                <div class="day-head">
                  <div class="day-title-row">
                    <h3>Día {{ dayIdx() + 1 }} · {{ day().length ? dayName(dayIdx()) : 'Vacío' }}</h3>
                    @if (day().length) {
                      <ion-button fill="clear" (click)="dayMenu()" aria-label="Opciones del día">
                        <ion-icon slot="icon-only" name="ellipsis-horizontal"></ion-icon>
                      </ion-button>
                    }
                  </div>
                  <ng-container *ngTemplateOutlet="timeMeter"></ng-container>
                </div>

                @for (w of currentDayWarnings(); track w.id) {
                  <ng-container *ngTemplateOutlet="warnTpl; context: { $implicit: w }"></ng-container>
                }

                @if (day().length === 0) {
                  <p class="empty-note">Sin ejercicios. Búscalos abajo y toca Agregar.</p>
                } @else {
                  <ol class="added" aria-label="Ejercicios de este día">
                    @for (it of day(); track it.exercise.id; let k = $index; let first = $first; let last = $last) {
                      <li class="added-row pz-box">
                        <div class="added-main">
                          @if (img(it.exercise); as src) {
                            <img [src]="src" alt="" width="48" height="36" loading="lazy" decoding="async" />
                          }
                          <span class="added-name">
                            <strong>{{ name(it.exercise) }}</strong>
                            <small>{{ muscleLabel(it.exercise.primary_muscles[0]) }}</small>
                          </span>
                        </div>
                        @if (blockText(it); as b) {
                          <p class="row-block"><ion-icon name="alert-circle" aria-hidden="true"></ion-icon> {{ b }}</p>
                        }
                        <div class="added-actions">
                          <ion-button
                            fill="outline"
                            [disabled]="first"
                            (click)="moveItem(k, -1)"
                            [attr.aria-label]="'Subir ' + name(it.exercise)"
                          >
                            <ion-icon slot="icon-only" name="arrow-up"></ion-icon>
                          </ion-button>
                          <ion-button
                            fill="outline"
                            [disabled]="last"
                            (click)="moveItem(k, 1)"
                            [attr.aria-label]="'Bajar ' + name(it.exercise)"
                          >
                            <ion-icon slot="icon-only" name="arrow-down"></ion-icon>
                          </ion-button>
                          <ion-button
                            fill="clear"
                            color="danger"
                            (click)="removeAt(k)"
                            [attr.aria-label]="'Quitar ' + name(it.exercise) + ' del día'"
                          >
                            <ion-icon slot="start" name="trash" aria-hidden="true"></ion-icon>Quitar
                          </ion-button>
                        </div>
                      </li>
                    }
                  </ol>
                }

                <h3 class="sec">Agregar ejercicio</h3>
                <p class="hint">Los que no encajan contigo salen con el motivo.</p>
                <label class="search-label" for="manual-exercise-search">Buscar por nombre o por implemento</label>
                <div class="search-row">
                  <input
                    #exerciseSearch
                    id="manual-exercise-search"
                    class="pz-input exercise-search"
                    type="search"
                    placeholder="Ej. sentadilla o barra"
                    [value]="query()"
                    (input)="updateSearch(exerciseSearch.value)"
                  />
                  @if (query()) {
                    <ion-button fill="outline" aria-label="Borrar búsqueda" (click)="clearSearch()">Borrar</ion-button>
                  }
                </div>

                <div class="filters">
                  <ion-select
                    class="filter"
                    label="Zona del cuerpo"
                    labelPlacement="floating"
                    fill="outline"
                    interface="popover"
                    [value]="part()?.id ?? ''"
                    (ionChange)="selectZone($event.detail.value || null)"
                  >
                    <ion-select-option value="">Todas</ion-select-option>
                    @for (id of zoneIds; track id) {
                      <ion-select-option [value]="id">{{ zoneLabel(id) }}</ion-select-option>
                    }
                  </ion-select>
                  @if (part() && part()!.muscles.length > 1) {
                    <ion-select
                      class="filter"
                      label="Músculo"
                      labelPlacement="floating"
                      fill="outline"
                      interface="popover"
                      [value]="muscleFilter()"
                      (ionChange)="setMuscleFilter($event.detail.value)"
                    >
                      <ion-select-option value="all">Todos</ion-select-option>
                      @for (m of part()!.muscles; track m) {
                        <ion-select-option [value]="m">{{ muscleLabel(m) }}</ion-select-option>
                      }
                    </ion-select>
                  }
                  <ion-select
                    class="filter"
                    label="Mostrar"
                    labelPlacement="floating"
                    fill="outline"
                    interface="popover"
                    [value]="onlyFit() ? 'fit' : 'all'"
                    (ionChange)="setOnlyFit($event.detail.value === 'fit')"
                  >
                    <ion-select-option value="all">Todos los ejercicios</ion-select-option>
                    <ion-select-option value="fit">Solo los que me convienen</ion-select-option>
                  </ion-select>
                </div>

                <div class="map-toggle">
                  <ion-button fill="outline" [attr.aria-expanded]="showMap()" (click)="showMap.set(!showMap())">{{
                    showMap() ? 'Ocultar el cuerpo 3D' : 'Elegir en el cuerpo (3D)'
                  }}</ion-button>
                </div>
                @if (showMap()) {
                  <section class="map-box pz-box" aria-label="Mapa muscular">
                    <app-body-map
                      [(view)]="view"
                      [selected]="part()?.id ?? null"
                      [active]="activeParts()"
                      [injured]="injuredParts()"
                      (pick)="selectZone($event)"
                    ></app-body-map>
                    <p class="legend">
                      <span class="dot has" aria-hidden="true"></span>Zona con ejercicios
                      <span class="dot hurt" aria-hidden="true"></span>Zona con lesión
                    </p>
                  </section>
                }

                @if (part(); as pt) {
                  @if (!query().trim()) {
                    <p class="hint">
                      <strong>{{ pt.label }}:</strong> {{ pt.hint }}
                    </p>
                  }
                  @if (injuredParts().includes(pt.id)) {
                    <section class="warn pz-box alto pz-fill-danger" role="alert">
                      <ion-icon class="warn-icon" name="alert-circle" aria-hidden="true"></ion-icon>
                      <div class="warn-body">
                        <p class="warn-title">Cuidado: lesión activa</p>
                        <p>
                          Lesión en {{ injuryText() }}: no te recomendamos entrenar esta zona. Consulta antes a tu
                          médico o kinesiólogo.
                        </p>
                      </div>
                    </section>
                  }
                  @if (neighborWarning(); as nw) {
                    <section class="warn pz-box medio pz-fill-yellow">
                      <ion-icon class="warn-icon" name="warning-outline" aria-hidden="true"></ion-icon>
                      <div class="warn-body">
                        <p class="warn-title">Para tener en cuenta</p>
                        <p>{{ nw }}</p>
                      </div>
                    </section>
                  }
                }

                <section aria-label="Ejercicios" class="results">
                  @if (searchLoading() || loadingOptions()) {
                    <app-skeleton [rows]="3" [heading]="false" label="Buscando ejercicios"></app-skeleton>
                  } @else if (searchError()) {
                    <p role="alert">No pudimos cargar los ejercicios.</p>
                    <ion-button fill="outline" (click)="loadSearchCatalog()">Reintentar</ion-button>
                  } @else {
                    <p class="hint" role="status">{{ resultsSummary() }}</p>
                    @if (emptyHelp(); as help) {
                      <div class="empty-help pz-box">
                        <p>{{ help.why }}</p>
                        @if (help.action) {
                          <ion-button fill="outline" (click)="resetFilters()">{{ help.action }}</ion-button>
                        }
                      </div>
                    }
                    @if (!query().trim() && part() && recommendedOptions().length > 0) {
                      <h4 class="sec">
                        <ion-icon name="star" aria-hidden="true"></ion-icon> Recomendados para
                        {{ part()!.label.toLowerCase() }}
                      </h4>
                      @for (o of recommendedOptions(); track o.exercise.id) {
                        <ng-container *ngTemplateOutlet="optRow; context: { $implicit: o }"></ng-container>
                      }
                      @if (guide(); as g) {
                        <details class="pz-fold">
                          <summary>Consejos para esta zona</summary>
                          <ul class="tips">
                            @for (t of g.tips; track t) {
                              <li>{{ t }}</li>
                            }
                          </ul>
                          @if (pairParts().length > 0) {
                            <p class="hint">Combina bien el mismo día con: {{ g.pairWhy }}</p>
                            <div class="parts">
                              @for (pp of pairParts(); track pp.id) {
                                <button type="button" class="part-btn" (click)="selectZone(pp.id)">
                                  {{ pp.label }}
                                </button>
                              }
                            </div>
                          }
                        </details>
                      }
                    }
                    @for (g of resultGroups(); track g.key) {
                      @if (g.heading) {
                        <h4 class="sec region-head">{{ g.heading }}</h4>
                      }
                      @for (o of g.items; track o.exercise.id) {
                        <ng-container *ngTemplateOutlet="optRow; context: { $implicit: o }"></ng-container>
                      }
                    }
                    @if (hiddenCount() > 0) {
                      <ion-button expand="block" fill="outline" (click)="showMore()"
                        >Mostrar más ({{ hiddenCount() }} sin ver)</ion-button
                      >
                    }
                  }
                </section>

                <div class="create-own">
                  <span>¿No está en la lista?</span>
                  <ion-button fill="clear" (click)="createOwn()">Crear ejercicio</ion-button>
                </div>
              </section>
            }
            @case (3) {
              <!-- ========== PASO 3: Series y esfuerzo ========== -->
              <section aria-labelledby="step-title">
                <h2 id="step-title" class="step-title" tabindex="-1">Series y esfuerzo</h2>
                <p class="lead">
                  Ya vienen ajustadas. Cambia solo si quieres.
                  @if (!tm.manualAdvancedFields()) {
                    El esfuerzo se ajusta solo según tu perfil.
                  }
                </p>
                <app-day-chips
                  [chips]="dayChips()"
                  [active]="dayIdx()"
                  groupLabel="Elige el día que quieres ajustar"
                  (pick)="selectDay($event)"
                ></app-day-chips>
                <div class="day-head">
                  <h3>Día {{ dayIdx() + 1 }} · {{ day().length ? dayName(dayIdx()) : 'Vacío' }}</h3>
                  <ng-container *ngTemplateOutlet="timeMeter"></ng-container>
                </div>
                @for (w of currentDayWarnings(); track w.id) {
                  @if (w.level !== 'info') {
                    <ng-container *ngTemplateOutlet="warnTpl; context: { $implicit: w }"></ng-container>
                  }
                }
                <p class="hint drop-notice" role="status">{{ dropNotice() }}</p>

                @if (day().length === 0) {
                  <div class="empty">
                    <p>Este día no tiene ejercicios.</p>
                    <ion-button (click)="goTo(2)">Agregar ejercicios</ion-button>
                  </div>
                }
                @for (it of day(); track it.exercise.id; let k = $index) {
                  <article class="ex-card pz-box" [attr.aria-label]="name(it.exercise)">
                    <header class="ex-head">
                      <h4>{{ name(it.exercise) }}</h4>
                      @if (!editMode && changed(it)) {
                        <span class="custom">Personalizado</span>
                      }
                    </header>
                    @for (f of fields; track f.key) {
                      <div class="field">
                        <span aria-hidden="true">{{ f.label }}</span>
                        <ion-button
                          fill="outline"
                          (click)="bump(k, f.key, -f.step)"
                          [attr.aria-label]="'Menos ' + f.label.toLowerCase() + ' de ' + name(it.exercise)"
                        >
                          <ion-icon slot="icon-only" name="remove"></ion-icon>
                        </ion-button>
                        <strong aria-live="polite" [attr.aria-label]="f.label + ': ' + fieldText(it, f.key)">{{
                          fieldText(it, f.key)
                        }}</strong>
                        <ion-button
                          fill="outline"
                          (click)="bump(k, f.key, f.step)"
                          [attr.aria-label]="'Más ' + f.label.toLowerCase() + ' de ' + name(it.exercise)"
                        >
                          <ion-icon slot="icon-only" name="add"></ion-icon>
                        </ion-button>
                      </div>
                    }
                    @if (restNote(it); as n) {
                      <p class="rest-note"><ion-icon name="warning-outline" aria-hidden="true"></ion-icon> {{ n }}</p>
                    }
                    @if (tm.manualAdvancedFields() && (canRir(it) || canDrop(it) || canNotes(it))) {
                      <details class="pz-fold">
                        <summary>Esfuerzo (RIR), drop set y notas</summary>
                        @if (canRir(it)) {
                          <div class="field" role="group" [attr.aria-label]="'RIR objetivo de ' + name(it.exercise)">
                            <span aria-hidden="true">RIR objetivo</span>
                            <ion-button
                              fill="outline"
                              [disabled]="rirOf(it) <= 0"
                              (click)="bumpRir(k, -1)"
                              [attr.aria-label]="'Menos RIR objetivo de ' + name(it.exercise)"
                            >
                              <ion-icon slot="icon-only" name="remove"></ion-icon>
                            </ion-button>
                            <strong>{{ rirOf(it) }}</strong>
                            <ion-button
                              fill="outline"
                              [disabled]="rirOf(it) >= maxRir"
                              (click)="bumpRir(k, 1)"
                              [attr.aria-label]="'Más RIR objetivo de ' + name(it.exercise)"
                            >
                              <ion-icon slot="icon-only" name="add"></ion-icon>
                            </ion-button>
                          </div>
                          <p class="hint">
                            RIR es cuántas repeticiones te quedan en reserva al terminar la serie (0 = al límite).
                            @if (rirDefault(it) !== null) {
                              Para ti la app usaría {{ rirDefault(it) }}.
                            }
                          </p>
                          <app-term-help term="rir"></app-term-help>
                        }
                        @if (canDrop(it)) {
                          <div class="drop-toggle">
                            <ion-toggle [checked]="it.drop === true" (ionChange)="setDrop(k, $event)">
                              Drop set en la última serie
                            </ion-toggle>
                          </div>
                          <p class="hint">
                            Tras la última serie bajas el peso (un 25 %) y sigues hasta cerca del fallo. Máximo
                            {{ maxDrops }} por día.
                          </p>
                          <app-term-help term="dropset"></app-term-help>
                        }
                        @if (canNotes(it)) {
                          <ion-textarea
                            class="item-notes"
                            label="Notas del ejercicio (opcional)"
                            labelPlacement="floating"
                            fill="outline"
                            [maxlength]="maxNotes"
                            [counter]="true"
                            [autoGrow]="true"
                            [value]="it.notes ?? ''"
                            (ionInput)="setNotes(k, $event.detail.value)"
                          ></ion-textarea>
                        }
                      </details>
                    }
                    @if (needsReset(it)) {
                      <ion-button fill="clear" size="small" class="reset" (click)="resetItem(k)">
                        <ion-icon slot="start" name="refresh" aria-hidden="true"></ion-icon>
                        Volver a lo recomendado en {{ name(it.exercise) }}
                      </ion-button>
                    }
                  </article>
                }
              </section>
            }
            @case (4) {
              <!-- ========== PASO 4: Revisar y guardar ========== -->
              <section aria-labelledby="step-title">
                <h2 id="step-title" class="step-title" tabindex="-1">Revisar y guardar</h2>

                @if (blockers().length > 0) {
                  <section class="status bad pz-box pz-fill-danger" role="alert" aria-labelledby="block-title">
                    <h3 id="block-title" class="status-title">
                      <ion-icon name="alert-circle" aria-hidden="true"></ion-icon>
                      No se puede guardar todavía
                    </h3>
                    <p>
                      {{
                        blockers().length === 1
                          ? 'Hay 1 cosa que corregir:'
                          : 'Hay ' + blockers().length + ' cosas que corregir:'
                      }}
                    </p>
                    <ul class="issues">
                      @for (b of blockers(); track b.id) {
                        <li>
                          <p>{{ b.text }}</p>
                          <ion-button size="small" (click)="fix(b)">Ir a corregirlo</ion-button>
                        </li>
                      }
                    </ul>
                  </section>
                } @else if (emptyDays().length > 0 || recommendations().length > 0) {
                  <p class="status ok pz-box pz-fill-sky" role="status">
                    <ion-icon name="bulb-outline" aria-hidden="true"></ion-icon>
                    Puedes guardar. Revisa lo de abajo antes.
                  </p>
                } @else {
                  <p class="status ok pz-box pz-fill-mint" role="status">
                    <ion-icon name="star" aria-hidden="true"></ion-icon>
                    Todo en orden: no hay nada que corregir.
                  </p>
                }

                @if (authorizedNotes().length > 0) {
                  <section class="status pz-box pz-fill-sky" role="status" aria-labelledby="auth-title">
                    <h3 id="auth-title" class="status-title">
                      <ion-icon name="information-circle-outline" aria-hidden="true"></ion-icon>
                      Autorizado por tu profesional
                    </h3>
                    <ul class="issues">
                      @for (a of authorizedNotes(); track a.id) {
                        <li>
                          <p>{{ a.text }}</p>
                        </li>
                      }
                    </ul>
                  </section>
                }

                @if (emptyDays().length > 0) {
                  <section class="status pz-box pz-fill-yellow" aria-labelledby="empty-title">
                    <h3 id="empty-title" class="status-title">
                      <ion-icon name="warning-outline" aria-hidden="true"></ion-icon> Falta agregar ejercicios
                    </h3>
                    <ul class="issues">
                      @for (i of emptyDays(); track i) {
                        <li>
                          <p>El Día {{ i + 1 }} no tiene ejercicios. Si guardas así, ese día no se incluye.</p>
                          <ion-button size="small" (click)="fix({ day: i })">Ir a corregirlo</ion-button>
                        </li>
                      }
                    </ul>
                  </section>
                }

                @if (recommendations().length > 0) {
                  <h3 class="sec">Recomendaciones</h3>
                  <p class="hint">Estas no impiden guardar: tú decides si las sigues.</p>
                  @for (w of recommendations(); track w.id) {
                    <ng-container *ngTemplateOutlet="warnTpl; context: { $implicit: w, fixable: true }"></ng-container>
                  }
                }

                <h3 class="sec">Tu rutina</h3>
                <p class="plan-title">{{ finalName() }}</p>
                @for (d of days(); track $index; let i = $index) {
                  <div class="sum-day">
                    <div>
                      <strong>Día {{ i + 1 }} · {{ d.length ? dayName(i) : 'Vacío' }}</strong>
                      <small>
                        {{ d.length }} {{ plural(d.length, 'ejercicio', 'ejercicios') }} · unos
                        {{ analysis().dayMinutes[i] }} min
                        @if (analysis().dayMinutes[i] > minutes() + 10) {
                          · <ion-icon name="warning-outline" aria-hidden="true"></ion-icon> más que tus
                          {{ minutes() }} min
                        }
                      </small>
                    </div>
                    <ion-button
                      fill="outline"
                      size="small"
                      [attr.aria-label]="'Editar el día ' + (i + 1)"
                      (click)="fix({ day: i })"
                      >Editar</ion-button
                    >
                  </div>
                }

                <div class="gauge pz-box pz-fill-section" [attr.data-level]="analysis().intensity.level">
                  <span>Intensidad total</span>
                  <strong>{{ analysis().intensity.label }}</strong>
                  <div class="bars" aria-hidden="true">
                    @for (n of [1, 2, 3, 4]; track n) {
                      <i [class.on]="n <= analysis().intensity.level"></i>
                    }
                  </div>
                  <small>{{ analysis().intensity.text }} {{ analysis().totalSets }} series a la semana.</small>
                </div>

                <details class="pz-fold">
                  <summary>Series por músculo a la semana</summary>
                  <p class="hint">Para progresar: {{ range()[0] }} a {{ range()[1] }} por músculo.</p>
                  @for (v of analysis().weekly; track v.muscle) {
                    <div class="vol">
                      <span>{{ muscleLabel(v.muscle) }}</span>
                      <div class="track pz-meter">
                        @if (v.sets > 0) {
                          <div class="fill pz-meter-fill" [class]="v.status" [style.width.%]="volPct(v.sets)"></div>
                        }
                      </div>
                      <strong>{{ v.sets }}</strong>
                    </div>
                  }
                </details>
              </section>
            }
          }
        }
      </div>
    </ion-content>

    <!-- Acciones del asistente siempre abajo (Fitts): Atrás a la izquierda, avanzar a la derecha -->
    @if (!loading() && !loadError()) {
      <ion-footer>
        <ion-toolbar>
          <div class="actions">
            @if (nextHint(); as h) {
              <p class="why" id="next-why">{{ h }}</p>
            }
            <div class="buttons">
              @if (step() > 1) {
                <ion-button fill="outline" size="large" class="back" (click)="back()">
                  <ion-icon slot="start" name="chevron-back" aria-hidden="true"></ion-icon>Atrás
                </ion-button>
              }
              <ion-button
                color="primary"
                class="main"
                size="large"
                [disabled]="nextDisabled()"
                [attr.aria-describedby]="nextHint() ? 'next-why' : null"
                (click)="next()"
              >
                @if (step() < 4) {
                  Siguiente<ion-icon slot="end" name="chevron-forward" aria-hidden="true"></ion-icon>
                } @else {
                  {{ saving() ? 'Guardando…' : editMode ? 'Guardar cambios' : 'Guardar rutina' }}
                }
              </ion-button>
            </div>
          </div>
        </ion-toolbar>
      </ion-footer>
    }

    <app-tab-bar active="plan"></app-tab-bar>

    <!-- Barra de tiempo del día -->
    <ng-template #timeMeter>
      <div class="time" [class.over]="dayMinutesNow() > minutes() + 10">
        <div class="time-track pz-meter">
          @if (timePct() > 0) {
            <div class="time-fill pz-meter-fill" [style.width.%]="timePct()"></div>
          }
        </div>
        <span
          >{{ dayMinutesNow() }} de {{ minutes() }} min · {{ day().length }} de {{ maxPerDay }}
          {{ plural(maxPerDay, 'ejercicio', 'ejercicios') }}</span
        >
      </div>
    </ng-template>

    <!-- Aviso de la validación de seguridad compartida: icono + título llano + explicación (+ acción) -->
    <ng-template #warnTpl let-w let-fixable="fixable">
      <section
        class="warn pz-box"
        [class.alto]="w.level === 'alto'"
        [class.medio]="w.level === 'medio'"
        [class.pz-fill-danger]="w.level === 'alto'"
        [class.pz-fill-yellow]="w.level === 'medio'"
        [class.pz-fill-sky]="w.level !== 'alto' && w.level !== 'medio'"
        [attr.role]="w.level === 'alto' ? 'alert' : null"
      >
        <ion-icon
          class="warn-icon"
          [name]="w.level === 'alto' ? 'alert-circle' : w.level === 'medio' ? 'warning-outline' : 'bulb-outline'"
          aria-hidden="true"
        ></ion-icon>
        <div class="warn-body">
          <p class="warn-title">
            {{ w.level === 'alto' ? 'Cuidado' : w.level === 'medio' ? 'Para tener en cuenta' : 'Sugerencia' }}
          </p>
          <p>{{ w.text }}</p>
          <div class="warn-actions">
            @if (w.action; as a) {
              <ion-button size="small" (click)="applyAction(a)">{{ a.label }}</ion-button>
            }
            @if (fixable && w.day !== undefined) {
              <ion-button size="small" fill="outline" (click)="fix({ day: w.day })">Ir a corregirlo</ion-button>
            }
          </div>
        </div>
      </section>
    </ng-template>

    <ng-template #optRow let-o>
      <div
        class="opt pz-box"
        [class.rec]="o.recommended && !o.availability?.reasons?.length"
        [class.pz-fill-mint]="o.recommended && !o.availability?.reasons?.length"
        [class.blocked]="o.availability?.status === 'bloqueado'"
      >
        @if (img(o.exercise); as src) {
          <img [src]="src" alt="" width="64" height="48" loading="lazy" decoding="async" />
        }
        <span class="opt-text">
          <strong>{{ name(o.exercise) }}</strong>
          <small class="mus">{{ muscleLabel(o.exercise.primary_muscles[0]) }}</small>
          @if (ownTags(o.exercise).length) {
            <small class="own-tags">
              @for (t of ownTags(o.exercise); track t) {
                <span class="tag">{{ t }}</span>
              }
            </small>
          }
          @if (o.item) {
            <small
              >{{ o.item.sets }} series de {{ o.item.reps_min }} a {{ o.item.reps_max }} · descanso
              {{ clock(o.item.rest_seconds) }}</small
            >
          }
          @for (r of o.availability?.reasons ?? []; track r.text) {
            <small class="reason" [class.reason-block]="o.availability?.status === 'bloqueado'">
              <ion-icon
                [name]="o.availability?.status === 'bloqueado' ? 'alert-circle' : 'information-circle-outline'"
                aria-hidden="true"
              ></ion-icon>
              <span>
                <span class="pz-sr-only">{{
                  o.availability?.status === 'bloqueado' ? 'No recomendado: ' : 'Aviso: '
                }}</span>{{ r.text }}</span
              >
            </small>
          }
        </span>
        <div class="opt-actions">
          @if (inDay(o.exercise.id)) {
            <ion-button
              fill="outline"
              (click)="removeById(o.exercise.id)"
              [attr.aria-label]="'Quitar ' + name(o.exercise)"
              >Quitar</ion-button
            >
          } @else if (o.availability?.status === 'bloqueado') {
            <ion-button
              fill="outline"
              [attr.aria-label]="'Me lo autorizaron: ' + name(o.exercise)"
              (click)="authorize(o)"
              >Me lo autorizaron</ion-button
            >
          } @else {
            <ion-button (click)="addOption(o)" [attr.aria-label]="'Agregar ' + name(o.exercise)">Agregar</ion-button>
          }
          @if (isCleared(o.exercise.id)) {
            <ion-button
              fill="clear"
              size="small"
              [attr.aria-label]="'Retirar la autorización de ' + name(o.exercise)"
              (click)="revokeClearance(o)"
              >Retirar autorización</ion-button
            >
          }
          @if (isMine(o.exercise)) {
            <ion-button
              class="own-manage"
              fill="clear"
              size="small"
              (click)="manageOwn(o.exercise)"
              [attr.aria-label]="'Opciones de ' + name(o.exercise)"
              >Editar o eliminar</ion-button
            >
          }
        </div>
      </div>
    </ng-template>
  `,
  styleUrl: 'manual.page.scss',
})
export class ManualPage implements OnInit {
  protected readonly plural = plural;
  protected readonly count = count;
  readonly tm = inject(TrainingModeService);
  private readonly profiles = inject(ProfileService);
  private readonly catalog = inject(ExerciseService);
  private readonly ownUi = inject(OwnExerciseUi);
  private readonly ownGear = inject(OwnGearService);
  private readonly clearanceSvc = inject(ExerciseClearanceService);
  private readonly clearanceUi = inject(ClearanceUi);
  private readonly routines = inject(RoutineService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly toasts = inject(ToastController);
  private readonly modals = inject(ModalController);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly content = viewChild(IonContent);
  /** Borrador de la rutina a mano, ligado a la persona con sesión al abrir la pantalla. */
  private readonly drafts = inject(DraftService).forCurrentUser();

  /** Id de la rutina que se edita (ruta /editar-rutina/:id); null al crear una nueva. */
  readonly editId: string | null = this.route.snapshot.paramMap.get('id');
  readonly editMode = this.editId !== null;

  readonly steps = STEPS;
  readonly zoneIds = ZONE_IDS;
  readonly maxPerDay = MAX_EXERCISES_PER_DAY;
  readonly maxDays = MAX_DAYS;
  readonly maxPlanName = MAX_PLAN_NAME;
  readonly maxDayName = MAX_DAY_NAME;
  readonly searchLimit = SEARCH_LIMIT;
  readonly fields: { key: Field; label: string; step: number }[] = [
    { key: 'sets', label: 'Series', step: 1 },
    { key: 'reps_min', label: 'Repeticiones mín.', step: 1 },
    { key: 'reps_max', label: 'Repeticiones máx.', step: 1 },
    { key: 'rest_seconds', label: 'Descanso', step: 15 },
  ];

  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly saving = signal(false);
  readonly step = signal<Step>(1);
  readonly place = signal('');
  readonly planName = signal('');
  readonly days = signal<PlanDay[]>([]);
  /** Nombre propio de cada día ('' = automático). Siempre del mismo largo que `days`. */
  readonly dayNames = signal<string[]>([]);
  readonly dayIdx = signal(0);
  readonly view = signal<BodyView>('front');
  readonly showMap = signal(false);
  readonly query = signal('');
  readonly searchLoading = signal(false);
  readonly searchError = signal(false);
  private readonly searchCatalog = signal<PartOption[] | null>(null);
  private searchGeneration = 0;
  /** Entrada del generador de la última carga: sirve para prescribir ejercicios que no propone el generador. */
  private generatorCache: GeneratorInput | null = null;
  private availCtx: AvailabilityContext | null = null;
  private readonly availMap = signal<ReadonlyMap<string, ExerciseAvailability>>(new Map());
  /** Ejercicios que la persona marcó como autorizados por su profesional. */
  readonly clearances = signal<ReadonlySet<string>>(new Set());
  readonly onlyFit = signal(false);
  private readonly limit = signal(SEARCH_LIMIT);
  readonly part = signal<BodyPart | null>(null);
  readonly options = signal<PartOption[]>([]);
  readonly loadingOptions = signal(false);
  readonly muscleFilter = signal<string>('all');
  /** Bloqueo de seguridad al guardar: queda visible en la revisión hasta el siguiente intento. */
  readonly saveBlock = signal<string | null>(null);
  /** Mensaje para lectores de pantalla (mover o quitar un ejercicio). */
  readonly announce = signal('');
  /** Foto del plan al abrir una rutina para editar: sirve para saber si hay cambios sin guardar. */
  private readonly initialSnapshot = signal<string | null>(null);
  private readonly saved = signal(false);

  readonly name = (e: Exercise) => exerciseName(e);
  readonly countExercises = (n: number) => count(n, 'ejercicio', 'ejercicios');
  /** Todo el catálogo con su disponibilidad para esta persona. */
  private readonly catalogAll = computed<PartOption[]>(() => {
    const raw = this.searchCatalog();
    const map = this.availMap();
    return raw ? raw.map((o) => ({ ...o, availability: map.get(o.exercise.id) })) : [];
  });
  /** El catálogo con los filtros de zona, músculo y "solo los que me convienen" (sin el texto de búsqueda). */
  private readonly filtered = computed(() => {
    const zone = this.part()?.muscles;
    const muscle = this.muscleFilter();
    return this.catalogAll().filter(
      (o) =>
        (!zone || zone.includes(o.muscle)) &&
        (muscle === 'all' || o.muscle === muscle) &&
        (!this.onlyFit() || (o.availability?.status ?? 'disponible') === 'disponible'),
    );
  });
  /** Lista por grupos: por implemento y por nombre si hay búsqueda; por tipo de equipo si hay zona; plana si no. */
  private readonly allGroups = computed<{ key: string; heading: string; items: PartOption[] }[]>(() => {
    const q = this.query().trim();
    const items = this.filtered();
    if (q) {
      const r = searchExercises(q, items, this.name, this.ownGear.options());
      return [
        ...r.byGear.map((g) => ({
          key: `g-${g.gear.code}`,
          heading: `Por implemento: ${g.gear.label}`,
          items: g.items,
        })),
        ...(r.byName.length ? [{ key: 'name', heading: 'Por nombre', items: r.byName }] : []),
      ];
    }
    const recommended = new Set(this.part() ? this.recommendedOptions().map((o) => o.exercise.id) : []);
    const rest = items.filter((o) => !recommended.has(o.exercise.id));
    if (this.part()) {
      const order = ['Máquinas', 'Poleas', 'Peso libre', 'Peso corporal'];
      const groups = new Map<string, PartOption[]>();
      for (const o of rest) {
        const g = this.equipmentGroup(o.exercise);
        groups.set(g, [...(groups.get(g) ?? []), o]);
      }
      return order
        .filter((g) => groups.has(g))
        .map((label) => ({ key: label, heading: label, items: groups.get(label)! }));
    }
    return rest.length ? [{ key: 'all', heading: '', items: rest }] : [];
  });
  private readonly totalResults = computed(() => this.allGroups().reduce((n, g) => n + g.items.length, 0));
  /** Lo que se muestra ahora (con tope; "Mostrar más" lo sube). */
  readonly resultGroups = computed(() => {
    let left = this.limit();
    const out: { key: string; heading: string; items: PartOption[] }[] = [];
    for (const g of this.allGroups()) {
      if (left <= 0) break;
      out.push({ ...g, items: g.items.slice(0, left) });
      left -= g.items.length;
    }
    return out;
  });
  readonly hiddenCount = computed(() => Math.max(0, this.totalResults() - this.limit()));
  readonly resultsSummary = computed(() => {
    const n = this.totalResults();
    if (n === 0) return '';
    const shown = Math.min(n, this.limit());
    return shown < n ? `Mostrando ${shown} de ${this.countExercises(n)}.` : this.countExercises(n);
  });
  /** Si no hay resultados: por qué y qué cambiar (nunca una pantalla vacía sin explicación). */
  readonly emptyHelp = computed<{ why: string; action: string } | null>(() => {
    if (this.searchLoading() || this.searchCatalog() === null || this.totalResults() > 0) return null;
    const q = this.query().trim();
    const zone = this.part();
    if (this.onlyFit()) {
      return {
        why: 'El filtro "Solo los que me convienen" oculta los ejercicios que no encajan con tu perfil, nivel o equipo. Cámbialo a "Todos los ejercicios" para verlos con su motivo.',
        action: 'Mostrar todos',
      };
    }
    if (zone || this.muscleFilter() !== 'all') {
      return {
        why: `No hay ejercicios${q ? ` con "${q}"` : ''} en ${zone ? zone.label.toLowerCase() : 'ese músculo'}. Prueba con otra zona o quita el filtro.`,
        action: 'Quitar filtros',
      };
    }
    if (q) {
      return {
        why: `Nada coincide con "${q}". Prueba con otro nombre (por ejemplo "sentadilla") o con un implemento ("barra", "polea", "anillas").`,
        action: 'Borrar la búsqueda',
      };
    }
    return { why: 'No hay ejercicios en el catálogo con estos filtros.', action: 'Quitar filtros' };
  });

  // ---------- Perfil ----------
  readonly athlete = computed(() => {
    const h = this.profiles.health();
    if (!h) return null;
    const pr = this.profiles.profile();
    return buildAthleteProfile(h, this.profiles.injuries(), ageFrom(pr?.birth_date ?? null), pr?.gender ?? null);
  });
  readonly minutes = computed(() => this.athlete()?.minutes ?? 60);
  readonly goalLabel = computed(() => goalText(this.profiles.health()?.goal));
  readonly levelLabel = computed(() => labelOf(EXPERIENCE_OPTIONS, this.profiles.health()?.experience).split(' (')[0]);
  readonly places = computed(() =>
    (this.profiles.health()?.places ?? []).map((p) => ({ value: p, label: labelOf(PLACE_OPTIONS, p) })),
  );

  // ---------- Plan ----------
  readonly day = computed(() => this.days()[this.dayIdx()] ?? []);
  readonly totalItems = computed(() => this.days().reduce((n, d) => n + d.length, 0));
  readonly analysis = computed(() => {
    const p = this.athlete();
    return p
      ? analyzePlan(this.days(), p, this.blockedMuscles(), this.catalog.contraindications(), this.clearances())
      : {
          warnings: [] as PlanWarning[],
          weekly: [],
          dayMinutes: [],
          totalSets: 0,
          intensity: { level: 1 as const, label: '', text: '' },
          blocks: [],
          authorized: [],
        };
  });
  readonly dayMinutesNow = computed(() => this.analysis().dayMinutes[this.dayIdx()] ?? 0);
  readonly timePct = computed(() => Math.min(100, (this.dayMinutesNow() / Math.max(1, this.minutes())) * 100));
  /** Avisos del día elegido (Proximidad: junto a su lista), sin el de "día vacío". */
  readonly currentDayWarnings = computed(() =>
    this.analysis().warnings.filter((w) => w.day === this.dayIdx() && !w.id.startsWith('vacio')),
  );
  /** Chips de día de los pasos 2 y 3. */
  readonly dayChips = computed<DayChip[]>(() =>
    this.days().map((d, i) => ({
      text: `Día ${i + 1} · ${d.length}`,
      label: this.dayLabel(i),
      alert: this.dayAlerts(i) > 0,
    })),
  );
  readonly range = computed<[number, number]>(() => (this.athlete()?.beginner ? [6, 15] : [10, 20]));

  // ---------- Revisión ----------
  /** Días sin ejercicios (0-based): se puede guardar sin ellos, pero se avisa. */
  readonly emptyDays = computed(() =>
    this.days()
      .map((d, i) => (d.length === 0 ? i : -1))
      .filter((i) => i >= 0),
  );
  /** Lo que impide guardar: los bloqueos de seguridad (los mismos que valida la base) y el último rechazo al guardar. */
  readonly blockers = computed<Issue[]>(() => {
    const out: Issue[] = this.analysis().blocks.map((f, i) => {
      const ex = this.days()
        .flat()
        .find((it) => it.exercise.id === f.exercise_id)?.exercise;
      return {
        id: `bloqueo-${i}`,
        kind: 'bloqueo',
        level: 'alto',
        day: f.day !== undefined ? f.day - 1 : null,
        text: `${f.day !== undefined ? `Día ${f.day}: ` : ''}${ex ? `${this.name(ex)}. ` : ''}${f.message} Quítalo o cámbialo por otro.`,
      };
    });
    const server = this.saveBlock();
    if (server && out.length === 0) {
      out.push({ id: 'bloqueo-servidor', kind: 'bloqueo', level: 'alto', day: null, text: server });
    }
    if (this.totalItems() === 0) {
      out.push({
        id: 'bloqueo-vacio',
        kind: 'bloqueo',
        level: 'alto',
        day: 0,
        text: 'Agrega al menos un ejercicio para guardar la rutina.',
      });
    }
    return out;
  });
  /** Ejercicios con advertencia de salud que la persona declaró autorizados: se avisan, no bloquean. */
  readonly authorizedNotes = computed(() =>
    (this.analysis().authorized ?? []).map((f, i) => {
      const ex = this.days()
        .flat()
        .find((it) => it.exercise.id === f.exercise_id)?.exercise;
      return {
        id: `autorizado-${i}`,
        text: `${f.day !== undefined ? `Día ${f.day}: ` : ''}${ex ? `${this.name(ex)}. ` : ''}${f.message}`,
      };
    }),
  );
  /** En la revisión: primero los generales y luego los de cada día (sin el de "día vacío": va aparte). */
  readonly recommendations = computed(() => {
    const ws = this.analysis().warnings.filter((w) => !w.id.startsWith('vacio'));
    return [...ws.filter((w) => w.day === undefined), ...ws.filter((w) => w.day !== undefined)];
  });
  readonly finalName = computed(() => this.routineName());

  // ---------- Navegación del asistente ----------
  readonly nextDisabled = computed(() => {
    if (this.saving()) return true;
    if (this.step() === 2) return this.totalItems() === 0;
    if (this.step() === 4) return this.blockers().length > 0;
    return false;
  });
  /** Por qué el botón principal está apagado (visible, no solo un color). */
  readonly nextHint = computed(() => {
    if (this.step() === 2 && this.totalItems() === 0) return 'Agrega al menos un ejercicio para seguir.';
    if (this.step() === 4 && this.blockers().length > 0) return 'Corrige lo marcado arriba para poder guardar.';
    return '';
  });
  /** ¿Hay cambios sin guardar? Solo al editar: al crear, el borrador automático los conserva. */
  readonly dirty = computed(() => {
    const initial = this.initialSnapshot();
    return this.editMode && !this.saved() && initial !== null && initial !== this.snapshot();
  });

  // ---------- Lesiones ----------
  readonly injuryText = computed(() =>
    this.profiles
      .injuries()
      .filter((i) => i.status === 'activa')
      .map((i) => labelOf(BODY_AREA_OPTIONS, i.body_area).toLowerCase())
      .join(', '),
  );
  readonly injuredParts = computed(() => {
    const areas = new Set(
      this.profiles
        .injuries()
        .filter((i) => i.status === 'activa')
        .map((i) => i.body_area),
    );
    const risky = new Set(
      this.catalog
        .areaMuscles()
        .filter((a) => areas.has(a.area) && a.risk === 'alto')
        .map((a) => a.muscle),
    );
    return Object.values(BODY_PARTS)
      .filter((p) => p.muscles.some((m) => risky.has(m)))
      .map((p) => p.id);
  });
  readonly blockedMuscles = computed(() => new Set(this.injuredParts().flatMap((id) => BODY_PARTS[id]?.muscles ?? [])));
  readonly activeParts = computed(() =>
    Object.values(BODY_PARTS)
      .filter((p) => this.partCount(p.id) > 0)
      .map((p) => p.id),
  );

  // ---------- Zona elegida ----------
  readonly guide = computed(() => (this.part() ? (PART_GUIDE[this.part()!.id] ?? null) : null));
  readonly pairParts = computed(() =>
    (this.guide()?.pairsWith ?? [])
      .filter((id) => !this.injuredParts().includes(id))
      .map((id) => BODY_PARTS[id])
      .filter((p): p is BodyPart => !!p),
  );
  readonly recommendedOptions = computed(() =>
    this.options()
      .filter((o) => o.recommended)
      .map((o) => ({ ...o, availability: this.availMap().get(o.exercise.id) })),
  );
  readonly neighborWarning = computed(() => {
    const pt = this.part();
    if (!pt) return null;
    const m = pt.muscles.find((x) => neighborConflict(this.days(), this.dayIdx(), x) !== null);
    if (!m) return null;
    const n = neighborConflict(this.days(), this.dayIdx(), m)!;
    return `Ojo: ya entrenas ${MUSCLE_ES[m] ?? m} el Día ${n + 1}, pegado a este. Necesita unas 48 h para recuperarse.`;
  });

  /** Foto del plan (ejercicios, series y nombres) para detectar cambios. */
  private snapshot(): string {
    return JSON.stringify({
      n: this.planName().trim(),
      d: this.dayNames(),
      x: this.days().map((d) =>
        d.map((it) => [
          it.exercise.id,
          it.sets,
          it.reps_min,
          it.reps_max,
          it.rest_seconds,
          it.notes,
          it.rir ?? null,
          it.drop === true,
        ]),
      ),
    });
  }

  constructor() {
    addIcons({
      star,
      barbellOutline,
      locationOutline,
      warningOutline,
      bulbOutline,
      add,
      alertCircle,
      arrowDown,
      arrowUp,
      chevronBack,
      chevronForward,
      ellipsisHorizontal,
      informationCircleOutline,
      refresh,
      remove,
      trash,
    });
    // Tesler: borrador automático; si sale y vuelve, sigue donde quedó. Al editar una rutina guardada no
    // se escribe: el borrador es solo de la rutina nueva y editar no debe pisarlo.
    effect(() => {
      if (this.loading() || this.editMode) return;
      const draft: Draft = {
        place: this.place(),
        step: this.step(),
        planName: this.planName(),
        dayNames: this.dayNames(),
        days: this.days().map((d) =>
          d.map((it) => ({
            exercise_id: it.exercise.id,
            sets: it.sets,
            reps_min: it.reps_min,
            reps_max: it.reps_max,
            rest_seconds: it.rest_seconds,
            notes: it.notes,
            rir: it.rir ?? null,
            drop: it.drop === true,
            recommended: it.recommended,
          })),
        ),
      };
      this.drafts.set('manual', draft);
    });
  }

  async ngOnInit() {
    try {
      await this.profiles.load();
      await this.catalog.ensureLoaded();
      if (this.editId) await this.loadForEdit(this.editId);
      else if (!(await this.openTemplate(this.route.snapshot.queryParamMap.get('plantilla')))) this.restoreDraft();
      void this.loadSearchCatalog();
    } catch (e) {
      if (!this.editId) throw e;
      this.loadError.set('Revisa tu internet e inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  /** Abre la plantilla; si hay un borrador con ejercicios, pregunta antes de reemplazarlo (prevención de errores). */
  private async openTemplate(id: string | null): Promise<boolean> {
    if (!id || !templateById(id)) return false;
    const draft = this.drafts.get<Draft>('manual');
    if ((draft?.days ?? []).some((d) => d.length > 0)) {
      const role = await this.ask(
        'Tienes una rutina a medio crear',
        '¿Reemplazarla por la plantilla? Se perderá el borrador.',
        [
          { text: 'Cancelar', role: 'cancel' },
          { text: 'Reemplazar', role: 'confirm' },
        ],
      );
      if (role !== 'confirm') return false;
    }
    return this.loadTemplate(id);
  }

  private restoreDraft() {
    const n = Math.min(MAX_DAYS, Math.max(1, this.profiles.health()?.days_per_week ?? 3));
    const draft = this.drafts.get<Draft>('manual');
    const byId = this.catalog.byId();
    const restored = (draft?.days ?? []).map((d) =>
      d
        .filter((x) => byId.has(x.exercise_id))
        .map(
          (x) => ({ ...x, rir: x.rir ?? null, drop: x.drop === true, exercise: byId.get(x.exercise_id)! }) as PlanItem,
        ),
    );
    const total = restored.length > 0 ? Math.min(MAX_DAYS, restored.length) : n;
    this.days.set(Array.from({ length: total }, (_, i) => restored[i] ?? []));
    this.dayNames.set(Array.from({ length: total }, (_, i) => draft?.dayNames?.[i] ?? ''));
    this.dayMeta = Array.from({ length: total }, () => ({}));
    this.planName.set(draft?.planName ?? '');
    const lost = (draft?.days ?? []).flat().filter((x) => !byId.has(x.exercise_id)).length;
    if (lost > 0) {
      void this.toast(
        `${count(lost, 'ejercicio', 'ejercicios')} de tu borrador ya no ${lost === 1 ? 'está disponible' : 'están disponibles'}: Ejercicio no disponible. Lo quitamos del día.`,
        'warning',
      );
    }
    this.place.set(draft?.place || this.profiles.health()?.places?.[0] || 'smartfit');
    // Vuelve al paso donde quedó, si ya tiene lo necesario para estar ahí.
    const saved = draft?.step;
    if (saved && saved >= 1 && saved <= 4 && (saved < 3 || this.totalItems() > 0)) this.step.set(saved as Step);
  }

  /**
   * Abre una plantilla en el asistente con todo precargado (series, repeticiones, RIR, drop sets y notas). Va directo a
   * la revisión: la persona la mira, cambia lo que quiera y la guarda. Devuelve false si no hay plantilla.
   */
  private loadTemplate(id: string | null): boolean {
    const template = id ? templateById(id) : undefined;
    const athlete = this.athlete();
    if (!template || !athlete) return false;
    const byId = this.catalog.byId();
    const { routine, missing } = templateToRoutine(template, byId, athlete);
    this.originals.clear();
    const days = routine.days.map((d) =>
      d.exercises.flatMap((g) => {
        const exercise = byId.get(g.exercise_id);
        if (!exercise) return [];
        const item: PlanItem = {
          exercise,
          sets: g.sets,
          reps_min: g.reps_min,
          reps_max: g.reps_max,
          rest_seconds: g.rest_seconds,
          notes: g.notes ?? null,
          rir: g.rir_target?.[0] ?? null,
          drop: (g.set_plan ?? []).some((s) => s.kind === 'drop'),
          recommended: { sets: g.sets, reps_min: g.reps_min, reps_max: g.reps_max, rest_seconds: g.rest_seconds },
        };
        // Lo que no se toca se guarda tal cual la plantilla (rango de RIR, plan de series); lo cambiado se recalcula.
        this.originals.set(itemKey(item), g);
        return [item];
      }),
    );
    this.days.set(days);
    this.dayNames.set(template.days.map((d) => d.name));
    this.dayMeta = days.map(() => ({}));
    this.planName.set(template.name);
    this.place.set(this.profiles.health()?.places?.[0] || 'smartfit');
    this.requireEffort = routine.require_effort === true;
    this.templateGoal = template.goal;
    this.step.set(4);
    if (missing.length > 0) {
      void this.toast(
        `${count(missing.length, 'ejercicio', 'ejercicios')} de la plantilla no está en el catálogo y se omitió.`,
        'warning',
      );
    }
    void this.toast('Plantilla cargada. Revísala, cambia lo que quieras y guárdala.');
    return true;
  }

  /** La rutina pide anotar el esfuerzo en cada serie (viene de la plantilla o de la rutina que se edita). */
  private requireEffort = false;
  private templateGoal: string | null = null;

  /** Carga una rutina guardada en el asistente (misma validación que al crearla: la hace RoutineService). */
  private async loadForEdit(id: string) {
    const stored = await this.routines.loadById(id);
    if (!stored) {
      this.loadError.set('No la encontramos. Puede que ya la hayas eliminado.');
      return;
    }
    const plan = storedToPlanDays(stored, this.catalog.byId());
    const editable = this.routines.toEditable(stored);
    const days =
      plan.days.length > 0 ? plan.days : [{ dayId: '', name: '', objective: null, estimated_minutes: null, items: [] }];
    this.days.set(days.map((d) => d.items));
    this.dayNames.set(days.map((d) => stripDayPrefix(d.name)));
    this.dayMeta = days.map((d) => ({ dayId: d.dayId || undefined, objective: d.objective ?? undefined }));
    // Lo que no se tocó se guarda tal cual (rol, plan de series, justificación); solo lo cambiado se recalcula.
    this.originals.clear();
    days.forEach((d, i) => {
      for (const it of d.items) {
        const original = editable.days[i]?.exercises.find((x) => x.exercise_id === it.exercise.id);
        if (original) this.originals.set(itemKey(it), original);
      }
    });
    this.planName.set(stored.name ?? '');
    this.place.set(stored.place || this.profiles.health()?.places?.[0] || 'smartfit');
    this.editNotes = stored.notes ? stored.notes.split('\n') : [];
    this.editGoal = stored.goal || null;
    this.requireEffort = editable.require_effort === true;
    this.initialSnapshot.set(this.snapshot());
    const lost = plan.missing.length;
    this.missingCount = lost;
    if (lost > 0) {
      void this.toast(
        `${count(lost, 'ejercicio', 'ejercicios')} de esta rutina ya no ${lost === 1 ? 'está disponible' : 'están disponibles'} y se quitó del día.`,
        'warning',
      );
    }
  }

  private missingCount = 0;
  private editNotes: string[] = [];
  private editGoal: string | null = null;
  /** Ids y objetivo de los días guardados, en el mismo orden que `days` (para actualizarlos en su sitio). */
  private dayMeta: { dayId?: string; objective?: string }[] = [];
  private readonly originals = new Map<string, GeneratedExercise>();

  // ---------- Asistente ----------

  /** Hasta qué paso se puede ir: sin ejercicios no hay nada que ajustar ni revisar. */
  private canEnter(n: number): boolean {
    return n <= 2 || this.totalItems() > 0;
  }

  goTo(n: number) {
    if (n < 1 || n > 4 || !this.canEnter(n) || n === this.step()) return;
    if (this.step() === 4) this.saveBlock.set(null);
    this.step.set(n as Step);
    this.focusStep();
  }

  next() {
    if (this.step() === 4) {
      void this.save();
      return;
    }
    if (this.nextDisabled()) return;
    this.goTo(this.step() + 1);
  }

  back() {
    this.goTo(this.step() - 1);
  }

  /** "Ir a corregirlo": lleva al paso de ejercicios, en el día del problema. */
  fix(target: { day?: number | null }) {
    if (target.day !== undefined && target.day !== null && target.day >= 0 && target.day < this.days().length) {
      this.selectDay(target.day);
    }
    this.goTo(2);
  }

  /** Foco y scroll al cambiar de paso: el lector de pantalla oye el título del paso nuevo. */
  private focusStep() {
    afterNextRender(
      () => {
        this.host.nativeElement.querySelector<HTMLElement>('#step-title')?.focus({ preventScroll: true });
        void this.content()
          ?.scrollToTop(0)
          .catch(() => undefined);
      },
      { injector: this.injector },
    );
  }

  /** Para el guard de salida: al editar con cambios sin guardar pide confirmación. */
  confirmLeave(): Promise<boolean> {
    if (!this.dirty()) return Promise.resolve(true);
    // Si la salida se pide dos veces seguidas (p. ej. el botón Atrás), se pregunta una sola vez.
    this.leavePrompt ??= this.ask('¿Salir sin guardar?', 'Tienes cambios sin guardar. Si sales ahora, se pierden.', [
      { text: 'Seguir editando', role: 'cancel' },
      { text: 'Salir sin guardar', role: 'ok' },
    ])
      .then((r) => r === 'ok')
      .finally(() => (this.leavePrompt = null));
    return this.leavePrompt;
  }

  private leavePrompt: Promise<boolean> | null = null;

  leaveToRoutines() {
    void this.router.navigateByUrl('/rutinas', { replaceUrl: true });
  }

  // ---------- Días ----------

  selectDay(i: number) {
    this.dayIdx.set(i);
  }

  dayAlerts(i: number): number {
    return this.analysis().warnings.filter((w) => w.day === i && w.level !== 'info').length;
  }

  setDayName(i: number, value: string) {
    const text = truncateText(value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ''), MAX_DAY_NAME);
    this.dayNames.update((ns) => ns.map((n, k) => (k === i ? text : n)));
  }

  /** Cambia la cantidad de días; si se quitan días con ejercicios, pide confirmar. */
  async setDayCount(n: number) {
    const target = Math.min(MAX_DAYS, Math.max(1, n));
    const current = this.days().length;
    if (target === current) return;
    if (target > current) {
      const extra = target - current;
      this.days.update((ds) => [...ds, ...Array.from({ length: extra }, () => [] as PlanDay)]);
      this.dayNames.update((ns) => [...ns, ...Array.from({ length: extra }, () => '')]);
      this.dayMeta = [...this.dayMeta, ...Array.from({ length: extra }, () => ({}))];
      this.announce.set(`${count(target, 'día', 'días')} a la semana.`);
      return;
    }
    const lost = this.days()
      .slice(target)
      .reduce((s, d) => s + d.length, 0);
    if (lost > 0) {
      const ok = await this.ask(
        'Quitar un día',
        `El Día ${current} tiene ${count(lost, 'ejercicio', 'ejercicios')}. Si lo quitas, se pierden.`,
        [
          { text: 'Quitar día', role: 'ok' },
          { text: 'Cancelar', role: 'cancel' },
        ],
      );
      if (ok !== 'ok') return;
    }
    this.days.update((ds) => ds.slice(0, target));
    this.dayNames.update((ns) => ns.slice(0, target));
    this.dayMeta = this.dayMeta.slice(0, target);
    this.dayIdx.update((i) => Math.min(i, target - 1));
    this.announce.set(`${count(target, 'día', 'días')} a la semana.`);
  }

  /** Menú del día (Jakob: acciones secundarias en "⋯"). */
  async dayMenu() {
    const i = this.dayIdx();
    const others = this.days()
      .map((_, k) => k)
      .filter((k) => k !== i);
    const sheet = await this.sheets.create({
      header: `Día ${i + 1}`,
      buttons: [
        ...others.map((k) => ({ text: `Copiar al Día ${k + 1}`, data: { copyTo: k } })),
        { text: 'Vaciar este día', role: 'destructive', data: { clear: true } },
        { text: 'Vaciar toda la rutina', role: 'destructive', data: { clearAll: true } },
        { text: 'Cancelar', role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss<{ copyTo?: number; clear?: boolean; clearAll?: boolean }>();
    if (data?.clearAll) {
      await this.clearAll();
      return;
    }
    if (data?.copyTo !== undefined) await this.copyDay(i, data.copyTo);
    if (data?.clear) {
      const ok = await this.ask('Vaciar día', `¿Quitar todos los ejercicios del Día ${i + 1}?`, [
        { text: 'Vaciar', role: 'ok' },
        { text: 'Cancelar', role: 'cancel' },
      ]);
      if (ok === 'ok') this.days.update((ds) => ds.map((d, k) => (k === i ? [] : d)));
    }
  }

  /** Limpia los ejercicios de todos los días (con confirmación y opción de deshacer). */
  async clearAll() {
    const total = this.totalItems();
    if (total === 0) return;
    const ok = await this.ask(
      'Limpiar toda la rutina',
      `Se quitarán los ${total} ejercicios de todos los días. Podrás deshacerlo unos segundos.`,
      [
        { text: 'Limpiar todo', role: 'ok' },
        { text: 'Cancelar', role: 'cancel' },
      ],
    );
    if (ok !== 'ok') return;
    const before = this.days();
    this.days.set(before.map(() => []));
    if (this.step() > 2) this.goTo(2);
    const t = await this.toasts.create({
      message: 'Rutina vacía.',
      duration: 5000,
      position: 'bottom',
      buttons: [{ text: 'Deshacer', role: 'undo' }],
    });
    await t.present();
    const { role } = await t.onDidDismiss();
    if (role === 'undo') this.days.set(before);
  }

  private async copyDay(from: number, to: number) {
    if (this.days()[to].length > 0) {
      const ok = await this.ask('Reemplazar día', `El Día ${to + 1} ya tiene ejercicios. ¿Reemplazarlos?`, [
        { text: 'Reemplazar', role: 'ok' },
        { text: 'Cancelar', role: 'cancel' },
      ]);
      if (ok !== 'ok') return;
    }
    this.days.update((ds) => ds.map((d, k) => (k === to ? ds[from].map((it) => ({ ...it })) : d)));
    await this.toast(`Copiado al Día ${to + 1}.`);
  }

  // ---------- Zonas y ejercicios ----------

  partLabel(id: string): string {
    return BODY_PARTS[id]?.label.replace(' (aductores y abductores)', '') ?? id;
  }

  zoneLabel(id: string): string {
    const added = this.partCount(id);
    const injury = this.injuredParts().includes(id) ? ', zona con lesión' : '';
    return `${this.partLabel(id)}${added ? `, ${this.countExercises(added)} en el día` : ''}${injury}`;
  }

  updateSearch(query: string) {
    this.query.set(query);
    this.limit.set(SEARCH_LIMIT);
    if (!this.searchCatalog() && !this.searchLoading()) void this.loadSearchCatalog();
  }

  /**
   * Vacía la búsqueda; el botón "Borrar" desaparece, así que el foco pasa al buscador tras el render (WCAG 2.4.3).
   * Si un desplegable aún se está cerrando, Ionic le devuelve el foco al terminar (ionDismiss + setFocus):
   * se espera a ese cierre para que el foco no se pierda ni acabe en el desplegable.
   */
  clearSearch() {
    this.updateSearch('');
    afterNextRender(
      () => {
        const root = this.host.nativeElement;
        const focusSearch = () =>
          root.querySelector<HTMLElement>('#manual-exercise-search')?.focus({ preventScroll: true });
        const closing = root.querySelector<HTMLElement>('ion-select.select-expanded');
        if (closing) closing.addEventListener('ionDismiss', () => setTimeout(focusSearch), { once: true });
        else focusSearch();
      },
      { injector: this.injector },
    );
  }

  setMuscleFilter(m: string) {
    this.muscleFilter.set(m || 'all');
    this.limit.set(SEARCH_LIMIT);
  }

  setOnlyFit(v: boolean) {
    this.onlyFit.set(v);
    this.limit.set(SEARCH_LIMIT);
  }

  showMore() {
    this.limit.update((n) => n + SEARCH_LIMIT * 2);
  }

  /** "Quitar filtros": vuelve a la lista completa. */
  resetFilters() {
    this.query.set('');
    this.part.set(null);
    this.options.set([]);
    this.muscleFilter.set('all');
    this.onlyFit.set(false);
    this.limit.set(SEARCH_LIMIT);
  }

  /** Carga TODO el catálogo con su disponibilidad (nivel, equipo, salud) y las autorizaciones de la persona. */
  async loadSearchCatalog() {
    const generation = ++this.searchGeneration;
    this.searchError.set(false);
    this.searchLoading.set(true);
    try {
      const input = await this.routines.generatorInput(this.place(), true);
      if (generation !== this.searchGeneration) return;
      this.generatorCache = input;
      const [cleared] = await Promise.all([
        this.clearanceSvc.list().catch(() => new Set<string>()),
        this.ownGear.load().catch(() => undefined),
      ]);
      if (generation !== this.searchGeneration) return;
      this.clearances.set(cleared);
      // Lo que el generador propondría trae su prescripción; el resto la recibe al agregarlo.
      const items = new Map<string, GeneratedExercise>();
      for (const muscle of new Set(input.exercises.flatMap((e) => e.primary_muscles.slice(0, 1)))) {
        for (const o of exercisesForMuscle(input, muscle)) items.set(o.exercise.id, o.item);
      }
      this.availCtx = {
        health: input.health,
        injuries: input.injuries,
        age: input.age,
        gender: input.gender,
        gear: input.gear,
        areaMuscles: input.areaMuscles,
        exerciseContraindications: input.manualContra,
        avoid: input.avoid,
      };
      const map = new Map<string, ExerciseAvailability>();
      const options = input.exercises.map((exercise) => {
        const availability = exerciseAvailability(exercise, { ...this.availCtx!, clearances: cleared });
        map.set(exercise.id, availability);
        return {
          exercise,
          muscle: exercise.primary_muscles[0] ?? '',
          item: items.get(exercise.id),
          recommended: false,
        } satisfies PartOption;
      });
      this.availMap.set(map);
      this.searchCatalog.set(
        options.sort((a, b) => this.name(a.exercise).localeCompare(this.name(b.exercise), 'es-CL')),
      );
      this.ownUi.preloadImages(options.slice(0, 60).map((o) => o.exercise));
    } catch {
      if (generation === this.searchGeneration) this.searchError.set(true);
    } finally {
      if (generation === this.searchGeneration) this.searchLoading.set(false);
    }
  }

  isCleared(id: string): boolean {
    return this.clearances().has(id);
  }

  /** Vuelve a calcular la disponibilidad de un ejercicio (tras autorizarlo o retirar la autorización). */
  private refreshAvailability(id: string, cleared: ReadonlySet<string>) {
    const ex = this.searchCatalog()?.find((o) => o.exercise.id === id)?.exercise;
    if (!ex || !this.availCtx) return;
    this.clearances.set(cleared);
    this.availMap.update((m) =>
      new Map(m).set(id, exerciseAvailability(ex, { ...this.availCtx!, clearances: cleared })),
    );
  }

  /** "Mi entrenador o profesional lo autorizó": confirma, guarda y deja agregar el ejercicio. */
  async authorize(o: PartOption) {
    const reasons = o.availability?.reasons ?? [{ kind: 'salud', text: 'Tu perfil lo desaconseja' }];
    const ok = await this.clearanceUi.authorize(o.exercise.id, this.name(o.exercise), reasons);
    if (ok) this.refreshAvailability(o.exercise.id, new Set([...this.clearances(), o.exercise.id]));
  }

  async revokeClearance(o: PartOption) {
    if (this.inDay(o.exercise.id)) {
      await this.toast('Quita el ejercicio del día antes de retirar la autorización.', 'warning');
      return;
    }
    const ok = await this.clearanceUi.revoke(o.exercise.id, this.name(o.exercise));
    if (!ok) return;
    const next = new Set(this.clearances());
    next.delete(o.exercise.id);
    this.refreshAvailability(o.exercise.id, next);
  }

  partCount(id: string): number {
    const muscles = BODY_PARTS[id]?.muscles ?? [];
    return this.day().filter((it) => it.exercise.primary_muscles.some((m) => muscles.includes(m))).length;
  }

  /** Elige la zona (chip, mapa o "combina bien con"); null quita el filtro. Tocar la misma zona la quita. */
  async selectZone(id: string | null) {
    this.limit.set(SEARCH_LIMIT);
    if (id === null || this.part()?.id === id) {
      this.part.set(null);
      this.options.set([]);
      this.muscleFilter.set('all');
      return;
    }
    await this.openPart(id);
  }

  /** Carga la zona: solo ejercicios de sus músculos, con los 3 mejores marcados como recomendados. */
  async openPart(id: string) {
    const pt = BODY_PARTS[id];
    if (!pt) return;
    this.part.set(pt);
    this.muscleFilter.set('all');
    this.loadingOptions.set(true);
    try {
      const input = await this.routines.generatorInput(this.place(), true);
      const lists = pt.muscles.map((m) => exercisesForMuscle(input, m).map((o) => ({ ...o, muscle: m })));
      const merged: PartOption[] = [];
      const seen = new Set<string>();
      for (let r = 0; lists.some((l) => r < l.length); r++) {
        for (const l of lists) {
          const o = l[r];
          if (o && !seen.has(o.exercise.id)) {
            seen.add(o.exercise.id);
            merged.push(o);
          }
        }
      }
      this.options.set(merged.map((o, i) => ({ ...o, recommended: i < 3 })));
      this.ownUi.preloadImages(merged.map((o) => o.exercise));
    } catch {
      this.options.set([]);
    } finally {
      this.loadingOptions.set(false);
    }
  }

  ownTags(e: Exercise): string[] {
    return this.ownUi.tags(e);
  }

  isMine(e: Exercise): boolean {
    return this.ownUi.isMine(e);
  }

  /** Vuelve a armar las listas (búsqueda y zona abierta) después de crear, editar o borrar un ejercicio propio. */
  private async refreshLists() {
    this.searchGeneration++;
    this.searchCatalog.set(null);
    await this.loadSearchCatalog();
    if (this.part()) await this.openPart(this.part()!.id);
  }

  /** Editar, cambiar visibilidad o eliminar un ejercicio propio desde la lista. */
  async manageOwn(e: Exercise) {
    const res = await this.ownUi.manage(e);
    if (!res) return;
    if (res === 'removed') {
      this.days.update((ds) => ds.map((d) => d.filter((it) => it.exercise.id !== e.id)));
    }
    await this.refreshLists();
  }

  /** "¿No está? Crear ejercicio": abre el formulario con lo buscado y lo agrega al día en una sola acción. */
  async createOwn() {
    const ex = await this.ownUi.create(this.query().trim());
    if (!ex) return;
    await this.refreshLists();
    const muscle = ex.primary_muscles[0] ?? '';
    let option: PartOption | undefined;
    try {
      const input = await this.routines.generatorInput(this.place(), true);
      const found = exercisesForMuscle(input, muscle).find((o) => o.exercise.id === ex.id);
      if (found) option = { ...found, muscle, recommended: false };
    } catch {
      // sin prescripción sugerida: se usa la base de abajo
    }
    option ??= {
      exercise: ex,
      item: { exercise_id: ex.id, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90, notes: null },
      muscle,
      recommended: false,
    };
    await this.addOption(option);
  }

  inDay(id: string): boolean {
    return this.day().some((it) => it.exercise.id === id);
  }

  /** Prescripción recomendada: la del generador o, si no la propone, la que le correspondería a este ejercicio. */
  private async itemFor(o: PartOption): Promise<GeneratedExercise> {
    if (o.item) return o.item;
    const input = this.generatorCache ?? (await this.routines.generatorInput(this.place(), true));
    return prescriptionFor(input, o.exercise).item;
  }

  async addOption(o: PartOption) {
    const p = this.athlete();
    const m = o.muscle;
    let target = this.dayIdx();
    let base: GeneratedExercise;
    try {
      base = await this.itemFor(o);
    } catch {
      await this.toast('No pudimos preparar ese ejercicio. Revisa tu internet e inténtalo de nuevo.', 'warning');
      return;
    }
    const it: PlanItem = {
      exercise: o.exercise,
      sets: base.sets,
      reps_min: base.reps_min,
      reps_max: base.reps_max,
      rest_seconds: base.rest_seconds,
      notes: base.notes,
      recommended: {
        sets: base.sets,
        reps_min: base.reps_min,
        reps_max: base.reps_max,
        rest_seconds: base.rest_seconds,
      },
    };

    // 1. Límites: día lleno o demasiados ejercicios del mismo músculo.
    const check = canAdd(this.days()[target], o.exercise);
    if (!check.ok) {
      const muscle = check.muscle ?? m;
      const alt =
        check.reason === 'repetido'
          ? -1
          : this.days().findIndex(
              (d, i) => i !== target && canAdd(d, o.exercise).ok && neighborConflict(this.days(), i, muscle) === null,
            );
      const choice = await this.ask('No se puede agregar aquí', check.text, [
        ...(alt >= 0 ? [{ text: `Agregar al Día ${alt + 1}`, role: 'alt' }] : []),
        { text: 'Entendido', role: 'cancel' },
      ]);
      if (choice !== 'alt' || alt < 0) return;
      target = alt;
    }

    // 2. Recuperación: mismo músculo el día de al lado.
    if (target === this.dayIdx() && neighborConflict(this.days(), target, m) !== null) {
      const alt = suggestDay(this.days(), m, [target]);
      const choice = await this.ask(
        'Mismo músculo en días seguidos',
        `${this.muscleLabel(m)} necesita unas 48 h para recuperarse y ya lo entrenas en un día pegado a este.` +
          (alt !== null ? ` Te sugerimos el Día ${alt + 1}.` : ''),
        [
          ...(alt !== null ? [{ text: `Agregar al Día ${alt + 1}`, role: 'alt' }] : []),
          { text: 'Agregar igual', role: 'same' },
          { text: 'Cancelar', role: 'cancel' },
        ],
      );
      if (choice === 'cancel' || !choice) return;
      if (choice === 'alt' && alt !== null) target = alt;
    }

    // 3. Tiempo disponible.
    if (p) {
      const total = minutesWith(this.days()[target], it, p);
      if (total > p.minutes + 10) {
        const choice = await this.ask(
          'No cabe en tu tiempo',
          `Con este ejercicio el Día ${target + 1} duraría unos ${total} min y tú tienes ${p.minutes}. Apurarse hace perder técnica.`,
          [
            { text: 'Agregar igual', role: 'same' },
            { text: 'Cancelar', role: 'cancel' },
          ],
        );
        if (choice !== 'same') return;
      }
    }

    // Tesler: el día se ordena solo (primero los ejercicios grandes).
    this.days.update((ds) =>
      ds.map((d, i) => (i === target && !d.some((x) => x.exercise.id === it.exercise.id) ? sortDay([...d, it]) : d)),
    );
    await this.toast(`Agregado al Día ${target + 1}.`);
  }

  removeById(id: string) {
    this.days.update((ds) => ds.map((d, i) => (i === this.dayIdx() ? d.filter((x) => x.exercise.id !== id) : d)));
  }

  // ---------- Series, descanso y orden (por posición en el día elegido) ----------

  fieldText(it: PlanItem, key: Field): string {
    return key === 'rest_seconds' ? this.clock(it.rest_seconds) : String(it[key]);
  }

  bump(k: number, key: Field, delta: number) {
    this.updateAt(k, (it) => {
      const next = { ...it };
      if (key === 'sets') next.sets = clamp(it.sets + delta, 1, 10);
      if (key === 'rest_seconds') next.rest_seconds = clamp(it.rest_seconds + delta, 0, 300);
      if (key === 'reps_min') {
        next.reps_min = clamp(it.reps_min + delta, 1, 50);
        next.reps_max = Math.max(next.reps_max, next.reps_min);
      }
      if (key === 'reps_max') next.reps_max = clamp(it.reps_max + delta, Math.max(1, it.reps_min), 50);
      // Si con el nuevo rango ya no cabe un drop set (p. ej. 1-1), se apaga para no gastar el cupo del día.
      if (next.drop === true && !supportsDrop(next)) next.drop = false;
      return next;
    });
  }

  // ---------- RIR, drop set y notas ----------

  readonly maxNotes = MAX_NOTES_LENGTH;
  readonly maxRir = MAX_RIR;
  readonly maxDrops = MAX_DROPS_PER_SESSION;
  /** Aviso (role="status") cuando se intenta pasar el tope de drop sets del día. */
  readonly dropNotice = signal('');

  canRir(it: PlanItem): boolean {
    return supportsRir(it);
  }

  canDrop(it: PlanItem): boolean {
    return supportsDrop(it);
  }

  /** RIR que se guardará para este ejercicio (el elegido o el que asignaría el generador). */
  rirOf(it: PlanItem): number {
    const p = this.athlete();
    return (p ? effectiveRir(it, p) : null) ?? it.rir ?? 2;
  }

  /** RIR que asignaría el generador (null si no hay perfil o no aplica). */
  rirDefault(it: PlanItem): number | null {
    const p = this.athlete();
    return p ? defaultRirFor(it, p) : null;
  }

  bumpRir(k: number, delta: number) {
    this.updateAt(k, (it) => ({ ...it, rir: clamp(this.rirOf(it) + delta, MIN_RIR, MAX_RIR) }));
  }

  /** Activa o quita el drop set; no deja pasar el tope de la sesión (R-08). */
  setDrop(k: number, ev: Event) {
    const toggle = ev.target as { checked?: boolean } | null;
    const on = (ev as CustomEvent<{ checked: boolean }>).detail.checked;
    const it = this.day()[k];
    if (!it || (it.drop === true) === on) return;
    if (on && !canActivateDrop(this.day(), it)) {
      if (toggle) toggle.checked = false;
      const msg = `Máximo ${MAX_DROPS_PER_SESSION} drop sets por día. Quita uno de otro ejercicio para activar este.`;
      this.dropNotice.set(msg);
      void this.toast(msg, 'warning');
      return;
    }
    this.dropNotice.set('');
    this.updateAt(k, (x) => ({ ...x, drop: on }));
  }

  /** Las notas de un ejercicio por tiempo guardan su duración ("Mantén 30 segundos"): no se editan. */
  canNotes(it: PlanItem): boolean {
    return !isTimedExercise(it);
  }

  setNotes(k: number, value: string | null | undefined) {
    const text = truncateText(value ?? '', MAX_NOTES_LENGTH);
    this.updateAt(k, (it) => (this.canNotes(it) ? { ...it, notes: text.length > 0 ? text : null } : it));
  }

  resetItem(k: number) {
    this.updateAt(k, (it) => ({ ...it, ...it.recommended, rir: null, drop: false }));
  }

  removeAt(k: number) {
    const it = this.day()[k];
    if (!it) return;
    this.days.update((ds) => ds.map((d, i) => (i === this.dayIdx() ? d.filter((_, j) => j !== k) : d)));
    this.announce.set(`${this.name(it.exercise)} quitado del día ${this.dayIdx() + 1}.`);
  }

  canMoveUp(k: number): boolean {
    return k > 0;
  }

  canMoveDown(k: number): boolean {
    return k < this.day().length - 1;
  }

  /** WCAG 2.5.7: orden con botones, sin arrastrar. */
  moveItem(k: number, delta: -1 | 1) {
    const to = k + delta;
    if (to < 0 || to >= this.day().length) return;
    const it = this.day()[k];
    this.days.update((ds) =>
      ds.map((d, i) => {
        if (i !== this.dayIdx()) return d;
        const copy = [...d];
        const [moved] = copy.splice(k, 1);
        copy.splice(to, 0, moved);
        return copy;
      }),
    );
    this.announce.set(`${this.name(it.exercise)} ahora es el ejercicio ${to + 1} de ${this.day().length}.`);
  }

  needsReset(it: PlanItem): boolean {
    // Al editar, "lo recomendado" no se conoce (solo lo guardado): el botón no tendría un destino claro.
    if (this.editMode) return false;
    return this.changed(it) || (it.rir !== undefined && it.rir !== null) || it.drop === true;
  }

  changed(it: PlanItem): boolean {
    const r = it.recommended;
    return (
      it.sets !== r.sets ||
      it.reps_min !== r.reps_min ||
      it.reps_max !== r.reps_max ||
      it.rest_seconds !== r.rest_seconds
    );
  }

  restNote(it: PlanItem): string | null {
    if (it.exercise.mechanic === 'compound' && it.rest_seconds < 60 && it.reps_max > 1) {
      return 'Descanso corto para un ejercicio grande: rendirás menos en las siguientes series.';
    }
    if (it.sets > 5) return 'Más de 5 series de un mismo ejercicio suele aportar poco: mejor otro ejercicio.';
    return null;
  }

  /** Motivo de bloqueo de seguridad de este ejercicio en el día elegido (vacío si no hay). */
  blockText(it: PlanItem): string {
    const f = this.analysis().blocks.find((b) => b.exercise_id === it.exercise.id && b.day === this.dayIdx() + 1);
    return f ? `No se puede guardar con este ejercicio: ${f.message}` : '';
  }

  applyAction(a: PlanAction) {
    if (a.kind === 'sort') {
      this.days.update((ds) => ds.map((d, i) => (i === a.day ? sortDay(d) : d)));
      return;
    }
    if (a.kind === 'move' && a.toDay !== undefined && a.muscle) {
      this.days.update((ds) => moveMuscle(ds, a.day, a.toDay!, a.muscle!));
      void this.toast(`Movido al Día ${a.toDay + 1}.`);
    }
  }

  async changePlace(p: string) {
    if (this.totalItems() > 0 && p !== this.place()) {
      await this.toast('Revisa tus ejercicios: el equipamiento cambia según el lugar.', 'warning');
    }
    this.place.set(p);
    await this.editGear();
  }

  /** Pregunta qué equipo hay disponible en el lugar elegido. */
  async editGear() {
    this.searchGeneration++;
    this.searchCatalog.set(null);
    this.searchError.set(false);
    this.searchLoading.set(false);
    await askGear(this.modals, this.place());
    await this.loadSearchCatalog();
  }

  // ---------- Guardado ----------

  private routineName(): string {
    const custom = this.planName().trim();
    if (custom) return truncateText(custom, MAX_PLAN_NAME);
    const filled = this.days().filter((d) => d.length > 0).length;
    return `Rutina personalizada · ${count(filled, 'día', 'días')}`;
  }

  async save() {
    const p = this.athlete();
    if (!p || this.saving()) return;
    if (this.blockers().length > 0) return;
    const days = this.days();
    const empty = days.map((d, i) => (d.length === 0 ? i + 1 : 0)).filter(Boolean);
    if (empty.length === days.length) return;
    if (empty.length > 0) {
      const choice = await this.ask(
        'Días sin ejercicios',
        `${empty.length > 1 ? `Los días ${empty.slice(0, -1).join(', ')} y ${empty[empty.length - 1]} no tienen ejercicios` : `El día ${empty[0]} no tiene ejercicios`}. ¿Guardar la rutina sin ${empty.length > 1 ? 'esos días' : 'ese día'}?`,
        [
          { text: 'Guardar igual', role: 'ok' },
          { text: 'Volver', role: 'cancel' },
        ],
      );
      if (choice !== 'ok') return;
    }
    if (this.editMode && this.missingCount > 0) {
      const choice = await this.ask(
        'Ejercicios que ya no están',
        `${count(this.missingCount, 'ejercicio', 'ejercicios')} de esta rutina ya no existe en el catálogo y no se guardará. ¿Guardar igual?`,
        [
          { text: 'Guardar igual', role: 'ok' },
          { text: 'Volver', role: 'cancel' },
        ],
      );
      if (choice !== 'ok') return;
      this.missingCount = 0;
    }
    const strong = this.analysis().warnings.filter((w) => w.level === 'alto');
    if (strong.length > 0) {
      const choice = await this.ask(
        'Antes de guardar',
        `${strong[0].text}${strong.length > 1 ? ` (y ${strong.length - 1} aviso más)` : ''} ¿Guardar de todas formas?`,
        [
          { text: 'Guardar igual', role: 'ok' },
          { text: 'Revisar', role: 'cancel' },
        ],
      );
      if (choice !== 'ok') return;
    }
    const minutes = this.analysis().dayMinutes;
    const keep = days.map((d, i) => ({ d, i })).filter(({ d }) => d.length > 0);
    const warningNotes = this.analysis()
      .warnings.filter((w) => w.level !== 'info')
      .map((w) => `Aviso: ${w.text}`);
    const routine: GeneratedRoutine = {
      name: this.routineName(),
      goal: (this.editMode && this.editGoal) || (this.templateGoal ?? p.goal),
      days_per_week: keep.length,
      place: this.place(),
      ...(this.requireEffort ? { require_effort: true } : {}),
      notes: [
        ...(this.editMode ? this.editNotes.filter((n) => !n.startsWith('Aviso:')) : ['Rutina creada por ti.']),
        ...warningNotes,
      ],
      days: keep.map(({ d, i }, k) => ({
        ...(this.editMode && this.dayMeta[i]?.dayId ? { dayId: this.dayMeta[i].dayId } : {}),
        ...(this.editMode && this.dayMeta[i]?.objective ? { objective: this.dayMeta[i].objective } : {}),
        day_index: k + 1,
        name: `Día ${k + 1} · ${this.dayName(i)}`,
        estimated_minutes: minutes[i] ?? 0,
        exercises: d.map((it) => this.originals.get(itemKey(it)) ?? toManualExerciseForMode(this.tm.mode(), it, p)),
      })),
    };
    this.saving.set(true);
    this.saveBlock.set(null);
    try {
      if (this.editId) {
        await this.routines.updateRoutine(this.editId, routine);
        this.saved.set(true);
        await this.toast('Rutina actualizada.');
        await this.router.navigateByUrl('/rutinas', { replaceUrl: true });
      } else {
        await this.routines.saveManual(routine);
        this.saved.set(true);
        this.drafts.remove('manual');
        await this.toast('¡Listo! Es tu rutina actual.');
        await this.router.navigateByUrl('/rutina', { replaceUrl: true });
      }
    } catch (e) {
      if (e instanceof SafetyBlockError) {
        const msg = `No se puede guardar: ${e.findings[0].message}`;
        this.saveBlock.set(msg);
        await this.toast(msg, 'warning');
      } else {
        await this.toast(quotaMessage(e) ?? 'No se pudo guardar. Revisa tu internet.', 'warning');
      }
    } finally {
      this.saving.set(false);
    }
  }

  // ---------- Textos ----------

  /** Nombre accesible del chip de día (empieza por el texto visible "Día 1 · 3", WCAG 2.5.3). */
  dayLabel(i: number): string {
    const n = this.days()[i]?.length ?? 0;
    return `Día ${i + 1} · ${this.countExercises(n)}${this.dayAlerts(i) > 0 ? ', tiene sugerencias' : ''}`;
  }

  /** Nombre según los músculos que más se trabajan ese día. */
  autoDayName(i: number): string {
    const sets = new Map<string, number>();
    for (const it of this.days()[i] ?? []) {
      const m = it.exercise.primary_muscles[0];
      if (m) sets.set(m, (sets.get(m) ?? 0) + it.sets);
    }
    const top = [...sets.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([m]) => MUSCLE_ES[m] ?? m);
    if (top.length === 0) return 'Vacío';
    const label = top.join(' y ');
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  /** El nombre que puso la persona o, si lo dejó vacío, el automático. */
  dayName(i: number): string {
    const custom = this.dayNames()[i]?.trim();
    return custom ? custom : this.autoDayName(i);
  }

  clock(s: number): string {
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  muscleLabel(m: string): string {
    const l = MUSCLE_ES[m] ?? m;
    return l.charAt(0).toUpperCase() + l.slice(1);
  }

  placeLabel(p: string): string {
    return labelOf(PLACE_OPTIONS, p);
  }

  img(e: Exercise): string | null {
    return this.catalog.imageUrl(e);
  }

  equipmentGroup(e: Exercise): string {
    if (e.equipment === 'machine' || /smith/i.test(e.name)) return 'Máquinas';
    if (e.equipment === 'cable') return 'Poleas';
    if (e.equipment === 'barbell' || e.equipment === 'dumbbell' || e.equipment === 'kettlebells') return 'Peso libre';
    return 'Peso corporal';
  }

  volPct(sets: number): number {
    return Math.min(100, (sets / (this.range()[1] + 5)) * 100);
  }

  // ---------- Internos ----------

  private updateAt(k: number, fn: (it: PlanItem) => PlanItem) {
    this.days.update((ds) => ds.map((d, i) => (i === this.dayIdx() ? d.map((it, j) => (j === k ? fn(it) : it)) : d)));
  }

  private async ask(
    header: string,
    message: string,
    buttons: { text: string; role: string }[],
  ): Promise<string | undefined> {
    const alert = await this.alerts.create({ header, message, buttons });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role;
  }

  private toast(message: string, tone: 'success' | 'warning' = 'success') {
    return presentFeedbackToast(this.toasts, message, tone);
  }
}

/** Identifica un ejercicio con su prescripción: si no cambió, se conserva la original al guardar. */
function itemKey(it: PlanItem): string {
  return JSON.stringify([
    it.exercise.id,
    it.sets,
    it.reps_min,
    it.reps_max,
    it.rest_seconds,
    it.notes,
    it.rir ?? null,
    it.drop === true,
  ]);
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
