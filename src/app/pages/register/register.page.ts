import { Component, inject, signal, type OnDestroy } from '@angular/core';
import {
  type AbstractControl,
  type ValidationErrors,
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { addIcons } from 'ionicons';
import { eyeOffOutline, eyeOutline } from 'ionicons/icons';

import { AuthService, translateAuthError } from '../../core/auth.service';
import { ConsentService } from '../../core/consent.service';
import { GuestModeService } from '../../core/guest-mode.service';
import { todayLocalIso } from '../../core/one-rm.service';
import { SIGNUP_CAP_USER_MESSAGE, isSignupCapError } from '../../core/signup-cap';
import { BrandLogoComponent } from '../../shared/brand-logo.component';
import { ChoiceCardsComponent } from '../../shared/choice-cards.component';
import { COUNTRY_OPTIONS, GENDER_OPTIONS } from '../../core/models';
import { lettersAndDigits, passwordsMatch } from '../../shared/password-rules';

/** Mensaje neutro: no confirma si el correo ya tiene una cuenta. */
export const REGISTER_FAILED_MESSAGE =
  'No pudimos crear la cuenta. Si ya tienes una, inicia sesión o recupera tu contraseña.';

export function registerErrorMessage(message: string): string {
  const m = message.toLowerCase();
  return m.includes('already registered') || m.includes('already been registered')
    ? REGISTER_FAILED_MESSAGE
    : translateAuthError(message);
}

function ageBetween(min: number, max: number) {
  return (control: AbstractControl): ValidationErrors | null => {
    const v = control.value as string;
    if (!v) return null;
    const born = new Date(v + 'T00:00:00');
    if (Number.isNaN(born.getTime())) return { date: true };
    const now = new Date();
    let age = now.getFullYear() - born.getFullYear();
    const hadBirthday =
      now.getMonth() > born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() >= born.getDate());
    if (!hadBirthday) age--;
    return age >= min && age <= max ? null : { age: { min, max } };
  };
}

@Component({
  selector: 'app-register',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    BrandLogoComponent,
    ChoiceCardsComponent,
    IonBackButton,
    IonButtons,
    IonButton,
    IonContent,
    IonHeader,
    IonIcon,
    IonTitle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/login" text="Entrar"></ion-back-button>
        </ion-buttons>
        <ion-title>Crear cuenta</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <app-brand-logo [small]="true"></app-brand-logo>
      @if (checkEmail()) {
        <section class="page sheet" aria-labelledby="reg-check">
          <h1 id="reg-check" tabindex="-1">Revisa tu correo</h1>
          <p role="status">Te enviamos un enlace para confirmar tu cuenta. Ábrelo y luego entra.</p>
          <ion-button expand="block" size="large" routerLink="/login">Ir a entrar</ion-button>
        </section>
      } @else {
        <form class="page sheet" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <section class="grp pz-sticker" aria-labelledby="reg-h-a">
            <h2 class="a" id="reg-h-a">Tus datos</h2>

            <div class="pz-field">
              <label class="pz-label" for="reg-fullName">Nombre completo</label>
              <input
                id="reg-fullName"
                class="pz-input"
                type="text"
                autocomplete="name"
                formControlName="fullName"
                [attr.aria-invalid]="bad('fullName') ? 'true' : null"
                [attr.aria-describedby]="bad('fullName') ? 'reg-fullName-error' : null"
              />
              @if (bad('fullName')) {
                <p class="field-error" id="reg-fullName-error" role="alert">{{ msg('fullName') }}</p>
              }
            </div>
            <app-choice-cards
              legend="Género"
              [options]="genders"
              [value]="form.controls.gender.value ?? ''"
              [columns]="2"
              [error]="bad('gender') ? msg('gender') : ''"
              errorId="reg-gender-error"
              (choose)="pickGender($event.value)"
            />

            <div class="pz-field">
              <label class="pz-label" for="reg-birthDate">Fecha de nacimiento</label>
              <input
                id="reg-birthDate"
                class="pz-input"
                type="date"
                [max]="today"
                formControlName="birthDate"
                [attr.aria-invalid]="bad('birthDate') ? 'true' : null"
                [attr.aria-describedby]="bad('birthDate') ? 'reg-birthDate-error' : null"
              />
              @if (bad('birthDate')) {
                <p class="field-error" id="reg-birthDate-error" role="alert">{{ msg('birthDate') }}</p>
              }
            </div>
            <div class="pz-field">
              <label class="pz-label" for="reg-weightKg">Peso (kg)</label>
              <input
                id="reg-weightKg"
                class="pz-input"
                type="number"
                inputmode="decimal"
                formControlName="weightKg"
                [attr.aria-invalid]="bad('weightKg') ? 'true' : null"
                [attr.aria-describedby]="bad('weightKg') ? 'reg-weightKg-error' : null"
              />
              @if (bad('weightKg')) {
                <p class="field-error" id="reg-weightKg-error" role="alert">{{ msg('weightKg') }}</p>
              }
            </div>
            <div class="pz-field">
              <label class="pz-label" for="reg-heightCm">Altura (cm)</label>
              <input
                id="reg-heightCm"
                class="pz-input"
                type="number"
                inputmode="decimal"
                formControlName="heightCm"
                [attr.aria-invalid]="bad('heightCm') ? 'true' : null"
                [attr.aria-describedby]="bad('heightCm') ? 'reg-heightCm-error' : null"
              />
              @if (bad('heightCm')) {
                <p class="field-error" id="reg-heightCm-error" role="alert">{{ msg('heightCm') }}</p>
              }
            </div>
            <div class="pz-field">
              <label class="pz-label" for="reg-country">País</label>
              <select
                id="reg-country"
                class="pz-input"
                formControlName="country"
                [attr.aria-invalid]="bad('country') ? 'true' : null"
                [attr.aria-describedby]="bad('country') ? 'reg-country-error' : null"
              >
                @for (c of countries; track c) {
                  <option [value]="c">{{ c }}</option>
                }
              </select>
              @if (bad('country')) {
                <p class="field-error" id="reg-country-error" role="alert">{{ msg('country') }}</p>
              }
            </div>
          </section>

          <section class="grp pz-sticker" aria-labelledby="reg-h-b">
            <h2 class="b" id="reg-h-b">Tu cuenta</h2>

            <div class="pz-field">
              <label class="pz-label" for="reg-email">Correo</label>
              <input
                id="reg-email"
                class="pz-input"
                type="email"
                inputmode="email"
                autocomplete="email"
                formControlName="email"
                [attr.aria-invalid]="bad('email') ? 'true' : null"
                [attr.aria-describedby]="bad('email') ? 'reg-email-error' : null"
              />
              @if (bad('email')) {
                <p class="field-error" id="reg-email-error" role="alert">{{ msg('email') }}</p>
              }
            </div>
            <div class="pz-field">
              <label class="pz-label" for="reg-password"
                >Contraseña <small>(mínimo 8 caracteres, con letras y números)</small></label
              >
              <div class="pz-pass">
                <input
                  id="reg-password"
                  class="pz-input"
                  [type]="showPassword() ? 'text' : 'password'"
                  autocomplete="new-password"
                  formControlName="password"
                  [attr.aria-invalid]="bad('password') ? 'true' : null"
                  [attr.aria-describedby]="bad('password') ? 'reg-password-error' : null"
                />
                @if (true) {
                  <button
                    type="button"
                    aria-label="Mostrar contraseñas"
                    [attr.aria-pressed]="showPassword()"
                    (click)="showPassword.set(!showPassword())"
                  >
                    <ion-icon [name]="showPassword() ? 'eye-off-outline' : 'eye-outline'" aria-hidden="true"></ion-icon>
                  </button>
                }
              </div>
              @if (bad('password')) {
                <p class="field-error" id="reg-password-error" role="alert">{{ msg('password') }}</p>
              }
            </div>
            <div class="pz-field">
              <label class="pz-label" for="reg-password2">Repite la contraseña</label>
              <div class="pz-pass">
                <input
                  id="reg-password2"
                  class="pz-input"
                  [type]="showPassword() ? 'text' : 'password'"
                  autocomplete="new-password"
                  formControlName="password2"
                  [attr.aria-invalid]="bad('password2') || mismatch() ? 'true' : null"
                  [attr.aria-describedby]="bad('password2') || mismatch() ? 'reg-password2-error' : null"
                />
              </div>
              @if (bad('password2') || mismatch()) {
                <p class="field-error" id="reg-password2-error" role="alert">
                  {{ mismatch() ? 'Las contraseñas no coinciden' : msg('password2') }}
                </p>
              }
            </div>
          </section>
          <p class="legal">Al crear tu cuenta aceptas la <a routerLink="/privacidad">Política de privacidad</a>.</p>
          <ion-button type="submit" expand="block" size="large" [disabled]="busy()" [attr.aria-busy]="busy()">
            {{ busy() ? 'Creando cuenta...' : 'Crear cuenta' }}
          </ion-button>
          @if (formError()) {
            <p class="field-error submit-error" role="alert">{{ formError() }}</p>
          }

          <ion-button fill="clear" expand="block" routerLink="/login"> ¿Ya tienes cuenta? Inicia sesión </ion-button>
          <ion-button fill="clear" expand="block" routerLink="/invitado">Seguir sin cuenta</ion-button>
        </form>
      }
    </ion-content>
  `,
  styles: `
    .grp {
      margin: 0 0 var(--pz-space-5);
      padding: var(--pz-space-2) var(--pz-space-4) var(--pz-space-2);
      background: var(--pz-surface);
    }
    .grp h2:first-child {
      margin-top: var(--pz-space-3);
    }
    /* Cada bloque del formulario lleva su pastel en la pastilla del título. */
    .legal {
      margin: 0 0 var(--pz-space-3);
      text-align: center;
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
    }
    .legal a {
      display: inline-block;
      padding-block: var(--pz-space-3);
      color: var(--pz-accent-text);
      font-weight: 700;
    }
    h2.a::after {
      background: var(--pz-sky);
    }
    h2.b::after {
      background: var(--pz-mint);
    }
  `,
})
export class RegisterPage implements OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly guest = inject(GuestModeService);
  private readonly consent = inject(ConsentService);

  readonly genders = GENDER_OPTIONS;
  readonly countries = COUNTRY_OPTIONS;
  /** Fecha de hoy en la zona del teléfono (ERR-003: con UTC, de noche en Chile salía mañana). */
  readonly today = todayLocalIso();
  readonly busy = signal(false);
  readonly showPassword = signal(false);
  /** Error general del envío (red o respuesta del servidor), sobre el botón. */
  readonly formError = signal('');
  /** La cuenta se creó pero falta confirmar el correo (no hay sesión todavía). */
  readonly checkEmail = signal(false);

  readonly form = this.fb.group(
    {
      fullName: ['', [Validators.required, Validators.minLength(3)]],
      gender: ['', [Validators.required]],
      birthDate: ['', [Validators.required, ageBetween(14, 100)]],
      weightKg: ['', [Validators.required, Validators.min(20), Validators.max(400)]],
      heightCm: ['', [Validators.required, Validators.min(80), Validators.max(250)]],
      country: ['Chile', [Validators.required]],
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(8), lettersAndDigits]],
      password2: ['', [Validators.required]],
    },
    { validators: passwordsMatch },
  );

  constructor() {
    addIcons({ eyeOutline, eyeOffOutline });
  }

  pickGender(value: string) {
    this.form.controls.gender.setValue(value);
    this.form.controls.gender.markAsTouched();
  }

  bad(name: string): boolean {
    const c = this.form.get(name);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  mismatch(): boolean {
    const c = this.form.get('password2');
    return !!this.form.errors?.['mismatch'] && !!c && (c.touched || c.dirty);
  }

  msg(name: string): string {
    const e = this.form.get(name)?.errors;
    if (!e) return '';
    if (e['required']) return 'Este campo es obligatorio';
    if (e['email']) return 'Escribe un correo válido';
    if (e['minlength']) return `Mínimo ${e['minlength'].requiredLength} caracteres`;
    if (e['min']) return `El valor mínimo es ${e['min'].min}`;
    if (e['max']) return `El valor máximo es ${e['max'].max}`;
    if (e['age']) return `La edad debe estar entre ${e['age'].min} y ${e['age'].max} años`;
    if (e['date']) return 'Fecha no válida';
    if (e['weak']) return 'Usa letras y números';
    return 'Dato no válido';
  }

  ionViewWillLeave() {
    this.showPassword.set(false);
  }

  ngOnDestroy() {
    this.showPassword.set(false);
  }

  async submit() {
    // La contraseña no queda a la vista al enviar el formulario.
    this.showPassword.set(false);
    this.form.markAllAsTouched();
    this.formError.set('');
    if (this.form.invalid || this.busy()) {
      this.formError.set('Revisa los campos marcados en rojo.');
      return;
    }
    this.busy.set(true);
    try {
      const v = this.form.getRawValue();
      const email = v.email!.trim().toLowerCase();
      const { data, error } = await this.auth.signUp(email, v.password!, {
        full_name: v.fullName!.trim(),
        birth_date: v.birthDate!,
        gender: v.gender!,
        weight_kg: Number(v.weightKg),
        height_cm: Number(v.heightCm),
        country: v.country!,
      });
      if (error) {
        // Tope diario de cuentas nuevas: el servidor responde un 500 genérico; se avisa en llano.
        this.formError.set(isSignupCapError(error) ? SIGNUP_CAP_USER_MESSAGE : registerErrorMessage(error.message));
        return;
      }
      // Ya hay cuenta: lo temporal del modo invitado no se conserva.
      this.guest.exit();
      if (!data.session) {
        // Falta confirmar el correo: no se guarda nada en el teléfono; en su primer ingreso la hoja de Inicio pide la política.
        this.checkEmail.set(true);
        return;
      }
      // Al crear la cuenta aceptó la política; si no se puede registrar ahora, la hoja de Inicio la vuelve a pedir.
      await this.consent.acceptPolicy().catch(() => undefined);
      await this.router.navigateByUrl('/onboarding', { replaceUrl: true });
    } catch {
      this.formError.set('No se pudo conectar. Revisa tu internet.');
    } finally {
      this.busy.set(false);
    }
  }
}
