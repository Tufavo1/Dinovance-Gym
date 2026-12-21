import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

import { GuestModeService } from '../../core/guest-mode.service';
import { GUEST_ANSWERS_DEFAULT, type GuestAnswers } from '../../core/guest/guest-profile';
import { BODY_AREA_OPTIONS, EXPERIENCE_OPTIONS, PLACE_OPTIONS, PREGNANCY_OPTIONS } from '../../core/models';
import { ChoiceCardsComponent } from '../../shared/choice-cards.component';

const STEPS = 3;

/**
 * Cuestionario temporal del modo invitado, en tres pantallas: nivel, lugar y salud. Las respuestas solo viven en
 * memoria y alimentan la MISMA validación de seguridad que usa un registrado (ver `guest-profile.ts`).
 */
@Component({
  selector: 'app-guest-quiz',
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, ChoiceCardsComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-button (click)="cancel()" aria-label="Salir del modo invitado">Salir</ion-button>
        </ion-buttons>
        <ion-title>Prueba sin cuenta</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        <p class="step" role="status">Paso {{ step() }} de {{ total }}</p>
        @switch (step()) {
          @case (1) {
            <h1>Tu nivel</h1>
            <app-choice-cards
              legend="¿Cuánto has entrenado?"
              [options]="experience"
              [value]="answers().experience"
              (choose)="patch({ experience: $event.value })"
            ></app-choice-cards>
          }
          @case (2) {
            <h1>Tu lugar</h1>
            <app-choice-cards
              legend="¿Dónde entrenas?"
              hint="Define el equipo que tienes."
              [options]="places"
              [value]="answers().place"
              (choose)="patch({ place: $event.value })"
            ></app-choice-cards>
          }
          @default {
            <h1>Tu salud</h1>
            <app-choice-cards
              legend="¿Tienes alguna lesión activa?"
              hint="Marca las zonas. Si no tienes, sigue."
              [options]="areas"
              [multiple]="true"
              [value]="answers().injuryAreas"
              (choose)="toggleArea($event.value, $event.checked)"
            ></app-choice-cards>
            <app-choice-cards
              legend="¿Embarazo o posparto?"
              [options]="pregnancy"
              [value]="answers().pregnancy"
              (choose)="patch({ pregnancy: $event.value })"
            ></app-choice-cards>
            <p class="hint">Esto no reemplaza a tu profesional de salud.</p>
          }
        }
        <ion-button expand="block" size="large" (click)="next()">{{
          step() === total ? 'Ver rutinas' : 'Siguiente'
        }}</ion-button>
        @if (step() > 1) {
          <ion-button expand="block" fill="clear" (click)="back()">Atrás</ion-button>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .step {
      margin: 0 0 var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    ion-button {
      min-height: var(--pz-target);
    }
  `,
})
export class GuestQuizPage {
  private readonly guest = inject(GuestModeService);
  private readonly router = inject(Router);

  readonly total = STEPS;
  readonly experience = EXPERIENCE_OPTIONS;
  readonly places = PLACE_OPTIONS;
  readonly areas = BODY_AREA_OPTIONS;
  readonly pregnancy = PREGNANCY_OPTIONS;

  readonly step = signal(1);
  readonly answers = signal<GuestAnswers>({ ...GUEST_ANSWERS_DEFAULT, ...(this.guest.answers() ?? {}) });

  patch(change: Partial<GuestAnswers>) {
    this.answers.update((a) => ({ ...a, ...change }));
  }

  toggleArea(code: string, checked: boolean) {
    this.answers.update((a) => ({
      ...a,
      injuryAreas: checked ? [...new Set([...a.injuryAreas, code])] : a.injuryAreas.filter((c) => c !== code),
    }));
  }

  back() {
    this.step.update((s) => Math.max(1, s - 1));
  }

  next() {
    if (this.step() < STEPS) {
      this.step.update((s) => s + 1);
      return;
    }
    this.guest.setAnswers(this.answers());
    void this.router.navigateByUrl('/invitado', { replaceUrl: true });
  }

  cancel() {
    this.guest.exit();
    void this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
