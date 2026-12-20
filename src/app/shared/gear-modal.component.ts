import { Component, Input, computed, inject, signal, type OnInit } from '@angular/core';
import { AlertController } from '@ionic/angular/alert-controller';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonCheckbox } from '@ionic/angular/ion-checkbox';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonItem } from '@ionic/angular/ion-item';
import { IonSpinner } from '@ionic/angular/ion-spinner';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ModalController } from '@ionic/angular/modal-controller';
import { addIcons } from 'ionicons';
import { addCircleOutline, barbellOutline, homeOutline } from 'ionicons/icons';

import {
  OWN_GEAR_GROUP,
  PLACE_PRESETS,
  availableGear,
  gearCounts,
  gearGroupsFor,
  requiredGear,
} from '../core/equipment';
import { ExerciseService } from '../core/exercise.service';
import { PLACE_OPTIONS } from '../core/models';
import { OwnGearService, validateOwnGearName } from '../core/own-gear.service';
import { ProfileService } from '../core/profile.service';
import { TU_SECTION, activeSection, type SectionVars } from './section-vars';

/**
 * Pregunta, antes de crear o generar una rutina, qué máquinas y accesorios hay a mano.
 * Lo marcado se guarda en el perfil para ese lugar y el generador solo usa ese equipo.
 */
@Component({
  selector: 'app-gear-modal',
  host: { '[style.--pz-section]': 'sec.fill', '[style.--pz-section-deep]': 'sec.deep' },
  imports: [
    IonButton,
    IonButtons,
    IonCheckbox,
    IonContent,
    IonFooter,
    IonHeader,
    IonIcon,
    IonItem,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Tu equipo</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="close()">Cancelar</ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <h2 class="q">¿Qué tienes a mano hoy en {{ placeName }}?</h2>
      <p class="sub">Marca lo que puedes usar. La rutina solo tendrá ejercicios para eso.</p>
      <div class="quick">
        <ion-button size="small" fill="outline" (click)="setAll(true)">
          <ion-icon slot="start" name="barbell-outline"></ion-icon>Marcar todo
        </ion-button>
        <ion-button size="small" fill="outline" (click)="setAll(false)">
          <ion-icon slot="start" name="home-outline"></ion-icon>Solo mi cuerpo
        </ion-button>
        <ion-button size="small" fill="clear" (click)="reset()">Lo habitual</ion-button>
      </div>
      @for (grp of groups(); track grp.name) {
        @if (grp.name !== ownGroup) {
          <p class="grp">{{ grp.name }}</p>
          <div class="items pz-sticker">
            @for (g of grp.items; track g.value) {
              <ion-item lines="full">
                <ion-checkbox
                  labelPlacement="end"
                  justify="start"
                  [checked]="sel().includes(g.value)"
                  (ionChange)="toggle(g.value, $event.detail.checked)"
                  >{{ g.label }}
                  <span class="n">· {{ countText(g.count) }}</span>
                </ion-checkbox>
              </ion-item>
            }
          </div>
        }
      }

      <!-- Mis implementos: los de la persona; no los usa el generador, sirven para sus ejercicios propios -->
      <p class="grp" id="own-gear-title">{{ ownGroup }}</p>
      <p class="sub small">El generador automático no los usa; sirven para tus ejercicios propios.</p>
      <div class="items pz-sticker" role="group" aria-labelledby="own-gear-title">
        @for (g of ownItems(); track g.value) {
          <div class="own-row">
            @if (renamingCode() === g.value) {
              <label class="pz-label" [for]="'gear-rename-' + g.value">Nuevo nombre de {{ g.label }}</label>
              <input
                [id]="'gear-rename-' + g.value"
                class="pz-input"
                type="text"
                autocomplete="off"
                [maxLength]="nameMax"
                [value]="renameValue()"
                (input)="renameValue.set($any($event.target).value)"
                (keydown.enter)="saveRename(g.value)"
              />
              <div class="own-actions">
                <ion-button size="small" [disabled]="busy()" (click)="saveRename(g.value)">Guardar nombre</ion-button>
                <ion-button size="small" fill="clear" (click)="renamingCode.set(null)">Cancelar</ion-button>
              </div>
            } @else {
              <ion-item lines="none">
                <ion-checkbox
                  labelPlacement="end"
                  justify="start"
                  [checked]="sel().includes(g.value)"
                  (ionChange)="toggle(g.value, $event.detail.checked)"
                  >{{ g.label }}
                  <span class="n">· {{ countText(g.count) }}</span>
                </ion-checkbox>
              </ion-item>
              <div class="own-actions">
                <ion-button
                  size="small"
                  fill="outline"
                  [attr.aria-label]="'Renombrar ' + g.label"
                  (click)="startRename(g.value, g.label)"
                  >Renombrar</ion-button
                >
                <ion-button
                  size="small"
                  fill="clear"
                  color="danger"
                  [attr.aria-label]="'Eliminar ' + g.label"
                  (click)="removeOwn(g.value, g.label)"
                  >Eliminar</ion-button
                >
              </div>
            }
          </div>
        } @empty {
          <p class="empty-own">Aún no tienes implementos propios.</p>
        }
        @if (adding()) {
          <div class="own-row">
            <label class="pz-label" for="gear-new">Nombre del implemento</label>
            <input
              id="gear-new"
              class="pz-input"
              type="text"
              autocomplete="off"
              placeholder="Ej. Barra de pesas casera"
              [maxLength]="nameMax"
              [value]="newName()"
              (input)="newName.set($any($event.target).value)"
              (keydown.enter)="addOwn()"
            />
            <div class="own-actions">
              <ion-button size="small" [disabled]="busy()" (click)="addOwn()">Agregar</ion-button>
              <ion-button size="small" fill="clear" (click)="adding.set(false)">Cancelar</ion-button>
            </div>
          </div>
        }
      </div>
      @if (ownError(); as m) {
        <p class="own-error" role="alert">{{ m }}</p>
      }
      @if (!adding()) {
        <ion-button class="add-own" fill="outline" (click)="startAdd()">
          <ion-icon slot="start" name="add-circle-outline" aria-hidden="true"></ion-icon>Agregar implemento
        </ion-button>
      }
    </ion-content>
    <ion-footer>
      <ion-toolbar>
        <div class="actions">
          @if (saveError(); as m) {
            <p class="own-error" role="alert">{{ m }}</p>
          }
          <p class="count">
            {{ sel().length }} de {{ total() }} implementos · {{ unlocked() }}
            {{ unlocked() === 1 ? 'ejercicio disponible' : 'ejercicios disponibles' }}
          </p>
          <ion-button color="primary" expand="block" size="large" [disabled]="saving()" (click)="confirm()">
            @if (saving()) {
              <ion-spinner name="dots"></ion-spinner>
            } @else {
              Continuar
            }
          </ion-button>
        </div>
      </ion-toolbar>
    </ion-footer>
  `,
  styles: `
    .q {
      margin: 4px 0 6px;
      font-size: 1.6rem;
    }
    .sub {
      margin: 0 0 12px;
      color: var(--pz-text-2);
    }
    .quick {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
      margin-bottom: 6px;
    }
    .grp {
      margin: var(--pz-space-4) 0 var(--pz-space-2);
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .items {
      margin-right: var(--pz-space-1);
      overflow: hidden;
      background: var(--pz-surface);
    }
    .items ion-item {
      --background: transparent;
    }
    .n {
      color: var(--pz-text-2);
      font-size: var(--pz-text-xs);
    }
    .sub.small {
      margin: 0 0 var(--pz-space-2);
      font-size: var(--pz-text-sm);
    }
    .own-row {
      padding: var(--pz-space-1) var(--pz-space-3) var(--pz-space-2);
      border-bottom: var(--pz-border-control) solid var(--pz-line);
    }
    .own-row ion-item {
      --padding-start: 0;
    }
    .own-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
    }
    .own-actions ion-button,
    .add-own {
      min-height: var(--pz-target);
      margin: 0;
    }
    .add-own {
      margin-top: var(--pz-space-2);
    }
    .empty-own {
      margin: 0;
      padding: var(--pz-space-3);
      color: var(--pz-text-2);
    }
    .own-error {
      margin: var(--pz-space-2) 0 0;
      color: var(--pz-danger);
      font-weight: 700;
    }
    .actions {
      padding: 8px 16px;
    }
    .count {
      margin: 0 0 6px;
      text-align: center;
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
    }
  `,
})
export class GearModalComponent implements OnInit {
  // Ionic asigna las propiedades del modal directamente, por eso no es un input con signal.
  @Input() place = '';
  /** Color de la pantalla que abre la pregunta (lavanda si no se indica). */
  @Input() sec: SectionVars = TU_SECTION;

  private readonly profiles = inject(ProfileService);
  private readonly ctrl = inject(ModalController);
  private readonly alerts = inject(AlertController);
  private readonly own = inject(OwnGearService);

  private readonly catalog = inject(ExerciseService);

  readonly ownGroup = OWN_GEAR_GROUP;
  readonly nameMax = 40;
  /** Cuántos ejercicios del dataset desbloquea cada implemento. */
  readonly counts = computed(() => gearCounts(this.catalog.exercises()));
  /** Todos los implementos: lo básico, TODOS los de "Más implementos" (aunque ninguno tenga ejercicios) y los propios. */
  readonly groups = computed(() => gearGroupsFor(this.counts(), this.own.options()));
  readonly ownItems = computed(() => this.groups().find((g) => g.name === OWN_GEAR_GROUP)?.items ?? []);
  readonly allCodes = computed(() => this.groups().flatMap((g) => g.items.map((i) => i.value)));
  readonly total = computed(() => this.allCodes().length);
  readonly unlocked = computed(() => {
    const have = availableGear(this.sel());
    return this.catalog.exercises().filter((e) => {
      const need = requiredGear(e);
      return need !== null && need.every((n) => have.has(n));
    }).length;
  });
  readonly adding = signal(false);
  readonly newName = signal('');
  readonly renamingCode = signal<string | null>(null);
  readonly renameValue = signal('');
  readonly busy = signal(false);
  readonly ownError = signal('');
  readonly saveError = signal('');

  countText(n: number): string {
    return `${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}`;
  }

  readonly sel = signal<string[]>([]);
  readonly saving = signal(false);
  get placeName(): string {
    return PLACE_OPTIONS.find((p) => p.value === this.place)?.label ?? 'este lugar';
  }

  constructor() {
    addIcons({ addCircleOutline, barbellOutline, homeOutline });
  }

  async ngOnInit() {
    await Promise.all([this.catalog.ensureLoaded().catch(() => undefined), this.own.load().catch(() => undefined)]);
    const saved = this.profiles.health()?.place_equipment?.[this.place];
    this.sel.set([...(saved ?? PLACE_PRESETS[this.place] ?? [])]);
  }

  toggle(code: string, on: boolean) {
    this.sel.update((c) => (on ? (c.includes(code) ? c : [...c, code]) : c.filter((x) => x !== code)));
  }

  setAll(on: boolean) {
    this.sel.set(on ? this.allCodes() : []);
  }

  reset() {
    this.sel.set([...(PLACE_PRESETS[this.place] ?? [])]);
  }

  private idOf(code: string): string {
    return code.slice('propio:'.length);
  }

  startAdd() {
    this.ownError.set('');
    this.newName.set('');
    this.adding.set(true);
    setTimeout(() => document.getElementById('gear-new')?.focus(), 0);
  }

  async addOwn() {
    const v = validateOwnGearName(this.newName());
    if (!v.ok) {
      this.ownError.set(v.message);
      return;
    }
    const name = v.name;
    if (this.busy()) return;
    this.busy.set(true);
    this.ownError.set('');
    try {
      const created = await this.own.create(name);
      this.toggle(created.code, true);
      this.adding.set(false);
    } catch (e) {
      this.ownError.set(errorText(e, 'No se pudo agregar. Revisa tu internet.'));
    } finally {
      this.busy.set(false);
    }
  }

  startRename(code: string, label: string) {
    this.ownError.set('');
    this.renameValue.set(label);
    this.renamingCode.set(code);
    setTimeout(() => document.getElementById('gear-rename-' + code)?.focus(), 0);
  }

  async saveRename(code: string) {
    const v = validateOwnGearName(this.renameValue());
    if (!v.ok) {
      this.ownError.set(v.message);
      return;
    }
    const name = v.name;
    if (this.busy()) return;
    this.busy.set(true);
    this.ownError.set('');
    try {
      await this.own.rename(this.idOf(code), name);
      this.renamingCode.set(null);
    } catch (e) {
      this.ownError.set(errorText(e, 'No se pudo cambiar el nombre. Revisa tu internet.'));
    } finally {
      this.busy.set(false);
    }
  }

  async removeOwn(code: string, label: string) {
    if (this.busy()) return;
    const alert = await this.alerts.create({
      header: 'Eliminar implemento',
      message: `Se eliminará "${label}". ¿Continuar?`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Eliminar', role: 'confirm' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'confirm') return;
    this.busy.set(true);
    this.ownError.set('');
    try {
      await this.own.remove(this.idOf(code));
      this.toggle(code, false);
    } catch (e) {
      // Si algún ejercicio propio lo usa, el servicio explica por qué no se puede.
      this.ownError.set(errorText(e, 'No se pudo eliminar. Revisa tu internet.'));
    } finally {
      this.busy.set(false);
    }
  }

  close() {
    return this.ctrl.dismiss(null, 'cancel');
  }

  async confirm() {
    if (this.saving()) return;
    this.saving.set(true);
    this.saveError.set('');
    try {
      await this.profiles.saveEquipment(this.place, this.sel());
    } catch (e) {
      // No se cierra como si estuviera guardado: la persona decide si reintenta o cancela.
      const code = (e as { code?: unknown } | null)?.code;
      this.saveError.set(
        code === '22023'
          ? 'Uno de los implementos propios marcados no es tuyo. Desmárcalo e inténtalo de nuevo.'
          : 'No se pudo guardar tu equipo. Revisa tu internet e inténtalo de nuevo.',
      );
      this.saving.set(false);
      return;
    }
    await this.ctrl.dismiss(this.sel(), 'confirm');
  }
}

function errorText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Abre la pregunta de equipo. Devuelve true si la persona confirmó. */
export async function askGear(modal: ModalController, place: string): Promise<boolean> {
  const m = await modal.create({
    component: GearModalComponent,
    componentProps: { place, sec: activeSection() },
    backdropDismiss: false,
    htmlAttributes: { 'aria-label': 'Tu equipo' },
  });
  await m.present();
  return (await m.onDidDismiss()).role === 'confirm';
}
