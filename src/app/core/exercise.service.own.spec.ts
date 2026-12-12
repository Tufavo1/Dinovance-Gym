import { TestBed } from '@angular/core/testing';

import { environment } from '../../environments/environment';
import { ExerciseService } from './exercise.service';
import type { Exercise } from './models';
import { SupabaseService } from './supabase.service';

function ex(id: string, o: Partial<Exercise> = {}): Exercise {
  return {
    id,
    name: id,
    category: 'strength',
    level: null,
    force_type: null,
    mechanic: null,
    equipment: null,
    primary_muscles: [],
    secondary_muscles: [],
    instructions: [],
    images: [],
    ...o,
  };
}

describe('ExerciseService: imágenes del dataset y de Storage', () => {
  let service: ExerciseService;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: { client: {} } }] });
    service = TestBed.inject(ExerciseService);
  });

  it('el catálogo usa la URL base del dataset', () => {
    const e = ex('c', { images: ['Squat/0.jpg', 'Squat/1.jpg'] });
    expect(service.imageUrls(e)).toEqual([
      environment.exerciseImagesBaseUrl + 'Squat/0.jpg',
      environment.exerciseImagesBaseUrl + 'Squat/1.jpg',
    ]);
    expect(service.imageUrl(e)).toBe(environment.exerciseImagesBaseUrl + 'Squat/0.jpg');
    expect(service.hasStorageImages(e)).toBe(false);
  });

  it('un ejercicio propio NUNCA se pide al dataset público: solo devuelve lo ya descargado de Storage', () => {
    const e = ex('own_1', { owner_id: 'u1', visibility: 'personal', images: ['u1/a.webp', 'u1/b.webp'] });
    expect(service.hasStorageImages(e)).toBe(true);
    expect(service.imageUrls(e)).toEqual([]);
    expect(service.imageUrl(e)).toBeNull();
    service.storageUrls.set(new Map([['u1/b.webp', 'blob:b']]));
    expect(service.imageUrls(e)).toEqual(['blob:b']);
    expect(service.imageUrl(e)).toBe('blob:b');
  });

  it('sin imágenes o sin ejercicio no hay URL', () => {
    expect(service.imageUrls(undefined)).toEqual([]);
    expect(service.imageUrl(undefined)).toBeNull();
    expect(service.hasStorageImages(ex('own', { owner_id: 'u1', images: [] }))).toBe(false);
  });

  it('upsertLocal y removeLocal mantienen el catálogo en memoria', () => {
    service.seed([ex('a'), ex('b')]);
    service.upsertLocal(ex('b', { name: 'B2' }));
    service.upsertLocal(ex('c'));
    expect(service.exercises().map((e) => e.name)).toEqual(['a', 'B2', 'c']);
    service.removeLocal('a');
    expect(service.byId().has('a')).toBe(false);
  });

  it('reset vacía el catálogo y libera las URL blob:, y descarta una carga en vuelo', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    service.seed([ex('a')]);
    service.storageUrls.set(new Map([['u/a.webp', 'blob:a']]));
    const epoch = service.currentEpoch();

    service.reset();

    expect(service.exercises()).toEqual([]);
    expect(service.byId().size).toBe(0);
    expect(service.storageUrls().size).toBe(0);
    expect(revoke).toHaveBeenCalledWith('blob:a');
    expect(service.currentEpoch()).toBe(epoch + 1);
    // Una imagen descargada con la época anterior se rechaza y se libera.
    expect(service.setStorageUrl('u/b.webp', 'blob:b', epoch)).toBe(false);
    expect(revoke).toHaveBeenCalledWith('blob:b');
    expect(service.setStorageUrl('u/c.webp', 'blob:c', epoch + 1)).toBe(true);
    expect(service.setStorageUrl('u/c.webp', 'blob:c2', epoch + 1)).toBe(false);
    revoke.mockRestore();
  });
});
