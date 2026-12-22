import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AlertController, ModalController, ToastController } from '@ionic/angular';

import { AuthService } from '../../core/auth.service';
import { ExerciseService } from '../../core/exercise.service';
import { MessageService } from '../../core/message.service';
import type { HealthProfile } from '../../core/models';
import { OwnExerciseService } from '../../core/own-exercise.service';
import { ProfileService } from '../../core/profile.service';
import { RoutineService } from '../../core/routine.service';
import { TrainingModeService } from '../../core/training-mode.service';
import { WorkoutService } from '../../core/workout.service';
import { MePage } from './me.page';

describe('MePage: cerrar sesión', () => {
  const modeProvider = {
    provide: TrainingModeService,
    useValue: { loaded: () => true, mode: () => 'avanzado', isBasic: () => false, setMode: vi.fn() },
  };
  let pending: number;
  let roles: string[];
  const alerts: { header?: string; message?: string; buttons?: { text: string; role?: string }[] }[] = [];
  const signOut = vi.fn(async () => ({ revokedOnServer: true }));
  const discardPending = vi.fn();
  const flushPending = vi.fn(async () => ({ sent: 1, rejected: [], pending: 0, unsupported: 0 }));
  let toastMessages: string[];

  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        modeProvider,
        { provide: ExerciseService, useValue: { ensureLoaded: async () => undefined } },
        { provide: OwnExerciseService, useValue: { mine: () => [] } },
        { provide: AuthService, useValue: { signOut } },
        { provide: ProfileService, useValue: { profile: () => null, health: () => null, reset: vi.fn() } },
        { provide: MessageService, useValue: { unread: () => 0, refresh: async () => undefined, reset: vi.fn() } },
        { provide: WorkoutService, useValue: { pendingCount: () => pending, discardPending, flushPending } },
        {
          provide: ToastController,
          useValue: {
            create: async (o: { message: string }) => {
              toastMessages.push(o.message);
              return { present: async () => undefined };
            },
          },
        },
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
    flushPending.mockClear();
    toastMessages = [];
  });

  it('sin pendientes mantiene la confirmación simple', async () => {
    roles = ['confirm'];
    const { page, navigate } = setup();
    await page.logout();
    expect(alerts[0].message).toContain('¿Quieres salir');
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });

  it('"Tú" enlaza a la política de privacidad', () => {
    const { page } = setup();
    expect(page.groups.flatMap((g) => g.links).some((l) => l.url === '/privacidad')).toBe(true);
  });

  it('con pendientes avisa de cuántos son y ofrece Enviar ahora (principal) o Descartar y salir', async () => {
    pending = 2;
    roles = ['cancel'];
    const { page } = setup();
    await page.logout();
    expect(alerts[0].message).toBe('Tienes 2 entrenamientos sin enviar.');
    expect(alerts[0].buttons?.map((b) => b.text)).toEqual(['Cancelar', 'Descartar y salir', 'Enviar ahora']);
    expect(signOut).not.toHaveBeenCalled();
    expect(discardPending).not.toHaveBeenCalled();
    expect(flushPending).not.toHaveBeenCalled();
  });

  it('"Enviar ahora" envía y, si no queda nada, cierra sesión', async () => {
    pending = 1;
    roles = ['confirm'];
    const { page, navigate } = setup();
    await page.logout();
    expect(flushPending).toHaveBeenCalledTimes(1);
    expect(discardPending).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });

  it('"Enviar ahora" sin red: error corto y NO cierra sesión', async () => {
    pending = 1;
    roles = ['confirm'];
    flushPending.mockResolvedValueOnce({ sent: 0, rejected: [], pending: 1, unsupported: 0 });
    const { page } = setup();
    await page.logout();
    expect(signOut).not.toHaveBeenCalled();
    expect(toastMessages).toEqual(['No se pudo enviar. Revisa tu internet.']);
  });

  it('"Enviar ahora" que falla con una excepción tampoco cierra sesión', async () => {
    pending = 1;
    roles = ['confirm'];
    flushPending.mockRejectedValueOnce(new Error('red'));
    const { page } = setup();
    await page.logout();
    expect(signOut).not.toHaveBeenCalled();
    expect(toastMessages).toEqual(['No se pudo enviar. Revisa tu internet.']);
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

describe('MePage: modo de entrenamiento', () => {
  let health: ReturnType<typeof signal<HealthProfile | null>>;
  let setTrainingMode: ReturnType<typeof vi.fn>;
  let toastCreate: ReturnType<typeof vi.fn>;
  const routineCalls = { loadActive: vi.fn(), saveManual: vi.fn(), generate: vi.fn() };
  const workoutCalls = { saveSession: vi.fn(), sessions: vi.fn() };

  function setup(mode: 'basico' | 'avanzado' | null = 'basico') {
    health = signal(
      mode ? ({ training_mode: mode, goal: 'hipertrofia', places: [] } as unknown as HealthProfile) : null,
    );
    toastCreate = vi.fn(async () => ({ present: async () => undefined }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ExerciseService, useValue: { ensureLoaded: async () => undefined } },
        { provide: OwnExerciseService, useValue: { mine: () => [] } },
        { provide: AuthService, useValue: { signOut: vi.fn(), user: () => ({ id: 'u1' }) } },
        { provide: ProfileService, useValue: { profile: () => null, health, reset: vi.fn(), setTrainingMode } },
        { provide: MessageService, useValue: { unread: () => 0, refresh: async () => undefined, reset: vi.fn() } },
        { provide: WorkoutService, useValue: { pendingCount: () => 0, ...workoutCalls } },
        { provide: RoutineService, useValue: routineCalls },
        { provide: ModalController, useValue: {} },
        { provide: AlertController, useValue: {} },
        { provide: ToastController, useValue: { create: toastCreate } },
      ],
    });
    const fixture = TestBed.createComponent(MePage);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, page: fixture.componentInstance };
  }

  const radios = (el: HTMLElement) => [...el.querySelectorAll<HTMLInputElement>('input[name="training-mode"]')];

  beforeEach(() => {
    setTrainingMode = vi.fn(async (m: 'basico' | 'avanzado') => health.update((h) => ({ ...h!, training_mode: m })));
    Object.values(routineCalls).forEach((f) => f.mockClear());
    Object.values(workoutCalls).forEach((f) => f.mockClear());
  });
  afterEach(() => TestBed.resetTestingModule());

  it('ofrece Básico y Avanzado como grupo de radios con su explicación y el aviso de que no toca datos', () => {
    const { el } = setup('basico');
    const r = radios(el);
    expect(r).toHaveLength(2);
    expect(r.map((x) => x.checked)).toEqual([true, false]);
    expect(el.querySelector('fieldset legend')?.textContent).toContain('Modo de entrenamiento');
    const text = el.textContent ?? '';
    expect(text).toContain('Básico');
    expect(text).toContain('Avanzado');
    expect(text).toContain('Cambiar de modo no borra tus datos.');
  });

  it('elegir Avanzado llama a setMode, avisa con un mensaje y no toca rutinas ni historial', async () => {
    const { fixture, el } = setup('basico');
    const r = radios(el);
    r[1].click();
    r[1].dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(setTrainingMode).toHaveBeenCalledTimes(1);
    expect(setTrainingMode).toHaveBeenCalledWith('avanzado');
    expect(toastCreate.mock.calls[0][0].message).toBe('Modo avanzado activado.');
    expect(radios(el).map((x) => x.checked)).toEqual([false, true]);
    for (const f of [...Object.values(routineCalls), ...Object.values(workoutCalls)]) expect(f).not.toHaveBeenCalled();
  });

  it('si falla, vuelve al modo anterior y avisa sin cerrar solo', async () => {
    setTrainingMode = vi.fn(async () => {
      throw new Error('sin red');
    });
    const { fixture, el } = setup('basico');
    const r = radios(el);
    r[1].click();
    r[1].dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(setTrainingMode).toHaveBeenCalledTimes(1);
    const cfg = toastCreate.mock.calls[0][0] as { message: string; duration?: number };
    expect(cfg.message).toContain('No pudimos cambiar el modo');
    expect(cfg.duration).toBeUndefined();
    expect(radios(el).map((x) => x.checked)).toEqual([true, false]);
  });

  it('mientras el perfil no ha cargado, el selector está deshabilitado', () => {
    const { el } = setup(null);
    expect(el.querySelector('fieldset.modes')?.hasAttribute('disabled')).toBe(true);
  });
});

describe('MePage: Mis ejercicios', () => {
  afterEach(() => TestBed.resetTestingModule());

  function setup(mine: unknown[]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ExerciseService, useValue: { ensureLoaded: async () => undefined } },
        { provide: OwnExerciseService, useValue: { mine: () => mine } },
        {
          provide: TrainingModeService,
          useValue: { loaded: () => true, mode: () => 'basico', isBasic: () => true, setMode: vi.fn() },
        },
        { provide: AuthService, useValue: { signOut: vi.fn() } },
        { provide: ProfileService, useValue: { profile: () => null, health: () => null, reset: vi.fn() } },
        { provide: MessageService, useValue: { unread: () => 0, refresh: async () => undefined, reset: vi.fn() } },
        { provide: WorkoutService, useValue: { pendingCount: () => 0 } },
        { provide: ModalController, useValue: {} },
        { provide: AlertController, useValue: {} },
        { provide: ToastController, useValue: {} },
      ],
    });
    const fixture = TestBed.createComponent(MePage);
    fixture.detectChanges();
    const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      'a[href="/ejercicios-propios"]',
    );
    return row;
  }

  it('la fila enlaza a /ejercicios-propios y muestra cuántos ejercicios propios tengo', () => {
    const row = setup([{ id: 'a' }, { id: 'b' }]);
    expect(row?.textContent).toContain('Mis ejercicios');
    expect(row?.textContent).toContain('2 ejercicios propios');
  });

  it('con uno usa el singular y sin ninguno invita a crear', () => {
    expect(setup([{ id: 'a' }])?.textContent).toContain('1 ejercicio propio');
    TestBed.resetTestingModule();
    expect(setup([])?.textContent).toContain('Crea los que faltan');
  });
});
