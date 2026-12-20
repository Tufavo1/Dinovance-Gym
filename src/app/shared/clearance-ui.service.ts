import { Injectable, Injector, inject } from '@angular/core';
import { AlertController } from '@ionic/angular/alert-controller';
import { ModalController } from '@ionic/angular/modal-controller';
import { ToastController } from '@ionic/angular/toast-controller';

import { ExerciseClearanceService, toClearanceError } from '../core/exercise-clearance.service';
import { ClearanceDialogComponent, type ClearanceReason } from './clearance-dialog.component';
import { presentFeedbackToast } from './feedback-toast';

/**
 * Pantallas de confirmación de la autorización de un profesional. Es una decisión que levanta una advertencia de
 * salud, así que se explica qué significa, de quién es la responsabilidad y que se puede retirar (Prevención de
 * errores). Nunca autoriza sin que la persona confirme.
 */
@Injectable({ providedIn: 'root' })
export class ClearanceUi {
  private readonly clearances = inject(ExerciseClearanceService);
  private readonly injector = inject(Injector);
  // Los controladores de Ionic se piden al usarlos: esta clase se crea en pantallas que no siempre los necesitan.
  private get alerts() {
    return this.injector.get(AlertController);
  }
  private get modals() {
    return this.injector.get(ModalController);
  }
  private get toasts() {
    return this.injector.get(ToastController);
  }

  /** Pide confirmación y guarda la autorización. Devuelve true si quedó autorizado. */
  async authorize(exerciseId: string, exerciseName: string, reasons: readonly ClearanceReason[]): Promise<boolean> {
    const m = await this.modals.create({
      component: ClearanceDialogComponent,
      componentProps: { exerciseName, reasons: [...reasons] },
      backdropDismiss: false,
      htmlAttributes: { 'aria-label': 'Autorización de tu profesional' },
    });
    await m.present();
    const { role, data } = await m.onDidDismiss<{ note?: string }>();
    if (role !== 'confirm') return false;
    try {
      await this.clearances.grant(exerciseId, data?.note ?? null);
      await presentFeedbackToast(
        this.toasts,
        'Listo. Ya puedes agregarlo; puedes retirar la autorización cuando quieras.',
      );
      return true;
    } catch (error) {
      await presentFeedbackToast(this.toasts, toClearanceError(error).message, 'warning');
      return false;
    }
  }

  /** Retira la autorización (con confirmación). Devuelve true si se retiró. */
  async revoke(exerciseId: string, exerciseName: string): Promise<boolean> {
    const alert = await this.alerts.create({
      header: 'Retirar autorización',
      message: `${exerciseName} volverá a salir como no recomendado. Las rutinas que ya lo tienen no se podrán guardar con cambios hasta que lo quites o lo vuelvas a autorizar.`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Retirar', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'confirm') return false;
    try {
      await this.clearances.revoke(exerciseId);
      await presentFeedbackToast(this.toasts, 'Autorización retirada.');
      return true;
    } catch (error) {
      await presentFeedbackToast(this.toasts, toClearanceError(error).message, 'warning');
      return false;
    }
  }
}
