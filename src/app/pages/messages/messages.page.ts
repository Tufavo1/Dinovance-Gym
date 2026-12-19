import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import type { ViewDidLeave, ViewWillEnter } from '@ionic/angular';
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
          <ion-button aria-label="Marcar todo como leído" [disabled]="!hasUnread()" (click)="markAll()">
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
          <p class="hint">Avisos sobre tu progreso y tu rutina. Al {{ today }}.</p>
          @for (m of msgs.messages(); track m.id) {
            <article
              class="msg pz-sticker"
              [class.unread]="!seen.has(m.id)"
              [class.pz-fill-yellow]="m.tone === 'warning'"
              [class.pz-fill-mint]="m.tone === 'success'"
              [class.pz-fill-section]="m.tone === 'info' && !seen.has(m.id)"
            >
              <ion-icon [name]="m.icon" class="ico" aria-hidden="true"></ion-icon>
              <div class="body">
                <h2>
                  {{ m.title }}
                  @if (!seen.has(m.id)) {
                    <span class="pz-tag new">Nuevo</span>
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
              title="Sin mensajes por ahora"
              text="Cuando haya algo que avisarte, aparece aquí."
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
      margin: 0 0 var(--pz-space-4);
      padding: var(--pz-space-3) var(--pz-space-4);
      background: var(--pz-surface);
      color: var(--pz-text);
    }
    /* Icono en una mancha con borde de tinta; el texto del mensaje nunca depende solo del color. */
    .ico {
      flex: none;
      box-sizing: content-box;
      width: 1.5rem;
      height: 1.5rem;
      padding: var(--pz-space-2);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-section);
      color: var(--pz-ink);
      font-size: 1.5rem;
    }
    .body {
      min-width: 0;
    }
    .body h2 {
      margin: 0 0 var(--pz-space-1);
      padding: 0;
      font-size: 1.4rem;
      line-height: 1.1;
      overflow-wrap: anywhere;
    }
    .body h2::after {
      display: none;
    }
    .body p {
      margin: 0 0 var(--pz-space-2);
    }
    .new {
      margin-left: var(--pz-space-2);
      padding: 0 var(--pz-space-2);
      font-size: var(--pz-text-md);
      vertical-align: middle;
    }
    .go {
      display: inline-flex;
      align-items: center;
      min-height: var(--pz-target);
      color: var(--pz-accent-text);
      font-weight: 700;
      text-decoration: underline;
      text-underline-offset: 4px;
    }
    .pz-on-pastel .go,
    .msg[class*='pz-fill'] .go {
      color: var(--pz-ink);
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

  /** Hay mensajes que aún no se han visto ni marcado como leídos. */
  hasUnread(): boolean {
    return this.msgs.messages().some((m) => !this.seen.has(m.id));
  }

  /** Marca todo como leído y quita el "Nuevo" de la pantalla. */
  markAll() {
    this.msgs.markAllRead();
    this.seen = new Set(this.msgs.messages().map((m) => m.id));
  }
}
