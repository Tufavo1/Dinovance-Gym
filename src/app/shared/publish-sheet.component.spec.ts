import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ModalController } from '@ionic/angular';

import { ExerciseService } from '../core/exercise.service';
import { ProfileService } from '../core/profile.service';
import { RoutineLibraryService } from '../core/routine-library.service';
import { RoutineService } from '../core/routine.service';
import { ALIAS_ERROR } from './alias-rule';
import { PublishSheetComponent } from './publish-sheet.component';

describe('PublishSheetComponent: nombre público', () => {
  const publish = vi.fn<(...a: unknown[]) => Promise<string>>();

  function setup() {
    publish.mockReset().mockResolvedValue('pub-1');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ModalController, useValue: { dismiss: vi.fn(async () => true) } },
        { provide: ProfileService, useValue: { profile: () => null, health: () => null, injuries: () => [] } },
        { provide: RoutineLibraryService, useValue: { publish } },
        { provide: RoutineService, useValue: { loadById: async () => null } },
        { provide: ExerciseService, useValue: { ensureLoaded: async () => undefined, byId: () => new Map() } },
      ],
    });
    const f = TestBed.createComponent(PublishSheetComponent);
    f.componentRef.setInput('routineId', 'r1');
    f.componentRef.setInput('routineName', 'Rutina');
    f.detectChanges();
    return { f, c: f.componentInstance };
  }

  it('con un nombre inválido no publica y muestra el error corto junto al campo', async () => {
    const { f, c } = setup();
    c.alias.set('Ana!');
    await c.publish();
    f.detectChanges();
    expect(publish).not.toHaveBeenCalled();
    expect(c.aliasError()).toBe(ALIAS_ERROR);
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('#pub-alias-error')?.textContent).toContain(ALIAS_ERROR);
    expect(el.querySelector('#pub-alias')?.getAttribute('aria-describedby')).toContain('pub-alias-error');
  });

  it('con un nombre válido publica', async () => {
    const { c } = setup();
    c.alias.set('María-2');
    await c.publish();
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('traduce el 22023 del servidor sobre el nombre al mismo mensaje', async () => {
    const { c } = setup();
    publish.mockRejectedValueOnce({
      code: '22023',
      message: 'El nombre público admite hasta 40 caracteres: letras latinas, dígitos, espacio, punto y guion',
    });
    await c.publish();
    expect(c.error()).toBe(ALIAS_ERROR);
  });
});
