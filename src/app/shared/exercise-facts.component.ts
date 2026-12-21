import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';
import { addIcons } from 'ionicons';
import { alertCircleOutline, checkmarkCircleOutline, fitnessOutline } from 'ionicons/icons';

import { muscleName, patternName } from '../core/anatomy/muscles';
import type { Exercise } from '../core/models';
import { factsFor } from '../core/training/exercise-facts';
import { ExerciseClearanceService } from '../core/exercise-clearance.service';
import { ClearanceUi } from './clearance-ui.service';
import { OneRmCardComponent } from './one-rm-card.component';
import { OwnExerciseUi } from './own-exercise-ui.service';
import { ExplainComponent } from '../pages/workout/parts/explain.component';

/**
 * Tres líneas (para qué sirve, lo bueno y lo que hay que cuidar) y, debajo, la ficha del catálogo:
 * patrón, músculos, errores frecuentes, precauciones y variantes. Lo que no está revisado se
 * muestra como "pendiente de revisión", nunca como un dato confirmado.
 */
@Component({
  selector: 'app-exercise-facts',
  imports: [IonButton, IonIcon, ExplainComponent, OneRmCardComponent],
  template: `
    @if (tags().length > 0) {
      <p class="own-tags">
        @for (t of tags(); track t) {
          <span class="own-tag">{{ t }}</span>
        }
      </p>
    }
    @if (f(); as x) {
      <ul class="facts">
        <li class="para pz-fill-section">
          <ion-icon name="fitness-outline" aria-hidden="true"></ion-icon>
          <span><b>Sirve para:</b> {{ x.para }}</span>
        </li>
      </ul>
      <details class="pz-fold procon">
        <summary>Pros y cuidados</summary>
        <ul class="facts">
          <li class="pro pz-fill-mint">
            <ion-icon name="checkmark-circle-outline" aria-hidden="true"></ion-icon>
            <span>{{ x.pros.join(' · ') }}</span>
          </li>
          <li class="con pz-fill-yellow">
            <ion-icon name="alert-circle-outline" aria-hidden="true"></ion-icon>
            <span>{{ x.contras.join(' · ') }}</span>
          </li>
        </ul>
      </details>
    }
    @if (cleared()) {
      <p class="cleared" role="status">
        Autorizado por tu profesional (lo declaraste tú). Si lo retiras, las rutinas con este ejercicio no se guardan
        con cambios.
        <ion-button fill="outline" size="small" (click)="revoke()">Retirar autorización</ion-button>
      </p>
    }
    @if (showOneRm() && strength() && exercise(); as ex) {
      <app-one-rm-card [exerciseId]="ex.id" (changed)="oneRmChanged.emit()"></app-one-rm-card>
    }
    @if (sheet(); as d) {
      <details class="sheet pz-fold">
        <summary>Ficha técnica {{ d.verified ? '(verificada)' : '(pendiente de revisión)' }}</summary>
        <dl>
          <dt>Patrón de movimiento</dt>
          <dd>{{ d.pattern }}</dd>
          <dt>Tipo</dt>
          <dd>{{ d.type }}</dd>
          <dt>Músculos principales</dt>
          <dd>{{ d.main }}</dd>
          <dt>Músculos secundarios</dt>
          <dd>{{ d.secondary }}</dd>
          @if (d.fn) {
            <dt>Función</dt>
            <dd>{{ d.fn }}</dd>
          }
          @if (d.reps) {
            <dt>Repeticiones orientativas</dt>
            <dd>{{ d.reps }}</dd>
          }
          @if (d.errors.length) {
            <dt>Errores frecuentes</dt>
            <dd>{{ d.errors.join(' · ') }}</dd>
          }
          @if (d.precautions.length) {
            <dt>Precauciones</dt>
            <dd>{{ d.precautions.join(' · ') }}</dd>
          }
          @if (d.safety.length) {
            <dt>Seguridad</dt>
            <dd>{{ d.safety.join(' · ') }}</dd>
          }
          @if (d.variants.length) {
            <dt>Variantes</dt>
            <dd>{{ d.variants.join(' · ') }}</dd>
          }
        </dl>
        @if (!d.verified) {
          <p class="pending">Esta ficha aún no fue revisada: no la tomes como dato confirmado.</p>
          <app-explain label="¿Por qué?">
            Los músculos vienen del dataset original y el patrón, si aparece, se dedujo del nombre. Errores,
            precauciones y variantes: sin información.
          </app-explain>
        }
      </details>
    }
  `,
  styles: `
    .own-tags {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-1);
      margin: 0 0 var(--pz-space-2);
    }
    .own-tag {
      padding: 0 var(--pz-space-2);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-surface);
      color: var(--pz-text);
      font-size: var(--pz-text-sm);
    }
    .facts {
      list-style: none;
      margin: var(--pz-space-2) 0 var(--pz-space-2);
      padding: 0;
      display: grid;
      gap: var(--pz-space-2);
      font-size: var(--pz-text-sm);
      line-height: 1.3;
    }
    /* Cada línea es una etiqueta pastel con ícono y texto (nunca solo color). */
    li {
      display: flex;
      gap: var(--pz-space-2);
      align-items: flex-start;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      color: var(--pz-ink);
    }
    ion-icon {
      flex: none;
      font-size: 1.25rem;
      margin-top: 1px;
      color: var(--pz-ink);
    }
    .sheet {
      font-size: var(--pz-text-sm);
      line-height: 1.35;
    }
    .sheet summary {
      min-height: var(--pz-target);
      font-size: var(--pz-text-md);
    }
    dl {
      margin: 0 0 var(--pz-space-2);
    }
    dt {
      font-weight: 700;
      margin-top: var(--pz-space-2);
    }
    dd {
      margin: 0;
    }
    .cleared {
      margin: var(--pz-space-2) 0;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      font-size: var(--pz-text-sm);
    }
    .cleared ion-button {
      display: block;
      min-height: var(--pz-target);
      margin-top: var(--pz-space-2);
    }
    .pending {
      margin: 0 0 var(--pz-space-1);
      font-weight: 700;
    }
  `,
})
export class ExerciseFactsComponent {
  readonly exercise = input<Exercise | null | undefined>(null);
  /** Falso en el modo invitado: el 1RM se guarda en la cuenta. */
  readonly showOneRm = input(true);
  /** Cambió el 1RM de este ejercicio (para recalcular la sugerencia de carga). */
  readonly oneRmChanged = output();
  private readonly ownUi = inject(OwnExerciseUi);
  private readonly clearances = inject(ExerciseClearanceService);
  private readonly clearanceUi = inject(ClearanceUi);
  readonly cleared = signal(false);
  readonly strength = computed(() => {
    const e = this.exercise();
    return !!e && e.category !== 'stretching' && e.category !== 'cardio' && !e.owner_id;
  });
  /** "Propio" / "De tu pareja" y "Sin revisar" (vacío en el catálogo). */
  readonly tags = computed(() => this.ownUi.tags(this.exercise() ?? undefined));
  readonly f = computed(() => {
    const e = this.exercise();
    return e ? factsFor(e) : null;
  });

  readonly sheet = computed(() => {
    const e = this.exercise();
    if (!e || e.category === 'stretching' || e.category === 'cardio' || e.review_status === undefined) return null;
    const names = (role: 'principal' | 'secundario') =>
      (e.muscles ?? [])
        .filter((m) => m.role === role)
        .map((m) => muscleName(m.code))
        .join(', ') || (role === 'principal' ? 'Sin información' : 'Ninguno registrado');
    return {
      verified: e.review_status === 'verificado',
      pattern: patternName(e.movement_pattern),
      type: e.mechanic === 'compound' ? 'Compuesto' : e.mechanic === 'isolation' ? 'Aislamiento' : 'Sin información',
      main: names('principal'),
      secondary: names('secundario'),
      fn: e.muscle_function ?? null,
      reps:
        e.rep_range_min && e.rep_range_max && e.rep_range_max > 1 ? `${e.rep_range_min} a ${e.rep_range_max}` : null,
      errors: e.common_errors ?? [],
      precautions: e.precautions ?? [],
      safety: e.safety_notes ?? [],
      variants: e.variants ?? [],
    };
  });

  constructor() {
    addIcons({ alertCircleOutline, checkmarkCircleOutline, fitnessOutline });
    effect(() => {
      const id = this.exercise()?.id;
      untracked(() => {
        this.cleared.set(false);
        if (id)
          void this.clearances
            .list()
            .then((s) => this.cleared.set(s.has(id)))
            .catch(() => undefined);
      });
    });
  }

  async revoke() {
    const e = this.exercise();
    if (!e) return;
    if (await this.clearanceUi.revoke(e.id, e.name_es ?? e.name)) this.cleared.set(false);
  }
}
