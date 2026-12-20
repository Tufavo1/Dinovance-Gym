import { Component, computed, input } from '@angular/core';

import type { CreatorSnapshot } from '../core/library/compatibility';
import { BODY_AREA_OPTIONS, EXPERIENCE_OPTIONS, GENDER_OPTIONS, labelOf } from '../core/models';
import { goalLabel } from './goal-label';
import { formatKg } from './format';

/** "Sobre quien la creó": solo lo que esa persona decidió mostrar. Si no marcó nada, lo dice. */
@Component({
  selector: 'app-creator-facts',
  template: `
    <section [attr.aria-label]="'Datos de ' + (creator().alias || 'quien la creó')">
      <p class="who">
        Creada por <strong>{{ creator().alias || 'Anónimo' }}</strong>
      </p>
      <p class="unverified">Persona de la comunidad · no verificada. Los nombres públicos pueden repetirse.</p>
      @if (facts().length) {
        <dl>
          @for (f of facts(); track f.label) {
            <div>
              <dt>{{ f.label }}</dt>
              <dd>{{ f.value }}</dd>
            </div>
          }
        </dl>
      } @else {
        <p class="none">No compartió datos personales.</p>
      }
    </section>
  `,
  styles: `
    .who {
      margin: 0;
    }
    .unverified {
      margin: 0 0 var(--pz-space-2);
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
      gap: var(--pz-space-2);
      margin: 0;
    }
    dl div {
      padding: var(--pz-space-2) var(--pz-space-3);
      border: 1px solid var(--pz-line);
      border-radius: var(--pz-radius-control);
    }
    dt {
      color: var(--pz-text-2);
      font-size: var(--pz-text-xs);
    }
    dd {
      margin: 0;
      font-weight: 700;
    }
    .none {
      margin: 0;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
  `,
})
export class CreatorFactsComponent {
  readonly creator = input.required<CreatorSnapshot>();
  readonly facts = computed(() => creatorFacts(this.creator()));
}

/** El servidor entrega rangos ("30-34", "80-84"); si llega un número suelto se muestra igual con su unidad. */
const withUnit = (v: number | string, unit: string): string => `${v} ${unit}`;

const area = (c: string): string => labelOf(BODY_AREA_OPTIONS, c).split(' / ')[0].toLowerCase();

/** Pares etiqueta/valor de lo que la persona eligió mostrar (función pura, probada aparte). */
export function creatorFacts(c: CreatorSnapshot): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  if (c.edad !== undefined) out.push({ label: 'Edad', value: withUnit(c.edad, 'años') });
  if (c.sexo !== undefined) out.push({ label: 'Sexo', value: labelOf(GENDER_OPTIONS, c.sexo) });
  if (c.peso_kg !== undefined)
    out.push({
      label: 'Peso',
      value: typeof c.peso_kg === 'number' ? formatKg(c.peso_kg, 1) : withUnit(c.peso_kg, 'kg'),
    });
  if (c.estatura_cm !== undefined) out.push({ label: 'Estatura', value: withUnit(c.estatura_cm, 'cm') });
  if (c.nivel !== undefined) out.push({ label: 'Nivel', value: labelOf(EXPERIENCE_OPTIONS, c.nivel).split(' (')[0] });
  if (c.objetivo !== undefined) out.push({ label: 'Objetivo', value: goalLabel(c.objetivo) || c.objetivo });
  if (c.dias !== undefined) out.push({ label: 'Días por semana', value: String(c.dias) });
  if (c.lesiones !== undefined) {
    out.push({
      label: 'Lesiones',
      value: c.lesiones.length ? c.lesiones.map((l) => `${area(l.zona)} (${l.estado})`).join(', ') : 'Sin lesiones',
    });
  }
  if (c.condiciones !== undefined) {
    out.push({ label: 'Condiciones', value: c.condiciones.length ? c.condiciones.join(', ') : 'Sin condiciones' });
  }
  if (c.embarazo !== undefined) out.push({ label: 'Embarazo', value: c.embarazo ? 'Sí' : 'No' });
  return out;
}
