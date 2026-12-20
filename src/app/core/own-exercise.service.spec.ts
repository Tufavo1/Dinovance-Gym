import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import type { Exercise } from './models';
import { OwnExerciseService } from './own-exercise.service';
import { OwnExerciseError } from './own-exercises/own-exercise-errors';
import { IMAGE_PROCESSOR, MAX_IMAGE_BYTES } from './own-exercises/image-processing';
import type { OwnExerciseInput } from './own-exercises/own-exercise.model';
import { SupabaseService } from './supabase.service';

const UID = '11111111-1111-4111-8111-111111111111';
const PARTNER = '22222222-2222-4222-8222-222222222222';
const INPUT: OwnExerciseInput = {
  name: '  Remo propio  ',
  category: 'strength',
  equipment: 'dumbbell',
  primary_muscle: 'lats',
  movement_pattern: 'traccion_horizontal',
  instructions: [' Paso uno '],
};
const webp = (size = 100) => new Blob([new Uint8Array(size)], { type: 'image/webp' });

function ex(id: string, o: Partial<Exercise> = {}): Exercise {
  return {
    id,
    name: id,
    category: 'strength',
    level: 'beginner',
    force_type: null,
    mechanic: null,
    equipment: 'dumbbell',
    primary_muscles: ['lats'],
    secondary_muscles: [],
    instructions: [],
    images: [],
    ...o,
  };
}

describe('OwnExerciseService', () => {
  const rpc = vi.fn();
  const upload = vi.fn();
  const remove = vi.fn();
  const download = vi.fn();
  const createSignedUrl = vi.fn();
  const refreshOne = vi.fn();
  const removeLocal = vi.fn();
  const processImage = vi.fn<(b: Blob) => Promise<Blob>>();
  const reset = vi.fn();
  let epoch = 0;
  const exercises = signal<Exercise[]>([]);
  const storageUrls = signal<ReadonlyMap<string, string>>(new Map());
  let service: OwnExerciseService;

  beforeEach(() => {
    vi.resetAllMocks();
    exercises.set([]);
    storageUrls.set(new Map());
    epoch = 0;
    // La salida del pipeline es SIEMPRE otro Blob (con tipo webp), distinto del archivo original.
    processImage.mockImplementation(async () => webp(50));
    upload.mockResolvedValue({ error: null });
    remove.mockResolvedValue({ error: null });
    refreshOne.mockResolvedValue(null);
    TestBed.configureTestingModule({
      providers: [
        { provide: IMAGE_PROCESSOR, useValue: processImage },
        { provide: AuthService, useValue: { user: () => ({ id: UID }) } },
        {
          provide: ExerciseService,
          useValue: {
            exercises,
            byId: computed(() => new Map(exercises().map((e) => [e.id, e]))),
            storageUrls,
            refreshOne,
            removeLocal,
            reset,
            currentEpoch: () => epoch,
            setStorageUrl: (path: string, url: string, e: number) => {
              if (e !== epoch || storageUrls().has(path)) {
                URL.revokeObjectURL(url);
                return false;
              }
              storageUrls.set(new Map(storageUrls()).set(path, url));
              return true;
            },
          },
        },
        {
          provide: SupabaseService,
          useValue: {
            client: { rpc, storage: { from: () => ({ upload, remove, download, createSignedUrl }) } },
          },
        },
      ],
    });
    service = TestBed.inject(OwnExerciseService);
  });

  describe('create', () => {
    it('sube las imágenes a <uid>/ y crea el ejercicio con esas rutas, normalizando el texto', async () => {
      rpc.mockResolvedValue({ data: 'own_1', error: null });
      const id = await service.create(INPUT, [webp(), webp()]);

      expect(id).toBe('own_1');
      expect(upload).toHaveBeenCalledTimes(2);
      const paths: string[] = upload.mock.calls.map((c) => c[0]);
      for (const p of paths) expect(p).toMatch(new RegExp(`^${UID}/[a-f0-9]{32}\\.webp$`));
      expect(new Set(paths).size).toBe(2);
      expect(upload.mock.calls[0][2]).toMatchObject({ contentType: 'image/webp', upsert: false });

      const [fn, args] = rpc.mock.calls[0];
      expect(fn).toBe('create_own_exercise');
      expect(args.p_exercise).toMatchObject({
        name: 'Remo propio',
        instructions: ['Paso uno'],
        visibility: 'personal',
        secondary_muscles: [],
        images: paths,
      });
      expect(refreshOne).toHaveBeenCalledWith('own_1');
    });

    it('usa .jpg para JPEG', async () => {
      rpc.mockResolvedValue({ data: 'own_1', error: null });
      processImage.mockResolvedValueOnce(new Blob(['x'], { type: 'image/jpeg' }));
      await service.create(INPUT, [new Blob(['x'], { type: 'image/heic' })]);
      expect(upload.mock.calls[0][0]).toMatch(/\.jpg$/);
    });

    it('si la base rechaza el ejercicio, borra las imágenes subidas y traduce el error', async () => {
      rpc.mockResolvedValue({ data: null, error: { code: '23505', message: 'dup' } });
      await expect(service.create(INPUT, [webp()])).rejects.toMatchObject({ errorCode: 'nombre_repetido' });
      expect(remove).toHaveBeenCalledWith([upload.mock.calls[0][0]]);
      expect(refreshOne).not.toHaveBeenCalled();
    });

    it('si falla la segunda subida, borra la primera y no llama a la base', async () => {
      upload.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: 'boom' } });
      await expect(service.create(INPUT, [webp(), webp()])).rejects.toBeInstanceOf(OwnExerciseError);
      expect(rpc).not.toHaveBeenCalled();
      expect(remove).toHaveBeenCalledWith([upload.mock.calls[0][0]]);
    });

    it('un fallo al refrescar el catálogo no borra las imágenes de un ejercicio ya creado', async () => {
      rpc.mockResolvedValue({ data: 'own_1', error: null });
      refreshOne.mockRejectedValue(new Error('red'));
      await expect(service.create(INPUT, [webp()])).rejects.toThrow('red');
      expect(remove).not.toHaveBeenCalled();
    });

    it('rechaza en el cliente un ejercicio inválido o con más de 3 imágenes (sin tocar la red)', async () => {
      await expect(service.create({ ...INPUT, name: 'a' })).rejects.toMatchObject({ errorCode: 'invalido' });
      await expect(service.create(INPUT, [webp(), webp(), webp(), webp()])).rejects.toMatchObject({
        errorCode: 'invalido',
      });
      expect(upload).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    });
  });

  describe('procesado de imágenes', () => {
    const original = new File([new Uint8Array(5_000_000)], 'foto.heic', { type: 'image/heic' });

    it('create sube SIEMPRE la salida del pipeline, nunca el archivo original', async () => {
      rpc.mockResolvedValue({ data: 'own_1', error: null });
      const processed = webp(50);
      processImage.mockResolvedValue(processed);

      await service.create(INPUT, [original]);

      expect(processImage).toHaveBeenCalledWith(original);
      expect(upload.mock.calls[0][1]).toBe(processed);
      expect(upload.mock.calls[0][1]).not.toBe(original);
    });

    it('update procesa también las imágenes nuevas', async () => {
      rpc.mockResolvedValue({ error: null });
      const processed = webp(50);
      processImage.mockResolvedValue(processed);
      await service.update('own_1', INPUT, { keep: [], add: [original] });
      expect(upload.mock.calls[0][1]).toBe(processed);
    });

    it('si el procesado falla no sube nada ni llama a la base', async () => {
      processImage.mockRejectedValue(new Error('No se pudo leer la imagen.'));
      await expect(service.create(INPUT, [original])).rejects.toMatchObject({ errorCode: 'invalido' });
      expect(upload).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    });

    it('no hay forma pública de subir un archivo sin procesar', () => {
      expect((service as unknown as Record<string, unknown>)['uploadImage']).toBeUndefined();
    });

    it('una salida que no es WebP/JPEG o supera 1 MiB se rechaza antes de subir', async () => {
      processImage.mockResolvedValueOnce(new Blob(['x'], { type: 'image/png' }));
      await expect(service.create(INPUT, [original])).rejects.toMatchObject({ errorCode: 'invalido' });
      processImage.mockResolvedValueOnce(webp(MAX_IMAGE_BYTES + 1));
      await expect(service.create(INPUT, [original])).rejects.toMatchObject({ errorCode: 'imagen_demasiado_grande' });
      expect(upload).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('conserva las rutas indicadas, sube las nuevas y borra del bucket solo las quitadas', async () => {
      const keep = `${UID}/keepkeepkeep.webp`;
      const drop = `${UID}/dropdropdrop.webp`;
      exercises.set([ex('own_1', { owner_id: UID, visibility: 'personal', images: [keep, drop] })]);
      rpc.mockResolvedValue({ error: null });

      await service.update('own_1', INPUT, { keep: [keep], add: [webp()] });

      const [fn, args] = rpc.mock.calls[0];
      expect(fn).toBe('update_own_exercise');
      expect(args.p_id).toBe('own_1');
      expect(args.p_exercise.images).toEqual([keep, upload.mock.calls[0][0]]);
      expect(remove).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith([drop]);
      expect(refreshOne).toHaveBeenCalledWith('own_1');
    });

    it('respeta el orden recibido al mezclar fotos ya subidas y nuevas (la primera es la portada)', async () => {
      const a = `${UID}/aaaaaaaaaaaa.webp`;
      const b = `${UID}/bbbbbbbbbbbb.webp`;
      exercises.set([ex('own_1', { owner_id: UID, images: [a, b] })]);
      rpc.mockResolvedValue({ error: null });
      const fresh = webp(10);

      // Orden pedido: b, nueva, a (a y b invertidos y la nueva en medio).
      await service.update('own_1', INPUT, { keep: [a, b], add: [fresh], order: [b, fresh, a] });

      const uploaded: string[] = upload.mock.calls.map((c) => c[0]);
      expect(uploaded).toHaveLength(1);
      expect(rpc.mock.calls[0][1].p_exercise.images).toEqual([b, uploaded[0], a]);
      expect(remove).not.toHaveBeenCalled(); // nada se quitó
    });

    it('la foto nueva puede ser la portada y los archivos nuevos conservan su orden relativo', async () => {
      const a = `${UID}/aaaaaaaaaaaa.webp`;
      exercises.set([ex('own_1', { owner_id: UID, images: [a] })]);
      rpc.mockResolvedValue({ error: null });
      const f1 = webp(10);
      const f2 = webp(20);
      await service.update('own_1', INPUT, { keep: [a], add: [f1, f2], order: [f2, a, f1] });
      expect(processImage.mock.calls.map((c) => c[0])).toEqual([f2, f1]);
      const uploaded: string[] = upload.mock.calls.map((c) => c[0]);
      expect(rpc.mock.calls[0][1].p_exercise.images).toEqual([uploaded[0], a, uploaded[1]]);
    });

    it('solo reordenar (sin archivos nuevos) no sube nada y guarda el nuevo orden', async () => {
      const a = `${UID}/aaaaaaaaaaaa.webp`;
      const b = `${UID}/bbbbbbbbbbbb.webp`;
      const c = `${UID}/cccccccccccc.webp`;
      exercises.set([ex('own_1', { owner_id: UID, images: [a, b, c] })]);
      rpc.mockResolvedValue({ error: null });

      await service.update('own_1', INPUT, { keep: [a, b, c], add: [], order: [c, a, b] });

      expect(upload).not.toHaveBeenCalled();
      expect(rpc.mock.calls[0][1].p_exercise.images).toEqual([c, a, b]);
    });

    it('con order, una foto que ya no aparece se borra del bucket', async () => {
      const a = `${UID}/aaaaaaaaaaaa.webp`;
      const b = `${UID}/bbbbbbbbbbbb.webp`;
      exercises.set([ex('own_1', { owner_id: UID, images: [a, b] })]);
      rpc.mockResolvedValue({ error: null });
      await service.update('own_1', INPUT, { keep: [b], add: [], order: [b] });
      expect(rpc.mock.calls[0][1].p_exercise.images).toEqual([b]);
      expect(remove).toHaveBeenCalledWith([a]);
    });

    it('en la creación, el orden de los archivos es el de las rutas guardadas', async () => {
      rpc.mockResolvedValue({ data: 'own_1', error: null });
      await service.create(INPUT, [webp(1), webp(2), webp(3)]);
      const paths: string[] = upload.mock.calls.map((c) => c[0]);
      expect(rpc.mock.calls[0][1].p_exercise.images).toEqual(paths);
    });

    it('envía el implemento propio como required_gear y no manda own_gear', async () => {
      const gear = 'propio:11111111-aaaa-4bbb-8ccc-222222222222';
      exercises.set([ex('own_1', { owner_id: UID })]);
      rpc.mockResolvedValue({ error: null });
      await service.update('own_1', { ...INPUT, own_gear: gear }, { keep: [], add: [] });
      const sent = rpc.mock.calls[0][1].p_exercise;
      expect(sent.required_gear).toEqual([gear]);
      expect('own_gear' in sent).toBe(false);

      await service.update('own_1', { ...INPUT, own_gear: null }, { keep: [], add: [] });
      expect(rpc.mock.calls[1][1].p_exercise.required_gear).toEqual([]);
    });

    it('rechaza en el cliente un implemento propio mal formado', async () => {
      await expect(
        service.update('own_1', { ...INPUT, own_gear: 'barra' }, { keep: [], add: [] }),
      ).rejects.toMatchObject({ errorCode: 'invalido' });
      expect(rpc).not.toHaveBeenCalled();
    });

    it('si la base rechaza la edición, no borra nada anterior y limpia lo recién subido', async () => {
      const old = `${UID}/oldoldoldold.webp`;
      exercises.set([ex('own_1', { owner_id: UID, images: [old] })]);
      rpc.mockResolvedValue({ error: { code: 'DG006', message: 'x' } });

      await expect(service.update('own_1', INPUT, { keep: [], add: [webp()] })).rejects.toMatchObject({
        errorCode: 'campos_bloqueados',
      });
      expect(remove).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith([upload.mock.calls[0][0]]);
      expect(remove).not.toHaveBeenCalledWith([old]);
    });
  });

  describe('setVisibility y remove', () => {
    it('cambia la visibilidad por RPC y traduce DG003', async () => {
      rpc.mockResolvedValueOnce({ error: null });
      await service.setVisibility('own_1', 'pareja');
      expect(rpc).toHaveBeenCalledWith('set_own_exercise_visibility', { p_id: 'own_1', p_visibility: 'pareja' });
      rpc.mockResolvedValueOnce({ error: { code: 'DG003', message: 'x' } });
      await expect(service.setVisibility('own_1', 'personal')).rejects.toMatchObject({ errorCode: 'usa_pareja' });
    });

    it('borra el ejercicio y luego los objetos que devolvió la base', async () => {
      rpc.mockResolvedValue({ data: [`${UID}/a.webp`], error: null });
      await service.remove('own_1');
      expect(rpc).toHaveBeenCalledWith('delete_own_exercise', { p_id: 'own_1' });
      expect(removeLocal).toHaveBeenCalledWith('own_1');
      expect(remove).toHaveBeenCalledWith([`${UID}/a.webp`]);
    });

    it('si el ejercicio está en uso (DG002) no toca Storage ni el catálogo local', async () => {
      rpc.mockResolvedValue({ data: null, error: { code: 'DG002', message: 'x' } });
      await expect(service.remove('own_1')).rejects.toMatchObject({ errorCode: 'en_uso' });
      expect(remove).not.toHaveBeenCalled();
      expect(removeLocal).not.toHaveBeenCalled();
    });
  });

  describe('imágenes de Storage', () => {
    it('signedUrl pide una URL firmada con expiración', async () => {
      createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://x/signed' }, error: null });
      await expect(service.signedUrl('p.webp', 120)).resolves.toBe('https://x/signed');
      expect(createSignedUrl).toHaveBeenCalledWith('p.webp', 120);
      createSignedUrl.mockResolvedValue({ data: null, error: { message: 'no' } });
      await expect(service.signedUrl('p.webp')).rejects.toBeInstanceOf(OwnExerciseError);
    });

    it('loadImages descarga solo lo que falta y lo deja como blob: en el catálogo', async () => {
      const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:one');
      download.mockResolvedValue({ data: webp(), error: null });
      const e = ex('own_1', { owner_id: PARTNER, visibility: 'pareja', images: [`${PARTNER}/a.webp`] });

      await service.loadImages(e);
      expect(storageUrls().get(`${PARTNER}/a.webp`)).toBe('blob:one');
      await service.loadImages(e);
      expect(download).toHaveBeenCalledTimes(1);
      createObjectURL.mockRestore();
    });

    it('dos loadImages concurrentes descargan una vez y no se pisan', async () => {
      vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:a').mockReturnValueOnce('blob:b');
      download.mockImplementation(async () => ({ data: webp(), error: null }));
      const e1 = ex('own_1', { owner_id: UID, images: [`${UID}/a.webp`] });
      const e2 = ex('own_2', { owner_id: UID, images: [`${UID}/a.webp`, `${UID}/b.webp`] });

      await Promise.all([service.loadImages(e1), service.loadImages(e2)]);

      expect(download).toHaveBeenCalledTimes(2);
      expect([...storageUrls().keys()].sort()).toEqual([`${UID}/a.webp`, `${UID}/b.webp`]);
    });

    it('una descarga que termina tras cerrar sesión se descarta y libera su URL', async () => {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:late');
      const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      download.mockImplementation(async () => {
        epoch++; // se cerró sesión durante la descarga
        return { data: webp(), error: null };
      });
      await service.loadImages(ex('own_1', { owner_id: UID, images: [`${UID}/a.webp`] }));
      expect(storageUrls().size).toBe(0);
      expect(revoke).toHaveBeenCalledWith('blob:late');
    });

    it('loadImages ignora el catálogo global y tolera una descarga fallida', async () => {
      await service.loadImages(ex('catalog', { images: ['Barbell/0.jpg'] }));
      expect(download).not.toHaveBeenCalled();
      download.mockResolvedValue({ data: null, error: { message: 'x' } });
      await service.loadImages(ex('own_1', { owner_id: UID, images: [`${UID}/a.webp`] }));
      expect(storageUrls().size).toBe(0);
    });

    it('releaseImages vacía el catálogo en memoria y las URL blob:', () => {
      service.releaseImages();
      expect(reset).toHaveBeenCalledTimes(1);
    });
  });

  it('mine y fromPartner separan lo propio de lo de la pareja y del catálogo', () => {
    exercises.set([
      ex('catalog'),
      ex('own_mine', { owner_id: UID, visibility: 'personal' }),
      ex('own_partner', { owner_id: PARTNER, visibility: 'pareja' }),
    ]);
    expect(service.mine().map((e) => e.id)).toEqual(['own_mine']);
    expect(service.fromPartner().map((e) => e.id)).toEqual(['own_partner']);
  });
});
