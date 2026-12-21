import { Component, inject, signal, type OnDestroy } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonContent } from '@ionic/angular/ion-content';
import { IonIcon } from '@ionic/angular/ion-icon';
import { addIcons } from 'ionicons';
import { eyeOffOutline, eyeOutline } from 'ionicons/icons';

import { BrandLogoComponent } from '../../shared/brand-logo.component';
import { environment } from '../../../environments/environment';
import { AuthService, translateAuthError } from '../../core/auth.service';
import { GuestModeService } from '../../core/guest-mode.service';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink, IonContent, IonButton, IonIcon, BrandLogoComponent],
  template: `
    <ion-content>
      <app-brand-logo tagline="Entrena con ciencia, no con suerte"></app-brand-logo>
      <form class="page sheet" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <h1>Bienvenido/a</h1>
        <p class="hint">Inicia sesión para ver tu rutina.</p>

        <div class="grp pz-sticker">
          <div class="pz-field">
            <label class="pz-label" for="login-email">Correo</label>
            <input
              id="login-email"
              class="pz-input"
              type="email"
              inputmode="email"
              autocomplete="email"
              formControlName="email"
              [attr.aria-invalid]="errors().email ? 'true' : null"
              [attr.aria-describedby]="errors().email ? 'login-email-error' : null"
            />
            @if (errors().email) {
              <p class="field-error" id="login-email-error" role="alert">{{ errors().email }}</p>
            }
          </div>

          <div class="pz-field">
            <label class="pz-label" for="login-password">Contraseña</label>
            <div class="pz-pass">
              <input
                id="login-password"
                class="pz-input"
                [type]="showPassword() ? 'text' : 'password'"
                autocomplete="current-password"
                formControlName="password"
                [attr.aria-invalid]="errors().password ? 'true' : null"
                [attr.aria-describedby]="errors().password ? 'login-password-error' : null"
              />
              <button
                type="button"
                aria-label="Mostrar contraseña"
                [attr.aria-pressed]="showPassword()"
                (click)="showPassword.set(!showPassword())"
              >
                <ion-icon [name]="showPassword() ? 'eye-off-outline' : 'eye-outline'" aria-hidden="true"></ion-icon>
              </button>
            </div>
            @if (errors().password) {
              <p class="field-error" id="login-password-error" role="alert">{{ errors().password }}</p>
            }
          </div>
        </div>

        <ion-button type="submit" expand="block" size="large" [disabled]="busy()" [attr.aria-busy]="busy()">
          {{ busy() ? 'Entrando...' : 'Entrar' }}
        </ion-button>

        <ion-button type="button" expand="block" fill="outline" [disabled]="busy()" (click)="tryAsGuest()">
          Probar sin cuenta
        </ion-button>

        @if (native) {
          <!-- El enlace del correo solo funciona en el navegador donde se pidió (PKCE): en la APK se abre el
               navegador del sistema (el WebView de Capacitor envía las URL externas a una app externa). -->
          <ion-button fill="clear" expand="block" [href]="recoverUrl" rel="noopener">
            ¿Olvidaste tu contraseña?
          </ion-button>
          <p class="hint">Se abrirá el navegador para recuperar tu contraseña.</p>
        } @else {
          <ion-button fill="clear" expand="block" routerLink="/recuperar"> ¿Olvidaste tu contraseña? </ion-button>
        }
        <ion-button fill="clear" expand="block" routerLink="/registro"> ¿No tienes cuenta? Regístrate </ion-button>
      </form>
    </ion-content>
  `,
  styles: `
    .grp {
      margin: var(--pz-space-4) 0 var(--pz-space-2);
      padding: var(--pz-space-4) var(--pz-space-4) var(--pz-space-1);
      background: var(--pz-surface);
    }
  `,
})
export class LoginPage implements OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly guest = inject(GuestModeService);

  /** En la APK la recuperación se hace en el navegador del sistema, en la PWA pública. */
  readonly native = Capacitor.isNativePlatform();
  readonly recoverUrl = `${environment.publicAppUrl.replace(/\/+$/, '')}/recuperar`;

  readonly busy = signal(false);
  readonly showPassword = signal(false);
  /** Errores en llano, cada uno junto a su campo. */
  readonly errors = signal<{ email?: string; password?: string }>({});

  readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  constructor() {
    addIcons({ eyeOutline, eyeOffOutline });
  }

  ionViewWillLeave() {
    this.showPassword.set(false);
  }

  ngOnDestroy() {
    this.showPassword.set(false);
  }

  /** Modo invitado: sin cuenta y sin guardar nada. Pasa primero por el cuestionario temporal. */
  async tryAsGuest() {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.guest.start();
      await this.router.navigateByUrl('/invitado/cuestionario');
    } finally {
      this.busy.set(false);
    }
  }

  async submit() {
    if (this.busy()) return;
    const c = this.form.controls;
    if (this.form.invalid) {
      this.errors.set({
        email: c.email.invalid
          ? c.email.hasError('required')
            ? 'Escribe tu correo.'
            : 'Revisa tu correo: parece que le falta algo.'
          : undefined,
        password: c.password.invalid ? 'Escribe tu contraseña.' : undefined,
      });
      return;
    }
    this.errors.set({});
    // La contraseña no queda a la vista al enviar el formulario.
    this.showPassword.set(false);
    this.busy.set(true);
    try {
      const { email, password } = this.form.getRawValue();
      const { error } = await this.auth.signIn(email!.trim().toLowerCase(), password!);
      if (error) {
        this.errors.set({ password: translateAuthError(error.message) });
        return;
      }
      this.guest.exit();
      await this.router.navigateByUrl('/home', { replaceUrl: true });
    } catch {
      this.errors.set({ password: 'No se pudo conectar. Revisa tu internet.' });
    } finally {
      this.busy.set(false);
    }
  }
}
