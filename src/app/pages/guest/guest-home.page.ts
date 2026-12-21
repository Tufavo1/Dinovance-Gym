import { Component, computed, inject, signal, type OnDestroy, type OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonButton } from '@ionic/angular/ion-button';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { addIcons } from 'ionicons';
import { alertCircle, checkmarkCircle, warning } from 'ionicons/icons';

import { GuestModeService } from '../../core/guest-mode.service';
import type { GuestCatalog, GuestPublication } from '../../core/guest-data.service';
import { evaluateGuestSource } from '../../core/guest/guest-profile';
import type { CompatVerdict, CompatibilityResult } from '../../core/library/compatibility';
import { ROUTINE_TEMPLATES } from '../../core/library/templates';
import { goalLabel } from '../../shared/goal-label';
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

interface Row {
  key: string;
  url: string;
  name: string;
  meta: string;
  result: CompatibilityResult | null;
}

/** Inicio del invitado: plantillas y rutinas de la comunidad, cada una con su evaluación para el perfil temporal. */
@Component({
  selector: 'app-guest-home',
  imports: [
    PlainPipe,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButton,
    IonIcon,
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
          <p class="notice" role="status">{{ n }}. Crea una cuenta para usarlo.</p>
        }
        <p class="hint">Pruebas sin cuenta. Nada se guarda.</p>

        <h1 class="pz-sr-only">Rutinas para probar</h1>
        <h2 class="sec">Plantillas</h2>
        @if (loading()) {
          <app-skeleton [rows]="2" label="Evaluando las rutinas"></app-skeleton>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No pudimos cargar"
            text="Revisa tu internet."
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else {
          <ul class="cards">
            @for (r of templateRows(); track r.key) {
              <li class="card">
                <h3 class="name">{{ r.name | plain }}</h3>
                <p class="meta">{{ r.meta }}</p>
                @if (r.result; as res) {
                  <p class="chip" [class]="'chip ' + chip(res).tone">
                    <ion-icon [name]="chip(res).icon" aria-hidden="true"></ion-icon>{{ chip(res).text }}
                  </p>
                }
                <ion-button expand="block" fill="outline" [routerLink]="r.url" [attr.aria-label]="'Ver ' + r.name"
                  >Ver</ion-button
                >
              </li>
            }
          </ul>

          <h2 class="sec">Comunidad</h2>
          @if (communityRows().length === 0) {
            <app-state-message title="Aún no hay rutinas" text="Vuelve pronto."></app-state-message>
          } @else {
            <ul class="cards">
              @for (r of communityRows(); track r.key) {
                <li class="card">
                  <h3 class="name">{{ r.name | plain }}</h3>
                  <p class="meta">{{ r.meta }}</p>
                  @if (r.result; as res) {
                    <p class="chip" [class]="'chip ' + chip(res).tone">
                      <ion-icon [name]="chip(res).icon" aria-hidden="true"></ion-icon>{{ chip(res).text }}
                    </p>
                    @if (res.reasons[0]; as why) {
                      <p class="why">{{ why.text | plain }}</p>
                    }
                  }
                  <ion-button expand="block" fill="outline" [routerLink]="r.url" [attr.aria-label]="'Ver ' + r.name"
                    >Ver</ion-button
                  >
                </li>
              }
            </ul>
          }
        }

        <ion-button expand="block" size="large" (click)="createAccount()"
          >Crear cuenta para guardar tu progreso</ion-button
        >
      </div>
    </ion-content>
    <app-tab-bar active="rutinas"></app-tab-bar>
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
      margin: 0 0 var(--pz-space-4);
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-4);
    }
    .card {
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
    }
    .sec {
      margin: var(--pz-space-4) 0 var(--pz-space-2);
    }
    .name {
      margin: 0;
      padding: 0;
      font-size: var(--pz-display-1);
      line-height: 1.1;
      overflow-wrap: anywhere;
    }
    .name::after {
      display: none;
    }
    .meta,
    .why {
      margin: var(--pz-space-1) 0 var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
      overflow-wrap: anywhere;
    }
    .chip {
      display: flex;
      align-items: center;
      gap: var(--pz-space-1);
      margin: 0 0 var(--pz-space-2);
      font-weight: 700;
    }
    .chip.ok {
      color: var(--pz-ok);
    }
    .chip.bad {
      color: var(--pz-danger);
    }
    ion-button {
      min-height: var(--pz-target);
    }
  `,
})
export class GuestHomePage implements OnInit, OnDestroy {
  protected readonly guest = inject(GuestModeService);
  private readonly router = inject(Router);

  protected readonly chip = (r: CompatibilityResult) => VERDICT_CHIP[r.verdict];

  readonly loading = signal(true);
  readonly error = signal(false);
  private readonly catalog = signal<GuestCatalog | null>(null);
  private readonly publications = signal<GuestPublication[]>([]);

  constructor() {
    addIcons({ checkmarkCircle, warning, alertCircle });
  }

  readonly templateRows = computed<Row[]>(() => {
    const catalog = this.catalog();
    const answers = this.guest.answers();
    return ROUTINE_TEMPLATES.map((template) => ({
      key: template.id,
      url: `/invitado/plantilla/${template.id}`,
      name: template.name,
      meta: `${template.days.length} ${plural(template.days.length, 'día', 'días')}`,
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
        meta: `${goalLabel(publication.payload.goal) || 'Rutina'}, ${n} ${plural(n, 'día', 'días')}`,
        result: catalog && answers ? evaluateGuestSource({ kind: 'comunidad', publication }, catalog, answers) : null,
      };
    });
  });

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

  createAccount() {
    this.guest.exit();
    void this.router.navigateByUrl('/registro');
  }
}
