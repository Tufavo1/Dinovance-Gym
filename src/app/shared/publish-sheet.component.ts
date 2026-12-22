import { Component, Input, computed, inject, signal, type OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonCheckbox } from '@ionic/angular/ion-checkbox';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ModalController } from '@ionic/angular/modal-controller';

import { ExerciseService } from '../core/exercise.service';
import { ProfileService } from '../core/profile.service';
import { exerciseName } from '../core/routine/exercise-names';
import { RoutineService, type StoredRoutine } from '../core/routine.service';
import {
  DEFAULT_ALIAS,
  LIBRARY_LIMITS,
  LibraryError,
  PUBLISH_FIELDS,
  RoutineLibraryService,
  toLibraryError,
  type PublishField,
} from '../core/routine-library.service';
import { CreatorFactsComponent } from './creator-facts.component';
import { ALIAS_ERROR, isValidAlias } from './alias-rule';
import { PUBLISH_FIELD_INFO, previewCreator } from './publish-preview';

/**
 * Hoja "Compartir con todos". Todos los datos personales empiezan DESMARCADOS: compartir es una decisión explícita,
 * dato por dato (privacidad por defecto). Muestra el aviso de alcance y una vista previa exacta de lo que se verá.
 */
@Component({
  selector: 'app-publish-sheet',
  imports: [
    IonButton,
    IonButtons,
    IonCheckbox,
    IonContent,
    IonFooter,
    IonHeader,
    IonTitle,
    IonToolbar,
    CreatorFactsComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Compartir con todos</ion-title>
        <ion-buttons slot="end"><ion-button (click)="cancel()">Cancelar</ion-button></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="sheet">
        <p class="notice" role="note">
          <strong>Todas las cuentas verán la rutina, sus notas y los datos que marques.</strong> La puedes retirar.
        </p>
        <p class="notice" role="note">
          El nombre, la descripción y los nombres de los días los ve cualquier persona, incluso sin cuenta. No pongas
          datos de salud. Las notas de cada ejercicio no se ven sin cuenta.
        </p>

        <div class="pz-field">
          <label class="pz-label" for="pub-alias">Nombre público <small>(opcional)</small></label>
          <input
            id="pub-alias"
            class="pz-input"
            type="text"
            autocomplete="off"
            [maxLength]="limits.aliasMax"
            [placeholder]="defaultAlias"
            [value]="alias()"
            [attr.aria-invalid]="aliasError() ? 'true' : null"
            [attr.aria-describedby]="aliasError() ? 'pub-alias-error pub-alias-hint' : 'pub-alias-hint'"
            (input)="alias.set($any($event.target).value)"
          />
          @if (aliasError()) {
            <p class="err" id="pub-alias-error" role="alert">{{ aliasError() }}</p>
          }
          <p class="hint" id="pub-alias-hint">Si lo dejas vacío, se verá "{{ defaultAlias }}".</p>
        </div>

        <div class="pz-field">
          <label class="pz-label" for="pub-desc">Descripción <small>(opcional)</small></label>
          <textarea
            id="pub-desc"
            class="pz-input"
            rows="2"
            [maxLength]="limits.descriptionMax"
            placeholder="Para quién es"
            [value]="description()"
            (input)="description.set($any($event.target).value)"
          ></textarea>
          <p class="hint">{{ description().length }} / {{ limits.descriptionMax }}</p>
        </div>

        <fieldset class="fields">
          <legend>Datos tuyos a mostrar</legend>
          <p class="hint">Opcionales: todos empiezan sin marcar.</p>
          <p class="hint">Los datos de salud que marques los ve cualquier persona con cuenta.</p>
          @for (f of fieldList; track f) {
            <div class="check">
              <ion-checkbox
                labelPlacement="end"
                justify="start"
                [checked]="fields().includes(f)"
                (ionChange)="toggle(f, $event.detail.checked)"
              >
                <span class="check-label">{{ info[f].label }}</span>
                @if (info[f].help) {
                  <span class="check-help">{{ info[f].help }}</span>
                }
              </ion-checkbox>
            </div>
          }
        </fieldset>

        <section class="preview" aria-labelledby="pub-preview">
          <h2 id="pub-preview">Así se verá</h2>
          <p class="warn-pii" role="note">
            <strong>Revisa que las notas no tengan correo, teléfono ni dirección.</strong>
          </p>
          <p class="preview-name">
            <strong>{{ routineName }}</strong>
          </p>
          @if (description().trim()) {
            <p class="preview-desc">{{ description().trim() }}</p>
          }
          <app-creator-facts [creator]="preview()"></app-creator-facts>
          @if (stored(); as r) {
            @for (d of r.routine_days; track d.id) {
              <h3 class="p-day">{{ d.name }}</h3>
              @if (d.objective) {
                <p class="p-text">Objetivo: {{ d.objective }}</p>
              }
              <ol class="p-ex">
                @for (e of d.routine_exercises; track e.id) {
                  <li>
                    <strong>{{ nameOf(e.exercise_id) }}</strong> · {{ e.sets }} series de {{ e.reps_min }} a
                    {{ e.reps_max }}
                    @if (e.notes) {
                      <span class="p-text">Nota: {{ e.notes }}</span>
                    }
                    @if (e.rationale) {
                      <span class="p-text">Por qué: {{ e.rationale }}</span>
                    }
                  </li>
                }
              </ol>
            }
          } @else if (storedError()) {
            <p class="err" role="alert">No se pudo mostrar el contenido. Revisa tu internet y reabre.</p>
          } @else {
            <p class="hint" role="status">Cargando…</p>
          }
          <p class="hint">Nunca se publican tus cargas ni historial.</p>
        </section>

        @if (consentMissing()) {
          <div class="err-box" role="alert">
            <p>
              <strong>Falta tu consentimiento de salud.</strong> Dalo en tu Perfil para compartir lesiones o
              condiciones, o publica sin marcarlas.
            </p>
            <ion-button fill="outline" (click)="goProfile()">Ir al Perfil</ion-button>
          </div>
        } @else if (error()) {
          <p class="err" role="alert">{{ error() }}</p>
        }
      </div>
    </ion-content>
    <ion-footer>
      <ion-toolbar>
        <div class="foot">
          <ion-button expand="block" [disabled]="busy()" (click)="publish()">
            {{ busy() ? 'Publicando…' : 'Publicar para todos' }}
          </ion-button>
        </div>
      </ion-toolbar>
    </ion-footer>
  `,
  styles: `
    .sheet {
      padding: var(--pz-space-3) var(--pz-space-4);
      display: grid;
      gap: var(--pz-space-3);
    }
    /* Campos juntos: el espacio lo da la rejilla, no los márgenes de cada campo y de sus ayudas. */
    .pz-field {
      margin: 0;
    }
    .pz-field .hint,
    .fields .hint {
      margin: var(--pz-space-1) 0 0;
    }
    .notice {
      margin: 0;
      padding: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
    }
    .notice + .notice {
      margin-top: var(--pz-space-2);
    }
    .routine {
      margin: 0;
    }
    .fields {
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      padding: var(--pz-space-3) var(--pz-space-4);
      margin: 0;
    }
    legend {
      padding: 0 var(--pz-space-2);
      font-weight: 700;
    }
    .check {
      min-height: var(--pz-target);
      padding: var(--pz-space-2) 0;
      border-top: 1px solid var(--pz-line);
    }
    .check-label {
      display: block;
      font-weight: 700;
      white-space: normal;
    }
    .check-help {
      display: block;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
      white-space: normal;
    }
    .preview {
      padding: var(--pz-space-4);
      border: var(--pz-border-card) dashed var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
    }
    .preview h2 {
      margin: 0 0 var(--pz-space-2);
      font-size: var(--pz-display-1);
    }
    .preview-name,
    .preview-desc {
      margin: 0 0 var(--pz-space-2);
    }
    .warn-pii {
      margin: 0 0 var(--pz-space-3);
      padding: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
    }
    .who {
      margin: 0 0 var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .p-day {
      margin: var(--pz-space-3) 0 var(--pz-space-1);
      font-size: var(--pz-text-md);
    }
    .p-ex {
      margin: 0;
      padding-left: 1.4em;
    }
    .p-ex li {
      margin-bottom: var(--pz-space-2);
    }
    .p-text {
      display: block;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .err-box {
      padding: var(--pz-space-3);
      border: var(--pz-border-control) dashed var(--pz-danger);
      border-radius: var(--pz-radius-control);
    }
    .err-box ion-button {
      min-height: var(--pz-target);
    }
    .err {
      margin: 0;
      color: var(--pz-danger);
      font-weight: 700;
    }
    .foot {
      padding: var(--pz-space-2) var(--pz-space-4);
    }
  `,
})
export class PublishSheetComponent implements OnInit {
  private readonly modalCtrl = inject(ModalController);
  private readonly profiles = inject(ProfileService);
  private readonly library = inject(RoutineLibraryService);
  private readonly routines = inject(RoutineService);
  private readonly router = inject(Router);
  private readonly catalog = inject(ExerciseService);

  @Input({ required: true }) routineId!: string;
  @Input({ required: true }) routineName!: string;

  readonly limits = LIBRARY_LIMITS;
  readonly defaultAlias = DEFAULT_ALIAS;
  readonly fieldList = PUBLISH_FIELDS;
  readonly info = PUBLISH_FIELD_INFO;

  /** Nada marcado al abrir: la persona elige. */
  readonly fields = signal<PublishField[]>([]);
  readonly alias = signal('');
  readonly description = signal('');
  /** Error de la regla del nombre público (la misma del servidor), solo mientras haya texto inválido. */
  readonly aliasError = computed(() => (isValidAlias(this.alias()) ? '' : ALIAS_ERROR));
  readonly busy = signal(false);
  readonly error = signal('');
  readonly consentMissing = signal(false);
  /** La rutina completa tal como se publicará (todo su texto). */
  readonly stored = signal<StoredRoutine | null>(null);
  readonly storedError = signal(false);

  async ngOnInit() {
    try {
      await this.catalog.ensureLoaded();
      this.stored.set(await this.routines.loadById(this.routineId));
      if (!this.stored()) this.storedError.set(true);
    } catch {
      this.storedError.set(true);
    }
  }

  nameOf(id: string): string {
    const ex = this.catalog.byId().get(id);
    return ex ? exerciseName(ex) : 'Ejercicio';
  }

  goProfile() {
    void this.modalCtrl.dismiss(null, 'cancel');
    void this.router.navigateByUrl('/perfil');
  }

  readonly preview = computed(() =>
    previewCreator(
      this.fields(),
      this.alias(),
      this.profiles.profile(),
      this.profiles.health(),
      this.profiles.injuries(),
    ),
  );

  toggle(f: PublishField, checked: boolean) {
    this.fields.update((list) => (checked ? [...new Set([...list, f])] : list.filter((x) => x !== f)));
  }

  cancel() {
    void this.modalCtrl.dismiss(null, 'cancel');
  }

  async publish() {
    if (this.busy() || this.aliasError()) return;
    this.busy.set(true);
    this.error.set('');
    this.consentMissing.set(false);
    try {
      const id = await this.library.publish(this.routineId, this.fields(), this.description(), this.alias());
      await this.modalCtrl.dismiss({ id }, 'confirm');
    } catch (e) {
      const err = e instanceof LibraryError ? e : toLibraryError(e);
      if (/consentimiento/i.test(err.message) || err.errorCode === 'sin_consentimiento') {
        this.consentMissing.set(true);
      }
      this.error.set(err.errorCode === 'invalido' && /nombre público/i.test(err.message) ? ALIAS_ERROR : err.message);
    } finally {
      this.busy.set(false);
    }
  }
}

export async function askPublish(modal: ModalController, routineId: string, routineName: string): Promise<boolean> {
  const m = await modal.create({
    component: PublishSheetComponent,
    componentProps: { routineId, routineName },
    backdropDismiss: false,
    htmlAttributes: { 'aria-label': 'Compartir con todos' },
  });
  await m.present();
  return (await m.onDidDismiss()).role === 'confirm';
}
