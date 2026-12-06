import type { ToastController } from '@ionic/angular';

export async function presentFeedbackToast(
  controller: ToastController,
  message: string,
  tone: 'success' | 'warning' = 'success',
): Promise<void> {
  const toast = await controller.create({
    message,
    duration: tone === 'success' ? 3500 : undefined,
    position: 'top',
    cssClass: ['feedback-toast', `feedback-toast-${tone}`],
    buttons: [{ text: 'Cerrar', role: 'cancel' }],
  });
  await toast.present();
}
