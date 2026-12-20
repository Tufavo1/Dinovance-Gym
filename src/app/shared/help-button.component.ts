import { Component, ElementRef, inject, signal } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonModal } from '@ionic/angular/ion-modal';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { addIcons } from 'ionicons';
import { helpCircleOutline } from 'ionicons/icons';

import { sectionOf, type SectionVars, TU_SECTION } from './section-vars';
import { PlainPipe } from './plain-symbols';

/** Glosario en palabras simples, para quien nunca ha entrenado. */
const TERMS = [
  {
    term: 'Repetición',
    text: 'Hacer el movimiento completo una vez. Bajar y subir es 1 repetición.',
  },
  {
    term: 'Serie',
    text: 'Un grupo de repeticiones seguidas. "3 series de 10" significa hacer 10 repeticiones, descansar, y repetirlo 3 veces.',
  },
  {
    term: 'Rango (ej: 8 a 12)',
    text: 'Haz al menos 8. Si llegas a 12 y aún te sobran fuerzas, el peso está liviano: la próxima vez subirás.',
  },
  {
    term: 'Repeticiones en reserva',
    text: 'Cuántas repeticiones más podrías haber hecho, con buena técnica, al terminar la serie. Si te quedaban 2, tenías 2 en reserva. Si no podías ni una más, 0: llegaste al máximo.',
  },
  {
    term: 'Qué tan duro fue',
    text: 'Una forma de contar el esfuerzo, de 1 a 10. Va de la mano con las repeticiones en reserva: si te quedaban 2, fue duro (8 de 10). Si no podías más, fue al máximo (10).',
  },
  {
    term: '¿Por qué no ir al límite?',
    text: 'Dejar 1 a 3 repeticiones de margen da casi los mismos resultados, con menos riesgo de lesión y mejor técnica.',
  },
  {
    term: 'Descanso',
    text: 'El tiempo para recuperar el aire entre series. En ejercicios grandes (piernas, espalda) es más largo.',
  },
  {
    term: 'Peso recomendado',
    text: 'Lo calculamos con tus datos y con lo que hiciste antes. Es un punto de partida: si la serie se siente más fácil o más difícil que el objetivo, ajústalo.',
  },
  {
    term: 'Series efectivas',
    text: 'Las series que hiciste cerca de tu límite (te quedaban 3 o menos). Son las que más te hacen progresar.',
  },
  {
    term: 'Kg movidos',
    text: 'La suma de peso por repeticiones de todo el día. Si sube con las semanas, estás progresando.',
  },
  {
    term: 'Esfuerzo del día',
    text: 'Cómo sentiste el entrenamiento completo: 1 es muy suave, como caminar. 10 es lo más duro que puedes.',
  },
];

@Component({
  selector: 'app-help-button',
  imports: [PlainPipe, IonButton, IonButtons, IonIcon, IonModal, IonHeader, IonToolbar, IonTitle, IonContent],
  template: `
    <ion-button (click)="show()" aria-label="¿Qué significa cada término?">
      <ion-icon slot="icon-only" name="help-circle-outline"></ion-icon>
    </ion-button>

    <ion-modal
      aria-label="Ayuda"
      [style.--pz-section]="sec().fill"
      [style.--pz-section-deep]="sec().deep"
      [isOpen]="open()"
      (didDismiss)="open.set(false)"
      [initialBreakpoint]="0.85"
      [breakpoints]="[0, 0.85, 1]"
    >
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-title>¿Qué significa?</ion-title>
            <ion-buttons slot="end">
              <ion-button (click)="open.set(false)">Cerrar</ion-button>
            </ion-buttons>
          </ion-toolbar>
        </ion-header>
        <ion-content class="ion-padding">
          @for (t of terms; track t.term) {
            <section class="term pz-sticker">
              <h3>{{ t.term }}</h3>
              <p>{{ t.text | plain }}</p>
            </section>
          }
        </ion-content>
      </ng-template>
    </ion-modal>
  `,
  styles: `
    .term {
      margin: 0 var(--pz-space-1) var(--pz-space-4) 0;
      padding: var(--pz-space-3) var(--pz-space-4);
      background: var(--pz-surface);
    }
    .term h3 {
      margin: 0 0 var(--pz-space-1);
      font-size: 1.4rem;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .term p {
      margin: 0;
      line-height: 1.4;
    }
  `,
})
export class HelpButtonComponent {
  readonly terms = TERMS;
  readonly open = signal(false);
  /** Color de la pantalla que abre la ayuda. */
  readonly sec = signal<SectionVars>(TU_SECTION);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  show() {
    this.sec.set(sectionOf(this.host.nativeElement));
    this.open.set(true);
  }

  constructor() {
    addIcons({ helpCircleOutline });
  }
}
