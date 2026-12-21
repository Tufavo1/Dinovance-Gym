import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal, type OnDestroy, type OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { addIcons } from 'ionicons';
import { alertCircle, checkmarkCircle, chevronForwardOutline, warning } from 'ionicons/icons';

import { GuestModeService } from '../../core/guest-mode.service';
import type { GuestCatalog, GuestPublication } from '../../core/guest-data.service';
import { evaluateGuestSource } from '../../core/guest/guest-profile';
import type { CompatVerdict, CompatibilityResult } from '../../core/library/compatibility';
import { ROUTINE_TEMPLATES } from '../../core/library/templates';
import { PlainPipe } from '../../shared/plain-symbols';
import { plural } from '../../shared/plural';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { TabBarComponent } from '../../shared/tab-bar.component';

export const VERDICT_CHIP: Record<CompatVerdict, { text: string; icon: string; tone: string }> = {
  recomendable: { text: 'Recomendable para ti', icon: 'checkmark-circle', tone: 'ok' },
  con_ajustes: { text: 'Con ajustes', icon: 'warning', tone: 'warn' },
  no_recomendable: { text: 'No recomendable para ti', icon: 'alert-circle', tone: 'bad' },
};

/** Máximo de rutinas visibles por bloque (Miller): el resto queda tras "Ver más". */
export const GUEST_BLOCK_MAX = 5;

/** "3 días por semana, 45 min": solo lo que se sabe. */
function metaOf(days: number, minutes: number): string {
  const d = `${days} ${plural(days, 'día', 'días')} por semana`;
  return minutes > 0 ? `${d}, ${minutes} min` : d;
}

interface Row {
  key: string;
  url: string;
  name: string;
  /** Hasta 2 datos cortos: días por semana y minutos. */
  meta: string;
  result: CompatibilityResult | null;
}

/**
 * Inicio del invitado: lo primero que se ve al abrir la app sin cuenta. Rutinas en dos bloques cortos ("Para
 * empezar" y "De la comunidad"), sin preguntar nada. El veredicto aparece solo si ya respondió el cuestionario.
 */
@Component({
  selector: 'app-guest-home',
  imports: [
    PlainPipe,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonIcon,
    NgTemplateOutlet,
    SkeletonComponent,
    StateMessageComponent,
    TabBarComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Rutinas</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        @if (guest.notice(); as n) {
          <p class="notice" role="status">{{ n }} para usarlo.</p>
        }
        <h1 class="pz-sr-only">Rutinas para probar</h1>
        @if (guest.profiled()) {
          <p class="hint">Sin cuenta, nada se guarda.</p>
        } @else {
          <p class="hint">Responde 4 preguntas para saber si te conviene.</p>
        }

        @if (loading()) {
          <app-skeleton [rows]="3" label="Cargando las rutinas"></app-skeleton>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No pudimos cargar"
            text="Revisa tu internet."
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else {
          @if (templateRows().length) {
            <h2 class="sec">Para empezar</h2>
            <ul class="cards">
              @for (r of visibleTemplates(); track r.key) {
                <ng-container *ngTemplateOutlet="card; context: { $implicit: r }"></ng-container>
              }
            </ul>
            @if (templateRows().length > max) {
              <button type="button" class="more" (click)="moreTemplates.set(!moreTemplates())">
                {{ moreTemplates() ? 'Ver menos' : 'Ver más' }}
              </button>
            }
          }

          <h2 class="sec">De la comunidad</h2>
          @if (communityRows().length === 0) {
            <app-state-message title="Aún no hay rutinas" text="Vuelve pronto."></app-state-message>
          } @else {
            <ul class="cards">
              @for (r of visibleCommunity(); track r.key) {
                <ng-container *ngTemplateOutlet="card; context: { $implicit: r }"></ng-container>
              }
            </ul>
            @if (communityRows().length > max) {
              <button type="button" class="more" (click)="moreCommunity.set(!moreCommunity())">
                {{ moreCommunity() ? 'Ver menos' : 'Ver más' }}
              </button>
            }
          }
        }
      </div>
    </ion-content>
    <app-tab-bar active="rutinas"></app-tab-bar>

    <ng-template #card let-r>
      <li>
        <a class="card" [routerLink]="r.url">
          <span class="body">
            <span class="name">{{ r.name | plain }}</span>
            <span class="meta">{{ r.meta }}</span>
            @if (r.result; as res) {
              <span class="chip" [class]="'chip ' + chip(res).tone">
                <ion-icon [name]="chip(res).icon" aria-hidden="true"></ion-icon>{{ chip(res).text }}
              </span>
            }
          </span>
          <ion-icon name="chevron-forward-outline" class="chev" aria-hidden="true"></ion-icon>
        </a>
      </li>
    </ng-template>
  `,
  styles: `
    .notice {
      margin: 0 0 var(--pz-space-3);
      padding: var(--pz-space-3);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      font-weight: 700;
    }
    .cards {
      list-style: none;
      margin: 0 0 var(--pz-space-3);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-3);
    }
    .card {
      display: flex;
      align-items: center;
      gap: var(--pz-space-3);
      min-height: 64px;
      box-sizing: border-box;
      padding: var(--pz-space-3) var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
      color: var(--pz-text);
      text-decoration: none;
    }
    .body {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      gap: 2px;
    }
    .chev {
      flex: none;
      color: var(--pz-text-2);
    }
    .sec {
      margin: var(--pz-space-4) 0 var(--pz-space-2);
    }
    .name {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      line-height: 1.1;
      overflow-wrap: anywhere;
    }
    .meta {
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
      overflow-wrap: anywhere;
    }
    .chip {
      display: flex;
      align-items: center;
      gap: var(--pz-space-1);
      font-weight: 700;
      font-size: var(--pz-text-sm);
    }
    .chip.ok {
      color: var(--pz-ok);
    }
    .chip.bad {
      color: var(--pz-danger);
    }
    .more {
      display: block;
      width: 100%;
      min-height: var(--pz-target);
      margin: 0 0 var(--pz-space-3);
      border: 0;
      background: none;
      color: var(--pz-accent-text);
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
  `,
})
export class GuestHomePage implements OnInit, OnDestroy {
  protected readonly guest = inject(GuestModeService);

  protected readonly max = GUEST_BLOCK_MAX;
  protected readonly chip = (r: CompatibilityResult) => VERDICT_CHIP[r.verdict];

  readonly moreTemplates = signal(false);
  readonly moreCommunity = signal(false);
  readonly loading = signal(true);
  readonly error = signal(false);
  private readonly catalog = signal<GuestCatalog | null>(null);
  private readonly publications = signal<GuestPublication[]>([]);

  constructor() {
    addIcons({ checkmarkCircle, warning, alertCircle, chevronForwardOutline });
  }

  readonly templateRows = computed<Row[]>(() => {
    const catalog = this.catalog();
    const answers = this.guest.answers();
    return ROUTINE_TEMPLATES.map((template) => ({
      key: template.id,
      url: `/invitado/plantilla/${template.id}`,
      name: template.name,
      meta: metaOf(template.days.length, Math.max(0, ...template.days.map((d) => d.minutes))),
      result: catalog && answers ? evaluateGuestSource({ kind: 'plantilla', template }, catalog, answers) : null,
    }));
  });

  readonly communityRows = computed<Row[]>(() => {
    const catalog = this.catalog();
    const answers = this.guest.answers();
    return this.publications().map((publication) => {
      const n = publication.payload.days.length;
      return {
        key: publication.id,
        url: `/invitado/comunidad/${publication.id}`,
        name: publication.name,
        meta: metaOf(n, 0),
        result: catalog && answers ? evaluateGuestSource({ kind: 'comunidad', publication }, catalog, answers) : null,
      };
    });
  });

  readonly visibleTemplates = computed(() =>
    this.moreTemplates() ? this.templateRows() : this.templateRows().slice(0, GUEST_BLOCK_MAX),
  );
  readonly visibleCommunity = computed(() =>
    this.moreCommunity() ? this.communityRows() : this.communityRows().slice(0, GUEST_BLOCK_MAX),
  );

  ngOnInit() {
    void this.load();
  }

  /** El aviso de "necesitas una cuenta" se muestra mientras se está en esta pantalla y se borra al salir. */
  ionViewWillLeave() {
    this.guest.notice.set(null);
  }

  ngOnDestroy() {
    this.guest.notice.set(null);
  }

  async load() {
    this.error.set(false);
    this.loading.set(true);
    try {
      const [catalog, publications] = await Promise.all([this.guest.ensureCatalog(), this.guest.ensurePublications()]);
      this.catalog.set(catalog);
      this.publications.set(publications);
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
