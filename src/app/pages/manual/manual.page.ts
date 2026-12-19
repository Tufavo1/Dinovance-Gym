import { NgTemplateOutlet } from '@angular/common';
import { quotaMessage } from '../../core/quota-error';
import { Component, computed, effect, ElementRef, inject, signal, type OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ActionSheetController } from '@ionic/angular/action-sheet-controller';
import { ModalController } from '@ionic/angular/modal-controller';
import { AlertController } from '@ionic/angular/alert-controller';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonItem } from '@ionic/angular/ion-item';
import { IonLabel } from '@ionic/angular/ion-label';
import { IonList } from '@ionic/angular/ion-list';
import { IonModal } from '@ionic/angular/ion-modal';
import { IonReorder } from '@ionic/angular/ion-reorder';
import { IonReorderGroup } from '@ionic/angular/ion-reorder-group';
import { IonSelect } from '@ionic/angular/ion-select';
import { IonSelectOption } from '@ionic/angular/ion-select-option';
import { IonTextarea } from '@ionic/angular/ion-textarea';
import { IonThumbnail } from '@ionic/angular/ion-thumbnail';
import { IonToggle } from '@ionic/angular/ion-toggle';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ToastController } from '@ionic/angular/toast-controller';
import type { ItemReorderEventDetail } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  add,
  alertCircle,
  arrowDown,
  arrowUp,
  addCircleOutline,
  bulbOutline,
  chevronDown,
  chevronUp,
  ellipsisHorizontal,
  listOutline,
  locationOutline,
  peopleOutline,
  refresh,
  star,
  barbellOutline,
  remove,
  trash,
  trashOutline,
  warningOutline,
} from 'ionicons/icons';

import { ExerciseService } from '../../core/exercise.service';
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
import { PART_GUIDE } from '../../core/manual/part-guide';
import { MAX_DROPS_PER_SESSION } from '../../core/prescription/set-plan';
import { truncateText } from '../../core/truncate-text';
import { BODY_AREA_OPTIONS, EXPERIENCE_OPTIONS, PLACE_OPTIONS, labelOf, type Exercise } from '../../core/models';
import { ProfileService } from '../../core/profile.service';
import { TrainingModeService } from '../../core/training-mode.service';
import { toManualExerciseForMode } from '../../core/training/training-mode';
import { buildAthleteProfile } from '../../core/routine/athlete-profile';
import { exerciseName } from '../../core/routine/exercise-names';
import { exercisesForMuscle, type GeneratedRoutine, type MuscleOption } from '../../core/routine/generator';
import { MUSCLE_ES } from '../../core/routine/rules';
import { RoutineService, SafetyBlockError, ageFrom } from '../../core/routine.service';
import { isTimedExercise } from '../../shared/prescription-label';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { askGear } from '../../shared/gear-modal.component';
import { BODY_PARTS, BodyMapComponent, type BodyPart, type BodyView } from '../../shared/body-map.component';
import { HelpButtonComponent } from '../../shared/help-button.component';
import { goalLabel as goalText } from '../../shared/goal-label';
import { count, plural } from '../../shared/plural';
import { sectionOf, TU_SECTION, type SectionVars } from '../../shared/section-vars';
import { OwnExerciseUi } from '../../shared/own-exercise-ui.service';
import { PlanSwitcherComponent } from '../../shared/plan-switcher.component';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { TabBarComponent } from '../../shared/tab-bar.component';

/** Ejercicio de una zona, con el músculo por el que aparece. */
type PartOption = MuscleOption & { muscle: string };
type Mode = 'agregar' | 'dia';
type Field = 'sets' | 'reps_min' | 'reps_max' | 'rest_seconds';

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
}

/** Zonas agrupadas por región (Ley de Proximidad) como alternativa con botones grandes al mapa. */
const REGIONS: { label: string; parts: string[] }[] = [
  { label: 'Tren superior', parts: ['pecho', 'espalda', 'hombros', 'biceps', 'triceps', 'trapecio', 'antebrazos'] },
  { label: 'Core', parts: ['abdomen', 'lumbar'] },
  { label: 'Tren inferior', parts: ['gluteos', 'cuadriceps', 'isquiotibiales', 'cadera', 'pantorrillas'] },
];

const SEARCH_LIMIT = 12;

function searchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

@Component({
  selector: 'app-manual',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonFooter,
    IonIcon,
    IonItem,
    IonLabel,
    IonList,
    IonModal,
    IonReorder,
    IonReorderGroup,
    IonSelect,
    IonSelectOption,
    IonTextarea,
    IonThumbnail,
    IonToggle,
    BodyMapComponent,
    HelpButtonComponent,
    TabBarComponent,
    PlanSwitcherComponent,
    SkeletonComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Crear mi rutina</ion-title>
        <ion-buttons slot="end">
          <ion-button [disabled]="totalItems() === 0" (click)="clearAll()" aria-label="Limpiar todos los ejercicios">
            <ion-icon slot="icon-only" name="trash-outline"></ion-icon>
          </ion-button>
          <app-help-button></app-help-button>
        </ion-buttons>
      </ion-toolbar>
      <!-- Contexto fijo: una sola franja compacta con los días (Jakob: chips como en un calendario) -->
      @if (!loading()) {
        <ion-toolbar class="days-bar">
          <div class="days" role="group" aria-label="Elige el día que quieres editar">
            @for (d of days(); track $index; let i = $index) {
              <button
                class="day-card"
                type="button"
                [attr.aria-pressed]="dayIdx() === i"
                [attr.aria-label]="dayLabel(i)"
                [class.on]="dayIdx() === i"
                [class.pz-fill-yellow]="dayIdx() === i"
                (click)="selectDay(i)"
              >
                <span class="d-num">Día {{ i + 1 }} · {{ d.length }}</span>
                @if (dayAlerts(i) > 0) {
                  <i class="d-alert" aria-hidden="true">●</i>
                }
              </button>
            }
          </div>
        </ion-toolbar>
      }
    </ion-header>

    <ion-content>
      <div class="page">
        <app-plan-switcher active="crear"></app-plan-switcher>
        @if (loading()) {
          <app-skeleton [rows]="3" label="Cargando tu perfil y el catálogo"></app-skeleton>
        } @else {
          <div class="mode-switch" role="group" aria-label="Vista del día">
            <button type="button" [attr.aria-pressed]="mode() === 'agregar'" (click)="mode.set('agregar')">
              <ion-icon name="add-circle-outline" aria-hidden="true"></ion-icon> Agregar ejercicios
            </button>
            <button type="button" [attr.aria-pressed]="mode() === 'dia'" (click)="mode.set('dia')">
              <ion-icon name="list-outline" aria-hidden="true"></ion-icon> Mi día ({{ day().length }})
            </button>
          </div>
          <!-- Tus respuestas en una línea; el detalle solo si lo pide (Hick) -->
          <button class="me pz-box" (click)="showMe.set(!showMe())" [attr.aria-expanded]="showMe()">
            <span
              ><ion-icon name="location-outline" aria-hidden="true"></ion-icon> Lugar y equipo ·
              {{ placeLabel(place()) }}</span
            >
            <ion-icon [name]="showMe() ? 'chevron-up' : 'chevron-down'"></ion-icon>
          </button>
          @if (showMe()) {
            <div class="me-detail">
              <p>{{ goalLabel() }} · {{ levelLabel() }} · {{ minutes() }} min por día</p>
              @if (injuryText()) {
                <p class="hurt-text">
                  <ion-icon name="warning-outline" aria-hidden="true"></ion-icon> Lesión activa:
                  {{ injuryText() }} (zonas en rojo)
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
              }
              <ion-button fill="outline" size="small" (click)="editGear()">
                <ion-icon slot="start" name="barbell-outline" aria-hidden="true"></ion-icon>Mi equipo disponible
              </ion-button>
              <a routerLink="/perfil">Editar mis respuestas</a>
            </div>
          }

          @if (mode() === 'agregar') {
            <!-- ========== MODO AGREGAR: elegir zona ========== -->
            <h2 class="ask">Agregar al día {{ dayIdx() + 1 }}</h2>
            <label class="search-label" for="manual-exercise-search">Buscar ejercicio por nombre</label>
            <div class="search-row">
              <input
                #exerciseSearch
                id="manual-exercise-search"
                class="pz-input exercise-search"
                type="search"
                placeholder="Ej. sentadilla"
                [value]="query()"
                (input)="updateSearch(exerciseSearch.value)"
              />
              @if (query()) {
                <ion-button
                  fill="outline"
                  aria-label="Borrar búsqueda"
                  (click)="updateSearch(''); exerciseSearch.focus()"
                  >Borrar</ion-button
                >
              }
            </div>
            @if (query().trim()) {
              <section aria-label="Resultados de búsqueda">
                @if (searchLoading()) {
                  <app-skeleton [rows]="2" label="Buscando ejercicios"></app-skeleton>
                } @else if (searchError()) {
                  <p role="alert">No pudimos cargar los ejercicios.</p>
                  <ion-button fill="outline" (click)="loadSearchCatalog()">Reintentar</ion-button>
                } @else {
                  <p class="hint" role="status">
                    @if (searchResults().length === 0) {
                      No encontramos ejercicios disponibles para tu perfil. Prueba con otro nombre o revisa tu equipo.
                    } @else if (searchResults().length > searchLimit) {
                      Mostrando {{ searchLimit }} de {{ searchResults().length }}. Escribe un nombre más específico.
                    } @else {
                      {{ countExercises(searchResults().length) }}
                    }
                  </p>
                  @for (o of searchResults().slice(0, searchLimit); track o.exercise.id) {
                    <ng-container *ngTemplateOutlet="optRow; context: { $implicit: o }"></ng-container>
                  }
                  <div class="create-own">
                    <span>¿No está?</span>
                    <ion-button fill="clear" (click)="createOwn()">Crear ejercicio</ion-button>
                  </div>
                }
              </section>
            } @else {
              <div class="create-own">
                <span>¿No está en la lista?</span>
                <ion-button fill="clear" (click)="createOwn()">Crear ejercicio</ion-button>
              </div>
              <div class="browse-heading">
                <h3>Explorar por zona</h3>
                <ion-button fill="outline" [attr.aria-expanded]="showMap()" (click)="showMap.set(!showMap())">{{
                  showMap() ? 'Ocultar mapa 3D' : 'Abrir mapa 3D'
                }}</ion-button>
              </div>
              @if (showMap()) {
                <section class="map-box pz-box" aria-label="Mapa muscular">
                  <app-body-map
                    [(view)]="view"
                    [selected]="part()?.id ?? null"
                    [active]="activeParts()"
                    [injured]="injuredParts()"
                    (pick)="openPart($event)"
                  ></app-body-map>
                  <p class="legend">
                    <span class="dot has" aria-hidden="true"></span>Zona con ejercicios
                    <span class="dot hurt" aria-hidden="true"></span>Zona con lesión
                  </p>
                </section>
              }
              @for (r of regions; track r.label) {
                <h4 class="region">{{ r.label }}</h4>
                <div class="parts">
                  @for (id of r.parts; track id) {
                    <button
                      class="part-btn"
                      type="button"
                      [class.has]="partCount(id) > 0"
                      [class.hurt]="injuredParts().includes(id)"
                      [attr.aria-label]="zoneLabel(id)"
                      (click)="openPart(id)"
                    >
                      {{ partLabel(id) }}
                      @if (partCount(id) > 0) {
                        <b>{{ partCount(id) }}</b>
                      }
                    </button>
                  }
                </div>
              }
            }
          } @else {
            <!-- ========== MODO MI DÍA: lo agregado, su tiempo y sus avisos ========== -->
            <section class="day-head">
              <div class="day-title-row">
                <h2>
                  Día {{ dayIdx() + 1 }} ·
                  {{ day().length ? dayName(dayIdx()) : 'Vacío' }}
                </h2>
                @if (day().length) {
                  <ion-button fill="clear" (click)="dayMenu()" aria-label="Opciones del día">
                    <ion-icon slot="icon-only" name="ellipsis-horizontal"></ion-icon>
                  </ion-button>
                }
              </div>
              <div class="time" [class.over]="dayMinutesNow() > minutes() + 10">
                <div class="time-track pz-meter">
                  @if (timePct() > 0) {
                    <div class="time-fill pz-meter-fill" [style.width.%]="timePct()"></div>
                  }
                </div>
                <span
                  >≈ {{ dayMinutesNow() }} de {{ minutes() }} min · {{ day().length }} de {{ maxPerDay }}
                  {{ plural(maxPerDay, 'ejercicio', 'ejercicios') }}</span
                >
              </div>
            </section>

            @for (w of currentDayWarnings(); track w.id) {
              <ng-container *ngTemplateOutlet="warnTpl; context: { $implicit: w }"></ng-container>
            }

            @if (day().length === 0) {
              <div class="empty">
                <p>Este día está vacío.</p>
                <ion-button size="large" (click)="mode.set('agregar')"
                  ><ion-icon slot="start" name="add-circle-outline" aria-hidden="true"></ion-icon> Agregar
                  ejercicios</ion-button
                >
              </div>
            } @else {
              <p class="hint">
                Toca un ejercicio para cambiar series y descanso · arrastra ≡ o usa Subir y Bajar al editar para
                ordenar.
              </p>
              <ion-list lines="full" class="group">
                <ion-reorder-group [disabled]="false" (ionItemReorder)="reorder($event.detail)">
                  @for (it of day(); track it.exercise.id; let k = $index) {
                    <ion-item button [detail]="false" (click)="editIdx.set(k)">
                      @if (img(it.exercise); as src) {
                        <ion-thumbnail slot="start"><img [src]="src" alt="" /></ion-thumbnail>
                      }
                      <ion-label class="ion-text-wrap">
                        <h3>{{ name(it.exercise) }}</h3>
                        <p>{{ rx(it) }}</p>
                        @if (changed(it)) {
                          <p class="custom">Personalizado</p>
                        }
                      </ion-label>
                      <ion-reorder slot="end"></ion-reorder>
                    </ion-item>
                  }
                </ion-reorder-group>
              </ion-list>
              <ion-button expand="block" fill="outline" (click)="mode.set('agregar')"
                ><ion-icon slot="start" name="add-circle-outline" aria-hidden="true"></ion-icon> Agregar más</ion-button
              >
            }
          }
        }
      </div>
    </ion-content>

    <!-- Acción principal siempre abajo (Fitts) -->
    <ion-footer>
      <ion-toolbar>
        <div class="actions">
          <ion-button
            color="primary"
            class="main"
            size="large"
            [disabled]="loading() || totalItems() === 0"
            (click)="reviewOpen.set(true)"
          >
            Revisar rutina ({{ totalItems() }})
          </ion-button>
        </div>
      </ion-toolbar>
    </ion-footer>

    <app-tab-bar active="plan"></app-tab-bar>

    <!-- Aviso de la validación de seguridad compartida: icono + título llano + explicación (+ acción) -->
    <ng-template #warnTpl let-w>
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
          @if (w.action; as a) {
            <ion-button size="small" (click)="applyAction(a)">{{ a.label }}</ion-button>
          }
        </div>
      </section>
    </ng-template>

    <!-- ========== Hoja de una zona: solo sus ejercicios ========== -->
    <ion-modal
      aria-label="Ejercicios de la zona"
      [style.--pz-section]="sec().fill"
      [style.--pz-section-deep]="sec().deep"
      [isOpen]="part() !== null"
      (didDismiss)="part.set(null)"
      [initialBreakpoint]="0.92"
      [breakpoints]="[0, 0.92, 1]"
    >
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-title>{{ part()?.label }} · Día {{ dayIdx() + 1 }}</ion-title>
            <ion-buttons slot="end">
              <ion-button strong (click)="part.set(null)">Listo</ion-button>
            </ion-buttons>
          </ion-toolbar>
        </ion-header>
        <ion-content class="ion-padding">
          @if (part(); as pt) {
            <section class="part-intro pz-box pz-fill-section">
              <p>
                <strong>{{ pt.label }}:</strong> {{ pt.hint }}
              </p>
              <p class="count" [class.full]="day().length >= maxPerDay">
                Día {{ dayIdx() + 1 }}: {{ day().length }} de {{ maxPerDay }}
                {{ plural(maxPerDay, 'ejercicio', 'ejercicios') }}
              </p>
            </section>

            @if (injuredParts().includes(pt.id)) {
              <section class="warn pz-box alto pz-fill-danger" role="alert">
                <ion-icon class="warn-icon" name="alert-circle" aria-hidden="true"></ion-icon>
                <div class="warn-body">
                  <p class="warn-title">Cuidado: lesión activa</p>
                  <p>
                    Lesión en {{ injuryText() }}: no te recomendamos entrenar esta zona. Consulta antes a tu médico o
                    kinesiólogo.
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

            @if (loadingOptions()) {
              <app-skeleton [rows]="3" [heading]="false" label="Buscando ejercicios"></app-skeleton>
            } @else if (options().length === 0) {
              <p>No hay ejercicios seguros para esta zona con tu equipo y salud. Prueba otro lugar.</p>
            } @else {
              <h3 class="sec">
                <ion-icon name="star" aria-hidden="true"></ion-icon> Recomendados para {{ pt.label.toLowerCase() }}
              </h3>
              @for (o of recommendedOptions(); track o.exercise.id) {
                <ng-container *ngTemplateOutlet="optRow; context: { $implicit: o }"></ng-container>
              }

              @if (guide(); as g) {
                <h3 class="sec"><ion-icon name="bulb-outline" aria-hidden="true"></ion-icon> Consejos</h3>
                <ul class="tips">
                  @for (t of g.tips; track t) {
                    <li>{{ t }}</li>
                  }
                </ul>
                @if (pairParts().length > 0) {
                  <h3 class="sec">
                    <ion-icon name="people-outline" aria-hidden="true"></ion-icon> Combina bien el mismo día con
                  </h3>
                  <p class="hint">{{ g.pairWhy }}</p>
                  <div class="parts">
                    @for (pp of pairParts(); track pp.id) {
                      <button class="part-btn" (click)="openPart(pp.id)">{{ pp.label }}</button>
                    }
                  </div>
                }
              }

              <h3 class="sec">Todos los ejercicios</h3>
              @if (pt.muscles.length > 1) {
                <div class="parts">
                  <button class="part-btn" [class.sel]="muscleFilter() === 'all'" (click)="muscleFilter.set('all')">
                    Todos
                  </button>
                  @for (m of pt.muscles; track m) {
                    <button class="part-btn" [class.sel]="muscleFilter() === m" (click)="muscleFilter.set(m)">
                      {{ muscleLabel(m) }}
                    </button>
                  }
                </div>
              }
              @for (g of groupedOptions(); track g.label) {
                <p class="region">{{ g.label }}</p>
                @for (o of g.items; track o.exercise.id) {
                  <ng-container *ngTemplateOutlet="optRow; context: { $implicit: o }"></ng-container>
                }
              }
            }
          }
        </ion-content>
      </ng-template>
    </ion-modal>

    <ng-template #optRow let-o>
      <div class="opt pz-box" [class.rec]="o.recommended" [class.pz-fill-mint]="o.recommended">
        @if (img(o.exercise); as src) {
          <img [src]="src" alt="" width="64" height="48" loading="lazy" decoding="async" />
        }
        <span>
          <strong>{{ name(o.exercise) }}</strong>
          <small class="mus">{{ muscleLabel(o.exercise.primary_muscles[0]) }}</small>
          @if (ownTags(o.exercise).length) {
            <small class="own-tags">
              @for (t of ownTags(o.exercise); track t) {
                <span class="tag">{{ t }}</span>
              }
            </small>
          }
          <small
            >{{ o.item.sets }} × {{ o.item.reps_min }}-{{ o.item.reps_max }} · descanso
            {{ clock(o.item.rest_seconds) }}</small
          >
        </span>
        @if (inDay(o.exercise.id)) {
          <ion-button
            fill="outline"
            (click)="removeById(o.exercise.id)"
            [attr.aria-label]="'Quitar ' + name(o.exercise)"
            >Quitar</ion-button
          >
        } @else {
          <ion-button (click)="addOption(o)" [attr.aria-label]="'Agregar ' + name(o.exercise)">Agregar</ion-button>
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
    </ng-template>

    <!-- ========== Hoja de edición de un ejercicio (controles grandes) ========== -->
    <ion-modal
      aria-label="Editar ejercicio"
      [style.--pz-section]="sec().fill"
      [style.--pz-section-deep]="sec().deep"
      [isOpen]="editing() !== null"
      (didDismiss)="editIdx.set(null); dropNotice.set('')"
      [initialBreakpoint]="0.75"
      [breakpoints]="[0, 0.75, 1]"
    >
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-title>Editar ejercicio</ion-title>
            <ion-buttons slot="end"><ion-button strong (click)="editIdx.set(null)">Listo</ion-button></ion-buttons>
          </ion-toolbar>
        </ion-header>
        <ion-content class="ion-padding">
          @if (editing(); as it) {
            <h3 class="sec">{{ name(it.exercise) }}</h3>
            @for (f of fields; track f.key) {
              <div class="field">
                <span>{{ f.label }}</span>
                <ion-button fill="outline" (click)="bump(f.key, -f.step)" [attr.aria-label]="'Menos ' + f.label">
                  <ion-icon slot="icon-only" name="remove"></ion-icon>
                </ion-button>
                <strong>{{ f.key === 'rest_seconds' ? clock(it.rest_seconds) : it[f.key] }}</strong>
                <ion-button fill="outline" (click)="bump(f.key, f.step)" [attr.aria-label]="'Más ' + f.label">
                  <ion-icon slot="icon-only" name="add"></ion-icon>
                </ion-button>
              </div>
            }
            <p class="hint">
              Recomendado para ti: {{ it.recommended.sets }} × {{ it.recommended.reps_min }}-{{
                it.recommended.reps_max
              }}
              · descanso {{ clock(it.recommended.rest_seconds) }}. Es tu rutina: puedes cambiarlo.
            </p>
            <!-- RIR objetivo, drop set y notas: solo con los campos avanzados; en básico el esfuerzo se asigna solo. -->
            @if (!tm.manualAdvancedFields() && canRir(it)) {
              <p class="hint">Esfuerzo ajustado automáticamente según tu perfil.</p>
            }
            @if (tm.manualAdvancedFields() && canRir(it)) {
              <div class="field" role="group" aria-label="RIR objetivo">
                <span>RIR objetivo</span>
                <ion-button
                  fill="outline"
                  [disabled]="rirOf(it) <= 0"
                  (click)="bumpRir(-1)"
                  aria-label="Menos RIR objetivo"
                >
                  <ion-icon slot="icon-only" name="remove"></ion-icon>
                </ion-button>
                <strong>{{ rirOf(it) }}</strong>
                <ion-button
                  fill="outline"
                  [disabled]="rirOf(it) >= maxRir"
                  (click)="bumpRir(1)"
                  aria-label="Más RIR objetivo"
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
            }
            @if (tm.manualAdvancedFields() && canDrop(it)) {
              <div class="drop-toggle">
                <ion-toggle [checked]="it.drop === true" (ionChange)="setDrop($event)">
                  Drop set en la última serie
                </ion-toggle>
              </div>
              <p class="hint">
                Tras la última serie bajas el peso (~25 %) y sigues hasta cerca del fallo. Máximo {{ maxDrops }} por
                día.
              </p>
              <p class="hint drop-notice" role="status">{{ dropNotice() }}</p>
            }
            @if (tm.manualAdvancedFields() && canNotes(it)) {
              <ion-textarea
                class="item-notes"
                label="Notas del ejercicio (opcional)"
                labelPlacement="floating"
                fill="outline"
                [maxlength]="maxNotes"
                [counter]="true"
                [autoGrow]="true"
                [value]="it.notes ?? ''"
                (ionInput)="setNotes($event.detail.value)"
              ></ion-textarea>
            }
            @if (restNote(it); as n) {
              <section class="warn pz-box medio pz-fill-yellow">
                <ion-icon class="warn-icon" name="warning-outline" aria-hidden="true"></ion-icon>
                <div class="warn-body">
                  <p class="warn-title">Para tener en cuenta</p>
                  <p>{{ n }}</p>
                </div>
              </section>
            }
            <div class="move-actions">
              <ion-button fill="outline" [disabled]="!canMoveUp()" (click)="moveItem(-1)">
                <ion-icon slot="start" name="arrow-up" aria-hidden="true"></ion-icon> Subir
              </ion-button>
              <ion-button fill="outline" [disabled]="!canMoveDown()" (click)="moveItem(1)">
                <ion-icon slot="start" name="arrow-down" aria-hidden="true"></ion-icon> Bajar
              </ion-button>
            </div>
            <div class="edit-actions">
              <ion-button fill="outline" (click)="resetItem()">
                <ion-icon slot="start" name="refresh"></ion-icon> Volver a lo recomendado
              </ion-button>
              <ion-button fill="clear" color="danger" (click)="removeItem()">
                <ion-icon slot="start" name="trash"></ion-icon> Quitar del día
              </ion-button>
            </div>
          }
        </ion-content>
      </ng-template>
    </ion-modal>

    <!-- ========== Revisión final: intensidad, días, volumen y sugerencias ========== -->
    <ion-modal
      aria-label="Revisar mi rutina"
      [style.--pz-section]="sec().fill"
      [style.--pz-section-deep]="sec().deep"
      [isOpen]="reviewOpen()"
      (didDismiss)="reviewOpen.set(false)"
    >
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-buttons slot="start"><ion-button (click)="reviewOpen.set(false)">Volver</ion-button></ion-buttons>
            <ion-title>Revisa tu rutina</ion-title>
          </ion-toolbar>
        </ion-header>
        <ion-content class="ion-padding">
          @if (saveBlock(); as blocked) {
            <section class="warn pz-box alto pz-fill-danger" role="alert">
              <ion-icon class="warn-icon" name="alert-circle" aria-hidden="true"></ion-icon>
              <div class="warn-body">
                <p class="warn-title">No se puede guardar</p>
                <p>{{ blocked }}</p>
              </div>
            </section>
          }
          <div class="gauge pz-box pz-fill-section" [attr.data-level]="analysis().intensity.level">
            <span>Intensidad total</span>
            <strong>{{ analysis().intensity.label }}</strong>
            <div class="bars">
              @for (n of [1, 2, 3, 4]; track n) {
                <i [class.on]="n <= analysis().intensity.level"></i>
              }
            </div>
            <small>{{ analysis().intensity.text }} {{ analysis().totalSets }} series a la semana.</small>
          </div>

          @if (analysis().warnings.length > 0) {
            <h3 class="sec">Antes de guardar</h3>
            @for (w of reviewWarnings(); track w.id) {
              <ng-container *ngTemplateOutlet="warnTpl; context: { $implicit: w }"></ng-container>
            }
          }

          <h3 class="sec">Tus días</h3>
          @for (d of days(); track $index; let i = $index) {
            <button class="sum-day" (click)="goToDay(i)">
              <strong>Día {{ i + 1 }} · {{ d.length ? dayName(i) : 'Vacío' }}</strong>
              <small>
                {{ d.length }} {{ plural(d.length, 'ejercicio', 'ejercicios') }} · ≈ {{ analysis().dayMinutes[i] }} min
                @if (analysis().dayMinutes[i] > minutes() + 10) {
                  · <ion-icon name="warning-outline" aria-hidden="true"></ion-icon> más que tus {{ minutes() }} min
                }
              </small>
            </button>
          }

          <h3 class="sec">Series por músculo a la semana</h3>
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
        </ion-content>
        <ion-footer>
          <ion-toolbar>
            <div class="actions">
              <ion-button color="primary" class="main" size="large" [disabled]="saving()" (click)="save()">
                {{ saving() ? 'Guardando…' : 'Guardar rutina' }}
              </ion-button>
            </div>
          </ion-toolbar>
        </ion-footer>
      </ng-template>
    </ion-modal>
  `,
  styleUrl: 'manual.page.scss',
})
export class ManualPage implements OnInit {
  protected readonly plural = plural;
  readonly tm = inject(TrainingModeService);
  private readonly profiles = inject(ProfileService);
  private readonly catalog = inject(ExerciseService);
  private readonly ownUi = inject(OwnExerciseUi);
  private readonly routines = inject(RoutineService);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertController);
  private readonly sheets = inject(ActionSheetController);
  private readonly toasts = inject(ToastController);
  private readonly modals = inject(ModalController);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Color de sección para los modales propios: un ion-modal se mueve a ion-app y pierde el de la pantalla. */
  protected readonly sec = signal<SectionVars>(TU_SECTION);
  /** Borrador de la rutina a mano, ligado a la persona con sesión al abrir la pantalla. */
  private readonly drafts = inject(DraftService).forCurrentUser();

  readonly regions = REGIONS;
  readonly maxPerDay = MAX_EXERCISES_PER_DAY;
  readonly searchLimit = SEARCH_LIMIT;
  readonly fields: { key: Field; label: string; step: number }[] = [
    { key: 'sets', label: 'Series', step: 1 },
    { key: 'reps_min', label: 'Repeticiones mín.', step: 1 },
    { key: 'reps_max', label: 'Repeticiones máx.', step: 1 },
    { key: 'rest_seconds', label: 'Descanso', step: 15 },
  ];

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly place = signal('');
  readonly days = signal<PlanDay[]>([]);
  readonly dayIdx = signal(0);
  readonly mode = signal<Mode>('agregar');
  readonly view = signal<BodyView>('front');
  readonly showMap = signal(false);
  readonly query = signal('');
  readonly searchLoading = signal(false);
  readonly searchError = signal(false);
  private readonly searchCatalog = signal<PartOption[] | null>(null);
  private searchGeneration = 0;
  readonly showMe = signal(false);
  readonly part = signal<BodyPart | null>(null);
  readonly options = signal<PartOption[]>([]);
  readonly loadingOptions = signal(false);
  readonly muscleFilter = signal<string>('all');
  readonly editIdx = signal<number | null>(null);
  readonly reviewOpen = signal(false);
  /** Bloqueo de seguridad al guardar: queda visible en la revisión hasta el siguiente intento. */
  readonly saveBlock = signal<string | null>(null);

  readonly name = (e: Exercise) => exerciseName(e);
  readonly countExercises = (n: number) => count(n, 'ejercicio', 'ejercicios');
  readonly searchResults = computed(() => {
    const terms = searchText(this.query()).split(/\s+/).filter(Boolean);
    const options = this.searchCatalog();
    if (!terms.length || !options) return [];
    return options.filter(({ exercise }) => {
      const names = searchText(`${this.name(exercise)} ${exercise.name}`);
      return terms.every((term) => names.includes(term));
    });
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
  readonly editing = computed(() => {
    const k = this.editIdx();
    return k === null ? null : (this.day()[k] ?? null);
  });
  readonly canMoveUp = computed(() => (this.editIdx() ?? 0) > 0);
  readonly canMoveDown = computed(() => {
    const k = this.editIdx();
    return k !== null && k < this.day().length - 1;
  });
  readonly analysis = computed(() => {
    const p = this.athlete();
    return p
      ? analyzePlan(this.days(), p, this.blockedMuscles(), this.catalog.contraindications())
      : {
          warnings: [] as PlanWarning[],
          weekly: [],
          dayMinutes: [],
          totalSets: 0,
          intensity: { level: 1 as const, label: '', text: '' },
          blocks: [],
        };
  });
  readonly dayMinutesNow = computed(() => this.analysis().dayMinutes[this.dayIdx()] ?? 0);
  readonly timePct = computed(() => Math.min(100, (this.dayMinutesNow() / Math.max(1, this.minutes())) * 100));
  /** Avisos del día elegido (Proximidad: junto a su lista), sin el de "día vacío". */
  readonly currentDayWarnings = computed(() =>
    this.analysis().warnings.filter((w) => w.day === this.dayIdx() && !w.id.startsWith('vacio')),
  );
  /** En la revisión: primero los generales y luego los de cada día. */
  readonly reviewWarnings = computed(() => {
    const ws = this.analysis().warnings.filter((w) => !w.id.startsWith('vacio'));
    return [...ws.filter((w) => w.day === undefined), ...ws.filter((w) => w.day !== undefined)];
  });
  readonly range = computed<[number, number]>(() => (this.athlete()?.beginner ? [6, 15] : [10, 20]));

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

  // ---------- Zona abierta ----------
  readonly guide = computed(() => (this.part() ? (PART_GUIDE[this.part()!.id] ?? null) : null));
  readonly pairParts = computed(() =>
    (this.guide()?.pairsWith ?? [])
      .filter((id) => !this.injuredParts().includes(id))
      .map((id) => BODY_PARTS[id])
      .filter((p): p is BodyPart => !!p),
  );
  readonly recommendedOptions = computed(() => this.options().filter((o) => o.recommended));
  readonly groupedOptions = computed(() => {
    const f = this.muscleFilter();
    const rest = this.options().filter((o) => !o.recommended && (f === 'all' || o.muscle === f));
    const order = ['Máquinas', 'Poleas', 'Peso libre', 'Peso corporal'];
    const groups = new Map<string, PartOption[]>();
    for (const o of rest) {
      const g = this.equipmentGroup(o.exercise);
      groups.set(g, [...(groups.get(g) ?? []), o]);
    }
    return order.filter((g) => groups.has(g)).map((label) => ({ label, items: groups.get(label)! }));
  });
  readonly neighborWarning = computed(() => {
    const pt = this.part();
    if (!pt) return null;
    const m = pt.muscles.find((x) => neighborConflict(this.days(), this.dayIdx(), x) !== null);
    if (!m) return null;
    const n = neighborConflict(this.days(), this.dayIdx(), m)!;
    return `Ojo: ya entrenas ${MUSCLE_ES[m] ?? m} el Día ${n + 1}, pegado a este. Necesita ~48 h para recuperarse.`;
  });

  constructor() {
    effect(() => {
      if (this.part() !== null || this.editIdx() !== null || this.reviewOpen()) {
        this.sec.set(sectionOf(this.host.nativeElement));
      }
    });
    addIcons({
      star,
      barbellOutline,
      addCircleOutline,
      listOutline,
      locationOutline,
      warningOutline,
      bulbOutline,
      peopleOutline,
      add,
      alertCircle,
      arrowDown,
      arrowUp,
      chevronDown,
      chevronUp,
      ellipsisHorizontal,
      refresh,
      remove,
      trash,
      trashOutline,
    });
    // Tesler: borrador automático; si sale y vuelve, sigue donde quedó.
    effect(() => {
      if (this.loading()) return;
      const draft: Draft = {
        place: this.place(),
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
      const n = Math.min(7, Math.max(1, this.profiles.health()?.days_per_week ?? 3));
      const draft = this.drafts.get<Draft>('manual');
      const byId = this.catalog.byId();
      const restored = (draft?.days ?? []).map((d) =>
        d
          .filter((x) => byId.has(x.exercise_id))
          .map(
            (x) =>
              ({ ...x, rir: x.rir ?? null, drop: x.drop === true, exercise: byId.get(x.exercise_id)! }) as PlanItem,
          ),
      );
      this.days.set(Array.from({ length: n }, (_, i) => restored[i] ?? []));
      const lost = (draft?.days ?? []).flat().filter((x) => !byId.has(x.exercise_id)).length;
      if (lost > 0) {
        void this.toast(
          `${count(lost, 'ejercicio', 'ejercicios')} de tu borrador ya no ${lost === 1 ? 'está disponible' : 'están disponibles'}: Ejercicio no disponible. Lo quitamos del día.`,
          'warning',
        );
      }
      this.place.set(draft?.place || this.profiles.health()?.places?.[0] || 'smartfit');
    } finally {
      this.loading.set(false);
    }
  }

  // ---------- Días ----------

  selectDay(i: number) {
    this.dayIdx.set(i);
    this.editIdx.set(null);
  }

  goToDay(i: number) {
    this.reviewOpen.set(false);
    this.selectDay(i);
    this.mode.set('dia');
  }

  dayAlerts(i: number): number {
    return this.analysis().warnings.filter((w) => w.day === i && w.level !== 'info').length;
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
    this.editIdx.set(null);
    this.mode.set('agregar');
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
    if (query.trim() && !this.searchCatalog() && !this.searchLoading()) void this.loadSearchCatalog();
  }

  async loadSearchCatalog() {
    const generation = ++this.searchGeneration;
    this.searchError.set(false);
    this.searchLoading.set(true);
    try {
      const input = await this.routines.generatorInput(this.place(), true);
      if (generation !== this.searchGeneration) return;
      const muscles = new Set(input.exercises.flatMap((exercise) => exercise.primary_muscles.slice(0, 1)));
      const options = [...muscles].flatMap((muscle) =>
        exercisesForMuscle(input, muscle)
          .filter(({ exercise }) => exercise.primary_muscles[0] === muscle)
          .map((option) => ({ ...option, muscle, recommended: false })),
      );
      this.searchCatalog.set(
        options.sort((a, b) => this.name(a.exercise).localeCompare(this.name(b.exercise), 'es-CL')),
      );
      this.ownUi.preloadImages(options.map((o) => o.exercise));
    } catch {
      if (generation === this.searchGeneration) this.searchError.set(true);
    } finally {
      if (generation === this.searchGeneration) this.searchLoading.set(false);
    }
  }

  partCount(id: string): number {
    const muscles = BODY_PARTS[id]?.muscles ?? [];
    return this.day().filter((it) => it.exercise.primary_muscles.some((m) => muscles.includes(m))).length;
  }

  /** Abre una zona: solo ejercicios de sus músculos, con los 3 mejores marcados como recomendados. */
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
    if (this.query().trim()) await this.loadSearchCatalog();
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

  async addOption(o: PartOption) {
    const p = this.athlete();
    const m = o.muscle;
    let target = this.dayIdx();
    const it: PlanItem = {
      exercise: o.exercise,
      sets: o.item.sets,
      reps_min: o.item.reps_min,
      reps_max: o.item.reps_max,
      rest_seconds: o.item.rest_seconds,
      notes: o.item.notes,
      recommended: {
        sets: o.item.sets,
        reps_min: o.item.reps_min,
        reps_max: o.item.reps_max,
        rest_seconds: o.item.rest_seconds,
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
        `${this.muscleLabel(m)} necesita ~48 h para recuperarse y ya lo entrenas en un día pegado a este.` +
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

  // ---------- Edición ----------

  bump(key: Field, delta: number) {
    this.updateEditing((it) => {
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

  // ---------- RIR, drop set y notas del ejercicio en edición ----------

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

  bumpRir(delta: number) {
    this.updateEditing((it) => ({ ...it, rir: clamp(this.rirOf(it) + delta, MIN_RIR, MAX_RIR) }));
  }

  /** Activa o quita el drop set; no deja pasar el tope de la sesión (R-08). */
  setDrop(ev: Event) {
    const toggle = ev.target as { checked?: boolean } | null;
    const on = (ev as CustomEvent<{ checked: boolean }>).detail.checked;
    const it = this.editing();
    if (!it || (it.drop === true) === on) return;
    if (on && !canActivateDrop(this.day(), it)) {
      if (toggle) toggle.checked = false;
      const msg = `Máximo ${MAX_DROPS_PER_SESSION} drop sets por día. Quita uno de otro ejercicio para activar este.`;
      this.dropNotice.set(msg);
      void this.toast(msg, 'warning');
      return;
    }
    this.dropNotice.set('');
    this.updateEditing((x) => ({ ...x, drop: on }));
  }

  /** Las notas de un ejercicio por tiempo guardan su duración ("Mantén 30 segundos"): no se editan. */
  canNotes(it: PlanItem): boolean {
    return !isTimedExercise(it);
  }

  setNotes(value: string | null | undefined) {
    const text = truncateText(value ?? '', MAX_NOTES_LENGTH);
    this.updateEditing((it) => (this.canNotes(it) ? { ...it, notes: text.length > 0 ? text : null } : it));
  }

  resetItem() {
    this.updateEditing((it) => ({ ...it, ...it.recommended, rir: null, drop: false }));
  }

  removeItem() {
    const k = this.editIdx();
    if (k === null) return;
    this.editIdx.set(null);
    this.days.update((ds) => ds.map((d, i) => (i === this.dayIdx() ? d.filter((_, j) => j !== k) : d)));
  }

  /** Jakob: arrastrar para reordenar. */
  reorder(ev: ItemReorderEventDetail) {
    this.moveWithinDay(ev.from, ev.to);
    ev.complete(false);
  }

  /** WCAG 2.5.7: alternativa sin arrastre; el ejercicio editado sigue siendo el mismo tras moverlo. */
  moveItem(delta: -1 | 1) {
    const k = this.editIdx();
    if (k === null) return;
    const to = k + delta;
    if (to < 0 || to >= this.day().length) return;
    this.moveWithinDay(k, to);
    this.editIdx.set(to);
  }

  private moveWithinDay(from: number, to: number) {
    this.days.update((ds) =>
      ds.map((d, i) => {
        if (i !== this.dayIdx()) return d;
        const copy = [...d];
        const [moved] = copy.splice(from, 1);
        copy.splice(to, 0, moved);
        return copy;
      }),
    );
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
    if (this.query().trim()) await this.loadSearchCatalog();
  }

  // ---------- Guardado ----------

  async save() {
    const p = this.athlete();
    if (!p || this.saving()) return;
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
    const routine: GeneratedRoutine = {
      name: `Rutina personalizada · ${count(keep.length, 'día', 'días')}`,
      goal: p.goal,
      days_per_week: keep.length,
      place: this.place(),
      notes: [
        'Rutina creada por ti.',
        ...this.analysis()
          .warnings.filter((w) => w.level !== 'info')
          .map((w) => `Aviso: ${w.text}`),
      ],
      days: keep.map(({ d, i }, k) => ({
        day_index: k + 1,
        name: `Día ${k + 1} · ${this.dayName(i)}`,
        estimated_minutes: minutes[i] ?? 0,
        exercises: d.map((it) => toManualExerciseForMode(this.tm.mode(), it, p)),
      })),
    };
    this.saving.set(true);
    this.saveBlock.set(null);
    try {
      await this.routines.saveManual(routine);
      this.drafts.remove('manual');
      this.reviewOpen.set(false);
      await this.toast('¡Listo! Es tu rutina actual.');
      await this.router.navigateByUrl('/rutina', { replaceUrl: true });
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

  dayName(i: number): string {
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

  rx(it: PlanItem): string {
    return `${it.sets} × ${it.reps_min}-${it.reps_max} · descanso ${this.clock(it.rest_seconds)}`;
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

  private updateEditing(fn: (it: PlanItem) => PlanItem) {
    const k = this.editIdx();
    if (k === null) return;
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

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
