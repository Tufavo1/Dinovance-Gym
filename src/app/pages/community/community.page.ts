import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertController } from '@ionic/angular/alert-controller';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonRefresher } from '@ionic/angular/ion-refresher';
import { IonRefresherContent } from '@ionic/angular/ion-refresher-content';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ToastController } from '@ionic/angular/toast-controller';
import type { RefresherCustomEvent, ViewDidEnter } from '@ionic/angular';

import { ExerciseService } from '../../core/exercise.service';
import { assessCompatibility, type CompatibilityResult } from '../../core/library/compatibility';
import { ProfileService } from '../../core/profile.service';
import { exerciseName } from '../../core/routine/exercise-names';
import {
  RoutineLibraryService,
  toLibraryError,
  type CopyResult,
  type PublishedRoutine,
} from '../../core/routine-library.service';
import { TrainingModeService } from '../../core/training-mode.service';
import { compatViewerFrom } from '../../shared/compat-viewer';
import { CompatSummaryComponent } from '../../shared/compat-summary.component';
import { CreatorFactsComponent } from '../../shared/creator-facts.component';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { formatDay } from '../../shared/format';
import { goalLabel } from '../../shared/goal-label';
import { omittedReason } from '../../shared/omitted-reason';
import { plural } from '../../shared/plural';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { TabBarComponent } from '../../shared/tab-bar.component';
import { TermHelpComponent } from '../../shared/term-help.component';

const PAGE_SIZE = 10;

/**
 * Rutinas de la comunidad: lo que otras cuentas decidieron compartir. Cada una trae la ficha de su creador (solo lo
 * que esa persona marcó) y qué tan recomendable es para quien mira. Copiar crea una rutina propia, sin activarla, y
 * dice qué ejercicios se dejaron fuera por seguridad.
 */
@Component({
  selector: 'app-community',
  imports: [
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButtons,
    IonBackButton,
    IonButton,
    IonRefresher,
    IonRefresherContent,
    CompatSummaryComponent,
    CreatorFactsComponent,
    SkeletonComponent,
    StateMessageComponent,
    TabBarComponent,
    TermHelpComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button defaultHref="/rutinas" text="Mis rutinas"></ion-back-button
        ></ion-buttons>
        <ion-title>Comunidad</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>
      <div class="page">
        <h1>Rutinas de la comunidad</h1>
        <p class="hint">
          Rutinas que otras personas de la app decidieron compartir. Al copiar una, queda como tuya y la puedes cambiar;
          nunca se activa sola.
        </p>

        @if (copied(); as c) {
          <section class="copied pz-box" role="status" aria-labelledby="copied-title">
            <h2 id="copied-title">Rutina copiada a tus rutinas</h2>
            @if (c.omittedCodes.length) {
              <p>
                Dejamos fuera {{ c.omittedCodes.length }} {{ plural(c.omittedCodes.length, 'ejercicio', 'ejercicios') }}
                por tu seguridad:
              </p>
              <ul>
                @for (o of c.omittedCodes; track o.exercise_id) {
                  <li>
                    <strong>{{ nameOf(o.exercise_id) }}</strong>: {{ reason(o.code) }}.
                  </li>
                }
              </ul>
              <p>Ábrela para cambiarlos por otros que sí te sirvan.</p>
            } @else {
              <p>No hubo que quitar ningún ejercicio.</p>
            }
            <div class="row">
              <ion-button [routerLink]="['/editar-rutina', c.routineId]">Abrir para editar</ion-button>
              <ion-button fill="outline" (click)="copied.set(null)">Cerrar</ion-button>
            </div>
          </section>
        }

        @if (loading()) {
          <app-skeleton [rows]="3" label="Cargando rutinas de la comunidad"></app-skeleton>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No pudimos cargar las rutinas"
            [text]="error()"
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else if (items().length === 0) {
          <app-state-message
            title="Aún no hay rutinas compartidas"
            text="Cuando alguien comparta una, la verás aquí. Tú puedes compartir la tuya desde Mis rutinas."
          ></app-state-message>
        } @else {
          <ul class="cards">
            @for (p of visible(); track p.id) {
              <li class="card">
                <h2 class="name">{{ p.name }}</h2>
                <p class="meta">{{ goal(p) }} · {{ days(p) }} · compartida el {{ date(p.published_at) }}</p>
                @if (p.mine) {
                  <p class="mine">Es tuya. Todas las cuentas la ven.</p>
                }
                @if (p.description) {
                  <p class="desc">{{ p.description }}</p>
                }
                @if (p.require_effort) {
                  <p class="meta">
                    Pide anotar el esfuerzo de cada serie.
                    <app-term-help term="rir" label="¿Qué es el RIR?"></app-term-help>
                  </p>
                }
                <app-creator-facts [creator]="p.creator"></app-creator-facts>
                @if (compat().get(p.id); as r) {
                  <app-compat-summary [result]="r" [catalog]="catalog()"></app-compat-summary>
                  @if (r.differences.length) {
                    <details class="pz-fold">
                      <summary>Diferencias con tu perfil ({{ r.differences.length }})</summary>
                      <ul>
                        @for (d of r.differences; track d.field) {
                          <li>{{ d.text }}</li>
                        }
                      </ul>
                    </details>
                  }
                }
                <details class="pz-fold">
                  <summary>Ver ejercicios y notas</summary>
                  @for (d of p.payload.days; track d.day_index) {
                    <h3 class="day">{{ d.name || 'Día ' + d.day_index }}</h3>
                    <ol class="ex">
                      @for (e of d.exercises; track e.exercise_id) {
                        <li>
                          <strong>{{ nameOf(e.exercise_id) }}</strong>
                          <span class="presc">{{ e.sets }} × {{ e.reps_min }}-{{ e.reps_max }}</span>
                          @if (e.notes) {
                            <span class="note">{{ e.notes }}</span>
                          }
                        </li>
                      }
                    </ol>
                  }
                </details>
                <div class="actions">
                  @if (p.mine) {
                    <ion-button
                      fill="outline"
                      color="danger"
                      [disabled]="busy()"
                      [attr.aria-label]="'Retirar publicación: ' + p.name"
                      (click)="unpublish(p)"
                      >Retirar publicación</ion-button
                    >
                  } @else {
                    <ion-button
                      [disabled]="busy()"
                      [attr.aria-label]="'Copiar a mis rutinas: ' + p.name"
                      (click)="copy(p)"
                      >Copiar a mis rutinas</ion-button
                    >
                  }
                </div>
              </li>
            }
          </ul>
          @if (hasMore()) {
            <ion-button expand="block" fill="outline" [disabled]="busy()" (click)="more()">Ver más</ion-button>
          }
        }
      </div>
    </ion-content>
    <app-tab-bar active="plan"></app-tab-bar>
  `,
  styles: `
    .cards {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-4);
    }
    .card,
    .copied {
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
    }
    .copied {
      margin-bottom: var(--pz-space-4);
    }
    .copied h2,
    .name {
      margin: 0;
      padding: 0;
      font-size: var(--pz-display-1);
      line-height: 1.1;
    }
    .name::after,
    .copied h2::after {
      display: none;
    }
    .meta {
      margin: var(--pz-space-1) 0 var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .mine {
      margin: 0 0 var(--pz-space-2);
      font-weight: 700;
    }
    .desc {
      margin: 0 0 var(--pz-space-3);
    }
    .day {
      margin: var(--pz-space-3) 0 var(--pz-space-1);
      font-size: var(--pz-text-md);
    }
    .ex {
      margin: 0;
      padding-left: 1.4em;
    }
    .ex li {
      margin-bottom: var(--pz-space-2);
    }
    .presc {
      margin-left: var(--pz-space-2);
      color: var(--pz-text-2);
    }
    .note {
      display: block;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .actions ion-button,
    .row ion-button {
      min-height: var(--pz-target);
      margin: var(--pz-space-2) 0 0;
    }
    .actions ion-button {
      width: 100%;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
    }
  `,
})
export class CommunityPage implements ViewDidEnter {
  protected readonly plural = plural;
  private readonly library = inject(RoutineLibraryService);
  private readonly profiles = inject(ProfileService);
  private readonly catalogSvc = inject(ExerciseService);
  private readonly tm = inject(TrainingModeService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly items = signal<PublishedRoutine[]>([]);
  readonly copied = signal<CopyResult | null>(null);
  /** Cuántas publicaciones se muestran (de a 10, con "Ver más"). */
  readonly hasMore = signal(false);
  readonly visible = computed(() => this.items());
  readonly catalog = computed(() => this.catalogSvc.byId());
  readonly compat = computed(() => {
    const viewer = compatViewerFrom(this.profiles, this.tm.mode());
    const out = new Map<string, CompatibilityResult>();
    if (!viewer) return out;
    for (const p of this.items()) {
      out.set(
        p.id,
        assessCompatibility({ routine: p.payload, creator: p.creator, viewer, catalogById: this.catalog() }),
      );
    }
    return out;
  });

  ionViewDidEnter() {
    void this.load();
  }

  async load() {
    this.error.set('');
    if (this.items().length === 0) this.loading.set(true);
    try {
      await Promise.all([this.profiles.load(), this.catalogSvc.ensureLoaded()]);
      const first = await this.library.list({ limit: PAGE_SIZE, offset: 0 });
      this.items.set(first);
      this.hasMore.set(first.length === PAGE_SIZE);
    } catch (e) {
      this.error.set(toLibraryError(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  /** Trae la página siguiente de publicaciones. */
  async more() {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const next = await this.library.list({ limit: PAGE_SIZE, offset: this.items().length });
      this.items.update((l) => [...l, ...next]);
      this.hasMore.set(next.length === PAGE_SIZE);
    } catch (e) {
      await presentFeedbackToast(this.toasts, `No se pudo cargar más. ${toLibraryError(e).message}`, 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  async refresh(ev: RefresherCustomEvent) {
    await this.load();
    await ev.target.complete();
  }

  async copy(p: PublishedRoutine) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      this.copied.set(await this.library.copy(p.id));
      await presentFeedbackToast(this.toasts, 'Copiada. Está en Mis rutinas, sin activar.');
    } catch (e) {
      await presentFeedbackToast(this.toasts, `No se pudo copiar. ${toLibraryError(e).message}`, 'warning');
    } finally {
      this.busy.set(false);
    }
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
    } catch (e) {
      await presentFeedbackToast(this.toasts, `No se pudo retirar. ${toLibraryError(e).message}`, 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  nameOf(id: string): string {
    const ex = this.catalog().get(id);
    return ex ? exerciseName(ex) : 'Ejercicio';
  }
  reason = omittedReason;
  goal = (p: PublishedRoutine) => goalLabel(p.payload.goal) || 'Rutina';
  days = (p: PublishedRoutine) => {
    const n = p.payload.days.length;
    return `${n} ${plural(n, 'día', 'días')}`;
  };
  date = (iso: string) => formatDay(iso, true);
}
