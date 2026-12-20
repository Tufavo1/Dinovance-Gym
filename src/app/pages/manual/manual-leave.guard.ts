import type { CanDeactivateFn } from '@angular/router';

import type { ManualPage } from './manual.page';

/** Al editar una rutina con cambios sin guardar, pide confirmar antes de salir. */
export const manualLeaveGuard: CanDeactivateFn<ManualPage> = (page) => page.confirmLeave();
