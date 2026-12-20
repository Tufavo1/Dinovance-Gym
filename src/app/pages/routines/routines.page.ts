import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { addIcons } from 'ionicons';
import { createOutline, peopleOutline, shareSocialOutline } from 'ionicons/icons';
import { HeaderActionsComponent } from '../../shared/header-actions.component';
import { AlertController } from '@ionic/angular/alert-controller';
import { ModalController } from '@ionic/angular/modal-controller';
import { IonButton } from '@ionic/angular/ion-button';
import { IonContent } from '@ionic/angular/ion-content';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonRefresher } from '@ionic/angular/ion-refresher';
import { IonRefresherContent } from '@ionic/angular/ion-refresher-content';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ToastController } from '@ionic/angular/toast-controller';
import type { RefresherCustomEvent, ViewDidEnter } from '@ionic/angular';

import { PLACE_OPTIONS, labelOf } from '../../core/models';
import { isAccessDenied } from '../../core/postgrest-failure';
import { RoutineService, type RoutineSummary } from '../../core/routine.service';
import { RoutineLibraryService, toLibraryError, type PublishedRoutine } from '../../core/routine-library.service';
import { formatDay } from '../../shared/format';
import { goalLabel } from '../../shared/goal-label';
import { askPublish } from '../../shared/publish-sheet.component';
import { TemplateCardsComponent } from '../../shared/template-cards.component';
import { PlanSwitcherComponent } from '../../shared/plan-switcher.component';
import { plural } from '../../shared/plural';
import { requestErrorText } from '../../shared/request-feedback';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { StateMessageComponent } from '../../shared/state-message.component';
import { TabBarComponent } from '../../shared/tab-bar.component';

/** Historial: todas las rutinas que la persona ha generado (solo las suyas, por RLS). */
@Component({
  selector: 'app-routines',
  imports: [
    RouterLink,
    IonButtons,
    IonIcon,
    HeaderActionsComponent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButton,
    IonRefresher,
    IonRefresherContent,
    TabBarComponent,
    TemplateCardsComponent,
    PlanSwitcherComponent,
    SkeletonComponent,
    StateMessageComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Mis rutinas</ion-title>
        <ion-buttons slot="end"><app-header-actions></app-header-actions></ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <app-plan-switcher active="rutinas"></app-plan-switcher>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>

      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="3" label="Cargando tus rutinas"></app-skeleton>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No pudimos cargar tus rutinas"
            [text]="error()"
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else if (items().length === 0) {
          <app-state-message
            title="Aún no tienes rutinas"
            text="Cuando generes una, quedará guardada aquí."
            actionLabel="Generar mi rutina"
            (action)="generate()"
          >
            <ion-button expand="block" fill="outline" routerLink="/crear-rutina">
              <ion-icon slot="start" name="create-outline" aria-hidden="true"></ion-icon>Crear mi rutina a mano
            </ion-button>
          </app-state-message>
        } @else {
          <p class="hint">Elige una para usarla o verla.</p>
          <ul class="cards">
            @for (r of items(); track r.id) {
              <li class="card" [class.pz-fill-section]="r.is_active">
                <div class="top">
                  <h2 class="name">{{ r.name || goal(r.goal) }}</h2>
                  @if (r.is_active) {
                    <span class="pz-ribbon">Activa</span>
                  }
                </div>
                <p class="meta">{{ days(r) }} · {{ place(r.place) }}</p>
                <p class="meta">{{ goal(r.goal) }} · creada el {{ date(r.created_at) }}</p>
                <div class="actions">
                  @if (!r.is_active) {
                    <ion-button expand="block" [disabled]="busy()" (click)="use(r)">Usar esta rutina</ion-button>
                  }
                  <div class="row">
                    <ion-button
                      fill="outline"
                      [routerLink]="r.is_active ? '/rutina' : '/rutina/' + r.id"
                      [attr.aria-label]="'Ver ' + (r.name || goal(r.goal))"
                      >Ver</ion-button
                    >
                    <ion-button
                      fill="outline"
                      [routerLink]="['/editar-rutina', r.id]"
                      [attr.aria-label]="'Editar ' + (r.name || goal(r.goal))"
                      >Editar</ion-button
                    >
                    <ion-button
                      fill="outline"
                      [attr.aria-label]="'Compartir con todos ' + (r.name || goal(r.goal))"
                      (click)="share(r)"
                    >
                      <ion-icon slot="start" name="share-social-outline" aria-hidden="true"></ion-icon>Compartir con
                      todos
                    </ion-button>
                    @if (!r.is_active) {
                      <ion-button
                        fill="clear"
                        color="danger"
                        [disabled]="busy()"
                        [attr.aria-label]="'Eliminar ' + (r.name || goal(r.goal))"
                        (click)="remove(r)"
                        >Eliminar</ion-button
                      >
                    }
                  </div>
                </div>
              </li>
            }
          </ul>
          <ion-button expand="block" fill="outline" routerLink="/crear-rutina"
            ><ion-icon slot="start" name="create-outline" aria-hidden="true"></ion-icon>Crear mi rutina a
            mano</ion-button
          >
        }

        @if (!loading() && !error()) {
          @if (published().length) {
            <section class="pub" aria-labelledby="pub-title">
              <h2 id="pub-title">Compartidas con todos</h2>
              <ul>
                @for (p of published(); track p.id) {
                  <li>
                    <span>{{ p.name }}</span>
                    <ion-button
                      fill="outline"
                      color="danger"
                      [disabled]="busy()"
                      [attr.aria-label]="'Retirar la publicación ' + p.name"
                      (click)="unpublish(p)"
                      >Retirar publicación</ion-button
                    >
                  </li>
                }
              </ul>
            </section>
          }
          <app-template-cards></app-template-cards>
          <ion-button expand="block" fill="outline" routerLink="/comunidad">
            <ion-icon slot="start" name="people-outline" aria-hidden="true"></ion-icon>Rutinas de la comunidad
          </ion-button>
        }
      </div>
    </ion-content>

    <app-tab-bar active="plan"></app-tab-bar>
  `,
  styles: `
    .cards {
      list-style: none;
      margin: 0 0 var(--pz-space-3);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-3);
    }
    .card {
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-fill, var(--pz-surface));
      box-shadow: var(--pz-shadow);
    }
    .top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: var(--pz-space-3);
    }
    .name {
      margin: 0;
      padding: 0;
      font-size: var(--pz-display-1);
      line-height: 1.1;
    }
    .name::after {
      display: none;
    }
    .meta {
      margin: var(--pz-space-1) 0 0;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .actions {
      margin-top: var(--pz-space-3);
    }
    .actions ion-button {
      margin: 0;
    }
    .row {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
      margin-top: var(--pz-space-2);
    }
    .actions > ion-button + .row {
      margin-top: var(--pz-space-2);
    }
    .row ion-button {
      flex: 1;
      min-height: var(--pz-target);
    }
    .pub {
      margin: var(--pz-space-4) 0;
    }
    .pub h2 {
      margin: 0 0 var(--pz-space-2);
    }
    .pub ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--pz-space-2);
    }
    .pub li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--pz-space-2);
      flex-wrap: wrap;
    }
    .pub ion-button {
      margin: 0;
      min-height: var(--pz-target);
    }
  `,
})
export class RoutinesPage implements ViewDidEnter {
  private readonly routines = inject(RoutineService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly router = inject(Router);
  private readonly modals = inject(ModalController);
  private readonly library = inject(RoutineLibraryService);

  constructor() {
    addIcons({ createOutline, peopleOutline, shareSocialOutline });
  }

  readonly loading = signal(true);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly items = signal<RoutineSummary[]>([]);
  /** Mis rutinas que ya están compartidas con todos. */
  readonly published = signal<PublishedRoutine[]>([]);

  /** Se recarga cada vez que se entra (Ionic mantiene la página viva entre pestañas). */
  ionViewDidEnter() {
    void this.load();
  }

  async load() {
    this.error.set('');
    if (this.items().length === 0) this.loading.set(true);
    try {
      this.items.set(await this.routines.list());
      this.published.set(await this.library.mine().catch(() => []));
    } catch (error) {
      if (isAccessDenied(error)) this.items.set([]);
      this.error.set(requestErrorText(error));
    } finally {
      this.loading.set(false);
    }
  }

  async refresh(ev: RefresherCustomEvent) {
    await this.load();
    await ev.target.complete();
  }

  generate() {
    void this.router.navigateByUrl('/rutina');
  }

  async use(r: RoutineSummary) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.routines.activate(r.id);
      await presentFeedbackToast(this.toasts, 'Listo, esta es tu rutina actual.');
      await this.load();
    } catch (error) {
      await presentFeedbackToast(this.toasts, `No se pudo cambiar la rutina. ${requestErrorText(error)}`, 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  /** Hoja de publicación: la persona elige qué datos mostrar; todo parte desmarcado. */
  async share(r: RoutineSummary) {
    if (this.busy()) return;
    const ok = await askPublish(this.modals, r.id, r.name || this.goal(r.goal));
    if (!ok) return;
    await presentFeedbackToast(
      this.toasts,
      'Listo, tu rutina ya se ve en la comunidad. Puedes retirarla cuando quieras.',
    );
    await this.load();
  }

  async unpublish(p: PublishedRoutine) {
    if (this.busy()) return;
    const alert = await this.alerts.create({
      header: 'Retirar publicación',
      message: `"${p.name}" dejará de verse para las demás cuentas. Quienes ya la copiaron la conservan. Tu rutina no se borra.`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Retirar', role: 'confirm' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'confirm') return;
    this.busy.set(true);
    try {
      await this.library.unpublish(p.id);
      await presentFeedbackToast(this.toasts, 'Publicación retirada.');
      await this.load();
    } catch (error) {
      await presentFeedbackToast(this.toasts, `No se pudo retirar. ${toLibraryError(error).message}`, 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  async remove(r: RoutineSummary) {
    if (this.busy()) return;
    const alert = await this.alerts.create({
      header: 'Eliminar rutina',
      message: `Se borrará "${r.name || this.goal(r.goal)}" para siempre. ¿Continuar?`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Eliminar', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'confirm') return;
    this.busy.set(true);
    try {
      await this.routines.remove(r.id);
      await presentFeedbackToast(this.toasts, 'Rutina eliminada.');
      await this.load();
    } catch (error) {
      await presentFeedbackToast(this.toasts, `No se pudo eliminar. ${requestErrorText(error)}`, 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  days = (r: RoutineSummary) => {
    const n = r.days_per_week ?? 0;
    return `${n} ${plural(n, 'día', 'días')} por semana`;
  };
  goal = (g: string | null) => goalLabel(g) || 'Rutina';
  place = (p: string | null) => labelOf(PLACE_OPTIONS, p);
  date = (iso: string) => formatDay(iso, true);
}
