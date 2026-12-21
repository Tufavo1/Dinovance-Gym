import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { IonBadge } from '@ionic/angular/ion-badge';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonItem } from '@ionic/angular/ion-item';
import { IonLabel } from '@ionic/angular/ion-label';
import { IonList } from '@ionic/angular/ion-list';
import { IonModal } from '@ionic/angular/ion-modal';
import { IonThumbnail } from '@ionic/angular/ion-thumbnail';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { addIcons } from 'ionicons';
import { addCircleOutline, closeCircle, closeOutline, searchOutline } from 'ionicons/icons';

import { ExerciseService } from '../core/exercise.service';
import type { Exercise } from '../core/models';
import { exerciseName } from '../core/routine/exercise-names';
import { MUSCLE_ES, NOT_FOR_ROUTINE } from '../core/routine/rules';
import { OwnExerciseUi } from './own-exercise-ui.service';
import { StateMessageComponent } from './state-message.component';
import { TU_SECTION, sectionOf, type SectionVars } from './section-vars';

const FILTERS = [
  'chest',
  'lats',
  'middle back',
  'shoulders',
  'biceps',
  'triceps',
  'quadriceps',
  'hamstrings',
  'glutes',
  'calves',
  'abdominals',
];

/**
 * Buscador de ejercicios para agregar a la rutina. Muestra todo el catálogo; los que no
 * convienen a la persona (equipo, nivel, lesión) quedan marcados pero se pueden elegir.
 */
@Component({
  selector: 'app-exercise-picker',
  imports: [
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonList,
    IonItem,
    IonLabel,
    IonThumbnail,
    IonBadge,
    StateMessageComponent,
  ],
  template: `
    <ion-modal
      aria-label="Elegir ejercicio"
      [style.--pz-section]="sec().fill"
      [style.--pz-section-deep]="sec().deep"
      [isOpen]="open()"
      (didDismiss)="closed.emit()"
    >
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-title>Agregar ejercicio</ion-title>
            <ion-buttons slot="end">
              <ion-button aria-label="Cerrar" (click)="closed.emit()">
                <ion-icon slot="icon-only" name="close-outline"></ion-icon>
              </ion-button>
            </ion-buttons>
          </ion-toolbar>
          <ion-toolbar>
            <div class="search">
              <ion-icon name="search-outline" aria-hidden="true"></ion-icon>
              <input
                #searchBox
                type="search"
                class="pz-input"
                aria-label="Buscar ejercicio"
                placeholder="Buscar (ej: press, curl, sentadilla)"
                autocomplete="off"
                [value]="query()"
                (input)="query.set($any($event.target).value)"
              />
              @if (query()) {
                <button type="button" class="clear" aria-label="Borrar búsqueda" (click)="clearQuery(searchBox)">
                  <ion-icon name="close-circle" aria-hidden="true"></ion-icon>
                </button>
              }
            </div>
          </ion-toolbar>
        </ion-header>
        <ion-content>
          <div class="chips" role="group" aria-label="Filtrar por músculo">
            <button
              type="button"
              class="chip"
              [class.on]="!muscle()"
              [attr.aria-pressed]="!muscle()"
              (click)="muscle.set('')"
            >
              Todos
            </button>
            @for (m of filters; track m) {
              <button
                type="button"
                class="chip"
                [class.on]="muscle() === m"
                [attr.aria-pressed]="muscle() === m"
                (click)="muscle.set(m)"
              >
                {{ label(m) }}
              </button>
            }
          </div>
          <p class="count" role="status">
            {{ results().length }} {{ results().length === 1 ? 'ejercicio' : 'ejercicios' }}
          </p>
          @if (results().length > 0) {
            <div class="create">
              <span>¿No está?</span>
              <ion-button fill="clear" (click)="createOwn()">Crear ejercicio</ion-button>
            </div>
            <ion-list lines="full">
              @for (e of results(); track e.id) {
                <div class="row">
                  <ion-item button [detail]="false" (click)="picked.emit(e)">
                    @if (catalog.imageUrl(e); as img) {
                      <ion-thumbnail slot="start"><img [src]="img" [alt]="name(e)" loading="lazy" /></ion-thumbnail>
                    }
                    <ion-label class="ion-text-wrap">
                      <h3>{{ name(e) }}</h3>
                      <p>{{ mainMuscle(e) }}</p>
                      @for (t of ownUi.tags(e); track t) {
                        <span class="tag">{{ t }}</span>
                      }
                      @if (!allowed().has(e.id)) {
                        <ion-badge color="warning">No recomendado para ti</ion-badge>
                      }
                    </ion-label>
                    <ion-icon slot="end" name="add-circle-outline" aria-hidden="true"></ion-icon>
                  </ion-item>
                  @if (ownUi.isMine(e)) {
                    <ion-button
                      class="manage"
                      fill="clear"
                      size="small"
                      [attr.aria-label]="'Opciones de ' + name(e)"
                      (click)="manage(e)"
                    >
                      Editar o eliminar
                    </ion-button>
                  }
                </div>
              }
            </ion-list>
          } @else {
            <app-state-message
              class="empty"
              title="Sin resultados"
              text="Prueba otra palabra o quita el filtro. ¿No está? Créalo tú."
              actionLabel="Crear ejercicio"
              (action)="createOwn()"
            ></app-state-message>
          }
        </ion-content>
      </ng-template>
    </ion-modal>
  `,
  styles: `
    .search {
      position: relative;
      padding: var(--pz-space-2) var(--pz-space-3);
    }
    .search > ion-icon {
      position: absolute;
      left: calc(var(--pz-space-3) + var(--pz-space-3));
      top: 50%;
      transform: translateY(-50%);
      font-size: 1.3rem;
      color: var(--pz-text-2);
      pointer-events: none;
    }
    .search .pz-input {
      min-height: var(--pz-target);
      padding-left: calc(var(--pz-space-3) + 1.8rem);
      padding-right: calc(var(--pz-target) + var(--pz-space-1));
    }
    .search .pz-input::-webkit-search-cancel-button {
      display: none;
    }
    .search .clear {
      position: absolute;
      right: var(--pz-space-3);
      top: 50%;
      transform: translateY(-50%);
      display: grid;
      place-items: center;
      width: var(--pz-target);
      height: var(--pz-target);
      border: 0;
      border-radius: var(--pz-radius-control);
      background: transparent;
      color: var(--pz-text-2);
      font-size: 1.5rem;
    }
    .search .clear:focus-visible {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: -3px;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
      padding: var(--pz-space-3);
    }
    .chip {
      min-height: var(--pz-target);
      padding: 0 var(--pz-space-4);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-surface);
      color: var(--pz-text);
      font-size: var(--pz-text-md);
    }
    /* Elegido: relleno del color de la sección con tinta y sombra de botón. */
    .chip.on {
      background: var(--pz-section);
      border-color: var(--pz-ink);
      box-shadow: var(--pz-shadow-btn);
      color: var(--pz-ink);
      font-weight: 700;
    }
    .count {
      margin: 0 var(--pz-space-3) var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    ion-list {
      padding: 0 var(--pz-space-3) var(--pz-space-3);
      background: transparent;
    }
    .row {
      margin-bottom: var(--pz-space-3);
    }
    .row ion-item {
      margin-bottom: 0;
    }
    .manage {
      min-height: var(--pz-target);
      margin: 0;
    }
    .tag {
      display: inline-block;
      margin: 0 var(--pz-space-1) var(--pz-space-1) 0;
      padding: 0 var(--pz-space-2);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-surface);
      color: var(--pz-text);
      font-size: var(--pz-text-sm);
    }
    .create {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--pz-space-2);
      padding: 0 var(--pz-space-3) var(--pz-space-2);
      color: var(--pz-text-2);
    }
    .create ion-button {
      min-height: var(--pz-target);
    }
    ion-item {
      --min-height: 72px;
      --background: var(--pz-surface);
      --inner-border-width: 0;
      --border-width: 0;
      margin-bottom: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      box-shadow: var(--pz-shadow-btn);
    }
    ion-item h3 {
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      letter-spacing: 0.02em;
    }
    ion-icon[slot='end'] {
      font-size: 1.8rem;
      color: var(--pz-accent-text);
    }
    .empty {
      display: block;
      padding: var(--pz-space-2);
    }
  `,
})
export class ExercisePickerComponent {
  readonly open = input.required<boolean>();
  readonly allowed = input<Set<string>>(new Set());
  readonly exclude = input<string[]>([]);
  readonly picked = output<Exercise>();
  readonly closed = output<void>();
  /** Un ejercicio propio recién creado desde el buscador (la pantalla lo agrega al día). */
  readonly created = output<Exercise>();

  readonly catalog = inject(ExerciseService);
  readonly ownUi = inject(OwnExerciseUi);
  readonly query = signal('');
  readonly muscle = signal('');
  readonly filters = FILTERS;
  /** Color de la pantalla que abre el buscador. */
  readonly sec = signal<SectionVars>(TU_SECTION);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly name = (e: Exercise) => exerciseName(e);

  /** Vacía la búsqueda; el botón desaparece, así que el foco vuelve al campo tras el render (WCAG 2.4.3). */
  clearQuery(input: HTMLElement) {
    this.query.set('');
    afterNextRender(() => input.focus({ preventScroll: true }), { injector: this.injector });
  }

  constructor() {
    addIcons({ addCircleOutline, closeCircle, closeOutline, searchOutline });
    effect(() => {
      if (this.open()) this.sec.set(sectionOf(this.host.nativeElement));
    });
    // Las fotos de los ejercicios propios están en Storage: se descargan al mostrarlos.
    effect(() => {
      const list = this.open() ? this.results() : [];
      untracked(() => this.ownUi.preloadImages(list));
    });
  }

  /** "¿No está?": abre el formulario con lo buscado y devuelve el ejercicio creado. */
  async createOwn() {
    const ex = await this.ownUi.create(this.query().trim());
    if (ex) this.created.emit(ex);
  }

  async manage(e: Exercise) {
    await this.ownUi.manage(e);
  }

  label(m: string): string {
    return MUSCLE_ES[m] ?? m;
  }

  /** Músculo principal, con la primera letra en mayúscula. */
  mainMuscle(e: Exercise): string {
    const m = e.primary_muscles[0];
    const t = m ? (MUSCLE_ES[m] ?? m) : '';
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  readonly results = computed(() => {
    const q = this.query().trim().toLowerCase();
    const m = this.muscle();
    const skip = new Set(this.exclude());
    const allowed = this.allowed();
    return this.catalog
      .exercises()
      .filter((e) => !skip.has(e.id) && !NOT_FOR_ROUTINE.test(e.name))
      .filter((e) => !m || e.primary_muscles.includes(m))
      .filter((e) => !q || e.name.toLowerCase().includes(q) || exerciseName(e).toLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(allowed.has(b.id)) - Number(allowed.has(a.id)) || exerciseName(a).localeCompare(exerciseName(b)),
      )
      .slice(0, 60);
  });
}
