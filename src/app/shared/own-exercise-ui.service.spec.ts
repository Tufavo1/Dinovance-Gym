import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActionSheetController, AlertController, ModalController, ToastController } from '@ionic/angular';

import { AuthService } from '../core/auth.service';
import { ExerciseService } from '../core/exercise.service';
import type { Exercise } from '../core/models';
import { OwnExerciseService } from '../core/own-exercise.service';
import { OwnExerciseError } from '../core/own-exercises/own-exercise-errors';
import { deleteErrorMessage, OwnExerciseUi } from './own-exercise-ui.service';

const ex = (id: string, owner: string | null = 'me'): Exercise =>
  ({
    id,
    name: `Ej ${id}`,
    owner_id: owner,
    visibility: 'personal',
    primary_muscles: ['chest'],
    images: [],
  }) as unknown as Exercise;

describe('OwnExerciseUi', () => {
  let setVisibility: ReturnType<typeof vi.fn>;
  let alertMessage: string;
  let alertRole: string;

  beforeEach(() => {
    setVisibility = vi.fn(async () => undefined);
    alertMessage = '';
    alertRole = 'confirm';
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user: signal({ id: 'me' }) } },
        {
          provide: ExerciseService,
          useValue: {
            byId: () =>
              new Map([
                ['a', ex('a')],
                ['b', ex('b')],
              ]),
            hasStorageImages: () => false,
          },
        },
        { provide: OwnExerciseService, useValue: { setVisibility } },
        {
          provide: AlertController,
          useValue: {
            create: async (cfg: { message: string }) => {
              alertMessage = cfg.message;
              return { present: async () => undefined, onDidDismiss: async () => ({ role: alertRole }) };
            },
          },
        },
        { provide: ToastController, useValue: {} },
        { provide: ActionSheetController, useValue: {} },
        { provide: ModalController, useValue: {} },
      ],
    });
  });

  const blocked = () => new OwnExerciseError('compartir_personal', 'x', ['a', 'b']);

  it('compartir_personal: lista los ejercicios, los pasa a pareja y reintenta', async () => {
    const send = vi.fn().mockRejectedValueOnce(blocked()).mockResolvedValueOnce('offer');
    const res = await TestBed.inject(OwnExerciseUi).shareWithOwnCheck(send);
    expect(res).toBe('sent');
    expect(alertMessage).toContain('Ej a');
    expect(alertMessage).toContain('Ej b');
    expect(setVisibility.mock.calls).toEqual([
      ['a', 'pareja'],
      ['b', 'pareja'],
    ]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('compartir_personal: si cancela no cambia nada ni reintenta', async () => {
    alertRole = 'cancel';
    const send = vi.fn().mockRejectedValue(blocked());
    expect(await TestBed.inject(OwnExerciseUi).shareWithOwnCheck(send)).toBe('cancelled');
    expect(setVisibility).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('otros errores al compartir se propagan', async () => {
    const send = vi.fn().mockRejectedValue(new Error('red'));
    await expect(TestBed.inject(OwnExerciseUi).shareWithOwnCheck(send)).rejects.toThrow('red');
  });

  it('marca Propio / De tu pareja y Sin revisar; el catálogo no lleva marcas', () => {
    const ui = TestBed.inject(OwnExerciseUi);
    expect(ui.tags(ex('a', 'me'))).toEqual(['Propio', 'Sin revisar']);
    expect(ui.tags(ex('b', 'otra'))).toEqual(['De tu pareja', 'Sin revisar']);
    expect(ui.tags(ex('c', null))).toEqual([]);
    expect(ui.isMine(ex('a', 'otra'))).toBe(false);
  });

  it('eliminar: en_uso y usa_pareja se explican', () => {
    expect(deleteErrorMessage(new OwnExerciseError('en_uso', 'x'))).toBe(
      'Está en una rutina o en tu historial; no se puede eliminar.',
    );
    expect(deleteErrorMessage(new OwnExerciseError('usa_pareja', 'x'))).toContain('no se puede eliminar');
  });
});
