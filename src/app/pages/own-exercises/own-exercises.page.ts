import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked, type OnInit } from '@angular/core';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { addIcons } from 'ionicons';
import { addOutline, chevronForwardOutline } from 'ionicons/icons';

import { ExerciseService } from '../../core/exercise.service';
import type { Exercise } from '../../core/models';
import { OwnExerciseService } from '../../core/own-exercise.service';
import { exerciseName } from '../../core/routine/exercise-names';
import { MUSCLE_ES } from '../../core/routine/rules';
import { OwnExerciseUi } from '../../shared/own-exercise-ui.service';
import { count } from '../../shared/plural';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';

/**
 * "Mis ejercicios": los ejercicios que creaste y los que tu pareja comparte contigo. Los tuyos se pueden
 * editar, compartir o eliminar (OwnExerciseUi.manage); los de tu pareja son de solo lectura.
 * El botón "Crear ejercicio" queda fijo abajo, fuera del contenido que se desplaza.
 */
@Component({
  selector: 'app-own-exercises',
  imports: [
    NgTemplateOutlet,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonButton,
    IonIcon,
    IonContent,
    IonFooter,
    SkeletonComponent,
    StateMessageComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tu" text="Tú"></ion-back-button></ion-buttons>
        <ion-title>Mis ejercicios</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="3" label="Cargando tus ejercicios"></app-skeleton>
        } @else if (failed()) {
          <app-state-message
            kind="error"
            title="No se pudieron cargar tus ejercicios"
            text="Revisa tu internet e inténtalo de nuevo."
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else if (mine().length === 0 && fromPartner().length === 0) {
          <app-state-message
            title="Aún no tienes ejercicios propios"
            text="Si un ejercicio no está en el catálogo, créalo aquí y úsalo en tus rutinas."
          ></app-state-message>
        } @else {
          <p class="hint" role="status">{{ summary() }}</p>
          @if (mine().length > 0) {
            <section aria-labelledby="oe-mine">
              <h2 id="oe-mine">Tuyos</h2>
              <ul class="list">
                @for (e of mine(); track e.id) {
                  <li>
                    <button type="button" class="row" (click)="manage(e)">
                      <ng-container *ngTemplateOutlet="body; context: { $implicit: e }"></ng-container>
                      <span class="pz-sr-only">. Abrir opciones: editar, compartir o eliminar</span>
                      <ion-icon name="chevron-forward-outline" class="chev" aria-hidden="true"></ion-icon>
                    </button>
                  </li>
                }
              </ul>
            </section>
          }
          @if (fromPartner().length > 0) {
            <section aria-labelledby="oe-partner">
              <h2 id="oe-partner">De tu pareja</h2>
              <p class="hint">Solo puedes verlos y usarlos en tus rutinas; no puedes editarlos.</p>
              <ul class="list">
                @for (e of fromPartner(); track e.id) {
                  <li class="row readonly">
                    <ng-container *ngTemplateOutlet="body; context: { $implicit: e }"></ng-container>
                  </li>
                }
              </ul>
            </section>
          }
        }
      </div>
    </ion-content>
    @if (!loading() && !failed()) {
      <ion-footer>
        <ion-toolbar>
          <div class="actions">
            <ion-button expand="block" size="large" (click)="create()">
              <ion-icon slot="start" name="add-outline" aria-hidden="true"></ion-icon>
              Crear ejercicio
            </ion-button>
          </div>
        </ion-toolbar>
      </ion-footer>
    }

    <ng-template #body let-e>
      @if (catalog.imageUrl(e); as img) {
        <img class="thumb" [src]="img" alt="" loading="lazy" />
      }
      <span class="txt">
        <span class="t">{{ name(e) }}</span>
        <span class="d">{{ mainMuscle(e) }}</span>
        <span class="tags">
          @for (t of ownUi.tags(e); track t) {
            <span class="tag">{{ t }}</span>
          }
        </span>
      </span>
    </ng-template>
  `,
  styles: `
    .hint {
      margin: 0 0 var(--pz-space-3);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    section + section {
      margin-top: var(--pz-space-4);
    }
    h2 {
      margin: 0 0 var(--pz-space-2);
      font-size: 1.4rem;
    }
    .list {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      gap: var(--pz-space-3);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--pz-space-3);
      width: 100%;
      min-height: 72px;
      box-sizing: border-box;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow-btn);
      color: var(--pz-text);
      font: inherit;
      text-align: left;
    }
    button.row {
      cursor: pointer;
    }
    button.row:active {
      background: var(--pz-section);
      color: var(--pz-ink);
    }
    button.row:focus-visible {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 2px;
    }
    .thumb {
      flex: none;
      width: 56px;
      height: 56px;
      object-fit: cover;
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
    }
    .txt {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .t {
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    .d {
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-1);
      margin-top: var(--pz-space-1);
    }
    .tag {
      padding: 0 var(--pz-space-2);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-surface);
      color: var(--pz-text);
      font-size: var(--pz-text-sm);
    }
    .chev {
      flex: none;
      font-size: 1.2rem;
      color: var(--pz-text-2);
    }
    .actions {
      max-width: 480px;
      margin: 0 auto;
      padding: var(--pz-space-2) var(--pz-space-4);
    }
  `,
})
export class OwnExercisesPage implements OnInit {
  readonly catalog = inject(ExerciseService);
  readonly ownUi = inject(OwnExerciseUi);
  private readonly own = inject(OwnExerciseService);

  readonly loading = signal(true);
  readonly failed = signal(false);

  private readonly byName = (a: Exercise, b: Exercise) => this.name(a).localeCompare(this.name(b), 'es-CL');
  readonly mine = computed(() => [...this.own.mine()].sort(this.byName));
  readonly fromPartner = computed(() => [...this.own.fromPartner()].sort(this.byName));
  readonly summary = computed(() => {
    const m = this.mine().length;
    const p = this.fromPartner().length;
    return `${count(m, 'ejercicio propio', 'ejercicios propios')}` + (p > 0 ? ` y ${p} de tu pareja.` : '.');
  });

  constructor() {
    addIcons({ addOutline, chevronForwardOutline });
    // Las fotos de los ejercicios propios están en Storage: se descargan al mostrarlos.
    effect(() => {
      const list = [...this.mine(), ...this.fromPartner()];
      untracked(() => this.ownUi.preloadImages(list));
    });
  }

  ngOnInit() {
    return this.load();
  }

  async load() {
    this.loading.set(true);
    this.failed.set(false);
    try {
      await this.catalog.ensureLoaded();
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  name(e: Exercise): string {
    return exerciseName(e);
  }

  /** Músculo principal, con la primera letra en mayúscula. */
  mainMuscle(e: Exercise): string {
    const m = e.primary_muscles[0];
    const t = m ? (MUSCLE_ES[m] ?? m) : '';
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  async create() {
    await this.ownUi.create('');
  }

  async manage(e: Exercise) {
    await this.ownUi.manage(e);
  }
}
