import { Component, computed, inject, signal, type OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonButton } from '@ionic/angular/ion-button';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { addIcons } from 'ionicons';
import { chevronForwardOutline, createOutline, schoolOutline, shieldCheckmarkOutline } from 'ionicons/icons';

import { AppUpdateService } from '../../core/app-update.service';
import { APP_VERSION, RELEASES_URL } from '../../core/app-version';
import { GuestModeService } from '../../core/guest-mode.service';
import { TabBarComponent } from '../../shared/tab-bar.component';
import { THEME_OPTIONS, ThemeService } from '../../shared/theme.service';

/**
 * "Tú" del invitado: arriba "Crear cuenta" (la única acción destacada) y "Ya tengo cuenta"; debajo, mis respuestas,
 * apariencia, cómo funciona y la versión.
 * No hay perfil, pareja, mensajes ni datos: no existen sin cuenta.
 */
@Component({
  selector: 'app-guest-me',
  imports: [RouterLink, IonHeader, IonToolbar, IonTitle, IonContent, IonButton, IonIcon, TabBarComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Tú</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        <section class="who pz-fill-section pz-sticker" aria-labelledby="g-who">
          <h1 id="g-who">Sin cuenta</h1>
          <p>Con una cuenta guardas tu progreso y creas rutinas.</p>
          <ion-button expand="block" size="large" (click)="createAccount()">Crear cuenta</ion-button>
          <ion-button expand="block" fill="outline" routerLink="/login">Ya tengo cuenta</ion-button>
        </section>

        @if (profiled()) {
          <section class="grp" aria-labelledby="g-ans">
            <h2 id="g-ans">Mis respuestas</h2>
            <a class="row" routerLink="/invitado/cuestionario" [queryParams]="{ volver: '/invitado/tu' }">
              <span class="ico" aria-hidden="true"><ion-icon name="create-outline"></ion-icon></span>
              <span class="txt"
                ><span class="t">Editar respuestas</span><span class="d">Nivel, lugar y salud</span></span
              >
              <ion-icon name="chevron-forward-outline" class="chev" aria-hidden="true"></ion-icon>
            </a>
          </section>
        }

        <section class="grp" aria-labelledby="g-tema">
          <h2 id="g-tema">Apariencia</h2>
          <fieldset class="modes">
            <legend class="pz-sr-only">Apariencia</legend>
            @for (o of themeOptions; track o.value) {
              <label class="mode" [class.on]="o.value === theme.mode()">
                <input
                  type="radio"
                  name="theme"
                  [value]="o.value"
                  [checked]="o.value === theme.mode()"
                  (change)="theme.set(o.value)"
                />
                <span class="t">{{ o.label }}</span>
                @if (o.value === 'auto') {
                  <span class="d">Sigue a tu teléfono</span>
                }
              </label>
            }
          </fieldset>
        </section>

        <section class="grp" aria-labelledby="g-how">
          <h2 id="g-how">Cómo funciona</h2>
          <a class="row" routerLink="/invitado/glosario">
            <span class="ico" aria-hidden="true"><ion-icon name="school-outline"></ion-icon></span>
            <span class="txt"><span class="t">Glosario</span><span class="d">Qué significa cada palabra</span></span>
            <ion-icon name="chevron-forward-outline" class="chev" aria-hidden="true"></ion-icon>
          </a>
        </section>

        <section class="grp" aria-labelledby="g-priv">
          <h2 id="g-priv">Tu privacidad</h2>
          <a class="row" routerLink="/privacidad">
            <span class="ico" aria-hidden="true"><ion-icon name="shield-checkmark-outline"></ion-icon></span>
            <span class="txt"><span class="t">Privacidad</span><span class="d">Cómo cuidamos tus datos</span></span>
            <ion-icon name="chevron-forward-outline" class="chev" aria-hidden="true"></ion-icon>
          </a>
        </section>

        <section class="grp" aria-labelledby="g-version">
          <h2 id="g-version">Versión de la app</h2>
          <div class="ver">
            <p class="v">Versión {{ version() }}</p>
            <div class="status" role="status" aria-live="polite">
              @switch (update.state().kind) {
                @case ('checking') {
                  <p>Buscando…</p>
                }
                @case ('current') {
                  <p>Estás al día.</p>
                }
                @case ('error') {
                  <p>No pudimos buscar. Revisa tu internet.</p>
                }
                @case ('available') {
                  @if (available(); as a) {
                    <p>
                      <strong>Hay una versión nueva: {{ a.version }}</strong>
                    </p>
                  }
                }
              }
            </div>
            @if (available()) {
              @if (update.native) {
                <a class="dl" [href]="releasesUrl" target="_blank" rel="noopener noreferrer">Descargar</a>
              } @else {
                <ion-button expand="block" fill="outline" (click)="applyUpdate()">Actualizar</ion-button>
              }
            } @else {
              <ion-button
                expand="block"
                fill="outline"
                [disabled]="update.state().kind === 'checking'"
                (click)="checkUpdate()"
                >Buscar actualización</ion-button
              >
            }
          </div>
        </section>
      </div>
    </ion-content>
    <app-tab-bar active="tu"></app-tab-bar>
  `,
  styles: `
    .who {
      margin: var(--pz-space-2) 0 var(--pz-space-4);
      padding: var(--pz-space-4);
    }
    .who h1 {
      margin: 0 0 var(--pz-space-2);
      font-size: var(--pz-display-3);
      line-height: 1;
      overflow-wrap: anywhere;
    }
    .who ion-button + ion-button {
      margin-top: var(--pz-space-2);
    }
    .grp {
      margin-top: var(--pz-space-4);
    }
    .grp h2 {
      margin: 0 0 var(--pz-space-2);
      font-size: 1.4rem;
    }
    ion-button {
      min-height: var(--pz-target);
    }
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
      justify-content: center;
      min-height: var(--pz-target);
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
    .row {
      display: flex;
      align-items: center;
      gap: var(--pz-space-3);
      min-height: 64px;
      box-sizing: border-box;
      padding: var(--pz-space-2) var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
      color: var(--pz-text);
      text-decoration: none;
    }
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
      color: var(--pz-text-2);
    }
    .ver {
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
    }
    .ver p {
      margin: 0 0 var(--pz-space-2);
    }
    .ver .v {
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
    }
    .ver .status {
      min-height: 1.5em;
    }
    .dl {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: var(--pz-target);
      padding: 0 var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      background: transparent;
      color: var(--pz-text);
      font-weight: 700;
      text-decoration: none;
    }
  `,
})
export class GuestMePage implements OnInit {
  private readonly guest = inject(GuestModeService);
  private readonly router = inject(Router);
  readonly profiled = computed(() => this.guest.profiled());
  readonly theme = inject(ThemeService);
  readonly update = inject(AppUpdateService);

  readonly themeOptions = THEME_OPTIONS;
  readonly releasesUrl = RELEASES_URL;
  readonly version = signal(APP_VERSION);
  readonly available = computed(() => {
    const s = this.update.state();
    return s.kind === 'available' ? s : null;
  });

  constructor() {
    addIcons({ schoolOutline, chevronForwardOutline, createOutline, shieldCheckmarkOutline });
  }

  ngOnInit() {
    void this.update.installedVersion().then((v) => this.version.set(v));
  }

  checkUpdate() {
    void this.update.check();
  }

  applyUpdate() {
    void this.update.activate();
  }

  createAccount() {
    this.guest.exit();
    void this.router.navigateByUrl('/registro');
  }
}
