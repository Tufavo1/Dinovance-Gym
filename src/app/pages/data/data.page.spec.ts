import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AlertController, ToastController } from '@ionic/angular';

import { AccountService } from '../../core/account.service';
import { ConsentService } from '../../core/consent.service';
import { ReauthService } from '../../core/reauth.service';
import { DataService } from '../../core/data.service';
import { ExerciseService } from '../../core/exercise.service';
import { MessageService } from '../../core/message.service';
import { ProfileService } from '../../core/profile.service';
import { ProgressionService } from '../../core/progression.service';
import { DataPage } from './data.page';

describe('DataPage: exportar y eliminar cuenta', () => {
  let role: string;
  const alertOpts: { message?: string; buttons?: { text: string }[] }[] = [];
  const download = vi.fn(async () => undefined);
  const deleteAccount = vi.fn<() => Promise<void>>(async () => undefined);
  const profileReset = vi.fn();
  const verifyPassword = vi.fn<(p: string) => Promise<boolean>>(async () => true);
  const withdrawHealthConsent = vi.fn<() => Promise<string>>(async () => '2026-12-21T10:00:00Z');
  let toastMessages: string[];

  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: DataService,
          useValue: { download, exportJson: async () => '{}', exportCsv: async () => 'a', audit: async () => [] },
        },
        { provide: ExerciseService, useValue: { ensureLoaded: async () => undefined, byId: () => new Map() } },
        {
          provide: ProfileService,
          useValue: { load: async () => undefined, profile: () => null, reset: profileReset },
        },
        { provide: ProgressionService, useValue: { loadSettings: async () => new Map() } },
        { provide: MessageService, useValue: { reset: vi.fn() } },
        { provide: AccountService, useValue: { deleteAccount } },
        { provide: ReauthService, useValue: { verifyPassword } },
        { provide: ConsentService, useValue: { withdrawHealthConsent } },
        {
          provide: ToastController,
          useValue: {
            create: async (o: { message: string }) => {
              toastMessages.push(o.message);
              return { present: async () => undefined };
            },
          },
        },
        {
          provide: AlertController,
          useValue: {
            create: async (o: (typeof alertOpts)[number]) => {
              alertOpts.push(o);
              return { present: async () => undefined, onDidDismiss: async () => ({ role }) };
            },
          },
        },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    return { page: TestBed.createComponent(DataPage).componentInstance, navigate };
  }

  beforeEach(() => {
    role = 'confirm';
    alertOpts.length = 0;
    download.mockClear();
    deleteAccount.mockReset().mockResolvedValue(undefined);
    profileReset.mockClear();
    verifyPassword.mockReset().mockResolvedValue(true);
    withdrawHealthConsent.mockReset().mockResolvedValue('2026-12-21T10:00:00Z');
    toastMessages = [];
  });

  it('antes de descargar avisa que el archivo queda sin protección', async () => {
    const { page } = setup();
    await page.exportJson();
    expect(alertOpts[0].message).toBe(
      'El archivo incluye tus datos de salud y queda sin protección en este teléfono. Guárdalo en un lugar seguro.',
    );
    expect(alertOpts[0].buttons?.map((b) => b.text)).toEqual(['Cancelar', 'Continuar']);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('si cancela, no descarga (JSON ni CSV)', async () => {
    role = 'cancel';
    const { page } = setup();
    await page.exportJson();
    await page.exportCsv();
    expect(download).not.toHaveBeenCalled();
  });

  it('eliminar: borra la cuenta, limpia el estado y va a login', async () => {
    const { page, navigate } = setup();
    page.deleting.set(true);
    await page.deleteAccount('Clave123');
    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(profileReset).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/login', { replaceUrl: true });
    expect(page.deleting()).toBe(false);
  });

  it('eliminar: si falla muestra el error, mantiene el modal y permite reintentar', async () => {
    deleteAccount.mockRejectedValueOnce(new Error('red'));
    const { page, navigate } = setup();
    page.deleting.set(true);
    await page.deleteAccount('Clave123');
    expect(page.deleteError()).toContain('No se pudo eliminar');
    expect(page.deleting()).toBe(true);
    expect(page.deletingBusy()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    await page.deleteAccount('Clave123');
    expect(page.deleteError()).toBe('');
    expect(navigate).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });

  it('VULN-004: con contraseña incorrecta no borra y dice "Contraseña incorrecta."', async () => {
    verifyPassword.mockResolvedValueOnce(false);
    const { page, navigate } = setup();
    page.deleting.set(true);
    await page.deleteAccount('mala');
    expect(verifyPassword).toHaveBeenCalledWith('mala');
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(page.deleteError()).toBe('Contraseña incorrecta.');
    expect(page.deleting()).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('VULN-004: si no se puede verificar la contraseña (sin red) no borra y lo dice corto', async () => {
    verifyPassword.mockRejectedValueOnce(new Error('red'));
    const { page } = setup();
    page.deleting.set(true);
    await page.deleteAccount('Clave123');
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(page.deleteError()).toBe('No se pudo verificar. Revisa tu internet.');
  });

  it('VULN-004: con la contraseña correcta verifica antes de borrar', async () => {
    const order: string[] = [];
    verifyPassword.mockImplementationOnce(async () => (order.push('verifica'), true));
    deleteAccount.mockImplementationOnce(async () => void order.push('borra'));
    const { page } = setup();
    await page.deleteAccount('Clave123');
    expect(order).toEqual(['verifica', 'borra']);
  });

  it('retirar el permiso de salud: explica qué se borra y qué se conserva antes de pedir confirmar', async () => {
    const { page } = setup();
    await page.withdrawHealth();
    expect(alertOpts[0].message).toContain('lesiones');
    expect(alertOpts[0].message).toContain('embarazo');
    expect(alertOpts[0].message).toContain('notas médicas');
    expect(alertOpts[0].message).toContain('molestias');
    expect(alertOpts[0].message).toContain('Se conservan tu cuenta, tus rutinas y tus entrenamientos.');
    expect(alertOpts[0].buttons?.map((b) => b.text)).toEqual(['Cancelar', 'Retirar permiso']);
  });

  it('retirar el permiso de salud: confirmado, lo retira y vuelve a pedir los datos', async () => {
    const { page, navigate } = setup();
    await page.withdrawHealth();
    expect(withdrawHealthConsent).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/onboarding', { replaceUrl: true });
    expect(page.busy()).toBe(false);
  });

  it('retirar el permiso de salud: si cancela, no hace nada', async () => {
    role = 'cancel';
    const { page, navigate } = setup();
    await page.withdrawHealth();
    expect(withdrawHealthConsent).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('retirar el permiso de salud: si falla, mensaje corto y no navega', async () => {
    withdrawHealthConsent.mockRejectedValueOnce(new Error('red'));
    const { page, navigate } = setup();
    await page.withdrawHealth();
    expect(toastMessages).toEqual(['No se pudo retirar. Revisa tu internet.']);
    expect(navigate).not.toHaveBeenCalled();
    expect(page.busy()).toBe(false);
  });

  it('eliminar: no envía dos veces mientras espera', async () => {
    let release!: () => void;
    deleteAccount.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    const { page } = setup();
    const first = page.deleteAccount('Clave123');
    await page.deleteAccount('Clave123');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    await first;
    expect(deleteAccount).toHaveBeenCalledTimes(1);
  });

  it('el historial dice "creado", "autorizada" o "publicada" en las altas, no "modificado"', () => {
    const { page } = setup();
    const entry = (table_name: string, action: 'INSERT' | 'UPDATE' | 'DELETE') =>
      ({ id: 1, table_name, action, changed_at: '2026-01-01T00:00:00Z', old_data: {}, new_data: {} }) as never;
    expect(page.auditTitle(entry('fitness_goals', 'INSERT'))).toBe('Meta creado');
    expect(page.auditTitle(entry('exercise_clearances', 'INSERT'))).toMatch(/autorizada$/);
    expect(page.auditTitle(entry('routine_publications', 'INSERT'))).toMatch(/publicada$/);
    expect(page.auditTitle(entry('fitness_goals', 'UPDATE'))).toBe('Meta modificado');
  });
});
