import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';

import { OneRmError, OneRmService, todayLocalIso, validateOneRmKg, type OneRm } from '../core/one-rm.service';
import { TrainingModeService } from '../core/training-mode.service';
import { formatDay, formatKg } from './format';
import { TermHelpComponent } from './term-help.component';

let nextId = 0;

/**
 * "Mi 1RM": el máximo peso que la persona puede levantar 1 vez con buena técnica. Se anota a mano (kg y fecha), se ve
 * el historial y se puede borrar una marca. Sirve para que la sugerencia de carga diga en qué se basa y qué porcentaje
 * del máximo representa.
 */
@Component({
  selector: 'app-one-rm-card',
  imports: [IonButton, TermHelpComponent],
  template: `
    <details class="rm pz-fold">
      <summary>
        {{ basic() ? 'Mi máximo de una repetición' : 'Mi 1RM' }}
        @if (latest(); as l) {
          · {{ kgText(l.kg) }}
        }
      </summary>
      <app-term-help term="rm"></app-term-help>
      @if (latest(); as l) {
        <p class="cur">
          Vigente: <strong>{{ kgText(l.kg) }}</strong> (medido el {{ dayText(l.measured_on) }}). Si tiene más de 12
          semanas, la app lo ignora y vuelve a estimarlo con tus series.
        </p>
      } @else {
        <p class="hint">
          Aún no anotas tu máximo para este ejercicio. No hace falta probarlo: la app lo estima con tus series.
        </p>
      }
      <form (submit)="$event.preventDefault(); save()">
        <div class="pz-field">
          <label class="pz-label" [for]="id + '-kg'">{{ basic() ? 'Kilos de tu máximo' : 'Kilos de tu 1RM' }}</label>
          <input
            [id]="id + '-kg'"
            class="pz-input"
            type="number"
            inputmode="decimal"
            min="1"
            max="1000"
            step="0.25"
            [value]="kg()"
            [attr.aria-invalid]="error() ? 'true' : null"
            [attr.aria-describedby]="error() ? id + '-err' : null"
            (input)="kg.set($any($event.target).value)"
          />
        </div>
        <div class="pz-field">
          <label class="pz-label" [for]="id + '-on'">Fecha de la medición</label>
          <input
            [id]="id + '-on'"
            class="pz-input"
            type="date"
            [max]="today"
            [value]="on()"
            (input)="on.set($any($event.target).value)"
          />
        </div>
        @if (error()) {
          <p class="err" role="alert" [id]="id + '-err'">{{ error() }}</p>
        }
        <ion-button type="submit" [disabled]="busy()">Guardar</ion-button>
      </form>
      @if (history().length) {
        <h4>Historial</h4>
        <ul class="hist">
          @for (h of history(); track h.id) {
            <li>
              <span>{{ kgText(h.kg) }} · {{ dayText(h.measured_on) }}</span>
              <ion-button
                fill="clear"
                color="danger"
                size="small"
                [attr.aria-label]="'Borrar la marca de ' + kgText(h.kg) + ' del ' + dayText(h.measured_on)"
                (click)="remove(h)"
                >Borrar</ion-button
              >
            </li>
          }
        </ul>
      }
    </details>
  `,
  styles: `
    .rm summary {
      min-height: var(--pz-target);
    }
    .cur {
      margin: var(--pz-space-2) 0;
    }
    form ion-button {
      min-height: var(--pz-target);
    }
    .err {
      color: var(--pz-danger);
      font-weight: 700;
      margin: 0 0 var(--pz-space-2);
    }
    h4 {
      margin: var(--pz-space-3) 0 var(--pz-space-1);
    }
    .hist {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .hist li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--pz-space-2);
      min-height: var(--pz-target);
    }
  `,
})
export class OneRmCardComponent {
  private readonly svc = inject(OneRmService);
  readonly basic = inject(TrainingModeService).isBasic;
  readonly exerciseId = input.required<string>();
  /** Se avisó un cambio (para que la sugerencia de carga se recalcule). */
  readonly changed = output();

  readonly id = `onerm-${nextId++}`;
  readonly today = todayLocalIso();
  readonly history = signal<OneRm[]>([]);
  readonly latest = signal<OneRm | null>(null);
  readonly kg = signal('');
  readonly on = signal(todayLocalIso());
  readonly error = signal('');
  readonly busy = signal(false);

  constructor() {
    effect(() => {
      const id = this.exerciseId();
      untracked(() => void this.load(id));
    });
  }

  kgText = (n: number) => formatKg(n, 2);
  dayText = (iso: string) => formatDay(iso, true);

  private async load(id: string) {
    try {
      const list = await this.svc.history(id);
      this.history.set(list);
      this.latest.set(list[0] ?? null);
    } catch {
      this.history.set([]);
      this.latest.set(null);
    }
  }

  async save() {
    if (this.busy()) return;
    const v = validateOneRmKg(Number(String(this.kg()).replace(',', '.')));
    if (!v.ok) {
      this.error.set(v.message);
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.svc.add(this.exerciseId(), v.kg, this.on() || undefined);
      this.kg.set('');
      await this.load(this.exerciseId());
      this.changed.emit();
    } catch (e) {
      this.error.set(e instanceof OneRmError ? e.message : 'No se pudo guardar el 1RM. Revisa tu internet.');
    } finally {
      this.busy.set(false);
    }
  }

  async remove(h: OneRm) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.svc.remove(h.id);
      await this.load(this.exerciseId());
      this.changed.emit();
    } catch (e) {
      this.error.set(e instanceof OneRmError ? e.message : 'No se pudo borrar. Revisa tu internet.');
    } finally {
      this.busy.set(false);
    }
  }
}
