import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ExerciseService } from '../core/exercise.service';
import type { Exercise } from '../core/models';
import { ExercisePickerComponent } from './exercise-picker.component';
import { OwnExerciseUi } from './own-exercise-ui.service';

describe('ExercisePickerComponent: ¿No está? Crear ejercicio', () => {
  const created = { id: 'own-1', name: 'Banca sueca', primary_muscles: ['chest'] } as Exercise;

  function setup(result: Exercise | null) {
    const create = vi.fn(async () => result);
    TestBed.configureTestingModule({
      providers: [
        { provide: ExerciseService, useValue: { exercises: signal([]), imageUrl: () => null } },
        {
          provide: OwnExerciseUi,
          useValue: { create, tags: () => [], isMine: () => false, preloadImages: () => undefined },
        },
      ],
    });
    const fixture = TestBed.createComponent(ExercisePickerComponent);
    fixture.componentRef.setInput('open', false);
    fixture.detectChanges();
    const emitted: Exercise[] = [];
    fixture.componentInstance.created.subscribe((e) => emitted.push(e));
    return { c: fixture.componentInstance, create, emitted };
  }

  it('sin resultados abre el formulario con el nombre buscado y emite el ejercicio creado', async () => {
    const { c, create, emitted } = setup(created);
    c.query.set('  Banca sueca ');
    expect(c.results()).toHaveLength(0);
    await c.createOwn();
    expect(create).toHaveBeenCalledWith('Banca sueca');
    expect(emitted).toEqual([created]);
  });

  it('Borrar búsqueda vacía la consulta y devuelve el foco al campo tras el render', async () => {
    const { c } = setup(null);
    const input = document.createElement('input');
    document.body.appendChild(input);
    c.query.set('press');
    c.clearQuery(input);
    expect(c.query()).toBe('');
    await vi.waitFor(() => expect(document.activeElement).toBe(input));
    input.remove();
  });

  it('si se cancela el formulario no emite nada', async () => {
    const { c, emitted } = setup(null);
    await c.createOwn();
    expect(emitted).toHaveLength(0);
  });

  it('"Crear ejercicio" va ANTES de la lista de resultados en la plantilla', () => {
    // El contenido del modal de Ionic solo se pinta al presentarlo: se comprueba el orden en la plantilla.
    const src = readFileSync(join(process.cwd(), 'src/app/shared/exercise-picker.component.ts'), 'utf8');
    const create = src.indexOf('<div class="create">');
    const list = src.indexOf('<ion-list lines="full">');
    expect(create).toBeGreaterThan(-1);
    expect(list).toBeGreaterThan(-1);
    expect(create).toBeLessThan(list);
  });
});
