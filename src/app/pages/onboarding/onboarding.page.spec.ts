import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { ToastController } from '@ionic/angular';

import { DraftService } from '../../core/drafts.service';
import { ProfileService } from '../../core/profile.service';
import { OnboardingPage } from './onboarding.page';

/**
 * Lo que se guarda al terminar el cuestionario NO cambia con el rediseño por pasos: este perfil
 * sintético produjo exactamente este objeto con el cuestionario anterior (de 7 pantallas).
 */
describe('OnboardingPage: lo guardado es idéntico al del cuestionario anterior', () => {
  const saveOnboarding = vi.fn(async () => undefined);

  function setup(edit = false, draft: unknown = null) {
    saveOnboarding.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ProfileService,
          useValue: {
            load: async () => undefined,
            health: () => null,
            injuries: () => [],
            profile: () => ({ gender: 'femenino' }),
            saveOnboarding,
          },
        },
        {
          provide: DraftService,
          useValue: {
            forCurrentUser: () => ({ owner: 'u', get: () => draft, set: () => undefined, remove: () => undefined }),
          },
        },
        { provide: ToastController, useValue: { create: async () => ({ present: async () => undefined }) } },
        { provide: ActivatedRoute, useValue: { snapshot: { data: edit ? { edit: true } : {} } } },
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    return TestBed.createComponent(OnboardingPage).componentInstance;
  }

  function fill(p: OnboardingPage) {
    p.experience.set('intermedio');
    p.days.set('4');
    p.minutes.set('75');
    p.places.set(['smartfit', 'casa']);
    p.goal.set('ganar_musculo');
    p.secondaryGoals.set(['ganar_musculo', 'fuerza']);
    p.focusAreas.set(['gluteos']);
    p.goalDetail.set('  subir mi sentadilla ');
    p.sports.set(['running']);
    p.styles.set(['pesas', 'otro']);
    p.stylesOther.set(' natación ');
    p.toggleGear('casa', 'mancuernas', true);
    p.hasInjuries.set(true);
    p.injuries.set([{ body_area: 'rodilla', kind: 'lesion', status: 'activa', year: 2022, description: ' menisco ' }]);
    p.hasMedical.set(true);
    p.medicalNotes.set(' asma ');
    p.lastTrained.set('entre_1_y_6_meses');
    p.pastActivities.set(['pesas']);
    p.activityLevel.set('activo');
    p.sleepHours.set('entre_7_y_8');
    p.pregnancy.set('no');
    p.approach.set('equilibrado');
    p.nutritionPhase.set('mantenimiento');
    p.stressLevel.set('medio');
    p.setMark('sentadilla', 'kg', '80');
    p.setMark('sentadilla', 'reps', '5');
    p.setFreq('pecho', '2');
    p.consent.set(true);
  }

  it('guarda el mismo objeto de salud y las mismas lesiones', async () => {
    const page = setup();
    fill(page);
    await page.finish();
    expect(saveOnboarding).toHaveBeenCalledTimes(1);
    expect(JSON.parse(JSON.stringify(saveOnboarding.mock.calls[0]))).toMatchSnapshot();
  });

  it('al crear el perfil propone el modo según la experiencia (intermedio -> avanzado, principiante -> básico)', async () => {
    const page = setup();
    fill(page);
    await page.finish();
    const calls = saveOnboarding.mock.calls as unknown as [{ training_mode?: string }, unknown][];
    expect(calls[0]![0].training_mode).toBe('avanzado');
  });

  it('principiante -> modo básico', async () => {
    const nuevo = setup();
    fill(nuevo);
    nuevo.experience.set('principiante');
    await nuevo.finish();
    const calls = saveOnboarding.mock.calls as unknown as [{ training_mode?: string }, unknown][];
    expect(calls[0]![0].training_mode).toBe('basico');
  });

  it('al reeditar el perfil NO envía training_mode (no pisa el modo elegido)', async () => {
    const page = setup(true);
    fill(page);
    await page.finish();
    const calls = saveOnboarding.mock.calls as unknown as [Record<string, unknown>, unknown][];
    expect(calls).toHaveLength(1);
    expect('training_mode' in calls[0]![0]).toBe(false);
  });

  it('no guarda nada si falta un dato obligatorio, y lleva a la pantalla que lo pide', async () => {
    const page = setup();
    fill(page);
    page.goal.set('');
    await page.finish();
    expect(saveOnboarding).not.toHaveBeenCalled();
  });

  it('no guarda sin consentimiento', async () => {
    const page = setup();
    fill(page);
    page.consent.set(false);
    await page.finish();
    expect(saveOnboarding).not.toHaveBeenCalled();
  });

  it('cada pantalla exige lo mismo que antes y no avanza si falta algo', () => {
    const page = setup();
    const stay = (step: number) => {
      page.goTo(step);
      page.next();
      return page.step();
    };
    expect(stay(0)).toBe(0); // actividad y sueño
    expect(stay(1)).toBe(1); // objetivo
    expect(stay(2)).toBe(2); // experiencia y última vez
    expect(stay(3)).toBe(3); // tipo de entrenamiento
    expect(stay(5)).toBe(5); // lugar
    expect(page.err()['places']).toBeTruthy();
    page.hasInjuries.set(true);
    expect(stay(6)).toBe(6); // lesiones sin registrar
    fill(page);
    page.goTo(0);
    page.next();
    expect(page.step()).toBe(1);
  });

  it('las pantallas sin campos obligatorios avanzan', () => {
    const page = setup();
    page.goTo(4);
    page.next();
    expect(page.step()).toBe(5);
  });

  it('un borrador antiguo con "step" vuelve a un paso válido; sin correspondencia segura, al primero', () => {
    expect(setup(false, { step: 3 }).step()).toBe(3);
    TestBed.resetTestingModule();
    expect(setup(false, { step: 99 }).step()).toBe(0);
    TestBed.resetTestingModule();
    expect(setup(false, { step: 'x' }).step()).toBe(0);
    TestBed.resetTestingModule();
    // Si existen ambos, manda "wizard".
    expect(setup(false, { wizard: 2, step: 5 }).step()).toBe(2);
  });

  it('si falla el guardado, el registro del error no vuelca datos de salud', async () => {
    const page = setup();
    fill(page);
    saveOnboarding.mockRejectedValueOnce(Object.assign(new Error('x'), { code: '42501', details: 'asma' }));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await page.finish();
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain('42501');
    expect(logged).not.toContain('asma');
    spy.mockRestore();
  });
});
