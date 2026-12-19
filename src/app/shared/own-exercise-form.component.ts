import { Component, DestroyRef, ElementRef, Input, computed, effect, inject, signal, type OnInit } from '@angular/core';
import { AlertController } from '@ionic/angular/alert-controller';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonRadio } from '@ionic/angular/ion-radio';
import { IonRadioGroup } from '@ionic/angular/ion-radio-group';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ModalController } from '@ionic/angular/modal-controller';
import { addIcons } from 'ionicons';
import { cameraOutline, closeCircle, imagesOutline } from 'ionicons/icons';

import { DraftService } from '../core/drafts.service';
import { ExerciseService } from '../core/exercise.service';
import type { Exercise } from '../core/models';
import { truncateText } from '../core/truncate-text';
import { OwnExerciseService } from '../core/own-exercise.service';
import { TrainingModeService } from '../core/training-mode.service';
import { MOVEMENT_PATTERNS } from '../core/anatomy/muscles';
import { toOwnExerciseError } from '../core/own-exercises/own-exercise-errors';
import { EXTRA_GEAR, GEAR_OPTIONS, gearCounts } from '../core/equipment';
import { unmarkableGear } from '../core/own-exercises/gear-warning';
import { suggestPattern } from '../core/own-exercises/suggest';
import {
  OWN_EXERCISE_CATEGORIES,
  OWN_EXERCISE_EQUIPMENT,
  OWN_EXERCISE_LIMITS,
  OWN_EXERCISE_MUSCLES,
  validateOwnExercise,
  type OwnExerciseInput,
  type OwnExerciseVisibility,
} from '../core/own-exercises/own-exercise.model';
import { MUSCLE_ES } from '../core/routine/rules';
import { TU_SECTION, type SectionVars } from './section-vars';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const CATEGORY_LABELS: Record<string, string> = {
  strength: 'Fuerza',
  powerlifting: 'Powerlifting',
  'olympic weightlifting': 'Halterofilia',
  strongman: 'Strongman',
  plyometrics: 'Pliométrico',
  cardio: 'Cardio',
  stretching: 'Estiramiento',
};

export const EQUIPMENT_LABELS: Record<string, string> = {
  'body only': 'Peso corporal',
  dumbbell: 'Mancuernas',
  barbell: 'Barra',
  'e-z curl bar': 'Barra Z',
  kettlebells: 'Kettlebells',
  machine: 'Máquina',
  cable: 'Polea',
  bands: 'Bandas elásticas',
  'exercise ball': 'Pelota de pilates',
  'medicine ball': 'Balón medicinal',
  'foam roll': 'Rodillo de espuma',
};

export function muscleLabelEs(m: string): string {
  return capitalize(m === 'neck' ? 'cuello' : (MUSCLE_ES[m] ?? m));
}

type FieldKey = 'name' | 'category' | 'equipment' | 'primary' | 'pattern' | 'secondary' | 'steps' | 'photos';

/** A qué campo pertenece cada mensaje de validateOwnExercise (la lista vive en el modelo). */
export function fieldOf(message: string): FieldKey | null {
  if (/nombre/i.test(message)) return 'name';
  if (/categor/i.test(message)) return 'category';
  if (/equipo/i.test(message)) return 'equipment';
  if (/principal/i.test(message)) return 'primary';
  if (/patr/i.test(message)) return 'pattern';
  if (/secundarios/i.test(message)) return 'secondary';
  if (/instrucciones|paso/i.test(message)) return 'steps';
  if (/im[aá]genes/i.test(message)) return 'photos';
  return null;
}

interface Photo {
  key: string;
  /** Ruta ya guardada en Storage (solo al editar). */
  path?: string;
  /** Archivo nuevo, tal como lo eligió la persona: OwnExerciseService lo procesa (sin EXIF/GPS) antes de subirlo. */
  blob?: Blob | File;
  url: string;
}

interface FormDraft {
  name: string;
  category: string;
  equipment: string;
  primary: string;
  pattern: string;
  secondary: string[];
  steps: string;
  visibility: OwnExerciseVisibility;
}

const DRAFT_KEY = 'own-exercise';
const ACCEPT = 'image/jpeg,image/png,image/webp';

/**
 * Formulario de ejercicio propio (alta y edición). Se abre con ModalController (ver askOwnExercise) y se
 * cierra con role 'confirm' y `{ id }`. Las fotos se pasan crudas al servicio, que las procesa antes de subirlas; el borrador de
 * texto se guarda en DraftService y las fotos se conservan mientras el modal siga abierto.
 */
@Component({
  selector: 'app-own-exercise-form',
  host: { '[style.--pz-section]': 'sec.fill', '[style.--pz-section-deep]': 'sec.deep' },
  imports: [
    IonButton,
    IonButtons,
    IonContent,
    IonFooter,
    IonHeader,
    IonIcon,
    IonRadio,
    IonRadioGroup,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ editing ? 'Editar ejercicio' : 'Crear ejercicio' }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="cancel()">Cancelar</ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <div class="pz-field">
        <label class="pz-label" for="oe-name">Nombre del ejercicio</label>
        <input
          id="oe-name"
          class="pz-input"
          type="text"
          required
          autocomplete="off"
          [maxLength]="limits.nameMax"
          [value]="name()"
          (input)="onName($any($event.target).value)"
          [attr.aria-invalid]="err('name') ? 'true' : null"
          [attr.aria-describedby]="err('name') ? 'oe-err-name' : null"
        />
        @if (err('name'); as m) {
          <p class="field-error" id="oe-err-name" role="alert">{{ m }}</p>
        }
      </div>
      <div class="pz-field">
        <label class="pz-label" for="oe-primary">Músculo principal</label>
        <select
          id="oe-primary"
          class="pz-input"
          required
          (change)="onPrimary($any($event.target).value)"
          [attr.aria-invalid]="err('primary') ? 'true' : null"
          [attr.aria-describedby]="err('primary') ? 'oe-err-primary' : null"
        >
          <option value="" [selected]="!primary()">Elige uno</option>
          @for (x of muscles; track x) {
            <option [value]="x" [selected]="primary() === x">{{ muscleLabel(x) }}</option>
          }
        </select>
        @if (err('primary'); as m) {
          <p class="field-error" id="oe-err-primary" role="alert">{{ m }}</p>
        }
      </div>
      <div class="pz-field">
        <label class="pz-label" for="oe-equipment">Equipo</label>
        <select
          id="oe-equipment"
          class="pz-input"
          required
          (change)="onEquipment($any($event.target).value)"
          [attr.aria-invalid]="err('equipment') ? 'true' : null"
          [attr.aria-describedby]="err('equipment') ? 'oe-err-equipment' : null"
        >
          <option value="" [selected]="!equipment()">Elige uno</option>
          @for (x of equipmentList; track x) {
            <option [value]="x" [selected]="equipment() === x">{{ equipmentLabels[x] }}</option>
          }
        </select>
        @if (err('equipment'); as m) {
          <p class="field-error" id="oe-err-equipment" role="alert">{{ m }}</p>
        }
        <div class="gear-status" role="status">
          @if (gearWarning(); as w) {
            <p class="gear-warn pz-fill-yellow">
              Este nombre hace que el ejercicio pida {{ w }}. Ese implemento no se puede marcar en tu equipo, así que la
              app no te lo recomendará. Si no lo necesitas, cambia el nombre.
            </p>
          }
        </div>
      </div>
      @if (!tm.ownExerciseFullForm()) {
        <button
          type="button"
          class="more-toggle"
          [attr.aria-expanded]="moreOpen()"
          aria-controls="oe-more"
          (click)="moreOpen.set(!moreOpen())"
        >
          {{ moreOpen() ? 'Menos detalles' : 'Más detalles' }}
        </button>
      }
      @if (tm.ownExerciseFullForm() || moreOpen()) {
        <div id="oe-more">
          <div class="pz-field">
            <label class="pz-label" for="oe-pattern">Patrón de movimiento</label>
            <select
              id="oe-pattern"
              class="pz-input"
              required
              (change)="onPattern($any($event.target).value)"
              [attr.aria-invalid]="err('pattern') ? 'true' : null"
              [attr.aria-describedby]="err('pattern') ? 'oe-err-pattern' : 'oe-hint-pattern'"
            >
              <option value="" [selected]="!pattern()">Elige uno</option>
              @for (x of patterns; track x.code) {
                <option [value]="x.code" [selected]="pattern() === x.code">{{ x.nameEs }}</option>
              }
            </select>
            <p class="hint" id="oe-hint-pattern">
              Elige bien músculo y movimiento: con eso la app revisa tus lesiones.
            </p>
            @if (err('pattern'); as m) {
              <p class="field-error" id="oe-err-pattern" role="alert">{{ m }}</p>
            }
          </div>
          <div class="pz-field">
            <label class="pz-label" for="oe-category">Categoría</label>
            <select
              id="oe-category"
              class="pz-input"
              required
              (change)="category.set($any($event.target).value)"
              [attr.aria-invalid]="err('category') ? 'true' : null"
              [attr.aria-describedby]="err('category') ? 'oe-err-category' : null"
            >
              @for (x of categories; track x) {
                <option [value]="x" [selected]="category() === x">{{ categoryLabels[x] }}</option>
              }
            </select>
            @if (err('category'); as m) {
              <p class="field-error" id="oe-err-category" role="alert">{{ m }}</p>
            }
          </div>

          <div class="pz-field" role="group" aria-labelledby="oe-sec-label">
            <p class="pz-label" id="oe-sec-label">Músculos secundarios (opcional)</p>
            <div class="chips">
              @for (m of muscles; track m) {
                @if (m !== primary()) {
                  <button
                    type="button"
                    class="chip"
                    [class.on]="secondary().includes(m)"
                    [attr.aria-pressed]="secondary().includes(m)"
                    (click)="toggleSecondary(m)"
                  >
                    {{ muscleLabel(m) }}
                  </button>
                }
              }
            </div>
            @if (err('secondary'); as m) {
              <p class="field-error" id="oe-err-secondary" role="alert">{{ m }}</p>
            }
          </div>
          <div class="pz-field">
            <label class="pz-label" for="oe-steps">Pasos de ejecución (opcional)</label>
            <textarea
              id="oe-steps"
              class="pz-input"
              rows="4"
              placeholder="Un paso por línea"
              [value]="steps()"
              (input)="steps.set($any($event.target).value)"
              [attr.aria-invalid]="err('steps') ? 'true' : null"
              [attr.aria-describedby]="err('steps') ? 'oe-err-steps' : null"
            ></textarea>
            @if (err('steps'); as m) {
              <p class="field-error" id="oe-err-steps" role="alert">{{ m }}</p>
            }
          </div>
        </div>
      }

      <div class="group" role="radiogroup" aria-labelledby="oe-vis-label">
        <p class="group-title" id="oe-vis-label">¿Quién lo ve?</p>
        <ion-radio-group [value]="visibility()" (ionChange)="visibility.set($event.detail.value)">
          <ion-radio value="personal" labelPlacement="end" justify="start">Solo yo</ion-radio>
          <ion-radio value="pareja" labelPlacement="end" justify="start">Compartido con mi pareja</ion-radio>
        </ion-radio-group>
      </div>

      <div class="group">
        <p class="group-title" id="oe-photos-label">Fotos (hasta {{ limits.imagesMax }})</p>
        @if (photos().length > 0) {
          <ul class="thumbs" aria-labelledby="oe-photos-label">
            @for (p of photos(); track p.key; let i = $index) {
              <li>
                <img [src]="p.url" [alt]="'Foto ' + (i + 1)" />
                <button
                  type="button"
                  class="remove"
                  [attr.aria-label]="'Quitar foto ' + (i + 1)"
                  (click)="removePhoto(p)"
                >
                  <ion-icon name="close-circle" aria-hidden="true"></ion-icon>
                </button>
              </li>
            }
          </ul>
        }
        @if (photos().length < limits.imagesMax) {
          <div class="photo-actions">
            <ion-button fill="outline" [disabled]="processing() || saving()" (click)="cameraInput.click()">
              <ion-icon slot="start" name="camera-outline" aria-hidden="true"></ion-icon>Tomar foto
            </ion-button>
            <ion-button fill="outline" [disabled]="processing() || saving()" (click)="galleryInput.click()">
              <ion-icon slot="start" name="images-outline" aria-hidden="true"></ion-icon>Elegir de galería
            </ion-button>
          </div>
        }
        <!-- Cámara: Capacitor solo abre la cámara si accept contiene exactamente image/* (BridgeWebChromeClient). -->
        <input
          #cameraInput
          class="file"
          type="file"
          accept="image/*"
          capture="environment"
          tabindex="-1"
          aria-hidden="true"
          (change)="onFiles($event)"
        />
        <input
          #galleryInput
          class="file"
          type="file"
          [accept]="accept"
          multiple
          tabindex="-1"
          aria-hidden="true"
          (change)="onFiles($event)"
        />
        <p class="hint" role="status">
          {{ processing() ? 'Preparando foto…' : 'Las fotos se guardan privadas y sin ubicación.' }}
        </p>
        @if (photoError(); as m) {
          <p class="field-error" id="oe-err-photos" role="alert">{{ m }}</p>
        }
        @if (err('photos'); as m) {
          <p class="field-error" id="oe-err-photos-srv" role="alert">{{ m }}</p>
        }
      </div>
    </ion-content>
    <ion-footer>
      <ion-toolbar>
        <div class="actions">
          @if (serverError(); as m) {
            <p class="field-error banner" id="oe-error" role="alert">{{ m }}</p>
          }
          <ion-button expand="block" size="large" [disabled]="saving() || processing()" (click)="submit()">
            {{ saving() ? 'Guardando…' : editing ? 'Guardar' : 'Crear ejercicio' }}
          </ion-button>
        </div>
      </ion-toolbar>
    </ion-footer>
  `,
  styles: `
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
    }
    .chip {
      min-height: var(--pz-target);
      padding: 0 var(--pz-space-4);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-surface);
      color: var(--pz-text);
      font: inherit;
      font-size: var(--pz-text-md);
    }
    .chip.on {
      background: var(--pz-section);
      border-color: var(--pz-ink);
      box-shadow: var(--pz-shadow-btn);
      color: var(--pz-ink);
      font-weight: 700;
    }
    .gear-warn {
      margin: var(--pz-space-2) 0 0;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      background: var(--pz-fill);
      color: var(--pz-ink);
      font-size: var(--pz-text-sm);
    }
    .chip:focus-visible {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 2px;
    }
    .hint {
      margin: var(--pz-space-1) 0 0;
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
    }
    .field-error {
      margin: var(--pz-space-1) 0 0;
      color: var(--pz-danger);
      font-size: var(--pz-text-sm);
      font-weight: 700;
    }
    .field-error.banner {
      margin: 0 0 var(--pz-space-2);
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      background: var(--pz-danger-fill);
      color: var(--pz-ink);
    }
    .more-toggle {
      display: block;
      min-height: var(--pz-target);
      margin-top: var(--pz-space-3);
      padding: 0 var(--pz-space-2);
      border: 0;
      background: transparent;
      color: var(--pz-accent-text);
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
    }
    .more-toggle:focus-visible,
    .remove:focus-visible {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 2px;
    }
    .group {
      margin-top: var(--pz-space-4);
    }
    .group-title {
      margin: 0 0 var(--pz-space-2);
      font-weight: 700;
    }
    ion-radio {
      min-height: var(--pz-target);
      display: block;
    }
    .thumbs {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-3);
      margin: 0 0 var(--pz-space-2);
      padding: 0;
      list-style: none;
    }
    .thumbs li {
      position: relative;
    }
    .thumbs img {
      display: block;
      width: 96px;
      height: 96px;
      object-fit: cover;
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
    }
    .remove {
      position: absolute;
      top: -14px;
      right: -14px;
      display: grid;
      place-items: center;
      width: var(--pz-target);
      height: var(--pz-target);
      border: 0;
      background: transparent;
      color: var(--pz-danger);
      font-size: 2rem;
    }
    .photo-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
    }
    .file {
      display: none;
    }
    .actions {
      padding: var(--pz-space-2) var(--pz-space-4);
    }
    .actions ion-button {
      margin: 0;
    }
  `,
})
export class OwnExerciseFormComponent implements OnInit {
  /** Nombre buscado, para rellenarlo (Tesler). */
  @Input() initialName = '';
  /** Si viene, se edita ese ejercicio propio. */
  @Input() exercise: Exercise | null = null;
  @Input() sec: SectionVars = TU_SECTION;

  /** Qué tan completo es el formulario según el modo: en el corto, patrón, categoría, secundarios y pasos van plegados. */
  readonly tm = inject(TrainingModeService);
  private readonly own = inject(OwnExerciseService);
  private readonly catalog = inject(ExerciseService);
  private readonly modalCtrl = inject(ModalController);
  private readonly alerts = inject(AlertController);
  private readonly drafts = inject(DraftService).forCurrentUser();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly limits = OWN_EXERCISE_LIMITS;
  readonly accept = ACCEPT;
  readonly muscles = OWN_EXERCISE_MUSCLES;
  readonly equipmentList = OWN_EXERCISE_EQUIPMENT;
  readonly categories = OWN_EXERCISE_CATEGORIES;
  readonly patterns = MOVEMENT_PATTERNS;
  readonly equipmentLabels = EQUIPMENT_LABELS;
  readonly categoryLabels = CATEGORY_LABELS;
  readonly muscleLabel = muscleLabelEs;

  readonly name = signal('');
  /** Valor por defecto seguro: Fuerza. Músculo, equipo y patrón se eligen a propósito. */
  readonly category = signal<string>('strength');
  readonly equipment = signal('');
  readonly primary = signal('');
  readonly pattern = signal('');
  readonly secondary = signal<string[]>([]);
  readonly steps = signal('');
  /** Mínimo privilegio: personal salvo que la persona elija compartir. */
  readonly visibility = signal<OwnExerciseVisibility>('personal');
  readonly photos = signal<Photo[]>([]);

  readonly moreOpen = signal(false);
  readonly saving = signal(false);
  readonly processing = signal(false);
  readonly attempted = signal(false);
  readonly photoError = signal('');
  readonly serverError = signal('');
  private readonly serverFields = signal<Partial<Record<FieldKey, string>>>({});

  get editing(): boolean {
    return this.exercise !== null;
  }

  private ready = false;
  private seq = 0;
  /** Si la persona eligió (o ya traía) el patrón, no se vuelve a proponer. */
  private patternTouched = false;

  readonly input = computed<OwnExerciseInput>(() => {
    const steps = this.steps()
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      name: this.name(),
      category: this.category() as OwnExerciseInput['category'],
      equipment: this.equipment() as OwnExerciseInput['equipment'],
      primary_muscle: this.primary() as OwnExerciseInput['primary_muscle'],
      movement_pattern: this.pattern(),
      secondary_muscles: this.secondary(),
      instructions: steps,
      visibility: this.visibility(),
    };
  });

  /**
   * Implementos que se pueden marcar en el modal de equipo: los básicos más los extras que algún ejercicio
   * del catálogo cargado usa (misma regla que GearModalComponent.groups).
   */
  private readonly markableGear = computed(() => {
    const counts = gearCounts(this.catalog.exercises());
    return new Set([
      ...GEAR_OPTIONS.map((g) => g.value),
      ...EXTRA_GEAR.filter((g) => (counts.get(g.value) ?? 0) > 0).map((g) => g.value),
    ]);
  });

  /** Aviso antes de guardar: el nombre exige un implemento que la persona no puede marcar (vacío si no). */
  readonly gearWarning = computed(() =>
    unmarkableGear(this.name(), this.equipment(), this.markableGear())
      .map((g) => g.label)
      .join(', '),
  );

  private readonly localErrors = computed(() => {
    const out: Partial<Record<FieldKey, string>> = {};
    if (!this.attempted()) return out;
    for (const m of validateOwnExercise(this.input())) {
      const f = fieldOf(m);
      if (f && !out[f]) out[f] = m;
    }
    return out;
  });

  /** Dueño del borrador de texto: solo al crear. */
  private readonly snapshot = computed<FormDraft>(() => ({
    name: this.name(),
    category: this.category(),
    equipment: this.equipment(),
    primary: this.primary(),
    pattern: this.pattern(),
    secondary: this.secondary(),
    steps: this.steps(),
    visibility: this.visibility(),
  }));

  constructor() {
    addIcons({ cameraOutline, closeCircle, imagesOutline });
    inject(DestroyRef).onDestroy(() => {
      for (const p of this.photos()) if (p.blob) URL.revokeObjectURL(p.url);
    });
    // Guarda el borrador (sin fotos) para no perderlo si falla la red o se cierra sin querer.
    effect(() => {
      const s = this.snapshot();
      if (this.ready && !this.editing) this.drafts.set(DRAFT_KEY, s);
    });
  }

  ngOnInit() {
    const ex = this.exercise;
    if (ex) {
      this.name.set(ex.name);
      this.category.set(ex.category ?? 'strength');
      this.equipment.set(ex.equipment ?? '');
      this.primary.set(ex.primary_muscles[0] ?? '');
      this.secondary.set(ex.secondary_muscles ?? []);
      this.pattern.set(ex.movement_pattern ?? '');
      this.patternTouched = !!this.pattern();
      this.steps.set((ex.instructions_es ?? ex.instructions ?? []).join('\n'));
      this.visibility.set(ex.visibility === 'pareja' ? 'pareja' : 'personal');
      this.moreOpen.set(this.secondary().length > 0 || this.steps().length > 0);
      void this.showSavedPhotos(ex);
    } else {
      const d = this.drafts.get<FormDraft>(DRAFT_KEY);
      // Un borrador con otro nombre es de otra búsqueda: se descarta.
      const sameIntent = d && (!this.initialName.trim() || d.name.trim() === this.initialName.trim());
      if (d && sameIntent) {
        this.name.set(d.name ?? '');
        this.category.set(d.category || 'strength');
        this.equipment.set(d.equipment ?? '');
        this.primary.set(d.primary ?? '');
        this.pattern.set(d.pattern ?? '');
        this.patternTouched = !!this.pattern();
        this.secondary.set(d.secondary ?? []);
        this.steps.set(d.steps ?? '');
        this.visibility.set(d.visibility === 'pareja' ? 'pareja' : 'personal');
        this.moreOpen.set(this.secondary().length > 0 || this.steps().length > 0);
      } else {
        this.name.set(truncateText(this.initialName.trim(), OWN_EXERCISE_LIMITS.nameMax));
      }
    }
    this.ready = true;
  }

  private async showSavedPhotos(ex: Exercise) {
    await this.own.loadImages(ex).catch(() => undefined);
    const urls = this.catalog.storageUrls();
    this.photos.set(
      (ex.images ?? []).flatMap((path) => {
        const url = urls.get(path);
        return url ? [{ key: path, path, url }] : [];
      }),
    );
  }

  /** Error visible de un campo: el de validación local o el que devolvió el servidor. */
  err(field: FieldKey): string {
    return this.localErrors()[field] ?? this.serverFields()[field] ?? '';
  }

  onPrimary(v: string) {
    this.primary.set(v);
    this.suggest();
  }

  onEquipment(v: string) {
    this.equipment.set(v);
    this.suggest();
  }

  onPattern(v: string) {
    this.pattern.set(v);
    this.patternTouched = true;
  }

  /** Propone el patrón según músculo y equipo mientras la persona no lo haya elegido a mano. */
  private suggest() {
    if (this.patternTouched) return;
    this.pattern.set(suggestPattern(this.primary(), this.equipment()) ?? '');
  }

  toggleSecondary(m: string) {
    this.secondary.update((l) => (l.includes(m) ? l.filter((x) => x !== m) : [...l, m]));
  }

  onName(v: string) {
    this.name.set(v);
    if (this.serverFields().name) this.serverFields.update((f) => ({ ...f, name: undefined }));
  }

  async onFiles(ev: Event) {
    const el = ev.target as HTMLInputElement;
    const files = Array.from(el.files ?? []);
    el.value = '';
    if (files.length === 0) return;
    this.photoError.set('');
    const room = OWN_EXERCISE_LIMITS.imagesMax - this.photos().length;
    const take = files.slice(0, Math.max(0, room));
    this.processing.set(true);
    try {
      for (const file of take) {
        if (!file.type.startsWith('image/')) {
          this.photoError.set('Elige una imagen (JPG, PNG o WebP).');
          continue;
        }
        this.photos.update((l) => [...l, { key: `n${++this.seq}`, blob: file, url: URL.createObjectURL(file) }]);
      }
      if (files.length > take.length && !this.photoError()) {
        this.photoError.set(
          `Solo caben ${OWN_EXERCISE_LIMITS.imagesMax} fotos: sobraron ${files.length - take.length}.`,
        );
      }
    } finally {
      this.processing.set(false);
    }
  }

  removePhoto(p: Photo) {
    if (p.blob) URL.revokeObjectURL(p.url);
    this.photos.update((l) => l.filter((x) => x.key !== p.key));
    this.photoError.set('');
    this.serverFields.update((f) => ({ ...f, photos: undefined }));
  }

  private focusFirstError() {
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (!el) return;
      const withFocus = el as HTMLElement & { setFocus?: () => Promise<void> };
      if (withFocus.setFocus) void withFocus.setFocus();
      else el.focus();
      el.scrollIntoView?.({ block: 'center' });
    }, 0);
  }

  async submit() {
    if (this.saving() || this.processing()) return;
    this.saving.set(true);
    this.serverError.set('');
    this.serverFields.set({});
    this.attempted.set(true);
    try {
      const problems = validateOwnExercise(this.input());
      if (problems.length > 0) {
        if (problems.some((m) => ['steps', 'secondary', 'pattern', 'category'].includes(fieldOf(m) ?? ''))) {
          this.moreOpen.set(true);
        }
        this.focusFirstError();
        return;
      }
      const photos = this.photos();
      let id: string;
      if (this.exercise) {
        id = this.exercise.id;
        await this.own.update(id, this.input(), {
          keep: photos.flatMap((p) => (p.path ? [p.path] : [])),
          add: photos.flatMap((p) => (p.blob ? [p.blob] : [])),
        });
      } else {
        id = await this.own.create(
          this.input(),
          photos.flatMap((p) => (p.blob ? [p.blob] : [])),
        );
        this.drafts.remove(DRAFT_KEY);
      }
      await this.modalCtrl.dismiss({ id }, 'confirm');
    } catch (e) {
      this.showServerError(e);
      this.focusFirstError();
    } finally {
      this.saving.set(false);
    }
  }

  private showServerError(e: unknown) {
    const err = toOwnExerciseError(e);
    switch (err.errorCode) {
      case 'nombre_repetido':
        this.serverFields.set({ name: err.message });
        break;
      case 'imagen_demasiado_grande':
        this.serverFields.set({ photos: err.message });
        break;
      case 'campos_bloqueados':
        this.serverError.set('Está en uso: solo puedes cambiar fotos, nivel y visibilidad.');
        break;
      case 'invalido':
      case 'tope':
      case 'sin_sesion':
      case 'no_encontrado':
        this.serverError.set(err.message);
        break;
      default:
        this.serverError.set('No se pudo guardar. Revisa tu internet e inténtalo de nuevo: tus datos siguen aquí.');
    }
  }

  private dirty(): boolean {
    if (this.editing) return true;
    return this.photos().length > 0 || this.name().trim().length > 0 || !!this.equipment() || !!this.primary();
  }

  async cancel() {
    if (this.saving()) return;
    if (this.dirty() && !this.editing) {
      const alert = await this.alerts.create({
        header: '¿Descartar este ejercicio?',
        message: 'Se perderán los datos que escribiste.',
        buttons: [
          { text: 'Seguir editando', role: 'cancel' },
          { text: 'Descartar', role: 'confirm' },
        ],
      });
      await alert.present();
      if ((await alert.onDidDismiss()).role !== 'confirm') return;
      this.drafts.remove(DRAFT_KEY);
    }
    await this.modalCtrl.dismiss(null, 'cancel');
  }
}
