import { Component, Input, computed, inject, signal } from '@angular/core';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonCheckbox } from '@ionic/angular/ion-checkbox';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ModalController } from '@ionic/angular/modal-controller';
import { ToastController } from '@ionic/angular/toast-controller';

import type { ApplyResult } from '../../../core/analysis/weekly-apply';
import { RoutineService, SafetyBlockError } from '../../../core/routine.service';
import { presentFeedbackToast } from '../../../shared/feedback-toast';
import { PlainPipe } from '../../../shared/plain-symbols';

/**
 * Hoja «Aplicar a mi rutina»: casillas por cambio (marcadas), frases cortas con lo que cambia y, plegado, lo que
 * no se puede aplicar. Nada se guarda hasta tocar «Guardar cambios».
 */
@Component({
  selector: 'app-apply-sheet',
  imports: [PlainPipe, IonButton, IonButtons, IonCheckbox, IonContent, IonFooter, IonHeader, IonTitle, IonToolbar],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Aplicar a mi rutina</ion-title>
        <ion-buttons slot="end"><ion-button (click)="cancel()">Cancelar</ion-button></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="sheet">
        <p class="hint">Elige qué cambiar. Nada se guarda aún.</p>
        <ul class="list">
          @for (c of choices; track c.key) {
            <li>
              <ion-checkbox
                labelPlacement="end"
                justify="start"
                [checked]="selected().has(c.key)"
                (ionChange)="toggle(c.key, $event.detail.checked)"
              >
                <span class="label">{{ c.text | plain }}</span>
              </ion-checkbox>
            </li>
          }
        </ul>
        <p class="hint">El peso nuevo se usa en tu próxima sesión.</p>
        @if (excluded().length) {
          <details class="more">
            <summary>No se aplican: {{ excluded().length }}</summary>
            <ul>
              @for (x of excluded(); track x.key) {
                <li>
                  <strong>{{ x.label | plain }}</strong>. {{ x.motive | plain }}
                </li>
              }
            </ul>
          </details>
        }
        @if (error()) {
          <p class="err" role="alert">{{ error() }}</p>
        }
      </div>
    </ion-content>
    <ion-footer>
      <ion-toolbar>
        <div class="foot">
          <ion-button expand="block" [disabled]="busy() || selectedCount() === 0" (click)="save()">
            {{ busy() ? 'Guardando…' : 'Guardar cambios' }}
          </ion-button>
        </div>
      </ion-toolbar>
    </ion-footer>
  `,
  styles: `
    .sheet {
      padding: var(--pz-space-4);
      display: grid;
      gap: var(--pz-space-3);
    }
    .hint {
      margin: 0;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .list,
    .more ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .list li {
      min-height: var(--pz-target);
      padding: var(--pz-space-2) 0;
      border-top: 1px solid var(--pz-line);
    }
    .label {
      display: block;
      white-space: normal;
      font-weight: 700;
    }
    .more {
      border: var(--pz-border-control) dashed var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      padding: 0 var(--pz-space-3);
    }
    .more summary {
      min-height: var(--pz-target);
      display: flex;
      align-items: center;
      font-weight: 700;
      cursor: pointer;
    }
    .more li {
      padding: var(--pz-space-2) 0;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    .err {
      margin: 0;
      color: var(--pz-danger);
      font-weight: 700;
    }
    .foot {
      padding: var(--pz-space-2) var(--pz-space-4);
    }
  `,
})
export class ApplySheetComponent {
  private readonly modalCtrl = inject(ModalController);
  private readonly routines = inject(RoutineService);
  private readonly toasts = inject(ToastController);

  @Input({ required: true }) routineId!: string;
  /** Prueba los cambios elegidos sobre la rutina (no guarda). */
  @Input({ required: true }) apply!: (selected: ReadonlySet<string>) => ApplyResult;
  /** Claves de los cambios que se pueden aplicar, ya con su frase. */
  @Input({ required: true }) set initial(value: { key: string; text: string }[]) {
    this.choices = value;
    this.selected.set(new Set(value.map((c) => c.key)));
  }

  choices: { key: string; text: string }[] = [];
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly busy = signal(false);
  readonly error = signal('');
  readonly selectedCount = computed(() => this.selected().size);

  private readonly result = computed(() => this.apply(this.selected()));
  readonly excluded = computed(() => this.result().excluded);

  toggle(key: string, checked: boolean) {
    const next = new Set(this.selected());
    if (checked) next.add(key);
    else next.delete(key);
    this.selected.set(next);
  }

  cancel() {
    void this.modalCtrl.dismiss(null, 'cancel');
  }

  async save() {
    const result = this.result();
    if (result.diff.length === 0) {
      this.error.set('No hay nada que cambiar con esa elección.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.routines.updateRoutine(this.routineId, result.routine);
      await presentFeedbackToast(this.toasts, 'Rutina actualizada.', 'success');
      await this.modalCtrl.dismiss(null, 'confirm');
    } catch (e) {
      this.error.set(
        e instanceof SafetyBlockError
          ? 'Un cambio no es seguro para ti. No se guardó.'
          : 'No se pudo guardar. Revisa tu internet e inténtalo de nuevo.',
      );
    } finally {
      this.busy.set(false);
    }
  }
}

export async function askApply(
  modal: ModalController,
  routineId: string,
  apply: (selected: ReadonlySet<string>) => ApplyResult,
  initial: { key: string; text: string }[],
): Promise<boolean> {
  const m = await modal.create({
    component: ApplySheetComponent,
    componentProps: { routineId, apply, initial },
    backdropDismiss: false,
    htmlAttributes: { 'aria-label': 'Aplicar a mi rutina' },
  });
  await m.present();
  return (await m.onDidDismiss()).role === 'confirm';
}
