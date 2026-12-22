import { Component, computed, effect, inject, input, signal, untracked, type OnInit } from '@angular/core';
import { PlainPipe } from '../../shared/plain-symbols';
import { quotaMessage } from '../../core/quota-error';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AlertController } from '@ionic/angular/alert-controller';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonLabel } from '@ionic/angular/ion-label';
import { IonSegment } from '@ionic/angular/ion-segment';
import { IonSegmentButton } from '@ionic/angular/ion-segment-button';
import { IonSelect } from '@ionic/angular/ion-select';
import { IonSelectOption } from '@ionic/angular/ion-select-option';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ModalController } from '@ionic/angular/modal-controller';
import { ToastController } from '@ionic/angular/toast-controller';
import type { ViewWillEnter } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  arrowDownOutline,
  arrowUpOutline,
  checkmarkCircle,
  chevronDown,
  chevronUp,
  cloudOfflineOutline,
  createOutline,
  create,
  play,
  repeatOutline,
  saveOutline,
  timeOutline,
  trashOutline,
  closeOutline,
  pencilOutline,
} from 'ionicons/icons';

import { ExerciseService } from '../../core/exercise.service';
import { TrainingModeService } from '../../core/training-mode.service';
import { estimateMinutesFor } from '../../core/routine/estimate';
import type { Exercise } from '../../core/models';
import { PLACE_OPTIONS, labelOf } from '../../core/models';
import { isAccessDenied } from '../../core/postgrest-failure';
import { ProfileService } from '../../core/profile.service';
import { exerciseName } from '../../core/routine/exercise-names';
import { techniqueCues } from '../../core/training/technique';
import {
  EmptyExerciseCatalogError,
  MissingRoutineDataError,
  RoutineService,
  type StoredExercise,
  type StoredRoutine,
} from '../../core/routine.service';
import { WorkoutService, type WorkoutProgress } from '../../core/workout.service';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { EvidenceCardComponent } from '../../shared/evidence-card.component';
import { ExerciseFactsComponent } from '../../shared/exercise-facts.component';
import { askGear } from '../../shared/gear-modal.component';
import { ExercisePickerComponent } from '../../shared/exercise-picker.component';
import { OwnExerciseUi } from '../../shared/own-exercise-ui.service';
import { HeaderActionsComponent } from '../../shared/header-actions.component';
import { HelpButtonComponent } from '../../shared/help-button.component';
import { formatDay } from '../../shared/format';
import { goalLabel } from '../../shared/goal-label';
import { plural } from '../../shared/plural';
import { detailLabel, isTimedExercise, setsLabel } from '../../shared/prescription-label';
import { requestErrorText } from '../../shared/request-feedback';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { PlanSwitcherComponent } from '../../shared/plan-switcher.component';
import { TabBarComponent } from '../../shared/tab-bar.component';

@Component({
  selector: 'app-routine',
  imports: [
    PlainPipe,
    ExerciseFactsComponent,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonContent,
    IonFooter,
    IonLabel,
    IonButton,
    IonIcon,
    IonSelect,
    IonSelectOption,
    IonSegment,
    IonSegmentButton,
    TabBarComponent,
    PlanSwitcherComponent,
    HelpButtonComponent,
    HeaderActionsComponent,
    EvidenceCardComponent,
    ExercisePickerComponent,
    SkeletonComponent,
    StateMessageComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        @if (id()) {
          <ion-buttons slot="start">
            <ion-back-button defaultHref="/rutinas" text="Mis rutinas"></ion-back-button>
          </ion-buttons>
        }
        <ion-title>{{ id() && !routine()?.is_active ? 'Rutina guardada' : 'Mi rutina' }}</ion-title>
        <ion-buttons slot="end">
          <app-help-button></app-help-button>
          <app-header-actions></app-header-actions>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <app-plan-switcher [active]="id() ? 'rutinas' : 'rutina'"></app-plan-switcher>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="page" [class.has-bar]="showStartBar()">
        @if (loading() || (generating() && !routine())) {
          <app-skeleton [rows]="4" [label]="generating() ? 'Armando tu rutina' : 'Cargando tu rutina'"></app-skeleton>
          @if (generating()) {
            <p class="hint center-text">Armando tu rutina con tus respuestas…</p>
          }
        } @else if (loadError()) {
          <app-state-message
            kind="error"
            title="No pudimos cargar tu rutina"
            [text]="loadError()"
            actionLabel="Reintentar"
            (action)="init()"
          ></app-state-message>
        } @else if (routine(); as r) {
          @if (offline()) {
            <p class="offline" role="status">
              <ion-icon name="cloud-offline-outline" aria-hidden="true"></ion-icon>
              Sin conexión: estás viendo la copia guardada en tu teléfono.
            </p>
          }

          @if (updated() && r.is_active) {
            <section class="notice pz-fill-yellow" aria-label="Rutina por actualizar">
              <p class="notice-title">Actualizaste tus respuestas</p>
              <p>Genera una rutina nueva para que las tome en cuenta.</p>
              <ion-button expand="block" [disabled]="generating()" (click)="onGenerate(false)">
                Generar rutina nueva
              </ion-button>
            </section>
          }

          <header class="head">
            <h1 class="title">{{ r.name }}</h1>
            <p class="context">{{ contextLine(r) }}</p>
            @if (r.shared_by_name) {
              <p class="hint">Compartida por {{ r.shared_by_name }}.</p>
            }
            <p class="hint">
              Creada el {{ date(r.created_at) }}
              @if (!r.is_active) {
                · <strong>no está en uso</strong>
              }
            </p>
          </header>

          <ion-segment
            [scrollable]="true"
            aria-label="Día de la rutina"
            [value]="selectedDay()"
            (ionChange)="selectDay($event.detail.value)"
          >
            @for (day of r.routine_days; track day.id; let i = $index) {
              <ion-segment-button [value]="i">
                <ion-label>
                  Día {{ day.day_index }}
                  @if (r.is_active && progress()?.nextDay === i) {
                    <span class="pz-ribbon">Hoy</span>
                  }
                </ion-label>
              </ion-segment-button>
            }
          </ion-segment>

          @if (currentDay(); as day) {
            <div class="day-head">
              <h2>{{ dayTitle(day.name) }}</h2>
              <p class="hint">
                <ion-icon name="time-outline" aria-hidden="true"></ion-icon>
                {{ day.estimated_minutes ? 'unos ' + day.estimated_minutes + ' min · ' : ''
                }}{{ day.routine_exercises.length }}
                {{ plural(day.routine_exercises.length, 'ejercicio', 'ejercicios') }}
              </p>
              @if (day.objective) {
                <p class="hint"><strong>Objetivo de la sesión:</strong> {{ day.objective }}</p>
              }
            </div>

            @if (editing()) {
              <ol class="cards">
                @for (e of draft(); track e.id; let n = $index; let first = $first; let last = $last) {
                  @let ex = catalog.byId().get(e.exercise_id);
                  <li class="card editing">
                    <div class="card-main">
                      <span class="num" aria-hidden="true">{{ n + 1 }}</span>
                      <div class="card-text">
                        <h3>{{ ex ? name(ex) : 'Ejercicio no disponible' }}</h3>
                        <p class="rx">{{ sets(e) }}</p>
                      </div>
                    </div>
                    <div class="tools">
                      <div class="grp">
                        @if (!isTimed(e)) {
                          <ion-button size="small" fill="outline" (click)="editSets(n)">
                            <ion-icon slot="start" name="pencil-outline"></ion-icon>Series
                          </ion-button>
                        }
                        <ion-button size="small" fill="outline" (click)="swapAt(n)">
                          <ion-icon slot="start" name="repeat-outline"></ion-icon>Cambiar
                        </ion-button>
                      </div>
                      <div class="grp">
                        <ion-button
                          size="small"
                          fill="clear"
                          aria-label="Subir"
                          [disabled]="first"
                          (click)="move(n, -1)"
                        >
                          <ion-icon slot="icon-only" name="arrow-up-outline"></ion-icon>
                        </ion-button>
                        <ion-button size="small" fill="clear" aria-label="Bajar" [disabled]="last" (click)="move(n, 1)">
                          <ion-icon slot="icon-only" name="arrow-down-outline"></ion-icon>
                        </ion-button>
                        <ion-button size="small" fill="clear" color="danger" aria-label="Quitar" (click)="removeAt(n)">
                          <ion-icon slot="icon-only" name="trash-outline"></ion-icon>
                        </ion-button>
                      </div>
                    </div>
                  </li>
                } @empty {
                  <li class="hint">Este día no tiene ejercicios. Agrega uno.</li>
                }
              </ol>
              <ion-button
                expand="block"
                fill="outline"
                [disabled]="draft().length >= 15"
                (click)="pickerOpen.set(true)"
              >
                <ion-icon slot="start" name="add-circle-outline"></ion-icon>
                Agregar ejercicio
              </ion-button>
              <ion-button expand="block" size="large" [disabled]="saving()" (click)="saveEdit(day.id)">
                <ion-icon slot="start" name="save-outline"></ion-icon>
                {{ saving() ? 'Guardando…' : 'Guardar cambios' }}
              </ion-button>
              <ion-button expand="block" fill="clear" [disabled]="saving()" (click)="cancelEdit()">
                <ion-icon slot="start" name="close-outline"></ion-icon>
                Cancelar
              </ion-button>
              <p class="hint">Cambias solo este día.</p>
            } @else {
              <ol class="cards">
                @for (e of day.routine_exercises; track e.id; let n = $index) {
                  @let ex = catalog.byId().get(e.exercise_id);
                  <li class="card" [class.open]="isOpen(e.id)">
                    <button
                      type="button"
                      class="card-main"
                      [class.pz-fill-section]="isOpen(e.id)"
                      [attr.aria-expanded]="isOpen(e.id)"
                      [attr.aria-controls]="'ficha-' + e.id"
                      (click)="toggleOpen(e.id)"
                    >
                      <span class="num" aria-hidden="true">{{ n + 1 }}</span>
                      <span class="card-text">
                        <span class="card-name">{{ ex ? name(ex) : 'Ejercicio no disponible' }}</span>
                        <span class="rx">{{ sets(e) }}</span>
                      </span>
                      @if (catalog.imageUrl(ex); as img) {
                        <img class="thumb" [src]="img" alt="" loading="lazy" />
                      }
                      <ion-icon
                        class="chev"
                        [name]="isOpen(e.id) ? 'chevron-up' : 'chevron-down'"
                        aria-hidden="true"
                      ></ion-icon>
                    </button>
                    @if (isOpen(e.id)) {
                      <div class="ficha" [id]="'ficha-' + e.id">
                        @if (detail(e); as d) {
                          <p class="detail">{{ d | plain }}</p>
                        }
                        @if (extraNote(e); as note) {
                          <p>{{ note | plain }}</p>
                        }
                        @if (e.rationale) {
                          <p class="tech">Por qué está en tu rutina</p>
                          <p>{{ e.rationale | plain }}</p>
                        }
                        @if (ex) {
                          <app-exercise-facts [exercise]="ex"></app-exercise-facts>
                          <p class="tech">Cómo hacerlo</p>
                          <ul class="steps">
                            @for (cue of cues(ex); track cue) {
                              <li>{{ cue | plain }}</li>
                            }
                          </ul>
                        }
                      </div>
                    }
                  </li>
                }
              </ol>
              @if (r.is_active && !offline()) {
                <details class="pz-fold">
                  <summary>Más opciones</summary>
                  <section class="more" aria-label="Más opciones de este día">
                    <ion-button size="small" fill="outline" (click)="startEdit()">
                      <ion-icon slot="start" name="create-outline"></ion-icon>
                      Editar este día
                    </ion-button>
                    <ion-button size="small" fill="outline" [routerLink]="['/editar-rutina', r.id]">
                      <ion-icon slot="start" name="create-outline" aria-hidden="true"></ion-icon>
                      Editar rutina
                    </ion-button>
                    <ion-button size="small" fill="outline" [disabled]="saving()" (click)="confirmCompleteDay(day.id)">
                      <ion-icon slot="start" name="checkmark-circle"></ion-icon>
                      {{ saving() ? 'Guardando…' : 'Ya entrené hoy' }}
                    </ion-button>
                    @if (progress(); as pr) {
                      <p class="hint">
                        Esta semana llevas {{ pr.doneThisWeek }} de {{ r.routine_days.length }}
                        {{ plural(r.routine_days.length, 'entrenamiento', 'entrenamientos') }}.
                      </p>
                    }
                  </section>
                </details>
              }
            }
          }

          @if (noteList().length > 0) {
            <section class="notes" aria-label="Para ti">
              <p class="notes-title"><span class="pz-tag sec">Para ti</span></p>
              @for (n of visibleNotes(); track $index) {
                <p>• {{ n | plain }}</p>
              }
              @if (noteList().length > 1) {
                <ion-button fill="clear" size="small" (click)="showAllNotes.set(!showAllNotes())">
                  {{ showAllNotes() ? 'Ver menos' : 'Ver ' + (noteList().length - 1) + ' más' }}
                </ion-button>
              }
            </section>
          }

          @if (!r.is_active) {
            <ion-button expand="block" size="large" [disabled]="saving()" (click)="useThis(r.id)">
              Usar esta rutina
            </ion-button>
            @if (!offline()) {
              <ion-button expand="block" fill="outline" [routerLink]="['/editar-rutina', r.id]">
                <ion-icon slot="start" name="create-outline" aria-hidden="true"></ion-icon>Editar rutina
              </ion-button>
            }
            <ion-button expand="block" fill="clear" color="danger" [disabled]="saving()" (click)="remove(r.id)">
              Eliminar esta rutina
            </ion-button>
          } @else if (!offline()) {
            <details class="pz-fold">
              <summary>Otra rutina</summary>
              <div class="regen">
                @if (places().length > 1) {
                  <ion-select
                    label="Lugar para la próxima rutina"
                    labelPlacement="floating"
                    fill="outline"
                    interface="popover"
                    [value]="place()"
                    (ionChange)="place.set($event.detail.value)"
                  >
                    @for (p of places(); track p.value) {
                      <ion-select-option [value]="p.value">{{ p.label }}</ion-select-option>
                    }
                  </ion-select>
                }
                <ion-button expand="block" fill="outline" [disabled]="generating()" (click)="onGenerate(true)">
                  {{ generating() ? 'Generando…' : 'Generar nueva' }}
                </ion-button>
                <p class="hint center-text">La actual queda en Mis rutinas.</p>
                <ion-button expand="block" fill="clear" routerLink="/crear-rutina"
                  ><ion-icon slot="start" name="create-outline"></ion-icon>Crear a mano</ion-button
                >
              </div>
            </details>
          }

          <details class="pz-fold">
            <summary>Por qué esta rutina</summary>
            <app-evidence-card [routine]="r" [hideTitle]="true"></app-evidence-card>
          </details>
        } @else {
          <app-state-message
            title="Aún no tienes una rutina"
            text="La armamos con tu perfil."
            [actionLabel]="generating() ? 'Armando tu rutina…' : 'Generar mi rutina'"
            (action)="onGenerate(false)"
          ></app-state-message>
        }
      </div>
    </ion-content>

    <app-exercise-picker
      [open]="pickerOpen()"
      [allowed]="allowed()"
      [exclude]="draftIds()"
      (picked)="addExercise($event)"
      (created)="addCreated($event)"
      (closed)="pickerOpen.set(false)"
    ></app-exercise-picker>

    @if (showStartBar(); as day) {
      <ion-footer class="start-bar">
        <ion-toolbar>
          <ion-button expand="block" size="large" color="primary" [routerLink]="['/entrenar', day.id]">
            <ion-icon slot="start" name="play" aria-hidden="true"></ion-icon>
            Empezar día {{ day.day_index }}
          </ion-button>
        </ion-toolbar>
      </ion-footer>
    }

    <app-tab-bar active="plan"></app-tab-bar>
  `,
  styles: `
    .center-text {
      text-align: center;
    }
    .offline {
      display: flex;
      gap: var(--pz-space-2);
      align-items: center;
      margin: 0 0 var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .head .title {
      margin: var(--pz-space-2) 0 var(--pz-space-1);
      font-size: var(--pz-display-2);
      line-height: 1.05;
    }
    .context {
      margin: 0 0 var(--pz-space-1);
      font-size: var(--pz-text-md);
      font-weight: 700;
      color: var(--pz-text);
    }
    .notice {
      margin: 0 0 var(--pz-space-4);
      padding: var(--pz-space-3) var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      box-shadow: var(--pz-shadow);
    }
    .notice p {
      margin: 0 0 var(--pz-space-1);
    }
    .notice-title {
      font-weight: 700;
    }
    ion-segment {
      margin-top: var(--pz-space-3);
    }
    .day-head h2 {
      margin: var(--pz-space-5) 0 var(--pz-space-1);
    }
    .day-head ion-icon {
      vertical-align: -2px;
    }
    /* Tarjetas de ejercicio: número grande, nombre y prescripción; se despliegan al tocar. */
    .cards {
      list-style: none;
      margin: var(--pz-space-3) 0 var(--pz-space-2);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-2);
    }
    .card {
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
      overflow: hidden;
    }
    .card-main {
      display: flex;
      align-items: center;
      gap: var(--pz-space-3);
      width: 100%;
      min-height: 72px;
      padding: var(--pz-space-3);
      border: 0;
      background: var(--pz-fill, transparent);
      color: var(--pz-text);
      text-align: left;
    }
    .editing .card-main {
      min-height: 0;
    }
    .num {
      flex: none;
      min-width: 32px;
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-2);
      font-weight: 700;
      line-height: 1;
      text-align: center;
      color: var(--pz-accent-text);
    }
    .card-text {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .card-text h3,
    .card-name {
      margin: 0;
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      letter-spacing: 0.02em;
      line-height: 1.15;
    }
    .rx {
      font-size: var(--pz-text-md);
      font-weight: 700;
      color: var(--pz-text-2);
    }
    .thumb {
      flex: none;
      width: 56px;
      height: 56px;
      border-radius: var(--pz-radius-control);
      object-fit: cover;
      background: var(--pz-bg);
    }
    .chev {
      flex: none;
      font-size: 1.3rem;
      color: var(--pz-text-2);
    }
    .ficha {
      padding: 0 var(--pz-space-4) var(--pz-space-4);
      border-top: var(--pz-border-control) solid var(--pz-line-strong);
    }
    .ficha p {
      margin: var(--pz-space-2) 0;
    }
    .detail {
      font-weight: 700;
    }
    .tech {
      margin: var(--pz-space-3) 0 2px;
      font-size: var(--pz-text-xs);
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--pz-text-2);
    }
    .steps {
      margin: var(--pz-space-2) 0 0;
      padding-left: 18px;
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
    }
    .tools {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: var(--pz-space-1);
      padding: 0 var(--pz-space-3) var(--pz-space-3);
    }
    .tools .grp {
      display: flex;
      gap: var(--pz-space-2);
    }
    .tools ion-button {
      margin: 0;
      min-width: var(--pz-target);
    }
    /* Acciones secundarias agrupadas, claramente por debajo del botón fijo. */
    .more {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: var(--pz-space-2);
      margin: var(--pz-space-4) 0 0;
      padding: var(--pz-space-3);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
    }
    .more ion-button {
      margin: 0;
    }
    .more .hint {
      margin: 0;
      text-align: center;
    }
    .notes {
      margin: var(--pz-space-4) 0 0;
      padding: var(--pz-space-3) var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      background: var(--pz-surface);
      border-radius: var(--pz-radius-card);
      box-shadow: var(--pz-shadow);
    }
    .notes p {
      margin: var(--pz-space-1) 0;
      white-space: normal;
    }
    .notes-title {
      margin-bottom: var(--pz-space-2);
    }
    .regen {
      margin-top: var(--pz-space-6);
    }
    /* Deja libre el espacio del botón fijo para que no tape el final de la lista. */
    .has-bar {
      padding-bottom: var(--pz-space-6);
    }
    .start-bar ion-toolbar {
      --padding-start: var(--pz-space-4);
      --padding-end: var(--pz-space-4);
    }
    .start-bar ion-button {
      margin: 0;
    }
  `,
})
export class RoutinePage implements OnInit, ViewWillEnter {
  protected readonly plural = plural;
  /** Id de una rutina guardada (ruta /rutina/:id). Sin id se muestra la rutina activa. */
  readonly id = input<string>();

  readonly tm = inject(TrainingModeService);
  readonly catalog = inject(ExerciseService);
  private readonly ownUi = inject(OwnExerciseUi);
  private readonly routines = inject(RoutineService);
  private readonly workouts = inject(WorkoutService);
  private readonly profiles = inject(ProfileService);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly modals = inject(ModalController);

  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly generating = signal(false);
  readonly saving = signal(false);
  readonly offline = signal(false);
  readonly routine = signal<StoredRoutine | null>(null);
  readonly progress = signal<WorkoutProgress | null>(null);
  readonly place = signal('');
  readonly selectedDay = signal(0);
  readonly showAllNotes = signal(false);

  readonly updated = signal(false);
  private readonly openIds = signal<Set<string>>(new Set());

  // ---- Edición de un día ----
  readonly editing = signal(false);
  readonly draft = signal<StoredExercise[]>([]);
  readonly pickerOpen = signal(false);
  readonly allowed = signal<Set<string>>(new Set());
  readonly draftIds = computed(() => this.draft().map((e) => e.exercise_id));
  private pickerCtx: Awaited<ReturnType<RoutineService['pickerContext']>> | null = null;

  readonly places = computed(() =>
    (this.profiles.health()?.places ?? []).map((p) => ({ value: p, label: labelOf(PLACE_OPTIONS, p) })),
  );
  readonly noteList = computed(() => (this.routine()?.notes ?? '').split('\n').filter((n) => n.trim().length > 0));
  readonly visibleNotes = computed(() => (this.showAllNotes() ? this.noteList() : this.noteList().slice(0, 1)));
  readonly currentDay = computed(() => {
    const days = this.routine()?.routine_days ?? [];
    return days[this.selectedDay()] ?? days[0] ?? null;
  });

  readonly name = exerciseName;
  readonly cues = techniqueCues;

  constructor() {
    addIcons({
      addCircleOutline,
      arrowDownOutline,
      arrowUpOutline,
      checkmarkCircle,
      chevronDown,
      chevronUp,
      cloudOfflineOutline,
      createOutline,
      create,
      play,
      repeatOutline,
      saveOutline,
      timeOutline,
      trashOutline,
      closeOutline,
      pencilOutline,
    });
    // Las fotos de los ejercicios propios de la rutina están en Storage: se descargan al mostrarla.
    effect(() => {
      const byId = this.catalog.byId();
      const ids = this.routine()?.routine_days.flatMap((d) => d.routine_exercises.map((e) => e.exercise_id)) ?? [];
      const own = ids.flatMap((id) => byId.get(id) ?? []);
      untracked(() => this.ownUi.preloadImages(own));
    });
    // Ionic reutiliza la página: se escucha el parámetro aunque la vista ya exista.
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((q) => this.updated.set(q.get('actualizado') === '1'));
  }

  private entered = false;

  ngOnInit() {
    void this.init();
  }

  /** Ionic mantiene la página viva entre pestañas: al volver se recargan los datos. */
  ionViewWillEnter() {
    if (this.entered && !this.generating()) void this.init();
    this.entered = true;
  }

  async init() {
    this.loading.set(true);
    this.loadError.set('');
    try {
      // Auxiliares: la rutina se muestra igual; sin perfil o catálogo la generación avisa qué falta.
      await this.profiles.load().catch(() => undefined);
      await this.catalog.ensureLoaded().catch(() => undefined);
      const id = this.id();
      if (id) {
        this.offline.set(false);
        this.routine.set(await this.routines.loadById(id));
        if (!this.routine()) this.loadError.set('No encontramos esa rutina.');
      } else {
        const { routine, offline } = await this.routines.loadActive();
        this.routine.set(routine);
        this.offline.set(offline);
      }
      await this.refreshProgress();
      const first = this.profiles.health()?.places?.[0] ?? '';
      this.place.set(this.routine()?.place ?? first);
      // Tesler: si aún no hay rutina, se genera sola con lo que ya respondió.
      if (!id && !this.routine() && first) {
        this.loading.set(false);
        if (await askGear(this.modals, first)) await this.generate();
      }
    } catch (error) {
      if (isAccessDenied(error)) {
        this.routine.set(null);
        this.progress.set(null);
        this.offline.set(false);
      }
      this.loadError.set(requestErrorText(error));
    } finally {
      this.loading.set(false);
    }
  }

  private async refreshProgress() {
    const r = this.routine();
    if (!r?.is_active || this.offline()) {
      this.progress.set(null);
      return;
    }
    try {
      const p = await this.workouts.progress(r);
      this.progress.set(p);
      this.selectedDay.set(p.nextDay);
    } catch {
      this.progress.set(null);
    }
  }

  selectDay(value: unknown) {
    this.editing.set(false);
    this.selectedDay.set(Number(value ?? 0));
    this.openIds.set(new Set());
  }

  placeLabel(p: string | null): string {
    return p ? labelOf(PLACE_OPTIONS, p) : '';
  }

  date(iso: string): string {
    return formatDay(iso, true);
  }

  dayTitle(name: string): string {
    return name.replace(/^Día \d+ · /, '');
  }

  /** Titular de la tarjeta: "3 series × 8-10" o "3 series de 30 s". */
  sets = setsLabel;
  /** Descanso y margen de reserva, sin siglas. */
  detail = (e: StoredExercise) => detailLabel(this.tm.showRir() ? e : { ...e, rir_min: null, rir_max: null });

  /** "Gimnasio · 3 días por semana · Ganar músculo". */
  contextLine(r: StoredRoutine): string {
    const days = r.days_per_week ?? r.routine_days.length;
    const place = this.placeLabel(r.place);
    return [
      place.charAt(0).toUpperCase() + place.slice(1),
      days ? `${days} ${plural(days, 'día', 'días')} por semana` : '',
      goalLabel(r.goal),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** Botón fijo "Empezar día N": solo en la rutina en uso, fuera de la edición y con un día elegido. */
  readonly showStartBar = computed(() => {
    const r = this.routine();
    return r?.is_active && !this.editing() && !this.loading() && !this.loadError() ? this.currentDay() : null;
  });

  /** Nota adicional (por ejemplo "En la máquina asistida…") cuando no se usó como indicación principal. */
  extraNote(e: StoredExercise): string | null {
    if (!e.notes) return null;
    if (e.reps_min === 1 && e.reps_max === 1) {
      const parts = e.notes.split('. ');
      return parts.length > 1 ? parts.slice(0, -1).join('. ') : null;
    }
    return e.notes;
  }

  // ---------- Edición ----------

  isTimed(e: StoredExercise): boolean {
    return isTimedExercise(e);
  }

  async startEdit() {
    const day = this.currentDay();
    const r = this.routine();
    if (!day || !r) return;
    this.draft.set(day.routine_exercises.map((e) => ({ ...e })));
    this.editing.set(true);
    try {
      this.pickerCtx = await this.routines.pickerContext(r);
      this.allowed.set(this.pickerCtx.allowed);
    } catch {
      this.pickerCtx = null;
      await this.toast(
        'No se pudo cargar tu equipo y lesiones. Revisa series y repeticiones antes de guardar.',
        'warning',
      );
    }
  }

  cancelEdit() {
    this.editing.set(false);
    this.draft.set([]);
  }

  move(i: number, dir: -1 | 1) {
    this.draft.update((list) => {
      const next = [...list];
      const j = i + dir;
      if (j < 0 || j >= next.length) return list;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  async removeAt(i: number) {
    const item = this.draft()[i];
    const ex = item ? this.catalog.byId().get(item.exercise_id) : undefined;
    const ok = await this.confirm(
      'Quitar ejercicio',
      `¿Quitar "${ex ? this.name(ex) : 'este ejercicio'}" de este día?`,
      'Quitar',
    );
    if (ok) this.draft.update((list) => list.filter((_, n) => n !== i));
  }

  async editSets(i: number) {
    const e = this.draft()[i];
    if (!e) return;
    const alert = await this.alerts.create({
      header: 'Series y repeticiones',
      inputs: [
        { name: 'sets', type: 'number', label: 'Series', value: e.sets, min: 1, max: 10, placeholder: 'Series' },
        { name: 'reps_min', type: 'number', value: e.reps_min, min: 1, max: 100, placeholder: 'Repeticiones mínimas' },
        { name: 'reps_max', type: 'number', value: e.reps_max, min: 1, max: 100, placeholder: 'Repeticiones máximas' },
        { name: 'rest', type: 'number', value: e.rest_seconds, min: 0, max: 600, placeholder: 'Descanso (segundos)' },
      ],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Aplicar', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss();
    if (role !== 'confirm') return;
    const v = data?.values ?? {};
    const sets = Math.round(Number(v.sets));
    const min = Math.round(Number(v.reps_min));
    const max = Math.round(Number(v.reps_max));
    const rest = Math.round(Number(v.rest));
    if (
      ![sets, min, max, rest].every(Number.isFinite) ||
      sets < 1 ||
      sets > 10 ||
      min < 1 ||
      max < min ||
      max > 100 ||
      rest < 0 ||
      rest > 600
    ) {
      await this.toast(
        'Revisa los números: series 1 a 10, repeticiones mínimas no mayores que las máximas, descanso 0 a 600 s.',
        'warning',
      );
      return;
    }
    this.draft.update((list) =>
      list.map((x, n) => (n === i ? { ...x, sets, reps_min: min, reps_max: max, rest_seconds: rest } : x)),
    );
  }

  async swapAt(i: number) {
    const r = this.routine();
    const e = this.draft()[i];
    if (!r || !e) return;
    let alts;
    try {
      alts = await this.routines.alternatives(r, e.exercise_id);
    } catch {
      await this.toast('No se pudieron buscar alternativas. Revisa tu internet.', 'warning');
      return;
    }
    if (alts.length === 0) {
      await this.toast('No hay alternativas seguras para este ejercicio. Puedes quitarlo y agregar otro.', 'warning');
      return;
    }
    const alert = await this.alerts.create({
      header: 'Cambiar por…',
      inputs: alts.map((a, n) => ({
        type: 'radio' as const,
        label: this.name(a.exercise),
        value: n,
        checked: n === 0,
      })),
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Cambiar', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss();
    if (role !== 'confirm') return;
    const pick = alts[Number(data?.values ?? 0)];
    if (!pick) return;
    this.draft.update((list) =>
      list.map((x, n) => (n === i ? { ...x, ...pick.item, id: x.id, position: x.position } : x)),
    );
  }

  /**
   * Ejercicio propio recién creado en el buscador: se vuelve a calcular qué le conviene a la persona (para que
   * las advertencias de equipo, nivel y lesiones se apliquen igual) y se agrega al día en edición.
   */
  async addCreated(ex: Exercise) {
    const r = this.routine();
    if (r) {
      try {
        this.pickerCtx = await this.routines.pickerContext(r);
        this.allowed.set(this.pickerCtx.allowed);
      } catch {
        // se conserva el contexto anterior: el ejercicio quedará marcado como no recomendado y se pedirá confirmación
      }
    }
    await this.addExercise(ex);
  }

  async addExercise(ex: Exercise) {
    this.pickerOpen.set(false);
    if (this.draft().length >= 15) {
      await this.toast('Máximo 15 ejercicios por día.', 'warning');
      return;
    }
    if (!this.allowed().has(ex.id)) {
      const ok = await this.confirm(
        'No recomendado para ti',
        'Este ejercicio no encaja con tu equipo, nivel o lesiones. ¿Agregarlo igual?',
        'Agregar',
      );
      if (!ok) return;
    }
    const rx = this.pickerCtx?.prescribe(ex).item ?? {
      exercise_id: ex.id,
      sets: 3,
      reps_min: 8,
      reps_max: 12,
      rest_seconds: 90,
      notes: null,
    };
    this.draft.update((list) => [...list, { id: `nuevo-${Date.now()}`, position: list.length + 1, ...rx }]);
  }

  async saveEdit(dayId: string) {
    if (this.saving()) return;
    this.saving.set(true);
    try {
      const items = this.draft().map((e) => ({
        exercise_id: e.exercise_id,
        sets: e.sets,
        reps_min: e.reps_min,
        reps_max: e.reps_max,
        rest_seconds: e.rest_seconds,
        notes: e.notes,
      }));
      const minutes = estimateMinutesFor(items, this.catalog.byId());
      await this.routines.saveDay(dayId, items, minutes);
      const id = this.id();
      const { routine } = id ? { routine: await this.routines.loadById(id) } : await this.routines.loadActive();
      this.routine.set(routine);
      this.editing.set(false);
      await this.toast('Cambios guardados.');
    } catch {
      await this.toast('No se pudo guardar. Revisa tu internet e inténtalo de nuevo.', 'warning');
    } finally {
      this.saving.set(false);
    }
  }

  toggleOpen(id: string) {
    this.openIds.update((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  isOpen(id: string): boolean {
    return this.openIds().has(id);
  }

  /** Explica qué hace antes de marcar el día: no registra series, solo avanza la rutina. */
  async confirmCompleteDay(dayId: string) {
    const ok = await this.confirm(
      'Ya entrené hoy sin la app',
      'Este día queda como hecho y la rutina avanza. No guarda series ni pesos, así que no cuenta para tu progreso. ¿Marcarlo?',
      'Marcar como hecho',
    );
    if (ok) await this.completeDay(dayId);
  }

  async completeDay(dayId: string) {
    const r = this.routine();
    if (!r || this.saving()) return;
    this.saving.set(true);
    try {
      await this.workouts.completeDay(dayId);
      await this.refreshProgress();
      const next = r.routine_days[this.progress()?.nextDay ?? 0];
      await this.toast(`¡Bien hecho! La próxima vez te toca el día ${next?.day_index ?? 1}.`);
    } catch (e) {
      await this.toast(quotaMessage(e) ?? 'No se pudo guardar. Revisa tu internet.', 'warning');
    } finally {
      this.saving.set(false);
    }
  }

  async useThis(id: string) {
    this.saving.set(true);
    try {
      await this.routines.activate(id);
      await this.toast('Listo, esta es tu rutina actual.');
      await this.router.navigateByUrl('/rutina', { replaceUrl: true });
    } catch {
      await this.toast('No se pudo cambiar la rutina. Inténtalo de nuevo.', 'warning');
    } finally {
      this.saving.set(false);
    }
  }

  async remove(id: string) {
    const ok = await this.confirm('Eliminar rutina', 'Se borrará para siempre. ¿Continuar?', 'Eliminar');
    if (!ok) return;
    this.saving.set(true);
    try {
      await this.routines.remove(id);
      await this.router.navigateByUrl('/rutinas', { replaceUrl: true });
    } catch {
      await this.toast('No se pudo eliminar. Inténtalo de nuevo.', 'warning');
    } finally {
      this.saving.set(false);
    }
  }

  async onGenerate(ask: boolean) {
    if (!this.place() || this.generating()) return;
    if (ask && this.routine()) {
      const ok = await this.confirm(
        'Generar una rutina nueva',
        'Tu rutina actual quedará guardada en "Mis rutinas". ¿Continuar?',
        'Generar',
      );
      if (!ok) return;
    }
    if (!(await askGear(this.modals, this.place()))) return;
    await this.generate();
  }

  private async generate() {
    this.generating.set(true);
    try {
      await this.routines.generateAndSave(this.place());
      const { routine } = await this.routines.loadActive();
      this.routine.set(routine);
      this.updated.set(false);
      this.showAllNotes.set(false);
      await this.refreshProgress();
      if (this.id()) await this.router.navigateByUrl('/rutina', { replaceUrl: true });
    } catch (e) {
      const msg =
        e instanceof EmptyExerciseCatalogError
          ? 'La base de ejercicios está vacía. Falta ejecutar la importación en Supabase.'
          : e instanceof MissingRoutineDataError
            ? `${e.message} Complétalos en tu perfil y vuelve a intentarlo.`
            : (quotaMessage(e) ?? 'No se pudo generar la rutina. Inténtalo de nuevo.');
      await this.toast(msg, 'warning');
    } finally {
      this.generating.set(false);
    }
  }

  private async confirm(header: string, message: string, okText: string): Promise<boolean> {
    const alert = await this.alerts.create({
      header,
      message,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: okText, role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'confirm';
  }

  private toast(message: string, tone: 'success' | 'warning' = 'success') {
    return presentFeedbackToast(this.toasts, message, tone);
  }
}
