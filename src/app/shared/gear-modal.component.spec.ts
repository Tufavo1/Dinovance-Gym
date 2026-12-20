import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlertController, ModalController } from '@ionic/angular';

import { EXTRA_GEAR, OWN_GEAR_GROUP } from '../core/equipment';
import { ExerciseService } from '../core/exercise.service';
import type { Exercise } from '../core/models';
import { OwnGearService, type OwnGear } from '../core/own-gear.service';
import { ProfileService } from '../core/profile.service';
import { GearModalComponent } from './gear-modal.component';

const CODE1 = 'propio:00000000-0000-4000-8000-000000000001';

describe('GearModalComponent', () => {
  let exercises: ReturnType<typeof signal<Exercise[]>>;
  let items: ReturnType<typeof signal<OwnGear[]>>;
  let ownCreate: ReturnType<typeof vi.fn>;
  let ownRename: ReturnType<typeof vi.fn>;
  let ownRemove: ReturnType<typeof vi.fn>;
  let saveEquipment: ReturnType<typeof vi.fn>;
  let dismiss: ReturnType<typeof vi.fn>;
  let alertRole: string;

  beforeEach(() => {
    exercises = signal<Exercise[]>([]);
    items = signal<OwnGear[]>([
      { id: '00000000-0000-4000-8000-000000000001', name: 'Máquina de aductores', code: CODE1 },
    ]);
    ownCreate = vi.fn(async (name: string) => {
      const g = {
        id: '00000000-0000-4000-8000-000000000002',
        name,
        code: 'propio:00000000-0000-4000-8000-000000000002',
      };
      items.update((l) => [...l, g]);
      return g;
    });
    ownRename = vi.fn(async (id: string, name: string) =>
      items.update((l) => l.map((g) => (g.id === id ? { ...g, name } : g))),
    );
    ownRemove = vi.fn(async (id: string) => items.update((l) => l.filter((g) => g.id !== id)));
    saveEquipment = vi.fn(async () => undefined);
    dismiss = vi.fn(async () => true);
    alertRole = 'confirm';
    TestBed.configureTestingModule({
      providers: [
        { provide: ExerciseService, useValue: { exercises, ensureLoaded: async () => undefined } },
        { provide: ProfileService, useValue: { health: () => ({ place_equipment: {} }), saveEquipment } },
        { provide: ModalController, useValue: { dismiss } },
        {
          provide: AlertController,
          useValue: {
            create: async () => ({ present: async () => undefined, onDidDismiss: async () => ({ role: alertRole }) }),
          },
        },
        {
          provide: OwnGearService,
          useValue: {
            items,
            load: async () => undefined,
            create: ownCreate,
            rename: ownRename,
            remove: ownRemove,
            options: () => items().map((g) => ({ value: g.code, label: g.name, group: OWN_GEAR_GROUP })),
          },
        },
      ],
    });
  });

  async function open() {
    const fixture = TestBed.createComponent(GearModalComponent);
    fixture.componentInstance.place = 'smartfit';
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance.sel()).toBeDefined());
    fixture.detectChanges();
    return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
  }

  const rowText = (el: HTMLElement) =>
    [...el.querySelectorAll('ion-checkbox')].map((n) => n.textContent?.replace(/\s+/g, ' ').trim());

  it('muestra SIEMPRE todos los implementos de "Más implementos", aunque el catálogo no tenga ejercicios para ellos', async () => {
    const { el } = await open();
    const rows = rowText(el);
    for (const g of EXTRA_GEAR)
      expect(
        rows.some((r) => r?.startsWith(g.label)),
        g.label,
      ).toBe(true);
    expect(el.textContent).toContain('Más implementos');
  });

  it('indica con discreción cuántos ejercicios desbloquea cada uno', async () => {
    exercises.set([
      {
        id: 'k',
        name: 'Chain Press',
        equipment: 'barbell',
        category: 'strength',
        primary_muscles: ['chest'],
      } as Exercise,
    ]);
    const { el } = await open();
    const rows = rowText(el);
    expect(rows.find((r) => r?.startsWith('Cadenas para barra'))).toContain('1 ejercicio');
    expect(rows.find((r) => r?.startsWith('Bosu'))).toContain('0 ejercicios');
  });

  it('lista "Mis implementos" y el aviso de que el generador no los usa', async () => {
    const { el } = await open();
    const own = el.querySelector('[aria-labelledby="own-gear-title"]')!;
    expect(own.textContent).toContain('Máquina de aductores');
    expect(el.textContent).toContain('El generador automático no los usa; sirven para tus ejercicios propios.');
  });

  it('un implemento propio se marca como cualquier otro y se guarda con el equipo', async () => {
    const { c, fixture } = await open();
    c.toggle(CODE1, true);
    fixture.detectChanges();
    await c.confirm();
    expect(saveEquipment).toHaveBeenCalledWith('smartfit', expect.arrayContaining([CODE1]));
    expect(dismiss).toHaveBeenCalledWith(expect.arrayContaining([CODE1]), 'confirm');
  });

  it('agregar un implemento: pide nombre (máx. 40), lo crea y lo deja marcado', async () => {
    const { c, fixture, el } = await open();
    c.startAdd();
    fixture.detectChanges();
    const input = el.querySelector<HTMLInputElement>('#gear-new')!;
    expect(input.maxLength).toBe(40);
    c.newName.set('Rueda casera');
    await c.addOwn();
    fixture.detectChanges();
    expect(ownCreate).toHaveBeenCalledWith('Rueda casera');
    expect(c.sel()).toContain('propio:00000000-0000-4000-8000-000000000002');
    expect(c.adding()).toBe(false);
    expect(el.textContent).toContain('Rueda casera');
  });

  it('agregar sin nombre muestra un error y no llama al servicio', async () => {
    const { c, fixture, el } = await open();
    c.startAdd();
    c.newName.set('   ');
    await c.addOwn();
    fixture.detectChanges();
    expect(ownCreate).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('entre 1 y 40');
  });

  it('si el servicio rechaza el nombre, muestra su mensaje en español', async () => {
    ownCreate.mockRejectedValueOnce(new Error('Ya tienes un implemento con ese nombre.'));
    const { c, fixture, el } = await open();
    c.startAdd();
    c.newName.set('Máquina de aductores');
    await c.addOwn();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Ya tienes un implemento con ese nombre.');
  });

  it('renombrar: abre el campo con el nombre actual y guarda el nuevo', async () => {
    const { c, fixture, el } = await open();
    const rename = [...el.querySelectorAll('.own-actions ion-button')].find(
      (b) => b.textContent?.trim() === 'Renombrar',
    );
    expect(rename).toBeTruthy();
    (rename as HTMLElement).click();
    fixture.detectChanges();
    expect(c.renameValue()).toBe('Máquina de aductores');
    c.renameValue.set('Aductores del gym');
    await c.saveRename(CODE1);
    fixture.detectChanges();
    expect(ownRename).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001', 'Aductores del gym');
    expect(c.renamingCode()).toBeNull();
    expect(el.textContent).toContain('Aductores del gym');
  });

  it('eliminar pide confirmación y, si confirma, lo borra y lo desmarca', async () => {
    const { c } = await open();
    c.toggle(CODE1, true);
    await c.removeOwn(CODE1, 'Máquina de aductores');
    expect(ownRemove).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001');
    expect(c.sel()).not.toContain(CODE1);
  });

  it('si cancela la confirmación, no borra nada', async () => {
    alertRole = 'cancel';
    const { c } = await open();
    await c.removeOwn(CODE1, 'Máquina de aductores');
    expect(ownRemove).not.toHaveBeenCalled();
  });

  it('si el implemento está en uso, muestra el error del servicio y no lo desmarca', async () => {
    ownRemove.mockRejectedValueOnce(
      new Error('Hay ejercicios tuyos que usan este implemento. Cámbialos o bórralos antes de borrarlo.'),
    );
    const { c, fixture, el } = await open();
    c.toggle(CODE1, true);
    await c.removeOwn(CODE1, 'Máquina de aductores');
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Hay ejercicios tuyos que usan este implemento');
    expect(c.sel()).toContain(CODE1);
  });

  it('cada implemento propio tiene sus botones Renombrar y Eliminar', async () => {
    const { el } = await open();
    const labels = [...el.querySelectorAll('.own-actions ion-button')].map((b) => b.textContent?.trim());
    expect(labels).toEqual(['Renombrar', 'Eliminar']);
  });

  it('si no se puede guardar el equipo, muestra el error con role=alert y NO cierra el modal', async () => {
    saveEquipment.mockRejectedValueOnce({ code: '22023', message: 'x' });
    const { c, fixture, el } = await open();
    await c.confirm();
    fixture.detectChanges();
    expect(dismiss).not.toHaveBeenCalled();
    expect(c.saving()).toBe(false);
    expect(el.querySelector('ion-footer [role="alert"]')?.textContent).toContain('no es tuyo');
    saveEquipment.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await c.confirm();
    fixture.detectChanges();
    expect(el.querySelector('ion-footer [role="alert"]')?.textContent).toContain('Revisa tu internet');
    expect(dismiss).not.toHaveBeenCalled();
    await c.confirm();
    expect(dismiss).toHaveBeenCalledWith(expect.any(Array), 'confirm');
  });
});
