import { Component, inject, input } from '@angular/core';
import { IonSegment } from '@ionic/angular/ion-segment';
import { IonSegmentButton } from '@ionic/angular/ion-segment-button';
import { NavController } from '@ionic/angular/nav-controller';
import type { SegmentCustomEvent } from '@ionic/angular';

export interface SegmentLink {
  value: string;
  label: string;
  url: string;
}

/**
 * Segmento de navegación entre pantallas hermanas (patrón de "pestañas dentro de una pestaña").
 * Cada opción lleva a su propia URL, así los enlaces y el botón Atrás siguen funcionando.
 */
@Component({
  selector: 'app-segment-nav',
  imports: [IonSegment, IonSegmentButton],
  template: `
    <ion-segment [value]="active()" [attr.aria-label]="label()" (ionChange)="go($event)" [swipeGesture]="false">
      @for (l of links(); track l.value) {
        <ion-segment-button [value]="l.value">{{ l.label }}</ion-segment-button>
      }
    </ion-segment>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      box-sizing: border-box;
      padding: var(--pz-space-2) var(--pz-space-4) var(--pz-space-3);
      max-width: 480px;
      margin: 0 auto;
    }
    /* Mismo ancho en todas las pantallas: el segmento llena la fila y cada opción reparte por igual. */
    ion-segment {
      width: 100%;
    }
    ion-segment-button {
      flex: 1 1 0;
      min-width: 0;
    }
  `,
})
export class SegmentNavComponent {
  private readonly nav = inject(NavController);

  readonly links = input.required<readonly SegmentLink[]>();
  readonly active = input.required<string>();
  readonly label = input('Secciones');

  go(ev: Event) {
    const value = (ev as SegmentCustomEvent).detail.value;
    if (typeof value !== 'string' || value === this.active()) return;
    const link = this.links().find((l) => l.value === value);
    if (link) void this.nav.navigateRoot(link.url, { animated: false });
  }
}

export type PlanSection = 'rutina' | 'rutinas' | 'crear';

const PLAN_LINKS: readonly SegmentLink[] = [
  { value: 'rutina', label: 'Mi rutina', url: '/rutina' },
  { value: 'rutinas', label: 'Mis rutinas', url: '/rutinas' },
  { value: 'crear', label: 'Crear', url: '/crear-rutina' },
];

/** Segmento de la pestaña Plan: Mi rutina, Mis rutinas y Crear. */
@Component({
  selector: 'app-plan-switcher',
  imports: [SegmentNavComponent],
  template: `<app-segment-nav [links]="links" [active]="active()" label="Secciones del plan" />`,
})
export class PlanSwitcherComponent {
  readonly active = input.required<PlanSection>();
  readonly links = PLAN_LINKS;
}

export type ProgressSection = 'resumen' | 'semana' | 'evolucion';

const PROGRESS_LINKS: readonly SegmentLink[] = [
  { value: 'resumen', label: 'Resumen', url: '/progreso' },
  { value: 'semana', label: 'Semana', url: '/informe' },
  { value: 'evolucion', label: 'Evolución', url: '/evolucion' },
];

/** Segmento de la pestaña Progreso: Resumen, Semana y Evolución. */
@Component({
  selector: 'app-progress-switcher',
  imports: [SegmentNavComponent],
  template: `<app-segment-nav [links]="links" [active]="active()" label="Secciones del progreso" />`,
})
export class ProgressSwitcherComponent {
  readonly active = input.required<ProgressSection>();
  readonly links = PROGRESS_LINKS;
}
