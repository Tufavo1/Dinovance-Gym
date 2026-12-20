import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlertController, ModalController } from '@ionic/angular';

import { DraftService } from '../core/drafts.service';
import { requiredGear } from '../core/equipment';
import { ExerciseService } from '../core/exercise.service';
import type { Exercise } from '../core/models';
import { OwnExerciseService } from '../core/own-exercise.service';
import { OwnGearService } from '../core/own-gear.service';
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
        { provide: OwnGearService, useValue: { items: signal([]), load: async () => undefined, create: vi.fn() } },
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

  describe('implementos en el nombre', () => {
    it('un nombre que exige cadenas no avisa: el modal de equipo siempre ofrece todos los de "Más implementos"', () => {
      const { fixture, c } = setup('Press banca con chains');
      c.equipment.set('barbell');
      fixture.detectChanges();
      expect(c.gearWarning()).toBe('');
      expect(fixture.nativeElement.querySelector('.gear-warn')).toBeNull();
    });

    it('guardar un nombre con implemento extra funciona', async () => {
      const { c } = setup('Press banca con chains');
      c.primary.set('chest');
      c.equipment.set('barbell');
      c.pattern.set('empuje_horizontal');
      await c.submit();
      expect(create).toHaveBeenCalledTimes(1);
    });
  });

  describe('ordenar fotos', () => {
    const png = (n: string) => new File([n], `${n}.png`, { type: 'image/png' });
    const names = (c: OwnExerciseFormComponent) => c.photos().map((p) => (p.blob as File).name);

    async function withPhotos(n = 3) {
      const view = setup();
      await view.c.onFiles(fileEvent(['a', 'b', 'c'].slice(0, n).map(png)));
      view.fixture.detectChanges();
      return view;
    }

    it('mueve una foto a la izquierda y a la derecha, y respeta los bordes', async () => {
      const { c } = await withPhotos();
      expect(names(c)).toEqual(['a.png', 'b.png', 'c.png']);
      c.movePhoto(1, -1);
      expect(names(c)).toEqual(['b.png', 'a.png', 'c.png']);
      c.movePhoto(0, -1);
      expect(names(c)).toEqual(['b.png', 'a.png', 'c.png']);
      c.movePhoto(1, 1);
      expect(names(c)).toEqual(['b.png', 'c.png', 'a.png']);
      c.movePhoto(2, 1);
      expect(names(c)).toEqual(['b.png', 'c.png', 'a.png']);
    });

    it('la primera foto lleva la etiqueta "Portada" y los botones tienen nombre accesible', async () => {
      const { fixture, c } = await withPhotos();
      const el = fixture.nativeElement as HTMLElement;
      expect([...el.querySelectorAll('.cover')].map((n) => n.textContent?.trim())).toEqual(['Portada']);
      expect(el.querySelector('li:first-child .cover')).toBeTruthy();
      const labels = [...el.querySelectorAll('.reorder button')].map((b) => b.getAttribute('aria-label'));
      expect(labels).toEqual([
        'Mover foto 1 antes',
        'Mover foto 1 después',
        'Mover foto 2 antes',
        'Mover foto 2 después',
        'Mover foto 3 antes',
        'Mover foto 3 después',
      ]);
      const buttons = el.querySelectorAll<HTMLButtonElement>('.reorder button');
      expect(buttons[0].disabled).toBe(true);
      expect(buttons[5].disabled).toBe(true);
      c.movePhoto(2, -1);
      fixture.detectChanges();
      expect(el.querySelector('li:first-child .cover')).toBeTruthy();
    });

    it('con una sola foto no hay botones de orden', async () => {
      const { fixture } = await withPhotos(1);
      expect((fixture.nativeElement as HTMLElement).querySelector('.reorder')).toBeNull();
    });

    it('un clic en el botón reordena y avisa a los lectores de pantalla', async () => {
      const { fixture, c } = await withPhotos();
      const el = fixture.nativeElement as HTMLElement;
      el.querySelector<HTMLButtonElement>('#oe-move-' + c.photos()[1].key + '-before')!.click();
      fixture.detectChanges();
      expect(names(c)).toEqual(['b.png', 'a.png', 'c.png']);
      expect(el.querySelector('[role="status"].pz-sr-only')?.textContent).toContain('portada');
    });

    it('crear envía las fotos nuevas en el orden elegido', async () => {
      const { c } = await withPhotos();
      fill(c);
      c.movePhoto(2, -1);
      c.movePhoto(1, -1);
      await c.submit();
      const sent = (create.mock.calls[0][1] as File[]).map((f) => f.name);
      expect(sent).toEqual(['c.png', 'a.png', 'b.png']);
    });

    it('editar mezcla fotos ya subidas y nuevas y envía el orden final', async () => {
      const exercise = {
        id: 'own-9',
        name: 'Remo propio',
        category: 'strength',
        equipment: 'dumbbell',
        primary_muscles: ['lats'],
        secondary_muscles: [],
        movement_pattern: 'traccion_horizontal',
        images: ['u/1.webp', 'u/2.webp'],
        owner_id: 'u1',
      } as unknown as Exercise;
      TestBed.overrideProvider(ExerciseService, {
        useValue: {
          storageUrls: signal(
            new Map([
              ['u/1.webp', 'https://x/1'],
              ['u/2.webp', 'https://x/2'],
            ]),
          ),
          exercises: catalog,
        },
      });
      const fixture = TestBed.createComponent(OwnExerciseFormComponent);
      fixture.componentInstance.exercise = exercise;
      fixture.detectChanges();
      const c = fixture.componentInstance;
      await vi.waitFor(() => expect(c.photos().map((p) => p.path)).toEqual(['u/1.webp', 'u/2.webp']));
      const fresh = png('nueva');
      await c.onFiles(fileEvent([fresh]));
      c.movePhoto(2, -1);
      await c.submit();
      expect(update).toHaveBeenCalledTimes(1);
      const [, , images] = update.mock.calls[0] as [string, unknown, { keep: string[]; add: Blob[]; order: unknown[] }];
      expect(images.keep).toEqual(['u/1.webp', 'u/2.webp']);
      expect(images.add).toEqual([fresh]);
      expect(images.order).toEqual(['u/1.webp', fresh, 'u/2.webp']);
    });
  });

  describe('implemento propio', () => {
    const gearCreate = vi.fn();
    const items = signal<{ id: string; name: string; code: string }[]>([]);

    beforeEach(() => {
      items.set([{ id: 'g1', name: 'Máquina de aductores', code: 'propio:00000000-0000-4000-8000-000000000001' }]);
      gearCreate.mockReset();
      TestBed.overrideProvider(OwnGearService, {
        useValue: { items, load: async () => undefined, create: gearCreate },
      });
    });

    it('el selector lista los propios, "Ninguno" y la opción de crear uno nuevo', () => {
      const { fixture } = setup();
      const options = [...(fixture.nativeElement as HTMLElement).querySelectorAll('#oe-own-gear option')].map((o) =>
        o.textContent?.trim(),
      );
      expect(options).toEqual(['Ninguno', 'Máquina de aductores', '+ Crear implemento nuevo…']);
    });

    it('elegir uno lo envía como own_gear al crear', async () => {
      const { c } = setup();
      fill(c);
      c.ownGear.set(items()[0].code);
      await c.submit();
      expect((create.mock.calls[0][0] as OwnExerciseInput).own_gear).toBe(items()[0].code);
    });

    it('sin elegir, own_gear va vacío', async () => {
      const { c } = setup();
      fill(c);
      await c.submit();
      expect((create.mock.calls[0][0] as OwnExerciseInput).own_gear).toBeNull();
    });

    it('"Crear implemento nuevo" abre un campo en el mismo formulario, lo crea y lo deja elegido', async () => {
      const code = 'propio:00000000-0000-4000-8000-000000000002';
      gearCreate.mockResolvedValue({ id: 'g2', name: 'Rueda casera', code });
      const { fixture, c } = setup();
      const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('#oe-own-gear')!;
      select.value = '__nuevo__';
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(c.creatingGear()).toBe(true);
      const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#oe-new-gear')!;
      expect(input.maxLength).toBe(40);
      c.newGearName.set('Rueda casera');
      await c.createGear();
      expect(gearCreate).toHaveBeenCalledWith('Rueda casera');
      expect(c.ownGear()).toBe(code);
      expect(c.creatingGear()).toBe(false);
      expect(dismiss).not.toHaveBeenCalled();
    });

    it('si crear el implemento falla, muestra el mensaje en español junto al campo', async () => {
      gearCreate.mockRejectedValue(new Error('Ya tienes un implemento con ese nombre.'));
      const { fixture, c } = setup();
      c.creatingGear.set(true);
      c.newGearName.set('Rueda');
      await c.createGear();
      fixture.detectChanges();
      expect(c.ownGear()).toBe('');
      expect((fixture.nativeElement as HTMLElement).querySelector('#oe-err-gear')?.textContent).toContain('Ya tienes');
    });

    it('al editar, preselecciona el implemento propio que ya exige el ejercicio', () => {
      const fixture = TestBed.createComponent(OwnExerciseFormComponent);
      fixture.componentInstance.exercise = {
        id: 'o1',
        name: 'Aducción',
        primary_muscles: ['quadriceps'],
        secondary_muscles: [],
        images: [],
        required_gear: [items()[0].code],
      } as unknown as Exercise;
      fixture.detectChanges();
      expect(fixture.componentInstance.ownGear()).toBe(items()[0].code);
    });
  });
});
