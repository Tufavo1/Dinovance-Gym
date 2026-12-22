import {
  Component,
  type ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  type WritableSignal,
} from '@angular/core';
import { quotaMessage } from '../../core/quota-error';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ToastController } from '@ionic/angular/toast-controller';
import { addIcons } from 'ionicons';
import { alertCircleOutline, shieldCheckmarkOutline } from 'ionicons/icons';

import { GEAR_GROUPS, PLACE_PRESETS } from '../../core/equipment';
import { sanitizeFrequency, sanitizeMarks } from '../../core/training/benchmarks';
import { TRAINING_MODE_LABELS, proposeMode } from '../../core/training/training-mode';
import {
  BODY_AREA_OPTIONS,
  ACTIVITY_LEVEL_OPTIONS,
  DAYS_OPTIONS,
  EXPERIENCE_OPTIONS,
  FOCUS_OPTIONS,
  GOAL_OPTIONS,
  INJURY_KIND_OPTIONS,
  INJURY_STATUS_OPTIONS,
  LAST_TRAINED_OPTIONS,
  MINUTES_OPTIONS,
  PAST_ACTIVITY_OPTIONS,
  PLACE_OPTIONS,
  PREGNANCY_OPTIONS,
  APPROACH_OPTIONS,
  NUTRITION_OPTIONS,
  STRESS_OPTIONS,
  STRENGTH_LIFTS,
  FREQUENCY_GROUPS,
  SLEEP_OPTIONS,
  SPORT_OPTIONS,
  STYLE_OPTIONS,
  labelOf,
  type HealthInput,
  type HealthProfile,
  type InjuryDraft,
} from '../../core/models';
import { DraftService } from '../../core/drafts.service';
import { ProfileService } from '../../core/profile.service';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { ChoiceCardsComponent, type ChoiceOption } from '../../shared/choice-cards.component';
import { count } from '../../shared/plural';
import { ExplainComponent } from '../workout/parts/explain.component';
import { SegmentProgressComponent } from '../workout/parts/segment-progress.component';

type StepErrors = Partial<
  Record<'activity' | 'sleep' | 'goal' | 'experience' | 'last' | 'styles' | 'places' | 'injuries', string>
>;

const TOTAL_STEPS = 8;

/** Un color por paso del cuestionario (el de cada pantalla pinta su cabecera, su progreso y lo elegido). */
const STEP_COLORS: readonly ('pink' | 'sky' | 'mint' | 'yellow' | 'lav')[] = [
  'pink',
  'sky',
  'mint',
  'yellow',
  'lav',
  'sky',
  'pink',
  'mint',
];

/** Pantallas del cuestionario: título y, en llano, para qué se pregunta. */
const STEPS: readonly { title: string; why: string }[] = [
  {
    title: 'Sobre ti',
    why: 'Tu actividad, sueño y estrés cambian cuánto puedes entrenar. Con eso ajustamos el esfuerzo.',
  },
  {
    title: 'Tu objetivo',
    why: 'Tu objetivo decide series, repeticiones, descansos y qué ejercicios van primero.',
  },
  {
    title: 'Tu experiencia',
    why: 'Con demasiado peso te lesionas y con muy poco no avanzas. Así elegimos con qué carga empezar.',
  },
  {
    title: 'Cómo te gusta entrenar',
    why: 'Entrenas más tiempo lo que disfrutas. Armamos una rutina que sí vas a querer hacer.',
  },
  {
    title: 'Días y tiempo',
    why: 'Repartimos tu rutina en los días y el tiempo que de verdad tienes.',
  },
  {
    title: 'Lugar y equipo',
    why: 'Solo te proponemos ejercicios que puedes hacer con lo que tienes a mano.',
  },
  {
    title: 'Lesiones y salud',
    why: 'Así evitamos ejercicios que afecten una lesión, cirugía o condición médica. Cuéntalo aunque parezca menor.',
  },
  {
    title: 'Revisa tus respuestas',
    why: 'Puedes corregir cualquier respuesta ahora o después, desde la pestaña Tú.',
  },
];

@Component({
  selector: 'app-onboarding',
  host: {
    '[style.--pz-section]': 'stepFill()',
    '[style.--pz-section-deep]': 'stepDeep()',
    '[style.--pz-accent]': 'stepFill()',
    '[style.--pz-accent-text]': 'stepDeep()',
  },
  imports: [
    RouterLink,
    IonBackButton,
    IonButtons,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonFooter,
    IonIcon,
    IonButton,
    ChoiceCardsComponent,
    ExplainComponent,
    SegmentProgressComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        @if (editMode) {
          <ion-buttons slot="start">
            <ion-back-button defaultHref="/tu" text="Tú"></ion-back-button>
          </ion-buttons>
        }
        <ion-title>{{ editMode ? 'Tus respuestas' : 'Cuéntanos de ti' }}</ion-title>
      </ion-toolbar>
      <app-segment-progress [total]="total" [current]="step()"></app-segment-progress>
    </ion-header>

    <ion-content>
      <div class="page">
        <p class="step-count">
          <span class="pz-tag sec">Paso {{ step() + 1 }} de {{ total }}</span>
        </p>
        <h1 #heading tabindex="-1" class="step-title">{{ stepTitle() }}</h1>

        @switch (step()) {
          @case (0) {
            <app-choice-cards
              legend="¿Qué tan activo/a eres en tu día a día?"
              [options]="activityLevelOptions"
              [value]="activityLevel()"
              [error]="err().activity ?? ''"
              errorId="err-activity"
              (choose)="activityLevel.set($event.value)"
            />
            <app-choice-cards
              legend="¿Cuántas horas duermes normalmente?"
              [options]="sleepOptions"
              [value]="sleepHours()"
              [error]="err().sleep ?? ''"
              errorId="err-sleep"
              (choose)="sleepHours.set($event.value)"
            />
            <app-choice-cards
              legend="¿Cuánto estrés tienes en tu día a día?"
              [options]="stressOptions"
              [value]="stressLevel()"
              (choose)="stressLevel.set($event.value)"
            />
          }

          @case (1) {
            <app-choice-cards
              legend="¿Cuál es tu objetivo principal?"
              [options]="goalOptions"
              [value]="goal()"
              [error]="err().goal ?? ''"
              errorId="err-goal"
              (choose)="goal.set($event.value)"
            />

            <details class="pz-fold">
              <summary>Más opciones (opcional)</summary>
              <app-choice-cards
                legend="¿Tienes otros objetivos? (puedes elegir varios)"
                [options]="otherGoalOptions()"
                [value]="secondaryGoals()"
                [multiple]="true"
                (choose)="toggle(secondaryGoals, $event.value, $event.checked)"
              />
              <app-choice-cards
                legend="¿Quieres darle más trabajo a alguna zona?"
                hint="Agregaremos más ejercicios para esas zonas en tu rutina."
                [options]="focusOptions"
                [value]="focusAreas()"
                [multiple]="true"
                [columns]="2"
                (choose)="toggle(focusAreas, $event.value, $event.checked)"
              />
              <div class="pz-field">
                <label class="pz-label" for="goal-detail">Cuéntanos más sobre tu meta <small>(opcional)</small></label>
                <textarea
                  id="goal-detail"
                  class="pz-input"
                  placeholder="Ej: bajar 5 kg para diciembre, correr 5 km, subir mi sentadilla"
                  [value]="goalDetail()"
                  (input)="goalDetail.set($any($event.target).value)"
                ></textarea>
              </div>
            </details>
          }

          @case (2) {
            <app-choice-cards
              legend="¿Cuánta experiencia tienes entrenando?"
              [options]="experienceOptions"
              [value]="experience()"
              [error]="err().experience ?? ''"
              errorId="err-experience"
              (choose)="experience.set($event.value)"
            />
            @if (!editMode && experience()) {
              <p class="hint">Te dejamos en modo {{ proposedModeLabel() }}; puedes cambiarlo en Perfil.</p>
            }
            <app-choice-cards
              legend="¿Cuándo fue la última vez que entrenaste con regularidad?"
              [options]="lastTrainedOptions"
              [value]="lastTrained()"
              [error]="err().last ?? ''"
              errorId="err-last"
              (choose)="lastTrained.set($event.value)"
            />
            <app-choice-cards
              legend="¿Qué has practicado antes? (puedes elegir varios)"
              [options]="pastActivityOptions"
              [value]="pastActivities()"
              [multiple]="true"
              [columns]="2"
              (choose)="toggle(pastActivities, $event.value, $event.checked)"
            />

            <details class="pz-fold">
              <summary>Tus marcas de fuerza (opcional)</summary>
              <p class="hint">Tu mejor serie reciente en cada ejercicio. Si no la sabes, déjala vacía.</p>
              <app-explain label="¿Para qué sirve?">
                Con el peso y las repeticiones calculamos con qué peso partir. Con más de 12 repeticiones la estimación
                pierde precisión y no se usa.
              </app-explain>
              @for (l of strengthLifts; track l.value) {
                <div class="mark">
                  <p class="mark-name">{{ l.label }}</p>
                  <div class="pz-row2">
                    @if (!l.bodyweight) {
                      <div>
                        <label class="pz-label" [for]="'kg-' + l.value">Peso (kg)</label>
                        <input
                          class="pz-input"
                          type="number"
                          inputmode="decimal"
                          [id]="'kg-' + l.value"
                          [value]="markKg(l.value)"
                          (input)="setMark(l.value, 'kg', $any($event.target).value)"
                        />
                      </div>
                    }
                    <div>
                      <label class="pz-label" [for]="'reps-' + l.value">{{
                        l.bodyweight ? 'Máximo de repeticiones' : 'Repeticiones'
                      }}</label>
                      <input
                        class="pz-input"
                        type="number"
                        inputmode="numeric"
                        [id]="'reps-' + l.value"
                        [value]="markReps(l.value)"
                        (input)="setMark(l.value, 'reps', $any($event.target).value)"
                      />
                    </div>
                  </div>
                </div>
              }
            </details>
          }

          @case (3) {
            <app-choice-cards
              legend="¿Qué tipo de entrenamiento te interesa? (puedes elegir varios)"
              hint="Si no sabes por dónde partir, elige «No sé, recomiéndame»."
              [options]="styleOptions"
              [value]="styles()"
              [multiple]="true"
              [error]="err().styles ?? ''"
              errorId="err-styles"
              (choose)="toggle(styles, $event.value, $event.checked)"
            />
            @if (styles().includes('otro')) {
              <div class="pz-field">
                <label class="pz-label" for="styles-other">¿Cuál? <small>(ej: natación, boxeo)</small></label>
                <input
                  id="styles-other"
                  class="pz-input"
                  type="text"
                  [value]="stylesOther()"
                  (input)="stylesOther.set($any($event.target).value)"
                />
              </div>
            }
            <app-choice-cards
              legend="¿Cómo prefieres entrenar?"
              [options]="approachOptions"
              [value]="approach()"
              (choose)="approach.set($event.value)"
            />
            <app-choice-cards
              legend="¿Cómo estás comiendo hoy?"
              [options]="nutritionOptions"
              [value]="nutritionPhase()"
              (choose)="nutritionPhase.set($event.value)"
            />

            <details class="pz-fold">
              <summary>Deportes (opcional)</summary>
              <app-choice-cards
                legend="¿Practicas o te gustaría practicar algún deporte?"
                [options]="sportOptions"
                [value]="sports()"
                [multiple]="true"
                [columns]="2"
                (choose)="toggle(sports, $event.value, $event.checked)"
              />
            </details>
          }

          @case (4) {
            <app-choice-cards
              legend="¿Cuántos días por semana puedes entrenar?"
              [options]="daysOptions"
              [value]="days()"
              (choose)="days.set($event.value)"
            />
            <app-choice-cards
              legend="¿Cuánto dura cada sesión?"
              [options]="minutesOptions"
              [value]="minutes()"
              (choose)="minutes.set($event.value)"
            />

            <details class="pz-fold">
              <summary>Veces por semana por zona (opcional)</summary>
              <p class="hint">Si no eliges, la app decide. Menos de 2 veces rinde menos, así que lo subimos a 2.</p>
              @for (g of frequencyGroups; track g.value) {
                <div class="pz-field">
                  <label class="pz-label" [for]="'freq-' + g.value">{{ g.label }}</label>
                  <select
                    class="pz-input"
                    [id]="'freq-' + g.value"
                    [value]="freqOf(g.value)"
                    (change)="setFreq(g.value, $any($event.target).value)"
                  >
                    <option value="">Que decida la app</option>
                    <option value="1">1 vez</option>
                    <option value="2">2 veces</option>
                    <option value="3">3 veces</option>
                    <option value="4">4 veces</option>
                  </select>
                </div>
              }
            </details>
          }

          @case (5) {
            <app-choice-cards
              legend="¿Dónde entrenas? (puedes elegir varios)"
              [options]="placeOptions"
              [value]="places()"
              [multiple]="true"
              [error]="err().places ?? ''"
              errorId="err-places"
              (choose)="onPlace($event.value, $event.checked)"
            />

            @if (places().length > 0) {
              <p class="hint">Solo usamos el equipo que marques. Sin marcas: peso corporal.</p>
            }
            @for (p of places(); track p) {
              <h2>{{ placeLabel(p) }}</h2>
              @if (p === 'smartfit' && !adjustSmartfit()) {
                <p class="hint">Ya conocemos el equipo de Smart Fit: no necesitas marcar nada.</p>
                <app-explain label="¿Qué incluye?">
                  Pesas libres, Smith, semi jaula, poleas, máquinas guiadas, hip thrust, prensas y cardio.
                </app-explain>
                <ion-button fill="outline" (click)="adjustSmartfit.set(true)"
                  >Mi sede es distinta, ajustar equipo</ion-button
                >
              } @else {
                @if (p === 'otro_gimnasio') {
                  <p class="hint">Marcamos lo habitual en un gimnasio. Ajústalo según el tuyo.</p>
                } @else if (p === 'smartfit') {
                  <p class="hint">Desmarca lo que tu sede no tenga.</p>
                } @else {
                  <p class="hint">Marca lo que tengas disponible aquí.</p>
                }
                @for (grp of gearGroups; track grp.name) {
                  <app-choice-cards
                    [legend]="grp.name"
                    [options]="grp.items"
                    [value]="equipment()[p] ?? []"
                    [multiple]="true"
                    [columns]="2"
                    (choose)="toggleGear(p, $event.value, $event.checked)"
                  />
                }
              }
            }
          }

          @case (6) {
            <p class="privacy pz-fill-yellow">
              <ion-icon name="shield-checkmark-outline" aria-hidden="true"></ion-icon>
              <span><strong>Tu privacidad:</strong> solo tú ves esto y se usa para evitarte ejercicios riesgosos.</span>
            </p>

            <app-choice-cards
              legend="¿Has tenido cirugías, lesiones o dolores?"
              [options]="yesNo"
              [value]="hasInjuries() ? 'si' : 'no'"
              [columns]="2"
              [error]="err().injuries ?? ''"
              errorId="err-injuries"
              (choose)="hasInjuries.set($event.value === 'si')"
            />

            @if (hasInjuries()) {
              @if (injuries().length > 0) {
                <ul class="injuries" aria-label="Tus lesiones y cirugías">
                  @for (i of injuries(); track $index) {
                    <li class="pz-sticker">
                      <span>
                        <strong>{{ areaLabel(i.body_area) }} · {{ kindLabel(i.kind) }}</strong>
                        <span class="sub"
                          >{{ statusLabel(i.status) }}{{ i.year ? ' · ' + i.year : ''
                          }}{{ i.description ? ' · ' + i.description : '' }}</span
                        >
                      </span>
                      <ion-button
                        fill="outline"
                        color="danger"
                        [attr.aria-label]="'Quitar ' + areaLabel(i.body_area)"
                        (click)="removeInjury($index)"
                        >Quitar</ion-button
                      >
                    </li>
                  }
                </ul>
              }

              <h2>Agregar a mi lista</h2>
              <div class="pz-field">
                <label class="pz-label" for="d-area">Zona del cuerpo</label>
                <select
                  id="d-area"
                  class="pz-input"
                  [value]="dArea()"
                  [attr.aria-invalid]="injuryError() ? 'true' : null"
                  [attr.aria-describedby]="injuryError() ? 'err-injury' : null"
                  (change)="dArea.set($any($event.target).value)"
                >
                  <option value="">Elige una zona</option>
                  @for (o of areaOptions; track o.value) {
                    <option [value]="o.value">{{ o.label }}</option>
                  }
                </select>
              </div>
              <div class="pz-field">
                <label class="pz-label" for="d-kind">Tipo</label>
                <select id="d-kind" class="pz-input" [value]="dKind()" (change)="dKind.set($any($event.target).value)">
                  @for (o of kindOptions; track o.value) {
                    <option [value]="o.value">{{ o.label }}</option>
                  }
                </select>
              </div>
              <div class="pz-field">
                <label class="pz-label" for="d-status">Estado</label>
                <select
                  id="d-status"
                  class="pz-input"
                  [value]="dStatus()"
                  (change)="dStatus.set($any($event.target).value)"
                >
                  @for (o of statusOptions; track o.value) {
                    <option [value]="o.value">{{ o.label }}</option>
                  }
                </select>
              </div>
              <div class="pz-field">
                <label class="pz-label" for="d-year">Año <small>(opcional)</small></label>
                <input
                  id="d-year"
                  class="pz-input"
                  type="number"
                  inputmode="numeric"
                  [value]="dYear()"
                  (input)="dYear.set($any($event.target).value)"
                />
              </div>
              <div class="pz-field">
                <label class="pz-label" for="d-desc">Detalle <small>(opcional, ej: menisco)</small></label>
                <input
                  id="d-desc"
                  class="pz-input"
                  type="text"
                  [value]="dDesc()"
                  (input)="dDesc.set($any($event.target).value)"
                />
              </div>
              @if (injuryError()) {
                <p class="field-error" id="err-injury" role="alert">{{ injuryError() }}</p>
              }
              <ion-button expand="block" fill="outline" (click)="addInjury()">Agregar a mi lista</ion-button>
            }

            <app-choice-cards
              legend="¿Tienes una condición médica?"
              hint="Por ejemplo diabetes, hipertensión, asma o embarazo."
              [options]="yesNo"
              [value]="hasMedical() ? 'si' : 'no'"
              [columns]="2"
              (choose)="hasMedical.set($event.value === 'si')"
            />
            @if (hasMedical()) {
              <div class="pz-field">
                <label class="pz-label" for="medical-notes">Cuéntanos cuál <small>(opcional)</small></label>
                <textarea
                  id="medical-notes"
                  class="pz-input"
                  aria-describedby="medical-notes-help"
                  [value]="medicalNotes()"
                  (input)="medicalNotes.set($any($event.target).value)"
                ></textarea>
                <p class="hint" id="medical-notes-help">
                  Escribe solo lo necesario para entrenar seguro. No incluyas datos de otras personas.
                </p>
              </div>
            }

            @if (gender() !== 'masculino') {
              <app-choice-cards
                legend="¿Estás embarazada o tuviste un bebé hace poco?"
                [options]="pregnancyOptions"
                [value]="pregnancy()"
                (choose)="pregnancy.set($event.value)"
              />
            }
          }

          @case (7) {
            <p class="hint">Toca «Cambiar» para corregir una respuesta.</p>
            @for (r of reviewRows(); track r.step) {
              <div class="review-row pz-sticker" [class]="'pz-fill-' + colorOf(r.step)">
                <div class="review-text">
                  <h2 class="review-h">{{ r.title }}</h2>
                  <p>{{ r.text }}</p>
                </div>
                <ion-button fill="outline" [attr.aria-label]="'Cambiar ' + r.title.toLowerCase()" (click)="goTo(r.step)"
                  >Cambiar</ion-button
                >
              </div>
            }

            @if (hasMedical() || hasInjuries()) {
              <p class="notice pz-fill-danger" role="note">
                <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
                <span>Con una lesión o condición médica, consulta a tu médico o kinesiólogo antes de entrenar.</span>
              </p>
            }
            <p class="hint">Esta app no reemplaza a un profesional de la salud. Entrena según tus capacidades.</p>
            <app-choice-cards
              legend="Tus datos de salud"
              [options]="consentOptions"
              [value]="consent() ? ['ok'] : []"
              [multiple]="true"
              (choose)="consent.set($event.checked)"
            />
            <p class="hint legal">
              Lee cómo cuidamos tus datos en la <a routerLink="/privacidad">Política de privacidad</a>.
            </p>
          }
        }

        <app-explain label="¿Para qué te preguntamos esto?">{{ stepWhy() }}</app-explain>
      </div>
    </ion-content>

    <ion-footer>
      <ion-toolbar>
        <div class="nav">
          @if (step() > 0) {
            <ion-button color="primary" fill="outline" (click)="back()" [disabled]="busy()">Atrás</ion-button>
          }
          @if (step() < total - 1) {
            <ion-button color="primary" class="primary" (click)="next()">Siguiente</ion-button>
          } @else {
            <ion-button color="primary" class="primary" (click)="finish()" [disabled]="busy() || !consent()">
              {{ busy() ? 'Guardando...' : 'Finalizar' }}
            </ion-button>
          }
        </div>
      </ion-toolbar>
    </ion-footer>
  `,
  styles: `
    .legal a {
      display: inline-block;
      padding-block: var(--pz-space-3);
      color: var(--pz-accent-text);
      font-weight: 700;
    }
    .step-count {
      margin: var(--pz-space-1) 0 0;
    }
    .step-title {
      margin: var(--pz-space-1) 0 var(--pz-space-4);
      font-size: var(--pz-display-2);
      outline: none;
    }
    .mark {
      margin: 0 0 var(--pz-space-4);
    }
    .mark-name {
      margin: 0 0 var(--pz-space-1);
      font-weight: 700;
    }
    .nav {
      display: flex;
      gap: var(--pz-space-3);
      padding: var(--pz-space-2) var(--pz-space-4);
      max-width: 480px;
      margin: 0 auto;
    }
    .nav ion-button {
      margin: 0;
      min-height: 52px;
    }
    .nav ion-button.primary {
      flex: 1;
    }
    @media (max-width: 260px) {
      .nav {
        flex-direction: column-reverse;
      }
      .nav ion-button {
        width: 100%;
      }
    }
    .privacy,
    .notice {
      display: flex;
      align-items: flex-start;
      gap: var(--pz-space-3);
      margin: 0 0 var(--pz-space-4);
      padding: var(--pz-space-3) var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-ink);
      border-radius: var(--pz-radius-card);
      box-shadow: var(--pz-shadow);
    }
    .privacy ion-icon,
    .notice ion-icon {
      flex: none;
      margin-top: 2px;
      font-size: 1.5rem;
    }
    .notice {
      margin: var(--pz-space-4) 0;
      font-weight: 700;
    }
    .injuries {
      list-style: none;
      margin: 0 0 var(--pz-space-4);
      padding: 0;
    }
    .injuries li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--pz-space-3);
      margin-bottom: var(--pz-space-3);
      padding: var(--pz-space-3);
      background: var(--pz-surface);
    }
    .injuries .sub {
      display: block;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .review-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: var(--pz-space-3);
      margin-bottom: var(--pz-space-4);
      padding: var(--pz-space-3) var(--pz-space-4);
    }
    .review-row p {
      margin: 0;
    }
    .review-row .review-h {
      margin: 0 0 var(--pz-space-1);
      padding: 0;
      font-size: 1.4rem;
    }
    .review-row .review-h::after {
      display: none;
    }
    .review-text {
      flex: 1 1 140px;
      min-width: 0;
    }
  `,
})
export class OnboardingPage {
  private readonly profiles = inject(ProfileService);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  /** Borrador ligado a la persona con sesión al abrir el cuestionario. */
  private readonly drafts = inject(DraftService).forCurrentUser();

  /** /perfil: el mismo cuestionario con las respuestas guardadas, para editarlas. */
  readonly editMode = !!inject(ActivatedRoute).snapshot.data['edit'];

  constructor() {
    addIcons({ alertCircleOutline, shieldCheckmarkOutline });
    if (this.editMode) {
      // El género decide si se pregunta por embarazo.
      this.profiles
        .load()
        .then(() => this.prefillFromSaved())
        .catch(() => undefined);
      return;
    }
    this.profiles.load().catch(() => undefined);
    // Tesler: la app guarda tu avance solo; si cierras o recargas, sigues donde quedaste.
    this.restoreDraft();
    effect(() => this.saveDraft());
  }

  /** Carga en el formulario lo que la persona ya respondió. */
  private prefillFromSaved() {
    const h = this.profiles.health();
    if (!h) return;
    this.experience.set(h.experience ?? '');
    this.days.set(String(h.days_per_week ?? 3));
    this.minutes.set(String(h.session_minutes ?? 60));
    this.places.set(h.places ?? []);
    this.goal.set(h.goal ?? '');
    this.secondaryGoals.set(h.secondary_goals ?? []);
    this.focusAreas.set(h.focus_areas ?? []);
    this.goalDetail.set(h.goal_detail ?? '');
    this.sports.set(h.sports ?? []);
    this.styles.set(h.training_styles ?? []);
    this.stylesOther.set(h.training_styles_other ?? '');
    this.equipment.set(h.place_equipment ?? {});
    this.hasMedical.set(h.has_medical_condition);
    this.medicalNotes.set(h.medical_notes ?? '');
    this.lastTrained.set(h.last_trained ?? '');
    this.pastActivities.set(h.past_activities ?? []);
    this.activityLevel.set(h.activity_level ?? '');
    this.sleepHours.set(h.sleep_hours ?? '');
    this.pregnancy.set(h.pregnancy_status ?? 'no');
    this.approach.set(h.training_approach ?? 'equilibrado');
    this.nutritionPhase.set(h.nutrition_phase ?? 'no_se');
    this.stressLevel.set(h.stress_level ?? 'medio');
    this.marks.set(this.marksToForm(h.strength_marks));
    this.freq.set(this.freqToForm(h.muscle_frequency));
    const injuries = this.profiles.injuries();
    this.hasInjuries.set(injuries.length > 0);
    this.injuries.set(
      injuries.map((i) => ({
        body_area: i.body_area,
        kind: i.kind,
        status: i.status,
        year: i.year,
        description: i.description ?? '',
      })),
    );
    this.consent.set(h.consent_health_data);
  }

  private readonly draftName = 'onboarding';

  private draftState() {
    return {
      wizard: this.step(),
      experience: this.experience(),
      days: this.days(),
      minutes: this.minutes(),
      places: this.places(),
      goal: this.goal(),
      secondaryGoals: this.secondaryGoals(),
      focusAreas: this.focusAreas(),
      goalDetail: this.goalDetail(),
      sports: this.sports(),
      styles: this.styles(),
      stylesOther: this.stylesOther(),
      equipment: this.equipment(),
      hasInjuries: this.hasInjuries(),
      // Sin texto libre de salud (N-05): solo lo estructurado de cada lesión, sin su descripción,
      // y nunca la nota médica. La persona los vuelve a escribir si cierra el cuestionario.
      injuries: this.injuries().map((i) => ({ ...i, description: '' })),
      hasMedical: this.hasMedical(),
      lastTrained: this.lastTrained(),
      pastActivities: this.pastActivities(),
      activityLevel: this.activityLevel(),
      sleepHours: this.sleepHours(),
      pregnancy: this.pregnancy(),
      approach: this.approach(),
      nutritionPhase: this.nutritionPhase(),
      stressLevel: this.stressLevel(),
      marks: this.marks(),
      freq: this.freq(),
    };
  }

  /** true tras guardar el cuestionario con éxito: el borrador ya no debe reescribirse. */
  private saved = false;

  private saveDraft() {
    if (this.saved) return;
    // Sin almacenamiento disponible, la app funciona igual: solo no recuerda el avance.
    this.drafts.set(this.draftName, this.draftState());
  }

  private restoreDraft() {
    try {
      const d = this.drafts.get<Partial<ReturnType<OnboardingPage['draftState']>>>(this.draftName);
      if (!d) return;
      if (d.experience) this.experience.set(d.experience);
      if (d.days) this.days.set(d.days);
      if (d.minutes) this.minutes.set(d.minutes);
      if (d.places) this.places.set(d.places);
      if (d.goal) this.goal.set(d.goal);
      if (d.secondaryGoals) this.secondaryGoals.set(d.secondaryGoals);
      if (d.focusAreas) this.focusAreas.set(d.focusAreas);
      if (d.goalDetail) this.goalDetail.set(d.goalDetail);
      if (d.sports) this.sports.set(d.sports);
      if (d.styles) this.styles.set(d.styles);
      if (d.stylesOther) this.stylesOther.set(d.stylesOther);
      if (d.equipment) this.equipment.set(d.equipment);
      if (d.hasInjuries) this.hasInjuries.set(d.hasInjuries);
      if (d.injuries) this.injuries.set(d.injuries);
      if (d.hasMedical) this.hasMedical.set(d.hasMedical);
      if (d.lastTrained) this.lastTrained.set(d.lastTrained);
      if (d.pastActivities) this.pastActivities.set(d.pastActivities);
      if (d.activityLevel) this.activityLevel.set(d.activityLevel);
      if (d.sleepHours) this.sleepHours.set(d.sleepHours);
      if (d.pregnancy) this.pregnancy.set(d.pregnancy);
      if (d.approach) this.approach.set(d.approach);
      if (d.nutritionPhase) this.nutritionPhase.set(d.nutritionPhase);
      if (d.stressLevel) this.stressLevel.set(d.stressLevel);
      if (d.marks) this.marks.set(d.marks);
      if (d.freq) this.freq.set(d.freq);
      // Borradores anteriores guardaban el paso como "step": se acepta si cae en un paso válido
      // y, si no hay una correspondencia segura, se vuelve al primero.
      const legacy = (d as { step?: unknown }).step;
      if (typeof d.wizard === 'number') this.step.set(Math.min(Math.max(d.wizard, 0), TOTAL_STEPS - 1));
      else if (legacy !== undefined)
        this.step.set(
          typeof legacy === 'number' && Number.isInteger(legacy) && legacy >= 0 && legacy < TOTAL_STEPS ? legacy : 0,
        );
    } catch {
      // Borrador dañado: se ignora y se parte de cero.
    }
  }

  readonly total = TOTAL_STEPS;
  readonly experienceOptions = EXPERIENCE_OPTIONS;
  readonly daysOptions = DAYS_OPTIONS;
  readonly minutesOptions = MINUTES_OPTIONS;
  readonly placeOptions = PLACE_OPTIONS;
  readonly goalOptions = GOAL_OPTIONS;
  readonly focusOptions = FOCUS_OPTIONS;
  readonly sportOptions = SPORT_OPTIONS;
  readonly styleOptions = STYLE_OPTIONS;
  readonly gearGroups = GEAR_GROUPS;
  readonly areaOptions = BODY_AREA_OPTIONS;
  readonly kindOptions = INJURY_KIND_OPTIONS;
  readonly statusOptions = INJURY_STATUS_OPTIONS;
  readonly lastTrainedOptions = LAST_TRAINED_OPTIONS;
  readonly pastActivityOptions = PAST_ACTIVITY_OPTIONS;
  readonly activityLevelOptions = ACTIVITY_LEVEL_OPTIONS;
  readonly sleepOptions = SLEEP_OPTIONS;
  readonly pregnancyOptions = PREGNANCY_OPTIONS;
  readonly approachOptions = APPROACH_OPTIONS;
  readonly nutritionOptions = NUTRITION_OPTIONS;
  readonly stressOptions = STRESS_OPTIONS;

  readonly yesNo: ChoiceOption[] = [
    { value: 'no', label: 'No' },
    { value: 'si', label: 'Sí' },
  ];
  readonly consentOptions: ChoiceOption[] = [
    { value: 'ok', label: 'Acepto que se guarden mis datos de salud para armar mi rutina' },
  ];

  readonly step = signal(0);
  /** true cuando la persona ya intentó avanzar: recién ahí se muestran los errores de la pantalla. */
  readonly attempted = signal(false);
  readonly injuryError = signal('');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly content = viewChild(IonContent);

  readonly stepFill = computed(() => `var(--pz-${STEP_COLORS[this.step()]})`);
  readonly stepDeep = computed(() => `var(--pz-${STEP_COLORS[this.step()]}-deep)`);
  readonly colorOf = (step: number) => STEP_COLORS[step] ?? 'lav';
  readonly stepTitle = computed(() => STEPS[this.step()].title);
  readonly stepWhy = computed(() => STEPS[this.step()].why);
  readonly otherGoalOptions = computed(() => GOAL_OPTIONS.filter((o) => o.value !== this.goal()));
  /** Errores de la pantalla actual; se calculan solos y desaparecen apenas se corrigen. */
  readonly err = computed<StepErrors>(() => (this.attempted() ? this.errorsFor(this.step()) : {}));
  readonly adjustSmartfit = signal(false);
  readonly busy = signal(false);

  readonly experience = signal('');
  readonly days = signal('3');
  readonly minutes = signal('60');
  readonly places = signal<string[]>([]);
  readonly goal = signal('');
  readonly secondaryGoals = signal<string[]>([]);
  readonly focusAreas = signal<string[]>([]);
  readonly goalDetail = signal('');
  readonly sports = signal<string[]>([]);
  readonly styles = signal<string[]>([]);
  readonly stylesOther = signal('');
  /** Equipo disponible por lugar, ej: { smartfit: ['barra', ...], casa: [] } */
  readonly equipment = signal<Record<string, string[]>>({});

  readonly hasInjuries = signal(false);
  readonly injuries = signal<InjuryDraft[]>([]);
  readonly dArea = signal('');
  readonly dKind = signal('lesion');
  readonly dStatus = signal('activa');
  readonly dYear = signal('');
  readonly dDesc = signal('');

  readonly lastTrained = signal('');
  readonly pastActivities = signal<string[]>([]);
  readonly activityLevel = signal('');
  readonly sleepHours = signal('');
  readonly pregnancy = signal('no');
  readonly approach = signal('equilibrado');
  readonly nutritionPhase = signal('no_se');
  readonly stressLevel = signal('medio');
  readonly strengthLifts = STRENGTH_LIFTS;
  readonly frequencyGroups = FREQUENCY_GROUPS;
  readonly marks = signal<Record<string, { kg: string; reps: string }>>({});
  readonly freq = signal<Record<string, string>>({});

  markKg = (l: string) => this.marks()[l]?.kg ?? '';
  markReps = (l: string) => this.marks()[l]?.reps ?? '';
  freqOf = (g: string) => this.freq()[g] ?? '';

  setMark(lift: string, field: 'kg' | 'reps', value: string) {
    this.marks.update((m) => ({ ...m, [lift]: { ...(m[lift] ?? { kg: '', reps: '' }), [field]: value } }));
  }

  setFreq(group: string, value: string) {
    this.freq.update((f) => ({ ...f, [group]: value }));
  }

  private marksToForm(m: HealthProfile['strength_marks']): Record<string, { kg: string; reps: string }> {
    const out: Record<string, { kg: string; reps: string }> = {};
    for (const [k, v] of Object.entries(m ?? {}))
      out[k] = { kg: v.kg === undefined ? '' : String(v.kg), reps: String(v.reps) };
    return out;
  }

  private freqToForm(f: HealthProfile['muscle_frequency']): Record<string, string> {
    return Object.fromEntries(Object.entries(f ?? {}).map(([k, v]) => [k, String(v)]));
  }

  /** Marcas y frecuencias listas para guardar (solo números válidos). */
  private marksPayload() {
    const raw: Record<string, { kg?: number; reps: number }> = {};
    for (const [k, v] of Object.entries(this.marks())) {
      if (v.reps.trim() === '') continue;
      const bodyweight = STRENGTH_LIFTS.find((l) => l.value === k)?.bodyweight;
      if (!bodyweight && v.kg.trim() === '') continue;
      raw[k] = bodyweight || v.kg.trim() === '' ? { reps: Number(v.reps) } : { kg: Number(v.kg), reps: Number(v.reps) };
    }
    return sanitizeMarks(
      raw,
      STRENGTH_LIFTS.map((l) => l.value),
    );
  }
  readonly gender = computed(() => this.profiles.profile()?.gender ?? null);

  readonly hasMedical = signal(false);
  readonly medicalNotes = signal('');
  readonly consent = signal(false);

  /** Modo con el que queda la persona al crear su perfil (según su experiencia). */
  readonly proposedModeLabel = computed(() => TRAINING_MODE_LABELS[proposeMode(this.experience())]);
  readonly experienceLabel = computed(() => labelOf(EXPERIENCE_OPTIONS, this.experience()));
  readonly lastTrainedLabel = computed(() => labelOf(LAST_TRAINED_OPTIONS, this.lastTrained()));
  readonly activityLabel = computed(() => labelOf(ACTIVITY_LEVEL_OPTIONS, this.activityLevel()).toLowerCase());
  readonly sleepLabel = computed(() => labelOf(SLEEP_OPTIONS, this.sleepHours()).toLowerCase());
  readonly goalLabel = computed(() => {
    const extra = this.secondaryGoals().filter((g) => g !== this.goal());
    const focus = this.focusAreas();
    return (
      labelOf(GOAL_OPTIONS, this.goal()) +
      (extra.length ? ` (también: ${extra.map((g) => labelOf(GOAL_OPTIONS, g)).join(', ')})` : '') +
      (focus.length ? ` · Más trabajo en: ${focus.map((f) => labelOf(FOCUS_OPTIONS, f)).join(', ')}` : '')
    );
  });
  readonly stylesLabel = computed(() =>
    this.styles()
      .map((s) =>
        s === 'otro' && this.stylesOther().trim() ? `Otro (${this.stylesOther().trim()})` : labelOf(STYLE_OPTIONS, s),
      )
      .join(', '),
  );
  readonly placesLabel = computed(() =>
    this.places()
      .map((p) => `${labelOf(PLACE_OPTIONS, p)} (${this.equipment()[p]?.length ?? 0} equipos)`)
      .join(', '),
  );

  areaLabel = (v: string) => labelOf(BODY_AREA_OPTIONS, v);
  kindLabel = (v: string) => labelOf(INJURY_KIND_OPTIONS, v);
  statusLabel = (v: string) => labelOf(INJURY_STATUS_OPTIONS, v);

  placeLabel = (v: string) => labelOf(PLACE_OPTIONS, v);

  hasGear(place: string, code: string): boolean {
    return this.equipment()[place]?.includes(code) ?? false;
  }

  toggleGear(place: string, code: string, checked: boolean) {
    this.equipment.update((cur) => {
      const list = cur[place] ?? [];
      const next = checked ? (list.includes(code) ? list : [...list, code]) : list.filter((x) => x !== code);
      return { ...cur, [place]: next };
    });
  }

  /** Crea la lista de equipo de cada lugar elegido (con lo habitual marcado) y quita los lugares descartados. */
  private initEquipment() {
    this.equipment.update((cur) => {
      const next: Record<string, string[]> = {};
      for (const p of this.places()) next[p] = cur[p] ?? [...(PLACE_PRESETS[p] ?? [])];
      return next;
    });
  }

  toggle(list: WritableSignal<string[]>, value: string, checked: boolean) {
    list.update((cur) => (checked ? (cur.includes(value) ? cur : [...cur, value]) : cur.filter((x) => x !== value)));
  }

  addInjury() {
    this.injuryError.set('');
    if (!this.dArea() || !this.dKind()) {
      this.injuryError.set('Elige la zona del cuerpo y el tipo.');
      return;
    }
    let year: number | null = null;
    if (this.dYear().trim() !== '') {
      year = Number(this.dYear());
      const max = new Date().getFullYear();
      if (!Number.isInteger(year) || year < 1950 || year > max) {
        this.injuryError.set(`El año debe estar entre 1950 y ${max}.`);
        return;
      }
    }
    this.injuries.update((cur) => [
      ...cur,
      {
        body_area: this.dArea(),
        kind: this.dKind(),
        status: this.dStatus(),
        year,
        description: this.dDesc(),
      },
    ]);
    this.dArea.set('');
    this.dYear.set('');
    this.dDesc.set('');
  }

  removeInjury(index: number) {
    this.injuries.update((cur) => cur.filter((_, i) => i !== index));
  }

  /** Elegir o quitar un lugar: el equipo de cada lugar se prepara al momento (con lo habitual marcado). */
  onPlace(value: string, checked: boolean) {
    this.toggle(this.places, value, checked);
    this.initEquipment();
  }

  /** Va a una pantalla; al llegar, el foco queda en su título y se vuelve arriba. */
  /** Al abrir el cuestionario, el foco va al título del paso para que se anuncie y el teclado parta ahí. */
  ionViewDidEnter() {
    this.heading()?.nativeElement.focus({ preventScroll: true });
  }

  private go(step: number) {
    this.step.set(Math.min(TOTAL_STEPS - 1, Math.max(0, step)));
    this.attempted.set(false);
    this.injuryError.set('');
    queueMicrotask(() => {
      void this.content()?.scrollToTop(0);
      this.heading()?.nativeElement.focus({ preventScroll: true });
    });
  }

  goTo(step: number) {
    this.go(step);
  }

  back() {
    this.go(this.step() - 1);
  }

  next() {
    if (Object.keys(this.errorsFor(this.step())).length > 0) {
      this.attempted.set(true);
      // Foco en lo primero que falta, para que se oiga el error asociado.
      setTimeout(() => {
        const first = document.querySelector<HTMLElement>(
          'app-onboarding fieldset[aria-invalid="true"] input, app-onboarding [aria-invalid="true"]',
        );
        first?.focus();
      });
      return;
    }
    this.initEquipment();
    this.go(this.step() + 1);
  }

  /** Lo que falta en cada pantalla (mismas reglas y mismos textos que antes del rediseño). */
  private errorsFor(step: number): StepErrors {
    const e: StepErrors = {};
    if (step === 0) {
      if (!this.activityLevel()) e.activity = 'Elige qué tan activo/a eres en tu día a día.';
      if (!this.sleepHours()) e.sleep = 'Indica cuántas horas duermes.';
    }
    if (step === 1 && !this.goal()) e.goal = 'Elige tu objetivo principal.';
    if (step === 2) {
      if (!this.experience()) e.experience = 'Elige tu nivel de experiencia.';
      if (!this.lastTrained()) e.last = 'Cuéntanos cuándo entrenaste por última vez.';
    }
    if (step === 3 && this.styles().length === 0) e.styles = 'Elige al menos un tipo de entrenamiento.';
    if (step === 5 && this.places().length === 0) e.places = 'Elige al menos un lugar donde entrenas.';
    if (step === 6 && this.hasInjuries() && this.injuries().length === 0) {
      e.injuries = 'Agrega al menos una lesión o cirugía, o elige «No».';
    }
    return e;
  }

  /** Resumen por pantalla para "Revisa tus respuestas". */
  readonly reviewRows = computed(() => [
    {
      step: 0,
      title: 'Sobre ti',
      text: `Actividad: ${this.activityLabel()} · Sueño: ${this.sleepLabel()}`,
    },
    { step: 1, title: 'Objetivo', text: this.goalLabel() },
    { step: 2, title: 'Experiencia', text: `${this.experienceLabel()} · ${this.lastTrainedLabel()}` },
    { step: 3, title: 'Tipo de entrenamiento', text: this.stylesLabel() },
    { step: 4, title: 'Días y tiempo', text: `${this.days()} días por semana · ${this.minutes()} min por sesión` },
    { step: 5, title: 'Lugares', text: this.placesLabel() },
    {
      step: 6,
      title: 'Salud',
      text:
        (this.hasInjuries()
          ? `${count(this.injuries().length, 'registro', 'registros')} de lesiones o cirugías`
          : 'Sin lesiones ni cirugías') + (this.hasMedical() ? ' · Con condición médica' : ''),
    },
  ]);

  async finish() {
    if (!this.consent() || this.busy()) return;
    for (let st = 0; st < TOTAL_STEPS - 1; st++) {
      if (Object.keys(this.errorsFor(st)).length > 0) {
        this.go(st);
        this.attempted.set(true);
        return;
      }
    }
    this.initEquipment();
    this.busy.set(true);
    try {
      const health: HealthInput = {
        experience: this.experience(),
        days_per_week: Number(this.days()),
        session_minutes: Number(this.minutes()),
        places: this.places(),
        goal: this.goal(),
        secondary_goals: this.secondaryGoals().filter((g) => g !== this.goal()),
        focus_areas: this.focusAreas(),
        goal_detail: this.goalDetail().trim() || null,
        sports: this.sports(),
        place_equipment: this.equipment(),
        last_trained: this.lastTrained(),
        past_activities: this.pastActivities(),
        activity_level: this.activityLevel(),
        sleep_hours: this.sleepHours(),
        pregnancy_status: this.gender() === 'masculino' ? 'no' : this.pregnancy(),
        training_approach: this.approach(),
        nutrition_phase: this.nutritionPhase(),
        stress_level: this.stressLevel(),
        strength_marks: this.marksPayload(),
        muscle_frequency: sanitizeFrequency(this.freq()),
        training_styles: this.styles(),
        training_styles_other: this.styles().includes('otro') ? this.stylesOther().trim() || null : null,
        has_medical_condition: this.hasMedical(),
        medical_notes: this.hasMedical() ? this.medicalNotes().trim() || null : null,
        consent_health_data: true,
        // Solo al crear el perfil: al reeditar no se pisa el modo elegido (el servidor también lo ignora).
        ...(this.editMode ? {} : { training_mode: proposeMode(this.experience()) }),
      };
      await this.profiles.saveOnboarding(health, this.hasInjuries() ? this.injuries() : []);
      this.saved = true;
      this.drafts.remove(this.draftName);
      // Tesler: en vez de pedir otro paso, vamos directo a la rutina, que se genera sola.
      await this.router.navigateByUrl(this.editMode ? '/rutina?actualizado=1' : '/rutina', {
        replaceUrl: true,
      });
    } catch (e) {
      // Datos de salud: solo el nombre/código del error, nunca el objeto completo.
      const err = e as { name?: string; code?: string };
      console.error('Error al guardar el cuestionario:', err?.name ?? 'Error', err?.code ?? '');
      await this.toast(quotaMessage(e) ?? 'No se pudo guardar. Revisa tu internet e inténtalo de nuevo.', 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  private toast(message: string, tone: 'success' | 'warning' = 'success') {
    return presentFeedbackToast(this.toasts, message, tone);
  }
}
