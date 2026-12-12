import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AlertController, ModalController } from '@ionic/angular';

import { AuthService } from '../../core/auth.service';
import { MessageService } from '../../core/message.service';
import { ProfileService } from '../../core/profile.service';
import { WorkoutService } from '../../core/workout.service';
import { MePage } from './me.page';

describe('MePage: cerrar sesión', () => {
  let pending: number;
  let roles: string[];
  const alerts: { header?: string; message?: string; buttons?: { text: string; role?: string }[] }[] = [];
  const signOut = vi.fn(async () => ({ revokedOnServer: true }));
  const discardPending = vi.fn();

  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { signOut } },
        { provide: ProfileService, useValue: { profile: () => null, health: () => null, reset: vi.fn() } },
        { provide: MessageService, useValue: { unread: () => 0, refresh: async () => undefined, reset: vi.fn() } },
        { provide: WorkoutService, useValue: { pendingCount: () => pending, discardPending } },
        { provide: ModalController, useValue: {} },
        {
          provide: AlertController,
          useValue: {
            create: async (opts: (typeof alerts)[number]) => {
              alerts.push(opts);
              return { present: async () => undefined, onDidDismiss: async () => ({ role: roles.shift() }) };
            },
          },
        },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    return { page: TestBed.createComponent(MePage).componentInstance, navigate };
  }

  beforeEach(() => {
    pending = 0;
    roles = [];
    alerts.length = 0;
    signOut.mockClear();
    discardPending.mockClear();
  });

  it('sin pendientes mantiene la confirmación simple', async () => {
    roles = ['confirm'];
    const { page, navigate } = setup();
    await page.logout();
    expect(alerts[0].message).toContain('¿Quieres salir');
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });

  it('con pendientes avisa de cuántos son y ofrece las tres opciones', async () => {
    pending = 2;
    roles = ['cancel'];
    const { page } = setup();
    await page.logout();
    expect(alerts[0].message).toBe(
      'Tienes 2 entrenamientos sin enviar. Si cierras sesión quedarán guardados en este teléfono hasta que vuelvas a entrar.',
    );
    expect(alerts[0].buttons?.map((b) => b.text)).toEqual([
      'Cancelar',
      'Cerrar sesión',
      'Descartarlos y cerrar sesión',
    ]);
    expect(signOut).not.toHaveBeenCalled();
    expect(discardPending).not.toHaveBeenCalled();
  });

  it('"Cerrar sesión" conserva los pendientes', async () => {
    pending = 1;
    roles = ['confirm'];
    const { page } = setup();
    await page.logout();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(discardPending).not.toHaveBeenCalled();
  });

  it('descartar pide una segunda confirmación', async () => {
    pending = 3;
    roles = ['destructive', 'cancel'];
    const { page } = setup();
    await page.logout();
    expect(alerts).toHaveLength(2);
    expect(alerts[1].message).toContain('no se podrán recuperar');
    expect(discardPending).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('descartar confirmado borra los pendientes y cierra sesión', async () => {
    pending = 3;
    roles = ['destructive', 'destructive'];
    const { page } = setup();
    await page.logout();
    expect(discardPending).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
