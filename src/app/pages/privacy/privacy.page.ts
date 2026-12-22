import { Component, computed, inject } from '@angular/core';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

import { AuthService } from '../../core/auth.service';
import { PRIVACY_POLICY_VERSION } from '../../core/privacy-policy-version';
import { CONTACT_EMAIL, PRIVACY_SECTIONS, PRIVACY_SUMMARY } from './privacy-content';

/**
 * Política de privacidad. Pública: se abre con sesión, sin sesión y en modo invitado. Arriba el resumen, siempre
 * visible; el detalle va plegado, una sección por vez (details/summary nativos: teclado y lector de pantalla sin código).
 */
@Component({
  selector: 'app-privacy',
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button [defaultHref]="backHref()" text="Atrás"></ion-back-button
        ></ion-buttons>
        <ion-title>Privacidad</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="page">
        <h1>Política de privacidad</h1>
        <p class="hint ver">Versión {{ version }}</p>

        <section class="resumen pz-fill-section pz-sticker" aria-labelledby="priv-resumen">
          <h2 id="priv-resumen">Resumen</h2>
          <ul>
            @for (b of summary; track b) {
              <li>{{ b }}</li>
            }
          </ul>
        </section>

        <section aria-labelledby="priv-detalle">
          <h2 id="priv-detalle">Detalle</h2>
          @for (s of sections; track s.title) {
            <details>
              <summary>{{ s.title }}</summary>
              <div class="body">
                @for (b of s.blocks; track $index) {
                  @if (isParagraph(b)) {
                    <p>
                      {{ before(b.p) }}
                      @if (hasEmail(b.p)) {
                        <a class="mail" [href]="mailto">{{ email }}</a>
                      }
                      {{ after(b.p) }}
                    </p>
                  } @else {
                    <ul>
                      @for (i of b.items; track $index) {
                        <li>
                          @if (i.lead) {
                            <strong>{{ i.lead }}</strong>{{ i.sep ?? ':' }}
                          }
                          {{ i.text }}
                        </li>
                      }
                    </ul>
                  }
                }
              </div>
            </details>
          }
        </section>
      </div>
    </ion-content>
  `,
  styles: `
    h1 {
      margin: var(--pz-space-2) 0 var(--pz-space-1);
      font-size: var(--pz-display-3);
      line-height: 1;
      overflow-wrap: anywhere;
    }
    .ver {
      margin: 0 0 var(--pz-space-3);
    }
    .resumen {
      padding: var(--pz-space-2) var(--pz-space-4) var(--pz-space-3);
    }
    ul {
      margin: 0;
      padding-left: 1.2em;
    }
    li {
      margin: var(--pz-space-2) 0;
      overflow-wrap: anywhere;
    }
    details {
      margin: 0 0 var(--pz-space-2);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      color: var(--pz-text);
    }
    summary {
      display: flex;
      align-items: center;
      min-height: var(--pz-target);
      box-sizing: border-box;
      padding: var(--pz-space-2) var(--pz-space-4);
      font-weight: 700;
      font-size: var(--pz-text-md);
      cursor: pointer;
      border-radius: var(--pz-radius-card);
    }
    summary:focus-visible {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 2px;
    }
    .body {
      padding: 0 var(--pz-space-4) var(--pz-space-3);
    }
    .mail {
      display: inline-flex;
      align-items: center;
      min-height: var(--pz-target);
      color: var(--pz-accent-text);
      text-decoration: underline;
      overflow-wrap: anywhere;
    }
    .mail:focus-visible {
      outline: 3px solid var(--pz-accent-text);
      outline-offset: 2px;
    }
    .body p {
      margin: 0 0 var(--pz-space-2);
      overflow-wrap: anywhere;
    }
  `,
})
export class PrivacyPage {
  private readonly auth = inject(AuthService);

  readonly version = PRIVACY_POLICY_VERSION;
  readonly summary = PRIVACY_SUMMARY;
  readonly sections = PRIVACY_SECTIONS;
  readonly email = CONTACT_EMAIL;
  readonly mailto = `mailto:${CONTACT_EMAIL}`;

  /** Texto antes y después del correo en un párrafo (el correo se dibuja como enlace). */
  hasEmail(p: string): boolean {
    return p.includes(CONTACT_EMAIL);
  }
  before(p: string): string {
    return p.split(CONTACT_EMAIL)[0];
  }
  after(p: string): string {
    return p.split(CONTACT_EMAIL)[1] ?? '';
  }

  /** Con sesión se vuelve a "Tú"; sin sesión (invitado), a su "Tú". */
  readonly backHref = computed(() => (this.auth.session() ? '/tu' : '/invitado/tu'));

  isParagraph(b: (typeof PRIVACY_SECTIONS)[number]['blocks'][number]): b is { p: string } {
    return 'p' in b;
  }
}
