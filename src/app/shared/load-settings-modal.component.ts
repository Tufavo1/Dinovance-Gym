import { Component, ElementRef, effect, inject, input, output, signal } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonModal } from '@ionic/angular/ion-modal';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

import {
  DEFAULT_LOAD_SETTINGS,
  LOAD_KIND_OPTIONS,
  LOAD_UNIT_OPTIONS,
  parseLoad,
  type LoadKind,
  type LoadSettings,
  type LoadUnit,
} from '../core/progression/load-units';
import { TU_SECTION, sectionOf, type SectionVars } from './section-vars';

/**
 * Configuración de la carga de un ejercicio para ESTA persona: unidad (kg, lb, niveles, placas u
 * otra), tipo de carga, salto mínimo, rango de la máquina y carga inicial. Todo es opcional: lo que
 * se deja vacío queda sin definir y la app no lo inventa.
 */
@Component({
  selector: 'app-load-settings-modal',
  imports: [IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonContent, IonFooter, IonButton],
  template: `
    <ion-modal
      aria-label="Ajustes de carga"
      [style.--pz-section]="sec().fill"
      [style.--pz-section-deep]="sec().deep"
      [isOpen]="open()"
      (didDismiss)="closed.emit()"
      [initialBreakpoint]="0.95"
      [breakpoints]="[0, 0.95]"
    >
      <ng-template>
        <ion-header>
          <ion-toolbar>
            <ion-title>Ajustar carga</ion-title>
            <ion-buttons slot="end"><ion-button (click)="closed.emit()">Cancelar</ion-button></ion-buttons>
          </ion-toolbar>
        </ion-header>
        <ion-content class="ion-padding">
          <h2 class="name">{{ exerciseName() }}</h2>
          <p class="hint">Solo para ti. Deja en blanco lo que no sepas.</p>
          @if (error()) {
            <p class="error" id="load-settings-error" role="alert">{{ error() }}</p>
          }

          <div class="pz-field">
            <label class="pz-label" for="ls-unit">Unidad</label>
            <select id="ls-unit" class="pz-input" (change)="unit.set($any($event.target).value)">
              @for (u of unitOptions; track u.value) {
                <option [value]="u.value" [selected]="unit() === u.value">{{ u.label }}</option>
              }
            </select>
          </div>
          @if (unit() === 'nivel' || unit() === 'placas') {
            <p class="hint">Los niveles y las placas se guardan tal cual: no se convierten a kilos.</p>
          }
          @if (unit() === 'otro') {
            <div class="pz-field">
              <label class="pz-label" for="ls-unit-label">Nombre de la unidad</label>
              <input
                id="ls-unit-label"
                class="pz-input"
                type="text"
                placeholder="Ej: muescas"
                maxlength="20"
                [value]="unitLabel()"
                (input)="unitLabel.set($any($event.target).value)"
                [attr.aria-invalid]="errorField() === 'unitLabel' ? 'true' : null"
                [attr.aria-describedby]="errorField() === 'unitLabel' ? 'load-settings-error' : null"
              />
            </div>
          }

          <div class="pz-field">
            <label class="pz-label" for="ls-kind">Qué se registra</label>
            <select id="ls-kind" class="pz-input" (change)="kind.set($any($event.target).value)">
              @for (k of kindOptions; track k.value) {
                <option [value]="k.value" [selected]="kind() === k.value">{{ k.label }}</option>
              }
            </select>
            <p class="hint">{{ kindHint() }}</p>
          </div>

          <div class="pz-field">
            <label class="pz-label" for="ls-increment">Salto mínimo disponible</label>
            <input
              id="ls-increment"
              class="pz-input"
              type="text"
              inputmode="decimal"
              placeholder="Ej: 2,5 · 1 · 5"
              [value]="increment()"
              (input)="increment.set($any($event.target).value)"
              [attr.aria-invalid]="errorField() === 'increment' ? 'true' : null"
              [attr.aria-describedby]="errorField() === 'increment' ? 'load-settings-error' : null"
            />
          </div>
          <div class="pair">
            <div class="pz-field">
              <label class="pz-label" for="ls-scale-min">Mínimo de la máquina</label>
              <input
                id="ls-scale-min"
                class="pz-input"
                type="text"
                inputmode="decimal"
                placeholder="Ej: 1"
                [value]="scaleMin()"
                (input)="scaleMin.set($any($event.target).value)"
                [attr.aria-invalid]="errorField() === 'scaleMin' ? 'true' : null"
                [attr.aria-describedby]="errorField() === 'scaleMin' ? 'load-settings-error' : null"
              />
            </div>
            <div class="pz-field">
              <label class="pz-label" for="ls-scale-max">Máximo de la máquina</label>
              <input
                id="ls-scale-max"
                class="pz-input"
                type="text"
                inputmode="decimal"
                placeholder="Ej: 8"
                [value]="scaleMax()"
                (input)="scaleMax.set($any($event.target).value)"
                [attr.aria-invalid]="errorField() === 'scaleMax' ? 'true' : null"
                [attr.aria-describedby]="errorField() === 'scaleMax' ? 'load-settings-error' : null"
              />
            </div>
          </div>
          <div class="pz-field">
            <label class="pz-label" for="ls-start">Carga inicial</label>
            <input
              id="ls-start"
              class="pz-input"
              type="text"
              inputmode="decimal"
              placeholder="Sin definir"
              [value]="startLoad()"
              (input)="startLoad.set($any($event.target).value)"
              [attr.aria-invalid]="errorField() === 'startLoad' ? 'true' : null"
              [attr.aria-describedby]="errorField() === 'startLoad' ? 'load-settings-error' : null"
            />
          </div>
          <div class="pz-field">
            <label class="pz-label" for="ls-machine">Nombre o número de la máquina (opcional)</label>
            <input
              id="ls-machine"
              class="pz-input"
              type="text"
              maxlength="60"
              [value]="machine()"
              (input)="machine.set($any($event.target).value)"
            />
          </div>
        </ion-content>
        <ion-footer>
          <ion-toolbar>
            <div class="actions">
              <ion-button expand="block" size="large" [disabled]="saving()" (click)="submit()">
                {{ saving() ? 'Guardando…' : 'Guardar' }}
              </ion-button>
            </div>
          </ion-toolbar>
        </ion-footer>
      </ng-template>
    </ion-modal>
  `,
  styles: `
    .pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .name + .hint {
      margin-bottom: var(--pz-space-4);
    }
    .name {
      margin: 0 0 var(--pz-space-2);
      overflow-wrap: anywhere;
    }
    .hint {
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
      margin: 6px 0 0;
    }
    .error {
      margin: var(--pz-space-3) 0 0;
      padding: var(--pz-space-2) var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-control);
      background: var(--pz-danger-fill);
      color: var(--pz-ink);
      font-weight: 700;
    }
    .actions {
      padding: var(--pz-space-2) var(--pz-space-4);
    }
    .actions ion-button {
      margin: 0;
    }
  `,
})
export class LoadSettingsModalComponent {
  readonly open = input.required<boolean>();
  readonly exerciseName = input('');
  readonly settings = input<LoadSettings>(DEFAULT_LOAD_SETTINGS);
  /** El padre está guardando: bloquea el doble envío. */
  readonly saving = input(false);
  readonly saved = output<LoadSettings>();
  readonly closed = output<void>();

  /** Color de la pantalla que abre los ajustes. */
  readonly sec = signal<SectionVars>(TU_SECTION);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly unitOptions = LOAD_UNIT_OPTIONS;
  readonly kindOptions = LOAD_KIND_OPTIONS;

  readonly unit = signal<LoadUnit>('kg');
  readonly unitLabel = signal('');
  readonly kind = signal<LoadKind>('total');
  readonly increment = signal<string | number>('');
  readonly scaleMin = signal<string | number>('');
  readonly scaleMax = signal<string | number>('');
  readonly startLoad = signal<string | number>('');
  readonly machine = signal('');
  readonly error = signal('');
  /** Campo con el error de validación, para aria-invalid. */
  readonly errorField = signal<'unitLabel' | 'increment' | 'scaleMin' | 'scaleMax' | 'startLoad' | ''>('');

  constructor() {
    // Cada vez que se abre, parte de la configuración vigente.
    effect(() => {
      if (!this.open()) return;
      this.sec.set(sectionOf(this.host.nativeElement));
      const s = this.settings();
      const txt = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));
      this.unit.set(s.unit);
      this.unitLabel.set(s.unitLabel ?? '');
      this.kind.set(s.kind);
      this.increment.set(txt(s.minIncrement));
      this.scaleMin.set(txt(s.scaleMin));
      this.scaleMax.set(txt(s.scaleMax));
      this.startLoad.set(txt(s.startLoad));
      this.machine.set(s.machineName ?? '');
      this.error.set('');
      this.errorField.set('');
    });
  }

  kindHint(): string {
    return this.kindOptions.find((k) => k.value === this.kind())?.hint ?? '';
  }

  private fail(field: ReturnType<typeof this.errorField>, message: string) {
    this.errorField.set(field);
    this.error.set(message);
  }

  submit() {
    if (this.saving()) return;
    this.error.set('');
    this.errorField.set('');
    const read = (
      v: string | number,
      name: string,
      field: ReturnType<typeof this.errorField>,
    ): number | null | undefined => {
      if (v === '' || v === null) return null;
      const n = parseLoad(v);
      if (n === null) {
        this.fail(field, `"${name}" debe ser un número (puedes usar decimales).`);
        return undefined;
      }
      return n;
    };
    const inc = read(this.increment(), 'Salto mínimo', 'increment');
    if (inc === undefined) return;
    const min = read(this.scaleMin(), 'Mínimo de la máquina', 'scaleMin');
    if (min === undefined) return;
    const max = read(this.scaleMax(), 'Máximo de la máquina', 'scaleMax');
    if (max === undefined) return;
    const start = read(this.startLoad(), 'Carga inicial', 'startLoad');
    if (start === undefined) return;
    if (inc !== null && (inc <= 0 || inc > 100)) return this.fail('increment', 'El salto mínimo debe ser mayor que 0.');
    if (min !== null && max !== null && max <= min)
      return this.fail('scaleMax', 'El máximo debe ser mayor que el mínimo.');
    if (this.unit() === 'otro' && !this.unitLabel().trim())
      return this.fail('unitLabel', 'Escribe el nombre de la unidad.');
    this.saved.emit({
      unit: this.unit(),
      unitLabel: this.unit() === 'otro' ? this.unitLabel().trim() : null,
      kind: this.kind(),
      minIncrement: inc,
      scaleMin: min,
      scaleMax: max,
      startLoad: start,
      machineName: this.machine().trim() || null,
    });
  }
}
