import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton } from '@ionic/angular/ion-button';

import { ROUTINE_TEMPLATES, type RoutineTemplate } from '../core/library/templates';
import { dropsPerDay } from '../core/library/templates/vuelta-al-primer';

/** Plantillas incluidas en la app, con lo esencial para decidir: días, duración, exigencia y si pide medir el esfuerzo. */
@Component({
  selector: 'app-template-cards',
  imports: [RouterLink, IonButton],
  template: `
    <section aria-labelledby="tpl-title" class="tpl">
      <h2 id="tpl-title">Plantillas</h2>
      <p class="hint">Rutinas ya armadas. Las puedes revisar y cambiar antes de guardarlas.</p>
      <ul>
        @for (t of templates; track t.id) {
          <li class="card">
            <h3>{{ t.name }}</h3>
            <p class="meta">{{ summary(t) }}</p>
            <div class="row">
              <ion-button
                fill="outline"
                [routerLink]="['/plantilla', t.id]"
                [attr.aria-label]="'Ver la plantilla ' + t.name"
                >Ver</ion-button
              >
              <ion-button
                [routerLink]="['/crear-rutina']"
                [queryParams]="{ plantilla: t.id }"
                [attr.aria-label]="'Usar la plantilla ' + t.name"
                >Usar esta rutina</ion-button
              >
            </div>
          </li>
        }
      </ul>
    </section>
  `,
  styles: `
    .tpl {
      margin: var(--pz-space-4) 0;
    }
    h2 {
      margin: 0;
    }
    ul {
      list-style: none;
      margin: var(--pz-space-2) 0 0;
      padding: 0;
      display: grid;
      gap: var(--pz-space-3);
    }
    .card {
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
    }
    h3 {
      margin: 0;
      font-size: var(--pz-display-1);
      line-height: 1.1;
    }
    .meta {
      margin: var(--pz-space-1) 0 var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .row {
      display: flex;
      gap: var(--pz-space-2);
      flex-wrap: wrap;
    }
    .row ion-button {
      flex: 1 1 8rem;
      min-height: var(--pz-target);
      margin: 0;
    }
  `,
})
export class TemplateCardsComponent {
  readonly templates = ROUTINE_TEMPLATES;

  summary(t: RoutineTemplate): string {
    const minutes = t.days.map((d) => d.minutes);
    const range = `${Math.min(...minutes)}-${Math.max(...minutes)}`;
    const hard = dropsPerDay(t).some((n) => n > 0) ? 'nivel exigente' : 'nivel moderado';
    return `${t.days.length} días · ≈ ${range} min · ${hard}${t.require_effort ? ' · pide anotar el esfuerzo en cada serie' : ''}`;
  }
}
