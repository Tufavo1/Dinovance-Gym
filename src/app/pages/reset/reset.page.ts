import { Component, inject, signal, type OnDestroy } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { IonButton } from '@ionic/angular/ion-button';
import { IonContent } from '@ionic/angular/ion-content';
import { IonIcon } from '@ionic/angular/ion-icon';
import { ToastController } from '@ionic/angular/toast-controller';
import { addIcons } from 'ionicons';
import { eyeOffOutline, eyeOutline } from 'ionicons/icons';

import { AuthService, translateAuthError } from '../../core/auth.service';
import { BrandLogoComponent } from '../../shared/brand-logo.component';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { lettersAndDigits, passwordsMatch } from '../../shared/password-rules';

/** Crea la contraseña nueva tras abrir el enlace de recuperación. */
@Component({
  selector: 'app-reset',
  imports: [ReactiveFormsModule, IonContent, IonButton, IonIcon, BrandLogoComponent],
  template: `
    <ion-content>
      <app-brand-logo tagline="Entrena con ciencia, no con suerte"></app-brand-logo>
      <form class="page sheet" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <h1>Contraseña nueva</h1>
        <p class="hint">Mínimo 8 caracteres, con letras y números.</p>

        <div class="grp pz-sticker">
          <div class="pz-field">
            <label class="pz-label" for="res-password">Contraseña nueva</label>
            <div class="pz-pass">
              <input
                id="res-password"
                class="pz-input"
                [type]="showPassword() ? 'text' : 'password'"
                autocomplete="new-password"
                formControlName="password"
                [attr.aria-invalid]="passwordError() ? 'true' : null"
                [attr.aria-describedby]="passwordError() ? 'res-password-error' : null"
              />
              <button
                type="button"
                aria-label="Mostrar contraseñas"
                [attr.aria-pressed]="showPassword()"
                (click)="showPassword.set(!showPassword())"
              >
                <ion-icon [name]="showPassword() ? 'eye-off-outline' : 'eye-outline'" aria-hidden="true"></ion-icon>
              </button>
            </div>
            @if (passwordError()) {
              <p class="field-error" id="res-password-error" role="alert">{{ passwordError() }}</p>
            }
          </div>
          <div class="pz-field">
            <label class="pz-label" for="res-password2">Repite la contraseña</label>
            <div class="pz-pass">
              <input
                id="res-password2"
                class="pz-input"
                [type]="showPassword() ? 'text' : 'password'"
                autocomplete="new-password"
                formControlName="password2"
                [attr.aria-invalid]="password2Error() ? 'true' : null"
                [attr.aria-describedby]="password2Error() ? 'res-password2-error' : null"
              />
            </div>
            @if (password2Error()) {
              <p class="field-error" id="res-password2-error" role="alert">{{ password2Error() }}</p>
            }
          </div>
        </div>

        <ion-button type="submit" expand="block" size="large" [disabled]="busy()" [attr.aria-busy]="busy()">
          {{ busy() ? 'Guardando...' : 'Guardar contraseña' }}
        </ion-button>
        @if (formError()) {
          <p class="field-error submit-error" role="alert">{{ formError() }}</p>
        }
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
export class ResetPage implements OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);

  readonly busy = signal(false);
  readonly showPassword = signal(false);
  readonly formError = signal('');
  readonly passwordError = signal('');
  readonly password2Error = signal('');

  readonly form = this.fb.group(
    {
      password: ['', [Validators.required, Validators.minLength(8), lettersAndDigits]],
      password2: ['', [Validators.required]],
    },
    { validators: passwordsMatch },
  );

  constructor() {
    addIcons({ eyeOutline, eyeOffOutline });
  }

  ionViewWillLeave() {
    this.showPassword.set(false);
  }

  ngOnDestroy() {
    this.showPassword.set(false);
  }

  /** Marca cada error junto a su campo; devuelve true si todo está bien. */
  private validate(): boolean {
    const c = this.form.controls;
    this.passwordError.set(
      c.password.hasError('required')
        ? 'Escribe tu contraseña nueva.'
        : c.password.hasError('minlength')
          ? 'Mínimo 8 caracteres.'
          : c.password.hasError('weak')
            ? 'Usa letras y números.'
            : '',
    );
    this.password2Error.set(
      c.password2.hasError('required')
        ? 'Repite la contraseña.'
        : this.form.hasError('mismatch')
          ? 'Las contraseñas no coinciden.'
          : '',
    );
    return !this.passwordError() && !this.password2Error();
  }

  async submit() {
    if (this.busy()) return;
    this.showPassword.set(false);
    this.formError.set('');
    if (!this.validate()) return;
    this.busy.set(true);
    try {
      await this.auth.updatePassword(this.form.getRawValue().password!);
      await presentFeedbackToast(this.toasts, 'Listo, tu contraseña quedó actualizada.');
      await this.router.navigateByUrl('/home', { replaceUrl: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      this.formError.set(msg ? translateAuthError(msg) : 'No se pudo guardar. Inténtalo de nuevo.');
    } finally {
      this.busy.set(false);
    }
  }
}
