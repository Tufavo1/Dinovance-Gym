import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ExerciseService } from '../../core/exercise.service';
import type { Exercise } from '../../core/models';
import { OwnExerciseService } from '../../core/own-exercise.service';
import { OwnExerciseUi } from '../../shared/own-exercise-ui.service';
import { OwnExercisesPage } from './own-exercises.page';

const ex = (id: string, name: string, owner: string): Exercise =>
  ({ id, name, owner_id: owner, primary_muscles: ['chest'], images: [] }) as unknown as Exercise;

describe('OwnExercisesPage', () => {
  let mine: ReturnType<typeof signal<Exercise[]>>;
  let partner: ReturnType<typeof signal<Exercise[]>>;
  let ensureLoaded: ReturnType<typeof vi.fn>;
  let create: ReturnType<typeof vi.fn>;
  let manage: ReturnType<typeof vi.fn>;

  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ExerciseService, useValue: { ensureLoaded, imageUrl: () => null } },
        { provide: OwnExerciseService, useValue: { mine, fromPartner: partner } },
        {
          provide: OwnExerciseUi,
          useValue: {
            create,
            manage,
            preloadImages: () => undefined,
            tags: (e: Exercise) => (e.owner_id === 'me' ? ['Propio', 'Sin revisar'] : ['De tu pareja', 'Sin revisar']),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(OwnExercisesPage);
    fixture.detectChanges();
    return fixture;
  }

  const settle = async (f: ReturnType<typeof setup>) => {
    await f.whenStable();
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  };

  beforeEach(() => {
    mine = signal([ex('b', 'Banca sueca', 'me'), ex('a', 'Aperturas raras', 'me')]);
    partner = signal([ex('p', 'Remo de ella', 'ella')]);
    ensureLoaded = vi.fn(async () => undefined);
    create = vi.fn(async () => null);
    manage = vi.fn(async () => null);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('lista mis ejercicios (ordenados) y los de mi pareja con sus etiquetas', async () => {
    const el = await settle(setup());
    const rows = [...el.querySelectorAll('.row .t')].map((n) => n.textContent?.trim());
    expect(rows).toEqual(['Aperturas raras', 'Banca sueca', 'Remo de ella']);
    const text = el.textContent ?? '';
    expect(text).toContain('Propio');
    expect(text).toContain('De tu pareja');
    expect(text).toContain('Sin revisar');
    expect(text).toContain('2 ejercicios propios y 1 de tu pareja.');
  });

  it('los de mi pareja son de solo lectura: no tienen botón', async () => {
    const el = await settle(setup());
    expect(el.querySelectorAll('button.row')).toHaveLength(2);
    expect(el.querySelector('li.row.readonly')?.textContent).toContain('Remo de ella');
  });

  it('tocar uno propio abre manage con ese ejercicio (su nombre accesible incluye el texto visible)', async () => {
    const el = await settle(setup());
    const btn = el.querySelector<HTMLButtonElement>('button.row')!;
    expect(btn.textContent).toContain('Aperturas raras');
    expect(btn.textContent).toContain('Abrir opciones');
    btn.click();
    expect(manage).toHaveBeenCalledWith(mine()[1]);
  });

  it('"Crear ejercicio" llama a create', async () => {
    const el = await settle(setup());
    const create$ = [...el.querySelectorAll('ion-footer ion-button')].find((b) =>
      b.textContent?.includes('Crear ejercicio'),
    ) as HTMLElement;
    create$.click();
    expect(create).toHaveBeenCalledWith('');
  });

  it('vacío: una línea de explicación y el botón de crear sigue disponible', async () => {
    mine.set([]);
    partner.set([]);
    const el = await settle(setup());
    expect(el.textContent).toContain('Aún no tienes ejercicios propios');
    expect(el.querySelectorAll('.row')).toHaveLength(0);
    expect(el.querySelector('ion-footer')?.textContent).toContain('Crear ejercicio');
  });

  it('error de carga: aviso con Reintentar y sin botón de crear', async () => {
    ensureLoaded.mockRejectedValueOnce(new Error('sin red'));
    const f = setup();
    const el = await settle(f);
    expect(el.querySelector('app-state-message')?.textContent).toContain('No se pudieron cargar');
    expect(el.querySelector('ion-footer')).toBeNull();
    ensureLoaded.mockResolvedValue(undefined);
    await f.componentInstance.load();
    f.detectChanges();
    expect(el.querySelectorAll('button.row')).toHaveLength(2);
  });

  it('mientras carga muestra el skeleton', () => {
    ensureLoaded = vi.fn(() => new Promise<void>(() => undefined));
    const el = setup().nativeElement as HTMLElement;
    expect(el.querySelector('app-skeleton')).toBeTruthy();
  });
});
