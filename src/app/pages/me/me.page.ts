import { Component, ElementRef, computed, inject, signal, type OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AlertController } from '@ionic/angular/alert-controller';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ModalController } from '@ionic/angular/modal-controller';
import { ToastController } from '@ionic/angular/toast-controller';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  barbellOutline,
  chatbubbleEllipsesOutline,
  chevronForwardOutline,
  folderOpenOutline,
  heartOutline,
  logOutOutline,
  personOutline,
  schoolOutline,
} from 'ionicons/icons';

import { AuthService } from '../../core/auth.service';
import { ExerciseService } from '../../core/exercise.service';
import { MessageService } from '../../core/message.service';
import { PLACE_OPTIONS, labelOf } from '../../core/models';
import { OwnExerciseService } from '../../core/own-exercise.service';
import { ProfileService } from '../../core/profile.service';
import type { EffortScale } from '../../core/training/effort-scale';
import { TermHelpComponent } from '../../shared/term-help.component';
import { TrainingModeService } from '../../core/training-mode.service';
import { TRAINING_MODES, TRAINING_MODE_LABELS, type TrainingMode } from '../../core/training/training-mode';
import { WorkoutService } from '../../core/workout.service';
import { count } from '../../shared/plural';
import { goalLabel } from '../../shared/goal-label';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { askGear } from '../../shared/gear-modal.component';
import { TabBarComponent } from '../../shared/tab-bar.component';

interface MeLink {
  url: string;
  icon: string;
  title: string;
  detail: string;
  badge?: boolean;
}

interface ModeChoice {
  value: TrainingMode;
  label: string;
  detail: string;
}

interface MeGroup {
  title: string;
  links: readonly MeLink[];
}

/** Pestaña "Tú": tu nombre y tu objetivo arriba y, debajo, tus ajustes agrupados por tema. */
@Component({
  selector: 'app-me',
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonContent, IonIcon, TabBarComponent, TermHelpComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Tú</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="page">
        <section class="who pz-fill-section pz-sticker" aria-labelledby="me-name">
          <h1 id="me-name">{{ firstName() || 'Tu cuenta' }}</h1>
          @if (goal()) {
            <p class="goal">
              Tu objetivo: <strong>{{ goal() }}</strong>
            </p>
          }
        </section>

        <section class="grp" aria-labelledby="g-perfil">
          <h2 id="g-perfil">Tu perfil y objetivo</h2>
          <div class="rows">
            <a class="row" routerLink="/perfil">
              <span class="ico" aria-hidden="true"><ion-icon name="person-outline"></ion-icon></span>
              <span class="txt"
                ><span class="t">Mi perfil</span><span class="d">Tus respuestas, objetivo y salud</span></span
              >
              <ion-icon name="chevron-forward-outline" class="chev" aria-hidden="true"></ion-icon>
            </a>
          </div>
        </section>

        <section class="grp" aria-labelledby="g-equipo">
          <h2 id="g-equipo">Tu equipo</h2>
          <div class="rows">
            <button type="button" class="row" (click)="openGear()">
              <span class="ico" aria-hidden="true"><ion-icon name="barbell-outline"></ion-icon></span>
              <span class="txt"
                ><span class="t">Equipo de entrenamiento</span><span class="d">{{ gearDetail() }}</span></span
              >
              <ion-icon name="chevron-forward-outline" class="chev" aria-hidden="true"></ion-icon>
            </button>
          </div>
        </section>

        <section class="grp" aria-labelledby="g-propios">
          <h2 id="g-propios">Tus ejercicios</h2>
          <div class="rows">
            <a class="row" routerLink="/ejercicios-propios">
              <span class="ico" aria-hidden="true"><ion-icon name="add-circle-outline"></ion-icon></span>
              <span class="txt"
                ><span class="t">Mis ejercicios</span><span class="d">{{ ownDetail() }}</span></span
              >
              <ion-icon name="chevron-forward-outline" class="chev" aria-hidden="true"></ion-icon>
            </a>
          </div>
        </section>

        <section class="grp" aria-labelledby="g-modo">
          <h2 id="g-modo">Modo de entrenamiento</h2>
          <fieldset class="modes" [disabled]="!tm.loaded() || savingMode()">
            <legend class="pz-sr-only">Modo de entrenamiento</legend>
            @for (m of modeChoices; track m.value) {
              <label class="mode" [class.on]="m.value === shownMode()">
                <input
                  type="radio"
                  name="training-mode"
                  [value]="m.value"
                  [checked]="m.value === shownMode()"
                  (change)="chooseMode(m.value)"
                />
                <span class="t">{{ m.label }}</span>
                <span class="d">{{ m.detail }}</span>
              </label>
            }
          </fieldset>
          <p class="hint">Cambiar de modo no borra ni modifica tus rutinas, tu historial ni tus datos.</p>
        </section>

        <section class="grp" aria-labelledby="g-esfuerzo">
          <h2 id="g-esfuerzo">Cómo medir el esfuerzo</h2>
          <p class="hint">
            Después de cada serie anotas qué tan cerca del límite quedaste. Elige la forma que te resulte más natural:
            es lo mismo contado al revés.
          </p>
          <fieldset class="modes" [disabled]="!tm.loaded() || savingScale()">
            <legend class="pz-sr-only">Cómo medir el esfuerzo</legend>
            @for (c of scaleChoices; track c.value) {
              <label class="mode" [class.on]="c.value === shownScale()">
                <input
                  type="radio"
                  name="effort-scale"
                  [value]="c.value"
                  [checked]="c.value === shownScale()"
                  (change)="chooseScale(c.value)"
                />
                <span class="t">{{ c.label }}</span>
                <span class="d">{{ c.detail }}</span>
              </label>
            }
          </fieldset>
          <app-term-help term="rir"></app-term-help>
          <app-term-help term="rpe"></app-term-help>
        </section>

        @for (g of groups; track g.title) {
          <section class="grp" [attr.aria-labelledby]="'g-' + $index">
            <h2 [id]="'g-' + $index">{{ g.title }}</h2>
            <div class="rows">
              @for (l of g.links; track l.url) {
                <a class="row" [routerLink]="l.url">
                  <span class="ico" aria-hidden="true"><ion-icon [name]="l.icon"></ion-icon></span>
                  <span class="txt">
                    <span class="t">{{ l.title }}</span>
                    <span class="d">{{
                      l.badge && msgs.unread() > 0
                        ? msgs.unread() + (msgs.unread() === 1 ? ' mensaje sin leer' : ' mensajes sin leer')
                        : l.detail
                    }}</span>
                  </span>
                  @if (l.badge && msgs.unread() > 0) {
                    <span class="count" aria-hidden="true">{{ msgs.unread() > 9 ? '9+' : msgs.unread() }}</span>
                  }
                  <ion-icon name="chevron-forward-outline" class="chev" aria-hidden="true"></ion-icon>
                </a>
              }
            </div>
          </section>
        }

        <section class="grp out" aria-label="Sesión">
          <div class="rows">
            <button type="button" class="row" (click)="logout()">
              <span class="ico" aria-hidden="true"><ion-icon name="log-out-outline"></ion-icon></span>
              <span class="txt"
                ><span class="t">Cerrar sesión</span><span class="d">Salir de tu cuenta aquí</span></span
              >
            </button>
          </div>
        </section>
      </div>
    </ion-content>

    <app-tab-bar active="tu"></app-tab-bar>
  `,
  styles: `
    /* Tarjeta protagonista: nombre grande sobre lavanda y el objetivo en una etiqueta. */
    .who {
      margin: var(--pz-space-2) 0 var(--pz-space-4);
      padding: var(--pz-space-4);
    }
    .who h1 {
      margin: var(--pz-space-2) 0 var(--pz-space-1);
      font-size: var(--pz-display-3);
      line-height: 1;
      overflow-wrap: anywhere;
    }
    .goal {
      margin: var(--pz-space-2) 0 0;
      font-size: var(--pz-text-md);
      color: var(--pz-text-2);
    }
    .goal strong {
      color: var(--pz-text);
    }
    .grp {
      margin-top: var(--pz-space-4);
    }
    .grp h2 {
      margin: 0 0 var(--pz-space-2);
      font-size: 1.4rem;
    }
    /* Selector de modo: dos tarjetas con radio nativo (flechas del teclado y lectores de pantalla sin código extra). */
    .modes {
      display: grid;
      gap: var(--pz-space-2);
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    .mode {
      position: relative;
      display: flex;
      flex-direction: column;
      min-height: 64px;
      box-sizing: border-box;
      padding: var(--pz-space-3) var(--pz-space-4);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      color: var(--pz-text);
      cursor: pointer;
    }
    .mode.on {
      border: var(--pz-border-card) solid var(--pz-ink);
      background: var(--pz-section);
      color: var(--pz-ink);
      box-shadow: var(--pz-shadow-btn);
    }
    .mode.on .d {
      color: var(--pz-ink-2);
    }
    .mode input:focus-visible {
      outline: 0;
    }
    .mode input {
      position: absolute;
      opacity: 0;
      inset: 0;
      margin: 0;
      cursor: pointer;
    }
    .mode:has(input:focus-visible) {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 2px;
    }
    .modes:disabled .mode {
      opacity: 0.6;
      cursor: default;
    }
    .hint {
      margin: var(--pz-space-2) 0 0;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .grp.out {
      margin-top: var(--pz-space-5);
    }
    .rows {
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
      overflow: hidden;
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--pz-space-3);
      width: 100%;
      min-height: 64px;
      box-sizing: border-box;
      padding: var(--pz-space-2) var(--pz-space-4);
      border: 0;
      border-top: var(--pz-border-control) dashed var(--pz-line);
      background: transparent;
      color: var(--pz-text);
      font: inherit;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
    }
    .row:first-child {
      border-top: 0;
    }
    .row:active {
      background: var(--pz-section);
      color: var(--pz-ink);
    }
    /* Icono en una mancha del color de la sección, con borde de tinta. */
    .ico {
      flex: none;
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      box-sizing: border-box;
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-section);
      color: var(--pz-ink);
      font-size: 1.5rem;
    }
    .out .ico {
      background: var(--pz-danger-fill);
    }
    .txt {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .t {
      font-size: var(--pz-text-md);
      font-weight: 700;
    }
    .d {
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .chev {
      flex: none;
      font-size: 1.2rem;
      color: var(--pz-text-2);
    }
    .count {
      flex: none;
      min-width: 28px;
      padding: 2px 8px;
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-danger-fill);
      color: var(--pz-ink);
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      text-align: center;
    }
    @media (max-width: 260px) {
      .row {
        padding-inline: var(--pz-space-2);
        gap: var(--pz-space-2);
      }
      .ico {
        width: 36px;
        height: 36px;
        font-size: 1.2rem;
      }
    }
  `,
})
export class MePage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly profiles = inject(ProfileService);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertController);
  private readonly modals = inject(ModalController);
  private readonly workouts = inject(WorkoutService);
  private readonly toasts = inject(ToastController);
  private readonly catalog = inject(ExerciseService);
  private readonly own = inject(OwnExerciseService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly tm = inject(TrainingModeService);
  readonly msgs = inject(MessageService);

  readonly groups: readonly MeGroup[] = [
    {
      title: 'Entrenar en pareja',
      links: [{ url: '/pareja', icon: 'heart-outline', title: 'Mi pareja', detail: 'Compartir rutina y comparar' }],
    },
    {
      title: 'Mensajes',
      links: [
        {
          url: '/mensajes',
          icon: 'chatbubble-ellipses-outline',
          title: 'Mensajes',
          detail: 'Avisos y recomendaciones',
          badge: true,
        },
      ],
    },
    {
      title: 'Tus datos',
      links: [
        {
          url: '/mis-datos',
          icon: 'folder-open-outline',
          title: 'Mis datos',
          detail: 'Descargar, importar o borrar',
        },
      ],
    },
    {
      title: 'Cómo funciona la app',
      links: [
        { url: '/glosario', icon: 'school-outline', title: 'Glosario', detail: 'Qué significa cada palabra técnica' },
        { url: '/ciencia', icon: 'school-outline', title: 'La ciencia', detail: 'Estudios detrás de tu rutina' },
      ],
    },
  ];

  readonly modeChoices: readonly ModeChoice[] = TRAINING_MODES.map((value) => ({
    value,
    label: TRAINING_MODE_LABELS[value],
    detail:
      value === 'basico'
        ? 'Lo esencial: series, repeticiones, peso y cómo te sentiste. Sin siglas ni cifras técnicas.'
        : 'Todo el detalle: repeticiones en reserva (RIR y RPE), fuerza estimada (1RM), volumen por músculo e informe completo.',
  }));
  /** Modo elegido mientras se guarda (null = el del perfil). Si falla, vuelve al del perfil. */
  private readonly pendingMode = signal<TrainingMode | null>(null);
  readonly shownMode = computed(() => this.pendingMode() ?? this.tm.mode());
  readonly savingMode = computed(() => this.pendingMode() !== null);

  readonly scaleChoices: readonly { value: EffortScale; label: string; detail: string }[] = [
    { value: 'rir', label: 'RIR', detail: 'Cuántas repeticiones te quedaban en el tanque. 0 = no podías más.' },
    { value: 'rpe', label: 'RPE', detail: 'Qué tan duro fue, del 1 al 10. 10 = no podías más.' },
  ];
  private readonly pendingScale = signal<EffortScale | null>(null);
  readonly shownScale = computed(() => this.pendingScale() ?? this.profiles.health()?.effort_scale ?? 'rir');
  readonly savingScale = computed(() => this.pendingScale() !== null);

  async chooseScale(scale: EffortScale) {
    if (this.savingScale() || scale === this.shownScale()) return;
    this.pendingScale.set(scale);
    try {
      await this.profiles.setEffortScale(scale);
      this.pendingScale.set(null);
      await presentFeedbackToast(this.toasts, `Ahora medirás el esfuerzo con ${scale.toUpperCase()}.`);
    } catch {
      this.pendingScale.set(null);
      for (const r of this.host.nativeElement.querySelectorAll<HTMLInputElement>('input[name="effort-scale"]')) {
        r.checked = r.value === this.shownScale();
      }
      await presentFeedbackToast(this.toasts, 'No pudimos cambiarlo. Inténtalo de nuevo.', 'warning');
    }
  }

  /** Cuántos ejercicios propios tengo (los de mi pareja no cuentan). */
  readonly ownDetail = computed(() => {
    const n = this.own.mine().length;
    return n > 0 ? count(n, 'ejercicio propio', 'ejercicios propios') : 'Crea los que no están en el catálogo';
  });

  readonly goal = computed(() => goalLabel(this.profiles.health()?.goal));
  readonly places = computed(() => this.profiles.health()?.places ?? []);
  readonly gearDetail = computed(() => {
    const p = this.places();
    if (p.length === 0) return 'Lo que tienes para entrenar';
    return p
      .map((v) => {
        const l = labelOf(PLACE_OPTIONS, v);
        const t = l === v ? v.replace(/_/g, ' ') : l;
        return t.charAt(0).toUpperCase() + t.slice(1);
      })
      .join(' · ');
  });

  constructor() {
    addIcons({
      addCircleOutline,
      personOutline,
      heartOutline,
      barbellOutline,
      chatbubbleEllipsesOutline,
      folderOpenOutline,
      schoolOutline,
      logOutOutline,
      chevronForwardOutline,
    });
  }

  ngOnInit() {
    void this.msgs.refresh();
    // El conteo de ejercicios propios sale del catálogo; si no carga, queda el texto de invitación.
    void this.catalog.ensureLoaded().catch(() => undefined);
  }

  firstName(): string {
    const name = this.profiles.profile()?.full_name?.trim();
    return name ? name.split(/\s+/)[0] : '';
  }

  /** Cambia el modo: solo toca esa preferencia, nunca las rutinas ni el historial. Si falla, vuelve al anterior. */
  async chooseMode(mode: TrainingMode) {
    if (this.savingMode() || mode === this.tm.mode()) return;
    this.pendingMode.set(mode);
    try {
      await this.tm.setMode(mode);
      this.pendingMode.set(null);
      await presentFeedbackToast(this.toasts, `Modo ${TRAINING_MODE_LABELS[mode].toLowerCase()} activado.`);
    } catch {
      this.pendingMode.set(null);
      this.syncRadios();
      await presentFeedbackToast(this.toasts, 'No pudimos cambiar el modo. Inténtalo de nuevo.', 'warning');
    }
  }

  /** El radio que tocó la persona queda marcado por el navegador aunque el cambio falle: se devuelve al modo real. */
  private syncRadios() {
    const shown = this.tm.mode();
    for (const r of this.host.nativeElement.querySelectorAll<HTMLInputElement>('input[name="training-mode"]')) {
      r.checked = r.value === shown;
    }
  }

  /** Abre el equipo del lugar de entrenamiento; con varios lugares, primero pregunta cuál. */
  async openGear() {
    const places = this.places();
    if (places.length === 0) {
      await this.router.navigateByUrl('/perfil');
      return;
    }
    let place = places[0];
    if (places.length > 1) {
      const alert = await this.alerts.create({
        header: '¿De qué lugar?',
        inputs: places.map((v, i) => ({
          type: 'radio' as const,
          label: labelOf(PLACE_OPTIONS, v),
          value: v,
          checked: i === 0,
        })),
        buttons: [
          { text: 'Cancelar', role: 'cancel' },
          { text: 'Elegir', role: 'confirm' },
        ],
      });
      await alert.present();
      const res = await alert.onDidDismiss();
      if (res.role !== 'confirm' || !res.data?.values) return;
      place = res.data.values as string;
    }
    await askGear(this.modals, place);
  }

  async logout() {
    const pending = this.workouts.pendingCount();
    if (pending > 0) {
      const choice = await this.askLogoutWithPending(pending);
      if (choice === 'cancel') return;
      if (choice === 'discard') {
        if (!(await this.confirmDiscard(pending))) return;
        this.workouts.discardPending();
      }
    } else if (!(await this.confirmLogout())) {
      return;
    }
    await this.auth.signOut();
    this.profiles.reset();
    this.msgs.reset();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  private async confirmLogout(): Promise<boolean> {
    const alert = await this.alerts.create({
      header: 'Cerrar sesión',
      message: '¿Quieres salir de tu cuenta en este dispositivo?',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Salir', role: 'confirm' },
      ],
    });
    await alert.present();
    return (await alert.onDidDismiss()).role === 'confirm';
  }

  /** Con entrenamientos sin enviar: seguir (quedan guardados), cancelar o descartarlos. */
  private async askLogoutWithPending(n: number): Promise<'logout' | 'discard' | 'cancel'> {
    const alert = await this.alerts.create({
      header: 'Cerrar sesión',
      message: `Tienes ${count(n, 'entrenamiento', 'entrenamientos')} sin enviar. Si cierras sesión quedarán guardados en este teléfono hasta que vuelvas a entrar.`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Cerrar sesión', role: 'confirm' },
        { text: 'Descartarlos y cerrar sesión', role: 'destructive' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'confirm' ? 'logout' : role === 'destructive' ? 'discard' : 'cancel';
  }

  private async confirmDiscard(n: number): Promise<boolean> {
    const alert = await this.alerts.create({
      header: '¿Descartar entrenamientos?',
      message: `Se borrarán ${count(n, 'entrenamiento', 'entrenamientos')} de este teléfono y no se podrán recuperar.`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Descartar', role: 'destructive' },
      ],
    });
    await alert.present();
    return (await alert.onDidDismiss()).role === 'destructive';
  }
}
