import { Injectable, Injector, inject } from '@angular/core';
import { ActionSheetController } from '@ionic/angular/action-sheet-controller';
import { AlertController } from '@ionic/angular/alert-controller';
import { ModalController } from '@ionic/angular/modal-controller';
import { ToastController } from '@ionic/angular/toast-controller';

import { AuthService } from '../core/auth.service';
import { ExerciseService } from '../core/exercise.service';
import type { Exercise } from '../core/models';
import { OwnExerciseService } from '../core/own-exercise.service';
import { OwnExerciseError, toOwnExerciseError } from '../core/own-exercises/own-exercise-errors';
import { exerciseName } from '../core/routine/exercise-names';
import { presentFeedbackToast } from './feedback-toast';
import { OwnExerciseFormComponent } from './own-exercise-form.component';
import { activeSection } from './section-vars';

export type ManageResult = 'edited' | 'visibility' | 'removed' | null;

/** Mensaje de un error al eliminar (en_uso y usa_pareja explicados). */
export function deleteErrorMessage(e: unknown): string {
  const err = toOwnExerciseError(e);
  if (err.errorCode === 'en_uso' || err.errorCode === 'usa_pareja') {
    return 'Está en una rutina o en tu historial; no se puede eliminar.';
  }
  return err.errorCode === 'desconocido'
    ? 'No se pudo eliminar. Revisa tu internet e inténtalo de nuevo.'
    : err.message;
}

/**
 * Acciones de interfaz de los ejercicios propios compartidas por el creador manual y el buscador del editor:
 * abrir el formulario, gestionar (editar, visibilidad, eliminar) y resolver el aviso de compartir una rutina.
 * Todo se resuelve de forma perezosa para no instanciar servicios hasta que se usa.
 */
@Injectable({ providedIn: 'root' })
export class OwnExerciseUi {
  private readonly injector = inject(Injector);

  private get own() {
    return this.injector.get(OwnExerciseService);
  }
  private get catalog() {
    return this.injector.get(ExerciseService);
  }

  private toast(message: string, tone: 'success' | 'warning' = 'success') {
    return presentFeedbackToast(this.injector.get(ToastController), message, tone);
  }

  /** ¿Lo creé yo? (los de la pareja son de solo lectura) */
  isMine(ex: Exercise | undefined): boolean {
    const uid = this.injector.get(AuthService).user()?.id;
    return !!ex?.owner_id && !!uid && ex.owner_id === uid;
  }

  /** Marcas sobrias de la fila: de quién es y que no está revisado. Vacío si es del catálogo. */
  tags(ex: Exercise | undefined): string[] {
    if (!ex?.owner_id) return [];
    return [this.isMine(ex) ? 'Propio' : 'De tu pareja', 'Sin revisar'];
  }

  /** Descarga las fotos de los ejercicios propios que se van a mostrar (sin bloquear). */
  preloadImages(list: Exercise[]): void {
    for (const ex of list) {
      if (ex.owner_id && (ex.images?.length ?? 0) > 0) void this.own.loadImages(ex).catch(() => undefined);
    }
  }

  /** Abre el formulario; devuelve el id guardado o null si se canceló. */
  async openForm(opts: { name?: string; exercise?: Exercise } = {}): Promise<string | null> {
    const modals = this.injector.get(ModalController);
    const m = await modals.create({
      component: OwnExerciseFormComponent,
      componentProps: { initialName: opts.name ?? '', exercise: opts.exercise ?? null, sec: activeSection() },
      backdropDismiss: false,
      htmlAttributes: { 'aria-label': opts.exercise ? 'Editar ejercicio' : 'Crear ejercicio' },
    });
    await m.present();
    const res = await m.onDidDismiss<{ id: string }>();
    return res.role === 'confirm' && res.data?.id ? res.data.id : null;
  }

  /** Crea un ejercicio propio con el nombre buscado y lo devuelve ya en el catálogo. */
  async create(name: string): Promise<Exercise | null> {
    const id = await this.openForm({ name });
    if (!id) return null;
    const ex = this.catalog.byId().get(id) ?? null;
    if (ex) this.preloadImages([ex]);
    return ex;
  }

  /** Editar, cambiar visibilidad o eliminar un ejercicio propio. */
  async manage(ex: Exercise): Promise<ManageResult> {
    if (!this.isMine(ex)) return null;
    const next = ex.visibility === 'pareja' ? 'personal' : 'pareja';
    const sheet = await this.injector.get(ActionSheetController).create({
      header: exerciseName(ex),
      buttons: [
        { text: 'Editar', data: 'edit' },
        { text: next === 'pareja' ? 'Compartir con mi pareja' : 'Dejar solo para mí', data: 'visibility' },
        { text: 'Eliminar', role: 'destructive', data: 'remove' },
        { text: 'Cancelar', role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss<string>();
    if (data === 'edit') return (await this.openForm({ exercise: ex })) ? 'edited' : null;
    if (data === 'visibility') {
      try {
        await this.own.setVisibility(ex.id, next);
        await this.toast(next === 'pareja' ? 'Ahora lo ve tu pareja.' : 'Ahora es solo tuyo.');
        return 'visibility';
      } catch (e) {
        await this.toast(toOwnExerciseError(e).message, 'warning');
        return null;
      }
    }
    if (data === 'remove') return this.confirmRemove(ex);
    return null;
  }

  private async confirmRemove(ex: Exercise): Promise<ManageResult> {
    const alert = await this.injector.get(AlertController).create({
      header: '¿Eliminar este ejercicio?',
      message: `"${exerciseName(ex)}" se borra con sus fotos. No se puede deshacer.`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Eliminar', role: 'confirm' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'confirm') return null;
    try {
      await this.own.remove(ex.id);
      await this.toast('Ejercicio eliminado.');
      return 'removed';
    } catch (e) {
      await this.toast(deleteErrorMessage(e), 'warning');
      return null;
    }
  }

  /**
   * Ejecuta `send` (compartir una rutina). Si la base la rechaza por ejercicios personales, lista cuáles y
   * ofrece compartirlos también; si se acepta, los pasa a 'pareja' y reintenta. 'cancelled' = la persona no quiso.
   */
  async shareWithOwnCheck(send: () => Promise<unknown>): Promise<'sent' | 'cancelled'> {
    try {
      await send();
      return 'sent';
    } catch (e) {
      if (!(e instanceof OwnExerciseError) || e.errorCode !== 'compartir_personal') throw e;
      const byId = this.catalog.byId();
      const names = e.exerciseIds.map((id) => {
        const ex = byId.get(id);
        return ex ? exerciseName(ex) : 'Un ejercicio tuyo';
      });
      const alert = await this.injector.get(AlertController).create({
        header: 'Ejercicios personales',
        message:
          'Esta rutina tiene ejercicios que solo tú ves: ' +
          names.join(', ') +
          '. Tu pareja los necesita para recibirla.',
        buttons: [
          { text: 'Cancelar', role: 'cancel' },
          { text: 'Compartir también estos ejercicios con mi pareja', role: 'confirm' },
        ],
      });
      await alert.present();
      if ((await alert.onDidDismiss()).role !== 'confirm') return 'cancelled';
      for (const id of e.exerciseIds) await this.own.setVisibility(id, 'pareja');
      await send();
      return 'sent';
    }
  }
}
