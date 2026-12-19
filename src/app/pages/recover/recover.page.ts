import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

import { AuthService } from '../../core/auth.service';
import { BrandLogoComponent } from '../../shared/brand-logo.component';

/** Siempre el mismo texto: no revela si el correo tiene una cuenta. */
export const RECOVER_NEUTRAL_MESSAGE =
  'Si el correo tiene una cuenta, te llegará un enlace para crear una contraseña nueva.';

/** Pide el enlace para crear una contraseña nueva. */
@Component({
  selector: 'app-recover',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    BrandLogoComponent,
    IonBackButton,
    IonButtons,
    IonButton,
    IonContent,
    IonHeader,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/login" text="Entrar"></ion-back-button>
        </ion-buttons>
        <ion-title>Recuperar contraseña</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <app-brand-logo [small]="true"></app-brand-logo>
      <form class="page sheet" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        @if (invalidLink) {
          <p class="field-error" role="alert">El enlace no es válido o ya venció. Pide uno nuevo.</p>
        }
        <p class="hint">Escribe tu correo y te enviaremos un enlace para crear una contraseña nueva.</p>

        <div class="grp pz-sticker">
          <div class="pz-field">
            <label class="pz-label" for="rec-email">Correo</label>
            <input
              id="rec-email"
              class="pz-input"
              type="email"
              inputmode="email"
              autocomplete="email"
              formControlName="email"
              [attr.aria-invalid]="error() ? 'true' : null"
              [attr.aria-describedby]="error() ? 'rec-email-error' : null"
            />
            @if (error()) {
              <p class="field-error" id="rec-email-error" role="alert">{{ error() }}</p>
            }
          </div>
        </div>

        <ion-button type="submit" expand="block" size="large" [disabled]="busy()" [attr.aria-busy]="busy()">
          {{ busy() ? 'Enviando...' : 'Enviar enlace' }}
        </ion-button>

        <div role="status">
          @if (sent()) {
            <p class="sent pz-fill-mint pz-sticker">{{ neutral }}</p>
          }
        </div>

        <ion-button fill="clear" expand="block" routerLink="/login"> Volver a entrar </ion-button>
      </form>
    </ion-content>
  `,
  styles: `
    .grp {
      margin: var(--pz-space-4) 0 var(--pz-space-2);
      padding: var(--pz-space-4) var(--pz-space-4) var(--pz-space-1);
      background: var(--pz-surface);
    }
    .sent {
      margin: var(--pz-space-3) 0;
      padding: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      color: var(--pz-ink);
    }
  `,
})
export class RecoverPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  readonly neutral = RECOVER_NEUTRAL_MESSAGE;
  readonly busy = signal(false);
  readonly sent = signal(false);
  readonly error = signal('');
  /** La persona llegó desde /restablecer sin un enlace válido. */
  readonly invalidLink = this.route.snapshot?.queryParamMap.get('enlace') === 'invalido';

  readonly form = this.fb.group({ email: ['', [Validators.required, Validators.email]] });

  async submit() {
    if (this.busy()) return;
    const c = this.form.controls.email;
    this.sent.set(false);
    if (c.invalid) {
      this.error.set(c.hasError('required') ? 'Escribe tu correo.' : 'Revisa tu correo: parece que le falta algo.');
      return;
    }
    this.error.set('');
    this.busy.set(true);
    try {
      await this.auth.requestPasswordReset(c.value!.trim().toLowerCase());
      this.sent.set(true);
    } catch {
      // Solo fallos de conexión: el texto no depende de si el correo existe.
      this.error.set('No se pudo enviar. Revisa tu internet e inténtalo de nuevo.');
    } finally {
      this.busy.set(false);
    }
  }
}
