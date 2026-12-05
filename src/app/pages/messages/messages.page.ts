import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToolbar,
  type ViewDidLeave,
  type ViewWillEnter,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  batteryHalfOutline,
  mailOpenOutline,
  nutritionOutline,
  refreshOutline,
  ribbonOutline,
  rocketOutline,
  scaleOutline,
  sparklesOutline,
  timeOutline,
  trophyOutline,
  warningOutline,
} from 'ionicons/icons';

import { MessageService } from '../../core/message.service';
import { formatDay } from '../../shared/format';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';

@Component({
  selector: 'app-messages',
  imports: [
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonButton,
    IonIcon,
    IonContent,
    SkeletonComponent,
    StateMessageComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tu" text="Tú"></ion-back-button></ion-buttons>
        <ion-title>Mensajes</ion-title>
        <ion-buttons slot="end">
          <ion-button aria-label="Marcar todo como leído" (click)="markAll()">
            <ion-icon slot="icon-only" name="mail-open-outline"></ion-icon>
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="3"></app-skeleton>
        } @else if (failed()) {
          <app-state-message
            kind="error"
            title="No se pudieron cargar tus mensajes"
            text="Revisa tu internet e inténtalo de nuevo."
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else {
          <p class="hint">
            Avisos de tu entrenador virtual según tu progreso, tu recuperación y tu rutina. Actualizados al
            {{ today }}.
          </p>
          @for (m of msgs.messages(); track m.id) {
            <article class="msg" [class.unread]="!seen.has(m.id)" [class.warn]="m.tone === 'warning'">
              <ion-icon [name]="m.icon" class="ico" aria-hidden="true"></ion-icon>
              <div class="body">
                <h2>
                  {{ m.title }}
                  @if (!seen.has(m.id)) {
                    <span class="new">Nuevo</span>
                  }
                </h2>
                <p>{{ m.body }}</p>
                @if (m.link) {
                  <a class="go" [routerLink]="m.link">Ver más</a>
                }
              </div>
            </article>
          } @empty {
            <app-state-message
              title="No tienes mensajes por ahora"
              text="Cuando haya algo que avisarte sobre tu progreso o tu rutina, aparece aquí."
            ></app-state-message>
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    .msg {
      display: flex;
      gap: var(--pz-space-3);
      margin: 0 0 var(--pz-space-3);
      padding: var(--pz-space-3) var(--pz-space-4);
      border: 1px solid var(--pz-line);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
    }
    .msg.unread {
      border: 2px solid var(--pz-accent);
    }
    .msg.warn {
      border-left: 6px solid var(--pz-warn);
    }
    .ico {
      flex: none;
      font-size: 1.7rem;
      color: var(--pz-accent-text);
    }
    .body {
      min-width: 0;
    }
    .body h2 {
      margin: 0 0 var(--pz-space-1);
      padding: 0;
      font-size: var(--pz-text-lg);
    }
    .body h2::after {
      display: none;
    }
    .body p {
      margin: 0 0 var(--pz-space-2);
    }
    .new {
      display: inline-block;
      margin-left: var(--pz-space-2);
      padding: 0 var(--pz-space-2);
      border-radius: 4px;
      background: var(--pz-text);
      color: var(--pz-bg);
      font-family: var(--pz-font-text);
      font-size: var(--pz-text-sm);
      letter-spacing: 0;
      text-transform: none;
      vertical-align: middle;
    }
    .go {
      display: inline-flex;
      align-items: center;
      min-height: var(--pz-target);
      color: var(--pz-accent-text);
      font-weight: 700;
    }
  `,
})
export class MessagesPage implements ViewWillEnter, ViewDidLeave {
  readonly msgs = inject(MessageService);
  readonly loading = signal(true);
  /** Mensajes ya leídos al abrir la pantalla (para resaltar los nuevos). */
  seen = new Set<string>();

  constructor() {
    addIcons({
      batteryHalfOutline,
      mailOpenOutline,
      nutritionOutline,
      refreshOutline,
      ribbonOutline,
      rocketOutline,
      scaleOutline,
      sparklesOutline,
      timeOutline,
      trophyOutline,
      warningOutline,
    });
  }

  readonly failed = signal(false);
  readonly today = formatDay(new Date().toLocaleDateString('en-CA'));

  ionViewWillEnter() {
    return this.load();
  }

  async load() {
    this.loading.set(true);
    this.failed.set(false);
    try {
      await this.msgs.refresh(true);
    } catch {
      this.failed.set(true);
      this.loading.set(false);
      return;
    }
    this.seen = new Set(
      this.msgs
        .messages()
        .filter((m) => this.msgs.isRead(m.id))
        .map((m) => m.id),
    );
    this.loading.set(false);
  }

  /** Al salir, todo lo que se vio queda como leído. */
  ionViewDidLeave() {
    this.msgs.markAllRead();
  }

  /** Marca todo como leído y quita el "Nuevo" de la pantalla. */
  markAll() {
    this.msgs.markAllRead();
    this.seen = new Set(this.msgs.messages().map((m) => m.id));
  }
}
