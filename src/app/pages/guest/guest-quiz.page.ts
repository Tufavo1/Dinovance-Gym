import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

import { guestReturnUrl } from '../../core/guards';
import { GuestModeService } from '../../core/guest-mode.service';
import { GUEST_ANSWERS_DEFAULT, type GuestAnswers } from '../../core/guest/guest-profile';
import { BODY_AREA_OPTIONS, EXPERIENCE_OPTIONS, PLACE_OPTIONS, PREGNANCY_OPTIONS } from '../../core/models';
import { ChoiceCardsComponent } from '../../shared/choice-cards.component';

const INJURY_OPTIONS = [
  { value: 'no', label: 'No' },
  { value: 'si', label: 'Sí, en alguna zona' },
];

/**
 * Cuestionario temporal del modo invitado, en UNA pantalla y 4 bloques: nivel, lugar, lesiones y embarazo. Nivel y
 * lugar vienen con un valor razonable; lesiones y embarazo (seguridad) deben responderse a propósito. Las respuestas
 * solo viven en memoria y alimentan la MISMA validación de seguridad que usa un registrado (ver `guest-profile.ts`).
 */
@Component({
  selector: 'app-guest-quiz',
  imports: [
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonButton,
    IonContent,
    IonFooter,
    ChoiceCardsComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="back" text="Atrás"></ion-back-button></ion-buttons>
        <ion-title>4 preguntas</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        <h1>Para saber si te conviene</h1>
        <app-choice-cards
          legend="¿Cuánto has entrenado?"
          [options]="experience"
          [value]="experienceValue()"
          (choose)="experienceValue.set($event.value)"
        ></app-choice-cards>
        <app-choice-cards
          legend="¿Dónde entrenas?"
          [options]="places"
          [columns]="2"
          [value]="placeValue()"
          (choose)="placeValue.set($event.value)"
        ></app-choice-cards>
        <app-choice-cards
          legend="¿Tienes una lesión activa?"
          [options]="injuryOptions"
          [columns]="2"
          [value]="injury() ?? ''"
          [error]="showErrors() && !injury() ? 'Elige una opción.' : ''"
          errorId="q-injury-error"
          (choose)="setInjury($event.value)"
        ></app-choice-cards>
        @if (injury() === 'si') {
          <app-choice-cards
            legend="¿En qué zonas?"
            [options]="areas"
            [multiple]="true"
            [columns]="2"
            [value]="areaValues()"
            [error]="showErrors() && areaValues().length === 0 ? 'Marca al menos una zona.' : ''"
            errorId="q-areas-error"
            (choose)="toggleArea($event.value, $event.checked)"
          ></app-choice-cards>
        }
        <app-choice-cards
          legend="¿Embarazo o posparto?"
          [options]="pregnancy"
          [value]="pregnancyValue() ?? ''"
          [error]="showErrors() && !pregnancyValue() ? 'Elige una opción.' : ''"
          errorId="q-pregnancy-error"
          (choose)="pregnancyValue.set($event.value)"
        ></app-choice-cards>
        <p class="hint">Esto no reemplaza a tu profesional de salud.</p>
        <p class="hint">Tus respuestas no salen de este teléfono. <a routerLink="/privacidad">Privacidad</a></p>
      </div>
    </ion-content>
    <ion-footer class="ion-no-border">
      <div class="bar">
        <ion-button expand="block" size="large" (click)="done()">Listo</ion-button>
      </div>
    </ion-footer>
  `,
  styles: `
    .hint a {
      display: inline-block;
      padding-block: var(--pz-space-3);
      color: var(--pz-accent-text);
      font-weight: 700;
    }
    .bar {
      max-width: 640px;
      margin: 0 auto;
      padding: var(--pz-space-2) var(--pz-space-4);
      background: var(--pz-bg);
    }
    ion-button {
      min-height: var(--pz-target);
    }
  `,
})
export class GuestQuizPage {
  private readonly guest = inject(GuestModeService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly experience = EXPERIENCE_OPTIONS;
  readonly places = PLACE_OPTIONS;
  readonly areas = BODY_AREA_OPTIONS;
  readonly pregnancy = PREGNANCY_OPTIONS;
  readonly injuryOptions = INJURY_OPTIONS;

  /** A dónde vuelve al terminar: la rutina que se estaba mirando (solo dentro de /invitado). */
  readonly back = guestReturnUrl(this.route.snapshot?.queryParamMap?.get('volver'));

  private readonly prior = this.guest.answers();
  readonly experienceValue = signal(this.prior?.experience ?? GUEST_ANSWERS_DEFAULT.experience);
  readonly placeValue = signal(this.prior?.place ?? GUEST_ANSWERS_DEFAULT.place);
  /** Sin valor por defecto: lesiones y embarazo son de seguridad y se responden a propósito. */
  readonly injury = signal<'no' | 'si' | null>(this.prior ? (this.prior.injuryAreas.length ? 'si' : 'no') : null);
  readonly areaValues = signal<string[]>([...(this.prior?.injuryAreas ?? [])]);
  readonly pregnancyValue = signal<string | null>(this.prior?.pregnancy ?? null);
  readonly showErrors = signal(false);

  readonly answers = computed<GuestAnswers | null>(() => {
    const injury = this.injury();
    const pregnancy = this.pregnancyValue();
    if (!injury || !pregnancy) return null;
    if (injury === 'si' && this.areaValues().length === 0) return null;
    return {
      experience: this.experienceValue(),
      place: this.placeValue(),
      injuryAreas: injury === 'si' ? this.areaValues() : [],
      pregnancy,
    };
  });

  setInjury(value: string) {
    this.injury.set(value === 'si' ? 'si' : 'no');
  }

  toggleArea(code: string, checked: boolean) {
    this.areaValues.update((a) => (checked ? [...new Set([...a, code])] : a.filter((c) => c !== code)));
  }

  done() {
    const answers = this.answers();
    if (!answers) {
      this.showErrors.set(true);
      return;
    }
    this.guest.setAnswers(answers);
    void this.router.navigateByUrl(this.back, { replaceUrl: true });
  }
}
