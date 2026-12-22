import { Component, computed, inject, signal } from '@angular/core';
import { quotaMessage } from '../../core/quota-error';
import { addIcons } from 'ionicons';
import { shieldCheckmarkOutline } from 'ionicons/icons';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonCard } from '@ionic/angular/ion-card';
import { IonCardContent } from '@ionic/angular/ion-card-content';
import { IonCardHeader } from '@ionic/angular/ion-card-header';
import { IonCardTitle } from '@ionic/angular/ion-card-title';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { AlertController } from '@ionic/angular/alert-controller';
import { ToastController } from '@ionic/angular/toast-controller';
import type { ViewDidEnter } from '@ionic/angular';
import { Router } from '@angular/router';

import { AccountService } from '../../core/account.service';
import { ConsentService } from '../../core/consent.service';
import { ReauthService } from '../../core/reauth.service';
import { MessageService } from '../../core/message.service';
import { DataService, type AuditEntry, type ImportResult } from '../../core/data.service';
import { ExerciseService } from '../../core/exercise.service';
import { ProfileService } from '../../core/profile.service';
import { ProgressionService } from '../../core/progression.service';
import {
  DEFAULT_LOAD_SETTINGS,
  LOAD_KIND_OPTIONS,
  formatLoad,
  parseLoad,
  unitSuffix,
  type LoadSettings,
} from '../../core/progression/load-units';
import { exerciseName } from '../../core/routine/exercise-names';
import { ExplainComponent } from '../workout/parts/explain.component';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { formatDay } from '../../shared/format';
import { DeleteAccountModalComponent } from '../../shared/delete-account-modal.component';
import { LoadSettingsModalComponent } from '../../shared/load-settings-modal.component';
import { TabBarComponent } from '../../shared/tab-bar.component';

const TABLE_LABEL: Record<string, string> = {
  set_logs: 'Serie',
  workout_logs: 'Entrenamiento',
  body_metrics: 'Peso corporal',
  body_measurements: 'Medición',
  exercise_load_settings: 'Configuración de carga',
  fitness_goals: 'Meta',
  load_recommendations: 'Recomendación',
  health_profiles: 'Cuestionario',
  profiles: 'Datos personales',
  exercise_clearances: 'Autorización de ejercicio',
  routine_publications: 'Rutina compartida',
  exercise_one_rm: '1RM',
};

const FIELD_LABEL: Record<string, string> = {
  weight_kg: 'peso (kg)',
  height_cm: 'estatura (cm)',
  birth_date: 'fecha de nacimiento',
};

/** Mis datos: datos personales, máquinas configuradas, exportar/importar e historial de cambios. */
@Component({
  selector: 'app-data',
  imports: [
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonContent,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonButton,
    IonIcon,
    ExplainComponent,
    SkeletonComponent,
    StateMessageComponent,
    LoadSettingsModalComponent,
    DeleteAccountModalComponent,
    TabBarComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tu" text="Volver"></ion-back-button></ion-buttons>
        <ion-title>Mis datos</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="4"></app-skeleton>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No se pudieron cargar tus datos"
            text="Revisa tu internet e inténtalo de nuevo."
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else {
          <ion-card class="pz-fill-section">
            <ion-card-header><ion-card-title>Datos personales</ion-card-title></ion-card-header>
            <ion-card-content>
              <p class="hint">Tu edad, peso y estatura ajustan tus precauciones y tu proteína.</p>
              <app-explain label="Más detalles">
                La edad ajusta las precauciones de tu rutina; el peso y la estatura, tu IMC (índice de masa corporal) y
                tu proteína diaria.
              </app-explain>
              <div class="pz-field">
                <label class="pz-label" for="d-birth">Fecha de nacimiento</label>
                <input
                  id="d-birth"
                  class="pz-input"
                  type="date"
                  [value]="birth()"
                  (change)="birth.set(text($any($event.target).value))"
                />
              </div>
              <div class="pair">
                <div class="pz-field">
                  <label class="pz-label" for="d-weight">Peso (kg)</label>
                  <input
                    id="d-weight"
                    class="pz-input"
                    inputmode="decimal"
                    [value]="weight()"
                    (input)="weight.set($any($event.target).value)"
                  />
                </div>
                <div class="pz-field">
                  <label class="pz-label" for="d-height">Estatura (cm)</label>
                  <input
                    id="d-height"
                    class="pz-input"
                    inputmode="decimal"
                    [value]="height()"
                    (input)="height.set($any($event.target).value)"
                  />
                </div>
              </div>
              <ion-button expand="block" [disabled]="busy()" (click)="savePersonal()">Guardar</ion-button>
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header><ion-card-title>Mis máquinas y cargas</ion-card-title></ion-card-header>
            <ion-card-content>
              <p class="hint">Unidad, salto y rango de cada ejercicio que configuraste.</p>
              <app-explain label="Más detalles">
                También puedes hacerlo durante el entrenamiento con "Ajustar kg / lb".
              </app-explain>
              @if (machines().length === 0) {
                <p class="soft">Sin configurar: se usan kilos y escritura libre.</p>
              }
              @for (m of machines(); track m.id) {
                <div class="item">
                  <p>
                    <strong>{{ m.name }}</strong>
                  </p>
                  <p class="small">{{ m.detail }}</p>
                  <div class="row">
                    <ion-button fill="outline" (click)="edit(m.id)">Editar</ion-button>
                    <ion-button fill="clear" (click)="reset(m.id)">Quitar configuración</ion-button>
                  </div>
                </div>
              }
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header><ion-card-title>Exportar</ion-card-title></ion-card-header>
            <ion-card-content>
              <p class="notice pz-fill-yellow">
                <ion-icon name="shield-checkmark-outline" aria-hidden="true"></ion-icon>
                <span>Tu copia incluye datos de salud: guárdala en un lugar seguro.</span>
              </p>
              <ion-button expand="block" [disabled]="busy()" (click)="exportJson()"
                >Descargar todo mi respaldo</ion-button
              >
              <ion-button expand="block" fill="outline" [disabled]="busy()" (click)="exportCsv()"
                >Descargar mis series (para planilla)</ion-button
              >
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header><ion-card-title>Importar entrenamientos</ion-card-title></ion-card-header>
            <ion-card-content>
              <p class="hint">Un respaldo .json o una planilla .csv.</p>
              <app-explain label="Más detalles">
                Los entrenamientos que ya existen no se duplican y los que traen datos inválidos se rechazan completos.
              </app-explain>
              <label class="file">
                <span>Elegir archivo</span>
                <input type="file" accept=".json,.csv,application/json,text/csv" (change)="importFile($event)" />
              </label>
              @if (importProgress()) {
                <p role="status">{{ importProgress() }}</p>
              }
              @if (importResult(); as r) {
                <p role="status" class="result pz-fill-mint">
                  <strong>{{ r.imported }}</strong> importados · {{ r.skipped_existing }} ya existían ·
                  {{ r.rejected.length }} rechazados.
                </p>
                @if (r.parseErrors.length || r.rejected.length) {
                  <ul>
                    @for (e of r.parseErrors.slice(0, 10); track e) {
                      <li>{{ e }}</li>
                    }
                    @for (e of r.rejected.slice(0, 10); track e.index) {
                      <li>
                        Entrenamiento {{ e.index }} ({{ e.started_at ? day(e.started_at) : 'sin fecha' }}):
                        {{ e.error }}
                      </li>
                    }
                  </ul>
                }
              }
            </ion-card-content>
          </ion-card>

          <ion-card>
            <ion-card-header><ion-card-title>Historial de modificaciones</ion-card-title></ion-card-header>
            <ion-card-content>
              <p class="hint">Aquí queda el valor anterior de cada registro corregido o borrado.</p>
              <app-explain label="Más detalles">
                El historial de entrenamiento no se puede reescribir sin dejar rastro.
              </app-explain>
              @if (audit().length === 0) {
                <p class="soft">Sin modificaciones registradas.</p>
              }
              @for (a of audit(); track a.id) {
                <p class="small audit">
                  <strong>{{ auditTitle(a) }}</strong>
                  <span>{{ when(a.changed_at) }}</span>
                  <span class="wide">{{ auditDetail(a) }}</span>
                </p>
              }
            </ion-card-content>
          </ion-card>

          <section class="danger" aria-labelledby="health-h">
            <h2 id="health-h">Permiso de salud</h2>
            <p class="hint">Borra tus datos de salud y la app te los vuelve a pedir.</p>
            <ion-button expand="block" fill="outline" color="danger" [disabled]="busy()" (click)="withdrawHealth()">{{
              busy() ? 'Retirando…' : 'Retirar permiso de salud'
            }}</ion-button>
          </section>

          <section class="danger" aria-labelledby="del-h">
            <h2 id="del-h">Eliminar mi cuenta</h2>
            <p class="hint">Borra tu cuenta y todos tus datos. No se puede deshacer.</p>
            <ion-button expand="block" fill="outline" color="danger" [disabled]="busy()" (click)="deleting.set(true)"
              >Eliminar mi cuenta</ion-button
            >
          </section>
        }
      </div>
    </ion-content>

    <app-delete-account-modal
      [open]="deleting()"
      [busy]="deletingBusy()"
      [error]="deleteError()"
      (confirmed)="deleteAccount($event)"
      (closed)="closeDelete()"
    ></app-delete-account-modal>

    <app-load-settings-modal
      [open]="editing() !== null"
      [exerciseName]="editingName()"
      [settings]="editingSettings()"
      [saving]="savingMachine()"
      (saved)="saveMachine($event)"
      (closed)="editing.set(null)"
    ></app-load-settings-modal>

    <app-tab-bar active="tu"></app-tab-bar>
  `,
  styles: `
    ion-card {
      margin: var(--pz-space-3) 0 var(--pz-space-4);
    }
    ion-button {
      margin-top: 10px;
    }
    .pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--pz-space-3);
    }
    @media (max-width: 260px) {
      .pair {
        grid-template-columns: 1fr;
      }
    }
    .soft {
      margin: var(--pz-space-2) 0 0;
      color: var(--pz-text-2);
    }
    .item {
      margin-top: var(--pz-space-3);
      padding: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
    }
    .item p {
      margin: 2px 0;
    }
    .item strong {
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      letter-spacing: 0.03em;
      text-transform: uppercase;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
    }
    .small {
      font-size: var(--pz-text-sm);
    }
    /* Zona de peligro: al final y aparte de las acciones habituales. */
    .danger {
      margin: var(--pz-space-7) 0 var(--pz-space-4);
      padding-top: var(--pz-space-4);
      border-top: var(--pz-border-control) dashed var(--pz-line);
    }
    .danger h2 {
      margin: 0 0 var(--pz-space-2);
      font-size: 1.4rem;
      color: var(--pz-danger);
    }
    /* Aviso suave (amarillo) con ícono y texto: la copia lleva datos de salud. */
    .notice {
      display: flex;
      align-items: flex-start;
      gap: var(--pz-space-2);
      margin: 0 0 var(--pz-space-2);
      padding: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
    }
    .notice ion-icon {
      flex: none;
      margin-top: 2px;
      font-size: 1.4rem;
    }
    .result {
      margin: var(--pz-space-3) 0 var(--pz-space-2);
      padding: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
    }
    .file {
      display: block;
      margin-top: var(--pz-space-2);
    }
    .file span {
      display: block;
      font-weight: 700;
      margin-bottom: var(--pz-space-2);
    }
    .file input {
      width: 100%;
      min-height: var(--pz-target);
      color: var(--pz-text);
      font: inherit;
      font-size: var(--pz-text-md);
    }
    .file input::file-selector-button {
      min-height: var(--pz-target);
      margin-right: var(--pz-space-3);
      padding: 0 var(--pz-space-4);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      background: var(--pz-section);
      box-shadow: var(--pz-shadow-btn);
      color: var(--pz-ink);
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      cursor: pointer;
    }
    ul {
      padding-left: 18px;
      font-size: var(--pz-text-sm);
    }
    .audit {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 2px 8px;
      margin: 0 0 var(--pz-space-2);
      padding-bottom: var(--pz-space-2);
      border-bottom: var(--pz-border-control) dashed var(--pz-line);
    }
    .audit .wide {
      grid-column: 1 / -1;
      overflow-wrap: anywhere;
    }
  `,
})
export class DataPage implements ViewDidEnter {
  private readonly data = inject(DataService);
  private readonly profiles = inject(ProfileService);
  private readonly progression = inject(ProgressionService);
  private readonly catalog = inject(ExerciseService);
  private readonly toasts = inject(ToastController);
  private readonly alerts = inject(AlertController);
  private readonly account = inject(AccountService);
  private readonly reauth = inject(ReauthService);
  private readonly consent = inject(ConsentService);
  private readonly messages = inject(MessageService);
  private readonly router = inject(Router);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly birth = signal('');
  readonly weight = signal<string | number>('');
  readonly height = signal<string | number>('');
  readonly settings = signal<Map<string, LoadSettings>>(new Map());
  readonly editing = signal<string | null>(null);
  readonly importResult = signal<ImportResult | null>(null);
  readonly importProgress = signal('');
  readonly audit = signal<AuditEntry[]>([]);
  readonly deleting = signal(false);
  readonly deletingBusy = signal(false);
  readonly deleteError = signal('');

  constructor() {
    addIcons({ shieldCheckmarkOutline });
  }

  readonly machines = computed(() =>
    [...this.settings()].map(([id, s]) => ({
      id,
      name: this.nameOf(id) + (s.machineName ? ` · ${s.machineName}` : ''),
      detail: [
        `Unidad: ${unitSuffix(s.unit, s.unitLabel)}`,
        `tipo: ${(LOAD_KIND_OPTIONS.find((k) => k.value === s.kind)?.label ?? s.kind).toLowerCase()}`,
        s.minIncrement !== null ? `sube de a ${s.minIncrement}` : 'sin salto definido',
        s.scaleMin !== null || s.scaleMax !== null
          ? `rango: ${s.scaleMin ?? '–'} a ${s.scaleMax ?? '–'}`
          : 'sin rango definido',
        s.startLoad !== null ? `inicial: ${formatLoad(s.startLoad, s.unit, s.unitLabel)}` : 'sin carga inicial',
      ].join(' · '),
    })),
  );
  readonly editingName = computed(() => (this.editing() ? this.nameOf(this.editing()!) : ''));
  readonly editingSettings = computed(() => this.settings().get(this.editing() ?? '') ?? DEFAULT_LOAD_SETTINGS);

  ionViewDidEnter() {
    void this.load();
  }

  async load() {
    this.error.set('');
    this.loading.set(true);
    try {
      await Promise.all([this.profiles.load(true), this.catalog.ensureLoaded()]);
      const p = this.profiles.profile();
      this.birth.set(p?.birth_date ?? '');
      this.weight.set(
        typeof p?.weight_kg === 'number' || typeof p?.weight_kg === 'string'
          ? String(p.weight_kg).replace('.', ',')
          : '',
      );
      this.height.set(
        typeof p?.height_cm === 'number' || typeof p?.height_cm === 'string'
          ? String(p.height_cm).replace('.', ',')
          : '',
      );
      const [settings, audit] = await Promise.all([this.progression.loadSettings(), this.data.audit().catch(() => [])]);
      this.settings.set(settings);
      this.audit.set(audit);
    } catch {
      this.error.set('No se pudieron cargar tus datos. Revisa tu internet.');
    } finally {
      this.loading.set(false);
    }
  }

  async savePersonal() {
    const weight = this.weight() === '' ? null : parseLoad(this.weight());
    const height = this.height() === '' ? null : parseLoad(this.height());
    if (
      (this.weight() !== '' && (weight === null || weight < 20 || weight > 400)) ||
      (this.height() !== '' && (height === null || height < 80 || height > 250))
    ) {
      await this.toast('Revisa el peso (20 a 400 kg) y la estatura (80 a 250 cm).', 'warning');
      return;
    }
    if (this.birth() && this.birth() > new Date().toLocaleDateString('en-CA')) {
      await this.toast('La fecha de nacimiento no puede ser futura.', 'warning');
      return;
    }
    this.busy.set(true);
    try {
      await this.profiles.savePersonal({ birth_date: this.birth() || null, weight_kg: weight, height_cm: height });
      this.audit.set(await this.data.audit().catch(() => []));
      await this.toast('Datos guardados.');
    } catch {
      await this.toast('No se pudieron guardar los datos.', 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  edit(id: string) {
    this.editing.set(id);
  }

  readonly savingMachine = signal(false);

  async saveMachine(s: LoadSettings) {
    const id = this.editing();
    if (!id || this.savingMachine()) return;
    this.savingMachine.set(true);
    try {
      await this.progression.saveSettings(id, s);
      this.settings.update((m) => new Map(m).set(id, s));
      this.editing.set(null);
      await this.toast('Configuración guardada. Tu historial no cambió.');
    } catch {
      await this.toast('No se pudo guardar la configuración.', 'warning');
    } finally {
      this.savingMachine.set(false);
    }
  }

  async reset(id: string) {
    if (
      !(await this.confirm(
        'Quitar la configuración',
        'Volverá a usar kilos y escritura libre, sin salto ni rango. Tu historial no cambia.',
        'Quitar',
      ))
    )
      return;
    try {
      await this.progression.resetSettings(id);
      this.settings.update((m) => {
        const next = new Map(m);
        next.delete(id);
        return next;
      });
    } catch {
      await this.toast('No se pudo quitar la configuración.', 'warning');
    }
  }

  async exportJson() {
    await this.export(async () =>
      this.data.download(this.fileName('json'), await this.data.exportJson(), 'application/json'),
    );
  }

  async exportCsv() {
    await this.export(async () =>
      this.data.download(this.fileName('csv'), '﻿' + (await this.data.exportCsv()), 'text/csv;charset=utf-8'),
    );
  }

  private async export(run: () => Promise<void>) {
    // El archivo queda en el teléfono sin protección: se avisa antes de descargar.
    if (
      !(await this.confirm(
        'Descargar mis datos',
        'El archivo incluye tus datos de salud y queda sin protección en este teléfono. Guárdalo en un lugar seguro.',
        'Continuar',
      ))
    )
      return;
    this.busy.set(true);
    try {
      await run();
    } catch {
      await this.toast('No se pudo exportar. Revisa tu internet.', 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  closeDelete() {
    if (this.deletingBusy()) return;
    this.deleting.set(false);
    this.deleteError.set('');
  }

  async deleteAccount(password: string) {
    if (this.deletingBusy()) return;
    this.deletingBusy.set(true);
    this.deleteError.set('');
    try {
      // VULN-004: antes de borrar se vuelve a verificar la contraseña. Un fallo de red no cuenta como "incorrecta".
      let verified: boolean;
      try {
        verified = await this.reauth.verifyPassword(password);
      } catch {
        this.deleteError.set('No se pudo verificar. Revisa tu internet.');
        return;
      }
      if (!verified) {
        this.deleteError.set('Contraseña incorrecta.');
        return;
      }
      await this.account.deleteAccount();
    } catch {
      this.deleteError.set('No se pudo eliminar tu cuenta. Revisa tu internet e inténtalo de nuevo.');
      return;
    } finally {
      this.deletingBusy.set(false);
    }
    this.deleting.set(false);
    this.profiles.reset();
    this.messages.reset();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
    await this.toast('Tu cuenta y tus datos se eliminaron.');
  }

  /** Retira el permiso de datos de salud: se borran en el servidor y la app vuelve a pedirlos. */
  async withdrawHealth() {
    if (this.busy()) return;
    if (
      !(await this.confirm(
        'Retirar permiso de salud',
        'Se borrarán tus lesiones, condiciones, embarazo, notas médicas y molestias anotadas. Se conservan tu cuenta, tus rutinas y tus entrenamientos. Para seguir, la app te pedirá tus datos de salud otra vez.',
        'Retirar permiso',
      ))
    )
      return;
    this.busy.set(true);
    try {
      await this.consent.withdrawHealthConsent();
    } catch {
      await this.toast('No se pudo retirar. Revisa tu internet.', 'warning');
      return;
    } finally {
      this.busy.set(false);
    }
    await this.router.navigateByUrl('/onboarding', { replaceUrl: true });
  }

  async importFile(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    // La importación se envía en lotes: el tope de 5 MB es por lote, no por archivo.
    if (file.size > 100_000_000) {
      await this.toast('El archivo es demasiado grande (máximo 100 MB).', 'warning');
      return;
    }
    if (
      !(await this.confirm(
        'Importar entrenamientos',
        `Se agregarán a tu historial los entrenamientos de «${file.name}». No se puede deshacer en bloque.`,
        'Importar',
      ))
    )
      return;
    this.busy.set(true);
    this.importResult.set(null);
    try {
      this.importResult.set(
        await this.data.importFile(file.name, await file.text(), (done, total) =>
          this.importProgress.set(`Importando… ${done} de ${total}`),
        ),
      );
    } catch (e) {
      await this.toast(quotaMessage(e) ?? 'No se pudo importar el archivo.', 'warning');
    } finally {
      this.importProgress.set('');
      this.busy.set(false);
    }
  }

  /** Pide confirmar una acción que cambia datos, explicando la consecuencia. */
  private async confirm(header: string, message: string, ok: string): Promise<boolean> {
    const alert = await this.alerts.create({
      header,
      message,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: ok, role: 'confirm' },
      ],
    });
    await alert.present();
    return (await alert.onDidDismiss()).role === 'confirm';
  }

  private fileName(ext: string): string {
    return `dinovance-gym-${new Date().toLocaleDateString('en-CA')}.${ext}`;
  }

  private nameOf(id: string): string {
    const ex = this.catalog.byId().get(id);
    return ex ? exerciseName(ex) : id;
  }

  auditTitle(a: AuditEntry): string {
    const name = TABLE_LABEL[a.table_name] ?? a.table_name;
    if (a.action === 'DELETE') return `${name} borrado`;
    if (a.action === 'INSERT') {
      if (a.table_name === 'exercise_clearances') return `${name} autorizada`;
      if (a.table_name === 'routine_publications') return `${name} publicada`;
      return `${name} creado`;
    }
    return `${name} modificado`;
  }

  /** Campos que cambiaron, con su valor anterior y el nuevo. */
  auditDetail(a: AuditEntry): string {
    if (a.action === 'DELETE' || !a.new_data) return 'Se conserva una copia del registro borrado.';
    if (a.action === 'INSERT') return 'Registro nuevo.';
    const skip = new Set(['updated_at', 'created_at']);
    const changes = Object.keys(a.new_data)
      .filter((k) => !skip.has(k) && JSON.stringify(a.old_data[k]) !== JSON.stringify(a.new_data![k]))
      .map(
        (k) =>
          `${FIELD_LABEL[k] ?? k.replace(/_/g, ' ')}: ${this.short(a.old_data[k])} a ${this.short(a.new_data![k])}`,
      );
    return changes.slice(0, 4).join(' · ') || 'Sin cambios visibles.';
  }

  private short(v: unknown): string {
    if (v === null || v === undefined) return 'vacío';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return s.length > 40 ? s.slice(0, 40) + '…' : s;
  }

  day = (iso: string) => formatDay(iso, true);
  text = (v: unknown): string => (typeof v === 'string' ? v : '');
  when = (iso: string) => new Date(iso).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' });

  private toast(message: string, tone: 'success' | 'warning' = 'success') {
    return presentFeedbackToast(this.toasts, message, tone);
  }
}
