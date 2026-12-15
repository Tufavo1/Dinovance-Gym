import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlertController, ModalController } from '@ionic/angular';

import { DraftService } from '../core/drafts.service';
import { requiredGear } from '../core/equipment';
import { ExerciseService } from '../core/exercise.service';
import type { Exercise } from '../core/models';
import { OwnExerciseService } from '../core/own-exercise.service';
import { OwnExerciseError } from '../core/own-exercises/own-exercise-errors';
import { validateOwnExercise, type OwnExerciseInput } from '../core/own-exercises/own-exercise.model';
import { TrainingModeService } from '../core/training-mode.service';
import { fakeTrainingMode } from './testing/training-mode.fake';
import { fieldOf, OwnExerciseFormComponent } from './own-exercise-form.component';

describe('OwnExerciseFormComponent', () => {
  let create: ReturnType<typeof vi.fn>;
  let update: ReturnType<typeof vi.fn>;
  let dismiss: ReturnType<typeof vi.fn>;
  let store: Map<string, unknown>;
  let catalog: ReturnType<typeof signal<Exercise[]>>;

  beforeEach(() => {
    store = new Map();
    catalog = signal<Exercise[]>([]);
    create = vi.fn(async () => 'own-1');
    update = vi.fn(async () => undefined);
    dismiss = vi.fn(async () => true);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: OwnExerciseService, useValue: { create, update, loadImages: async () => undefined } },
        { provide: ExerciseService, useValue: { storageUrls: signal(new Map()), exercises: catalog } },
        { provide: ModalController, useValue: { dismiss } },
        {
          provide: AlertController,
          useValue: {
            create: async () => ({ present: async () => undefined, onDidDismiss: async () => ({ role: 'confirm' }) }),
          },
        },
        {
          provide: DraftService,
          useValue: {
            forCurrentUser: () => ({
              owner: 'u1',
              get: (k: string) => store.get(k) ?? null,
              set: (k: string, v: unknown) => store.set(k, v),
              remove: (k: string) => store.delete(k),
            }),
          },
        },
      ],
    });
  });

  function setup(initialName = 'Banca sueca') {
    const fixture = TestBed.createComponent(OwnExerciseFormComponent);
    fixture.componentInstance.initialName = initialName;
    fixture.detectChanges();
    return { fixture, c: fixture.componentInstance };
  }

  function fill(c: OwnExerciseFormComponent) {
    c.primary.set('chest');
    c.equipment.set('dumbbell');
    c.pattern.set('empuje_horizontal');
  }

  const fileEvent = (files: File[]) => ({ target: { files, value: 'x' } }) as unknown as Event;

  it('rellena el nombre buscado, visibilidad "Solo yo" y categoría segura por defecto', () => {
    const { c } = setup();
    expect(c.name()).toBe('Banca sueca');
    expect(c.visibility()).toBe('personal');
    expect(c.category()).toBe('strength');
  });

  it('muestra los errores junto al campo con role=alert, aria-invalid y aria-describedby', async () => {
    const { fixture, c } = setup('');
    await c.submit();
    fixture.detectChanges();
    expect(create).not.toHaveBeenCalled();
    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('#oe-err-name');
    expect(alert?.getAttribute('role')).toBe('alert');
    const input = el.querySelector('#oe-name')!;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('oe-err-name');
    expect(el.querySelector('#oe-err-primary')?.textContent).toContain('músculo principal');
    expect(el.querySelector('#oe-err-equipment')).toBeTruthy();
    expect(el.querySelector('#oe-err-pattern')).toBeTruthy();
  });

  it('todo mensaje de validateOwnExercise se asigna a un campo', () => {
    const bad = {
      name: '',
      category: 'x',
      equipment: 'x',
      primary_muscle: 'x',
      movement_pattern: 'x',
      secondary_muscles: ['x'],
      instructions: Array(9).fill('a'),
    };
    for (const m of validateOwnExercise(bad as unknown as OwnExerciseInput)) expect(fieldOf(m), m).not.toBeNull();
  });

  it('crea el ejercicio, borra el borrador y cierra con su id', async () => {
    const { c } = setup();
    fill(c);
    await c.submit();
    expect(create).toHaveBeenCalledTimes(1);
    const input = create.mock.calls[0][0] as OwnExerciseInput;
    expect(input).toMatchObject({ name: 'Banca sueca', primary_muscle: 'chest', visibility: 'personal' });
    expect(dismiss).toHaveBeenCalledWith({ id: 'own-1' }, 'confirm');
    expect(store.has('own-exercise')).toBe(false);
  });

  it('entrega el File original al servicio (que es quien lo procesa) y no lo procesa dos veces', async () => {
    const { c } = setup();
    fill(c);
    const original = new File(['grande'], 'foto.png', { type: 'image/png' });
    await c.onFiles(fileEvent([original]));
    await c.submit();
    expect((create.mock.calls[0][1] as Blob[])[0]).toBe(original);
  });

  it('admite hasta 3 fotos y avisa del sobrante', async () => {
    const { c } = setup();
    const f = () => new File(['a'], 'a.png', { type: 'image/png' });
    await c.onFiles(fileEvent([f(), f(), f(), f()]));
    expect(c.photos()).toHaveLength(3);
    expect(c.photoError()).toContain('3 fotos');
  });

  it('un archivo que no es imagen se rechaza con un mensaje claro', async () => {
    const { c } = setup();
    await c.onFiles(fileEvent([new File(['a'], 'a.txt', { type: 'text/plain' })]));
    expect(c.photos()).toHaveLength(0);
    expect(c.photoError()).toContain('imagen');
  });

  it('un error de procesamiento del servicio se muestra y conserva el borrador', async () => {
    const { c } = setup();
    fill(c);
    create.mockRejectedValueOnce(new OwnExerciseError('invalido', 'No se pudo leer la imagen.'));
    await c.submit();
    expect(c.serverError()).toBe('No se pudo leer la imagen.');
    expect(c.name()).toBe('Banca sueca');
  });

  it('quitar una foto la elimina y libera su URL', async () => {
    const { c } = setup();
    await c.onFiles(fileEvent([new File(['a'], 'a.png', { type: 'image/png' })]));
    c.removePhoto(c.photos()[0]);
    expect(c.photos()).toHaveLength(0);
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });

  it('no permite doble envío mientras guarda', async () => {
    const { c } = setup();
    fill(c);
    let release!: (v: string) => void;
    create.mockImplementationOnce(() => new Promise<string>((r) => (release = r)));
    const first = c.submit();
    await c.submit();
    expect(create).toHaveBeenCalledTimes(1);
    expect(c.saving()).toBe(true);
    release('own-1');
    await first;
    expect(c.saving()).toBe(false);
  });

  it('nombre_repetido queda junto al campo nombre y conserva el borrador', async () => {
    const { fixture, c } = setup();
    fill(c);
    create.mockRejectedValueOnce(new OwnExerciseError('nombre_repetido', 'Ya tienes un ejercicio con ese nombre.'));
    await c.submit();
    fixture.detectChanges();
    expect(c.err('name')).toBe('Ya tienes un ejercicio con ese nombre.');
    expect((fixture.nativeElement as HTMLElement).querySelector('#oe-err-name')?.textContent).toContain(
      'Ya tienes un ejercicio',
    );
    expect(dismiss).not.toHaveBeenCalled();
    expect(c.name()).toBe('Banca sueca');
  });

  it('mapea imagen demasiado grande, tope y campos bloqueados a mensajes claros', async () => {
    const { c } = setup();
    fill(c);
    create.mockRejectedValueOnce(new OwnExerciseError('imagen_demasiado_grande', 'La imagen pesa demasiado.'));
    await c.submit();
    expect(c.err('photos')).toContain('pesa demasiado');
    create.mockRejectedValueOnce(new OwnExerciseError('tope', 'Llegaste al máximo de 200 ejercicios propios.'));
    await c.submit();
    expect(c.serverError()).toContain('200');
    create.mockRejectedValueOnce(new OwnExerciseError('campos_bloqueados', 'x'));
    await c.submit();
    expect(c.serverError()).toBe('Está en uso: solo puedes cambiar fotos, nivel y visibilidad.');
  });

  it('un fallo de red no pierde el borrador y explica qué hacer', async () => {
    const { fixture, c } = setup();
    fill(c);
    create.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await c.submit();
    expect(c.serverError()).toContain('Revisa tu internet');
    expect(c.saving()).toBe(false);
    fixture.detectChanges();
    expect(store.get('own-exercise')).toMatchObject({ name: 'Banca sueca', primary: 'chest' });
  });

  it('el borrador se restaura al reabrir con el mismo nombre', () => {
    store.set('own-exercise', {
      name: 'Banca sueca',
      primary: 'chest',
      equipment: 'dumbbell',
      pattern: 'empuje_horizontal',
      category: 'strength',
      secondary: [],
      steps: '',
      visibility: 'pareja',
    });
    const { c } = setup('Banca sueca');
    expect(c.primary()).toBe('chest');
    expect(c.visibility()).toBe('pareja');
  });

  describe('según el modo de entrenamiento', () => {
    const ids = ['oe-name', 'oe-primary', 'oe-equipment', 'oe-pattern', 'oe-category', 'oe-steps'];
    const present = (el: HTMLElement) => ids.filter((id) => el.querySelector(`#${id}`));

    function setupMode(mode: 'basico' | 'avanzado') {
      TestBed.overrideProvider(TrainingModeService, { useValue: fakeTrainingMode(mode) });
      return setup();
    }

    it('básico: solo nombre, músculo, equipo y fotos; el resto va plegado en "Más detalles"', () => {
      const { fixture } = setupMode('basico');
      const el = fixture.nativeElement as HTMLElement;
      expect(present(el)).toEqual(['oe-name', 'oe-primary', 'oe-equipment']);
      expect(el.querySelector('#oe-photos-label')).toBeTruthy();
      const toggle = el.querySelector<HTMLButtonElement>('.more-toggle')!;
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.getAttribute('aria-controls')).toBe('oe-more');
      toggle.click();
      fixture.detectChanges();
      expect(present(el)).toEqual(ids);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    });

    it('básico: si falta el patrón (obligatorio) al enviar, "Más detalles" se abre y marca el error', async () => {
      const { fixture, c } = setupMode('basico');
      c.primary.set('neck');
      c.equipment.set('dumbbell');
      await c.submit();
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(create).not.toHaveBeenCalled();
      expect(el.querySelector('#oe-err-pattern')?.getAttribute('role')).toBe('alert');
      expect(el.querySelector('.more-toggle')?.getAttribute('aria-expanded')).toBe('true');
    });

    it('básico: con solo nombre + músculo + equipo se guarda sin abrir "Más detalles"', async () => {
      const { fixture, c } = setupMode('basico');
      c.onPrimary('chest');
      c.onEquipment('dumbbell');
      await c.submit();
      fixture.detectChanges();
      expect(create).toHaveBeenCalledTimes(1);
      expect(create.mock.calls[0][0]).toMatchObject({ movement_pattern: 'empuje_horizontal', category: 'strength' });
      expect(c.moreOpen()).toBe(false);
    });

    it('el patrón propuesto sigue al músculo, pero uno elegido a mano no se pisa', () => {
      const { c } = setupMode('avanzado');
      c.onPrimary('chest');
      expect(c.pattern()).toBe('empuje_horizontal');
      c.onPrimary('lats');
      expect(c.pattern()).toBe('traccion_vertical');
      c.onPattern('traccion_horizontal');
      c.onPrimary('quadriceps');
      expect(c.pattern()).toBe('traccion_horizontal');
    });

    it('sin propuesta posible (cuello) el patrón queda vacío y el envío abre "Más detalles"', async () => {
      const { c } = setupMode('basico');
      c.onPrimary('neck');
      c.onEquipment('bands');
      expect(c.pattern()).toBe('');
      await c.submit();
      expect(create).not.toHaveBeenCalled();
      expect(c.moreOpen()).toBe(true);
    });

    it('avanzado: todo visible y sin botón de plegar', () => {
      const { fixture } = setupMode('avanzado');
      const el = fixture.nativeElement as HTMLElement;
      expect(present(el)).toEqual(ids);
      expect(el.querySelector('.more-toggle')).toBeNull();
    });
  });

  describe('casos reales de nombre y equipo', () => {
    it.each([
      ['Sentadilla con barra safety squat', 'barbell', 'quadriceps', ['barra', 'rack']],
      ['Thruster con wall ball', 'medicine ball', 'quadriceps', ['balon_medicinal']],
      ['Press militar con barra romana', 'barbell', 'shoulders', ['barra']],
      ['Remo con barra romana', 'barbell', 'lats', ['barra']],
    ])('%s se crea y requiredGear le da equipo coherente', async (name, equipment, muscle, gear) => {
      const { fixture, c } = setup(name);
      c.primary.set(muscle);
      c.equipment.set(equipment);
      c.pattern.set('empuje_horizontal');
      await c.submit();
      expect(create).toHaveBeenCalledTimes(1);
      const input = create.mock.calls[0][0] as OwnExerciseInput;
      expect(input).toMatchObject({ name, equipment });
      expect(requiredGear({ name, equipment, category: 'strength' } as unknown as Exercise)).toEqual(gear);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.gear-warn')).toBeNull();
    });
  });

  describe('aviso de implemento no marcable', () => {
    it('el nombre exige cadenas y nadie las ofrece: avisa antes de guardar, en una región role=status', () => {
      const { fixture, c } = setup('Press banca con chains');
      c.equipment.set('barbell');
      fixture.detectChanges();
      const region = (fixture.nativeElement as HTMLElement).querySelector('.gear-status')!;
      expect(region.getAttribute('role')).toBe('status');
      expect(region.textContent).toContain('Este nombre hace que el ejercicio pida Cadenas para barra');
      expect(c.gearWarning()).toBe('Cadenas para barra');
    });

    it('si el catálogo ya usa ese implemento (se puede marcar), no avisa', () => {
      catalog.set([{ id: 'k', name: 'Chain Press', equipment: 'barbell', category: 'strength' } as Exercise]);
      const { fixture, c } = setup('Press banca con chains');
      c.equipment.set('barbell');
      fixture.detectChanges();
      expect(c.gearWarning()).toBe('');
      expect(fixture.nativeElement.querySelector('.gear-warn')).toBeNull();
    });

    it('avisar no impide guardar', async () => {
      const { c } = setup('Press banca con chains');
      c.primary.set('chest');
      c.equipment.set('barbell');
      c.pattern.set('empuje_horizontal');
      await c.submit();
      expect(create).toHaveBeenCalledTimes(1);
    });
  });
});
