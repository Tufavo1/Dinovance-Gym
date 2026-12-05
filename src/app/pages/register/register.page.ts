import { Component, inject, signal, type OnDestroy } from '@angular/core';
import {
  type AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToolbar,
  ToastController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { eyeOffOutline, eyeOutline } from 'ionicons/icons';

import { AuthService, translateAuthError } from '../../core/auth.service';
import { BrandLogoComponent } from '../../shared/brand-logo.component';
import { ChoiceCardsComponent } from '../../shared/choice-cards.component';
import { COUNTRY_OPTIONS, GENDER_OPTIONS } from '../../core/models';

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

/** Igual que en Supabase Auth (password_requirements = letters_digits). */
function lettersAndDigits(control: AbstractControl): ValidationErrors | null {
  const v = String(control.value ?? '');
  if (!v) return null;
  return /[A-Za-z]/.test(v) && /\d/.test(v) ? null : { weak: true };
}

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const p = group.get('password')?.value;
  const p2 = group.get('password2')?.value;
  return p && p2 && p !== p2 ? { mismatch: true } : null;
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
          <div class="pz-field">
            <label class="pz-label" for="reg-phone">Teléfono <small>(ej: +56912345678)</small></label>
            <input
              id="reg-phone"
              class="pz-input"
              type="tel"
              inputmode="tel"
              autocomplete="tel"
              formControlName="phone"
              [attr.aria-invalid]="bad('phone') ? 'true' : null"
              [attr.aria-describedby]="bad('phone') ? 'reg-phone-error' : null"
            />
            @if (bad('phone')) {
              <p class="field-error" id="reg-phone-error" role="alert">{{ msg('phone') }}</p>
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
        <ion-button type="submit" expand="block" size="large" [disabled]="busy()" [attr.aria-busy]="busy()">
          {{ busy() ? 'Creando cuenta...' : 'Crear cuenta' }}
        </ion-button>
        @if (formError()) {
          <p class="field-error submit-error" role="alert">{{ formError() }}</p>
        }

        <ion-button fill="clear" expand="block" routerLink="/login"> ¿Ya tienes cuenta? Inicia sesión </ion-button>
      </form>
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
  private readonly toasts = inject(ToastController);

  readonly genders = GENDER_OPTIONS;
  readonly countries = COUNTRY_OPTIONS;
  readonly today = new Date().toISOString().slice(0, 10);
  readonly busy = signal(false);
  readonly showPassword = signal(false);
  /** Error general del envío (red o respuesta del servidor), sobre el botón. */
  readonly formError = signal('');

  readonly form = this.fb.group(
    {
      fullName: ['', [Validators.required, Validators.minLength(3)]],
      phone: ['', [Validators.required, Validators.pattern(/^\+?[0-9 ]{8,15}$/)]],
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
    if (e['pattern']) return 'Formato no válido (ej: +56912345678)';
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
      const { data, error } = await this.auth.signUp(v.email!.trim().toLowerCase(), v.password!, {
        full_name: v.fullName!.trim(),
        phone: v.phone!.replace(/\s+/g, ''),
        birth_date: v.birthDate!,
        gender: v.gender!,
        weight_kg: Number(v.weightKg),
        height_cm: Number(v.heightCm),
        country: v.country!,
      });
      if (error) {
        this.formError.set(translateAuthError(error.message));
        return;
      }
      if (!data.session) {
        await this.toast('Cuenta creada. Revisa tu correo para confirmarla.');
        await this.router.navigateByUrl('/login', { replaceUrl: true });
        return;
      }
      await this.router.navigateByUrl('/onboarding', { replaceUrl: true });
    } catch {
      this.formError.set('No se pudo conectar. Revisa tu internet.');
    } finally {
      this.busy.set(false);
    }
  }

  private async toast(message: string) {
    const t = await this.toasts.create({ message, duration: 3500, position: 'top' });
    await t.present();
  }
}
