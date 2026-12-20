import { Injectable, computed, inject } from '@angular/core';

import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import type { Exercise } from './models';
import { extensionFor, IMAGE_PROCESSOR, MAX_IMAGE_BYTES } from './own-exercises/image-processing';
import { imageTooLargeError, OwnExerciseError, toOwnExerciseError } from './own-exercises/own-exercise-errors';
import {
  OWN_EXERCISE_LIMITS,
  validateOwnExercise,
  type OwnExerciseInput,
  type OwnExerciseVisibility,
} from './own-exercises/own-exercise.model';
import { SupabaseService } from './supabase.service';

const BUCKET = 'exercise-images';
const IMAGE_MIMES = ['image/webp', 'image/jpeg'];

/**
 * Imágenes de un ejercicio al editarlo: las rutas que se conservan y los archivos nuevos (ya procesados).
 * `order` fija el orden FINAL (la primera es la portada) mezclando rutas ya guardadas (string) y archivos nuevos
 * (el mismo objeto que viene en `add`). Sin `order`, queda `keep` y después `add`.
 */
export interface OwnExerciseImageChange {
  keep: string[];
  add: (Blob | File)[];
  order?: (string | Blob | File)[];
}

/**
 * Ejercicios propios (migración 024). Escribe solo por RPC y sube imágenes al bucket PRIVADO
 * `exercise-images` (ruta `<uid>/<nombre>.webp|jpg`). Las imágenes llegan YA procesadas (ver
 * own-exercises/image-processing.ts: redimensionar y recodificar quita EXIF/GPS).
 */
@Injectable({ providedIn: 'root' })
export class OwnExerciseService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);
  private readonly catalog = inject(ExerciseService);
  private readonly processImage = inject(IMAGE_PROCESSOR);
  private readonly inflight = new Map<string, Promise<void>>();

  /** Ejercicios que creé yo (de cualquier visibilidad). */
  readonly mine = computed(() => {
    const uid = this.auth.user()?.id;
    return uid ? this.catalog.exercises().filter((e) => e.owner_id === uid) : [];
  });
  /** Ejercicios de mi pareja que ella compartió conmigo. */
  readonly fromPartner = computed(() => {
    const uid = this.auth.user()?.id;
    return this.catalog.exercises().filter((e) => !!e.owner_id && e.owner_id !== uid);
  });

  /** Crea el ejercicio y sube sus imágenes (hasta 3). Si algo falla, no quedan archivos huérfanos. */
  async create(input: OwnExerciseInput, images: (Blob | File)[] = []): Promise<string> {
    this.assertValid(input, images.length);
    const processed = await this.processAll(images);
    const uploaded: string[] = [];
    let id: string;
    try {
      for (const blob of processed) uploaded.push(await this.uploadProcessed(blob));
      const { data, error } = await this.sb.rpc('create_own_exercise', { p_exercise: this.payload(input, uploaded) });
      if (error) throw toOwnExerciseError(error);
      id = data as string;
    } catch (e) {
      await this.removeObjects(uploaded);
      throw toOwnExerciseError(e);
    }
    await this.catalog.refreshOne(id);
    return id;
  }

  /**
   * Reemplaza los datos del ejercicio. `images.keep` son rutas ya guardadas que se conservan y `images.add`
   * los archivos nuevos. Las rutas que se quitan se borran de Storage solo si la edición se guardó.
   */
  async update(id: string, input: OwnExerciseInput, images: OwnExerciseImageChange): Promise<void> {
    const items = images.order ?? [...images.keep, ...images.add];
    this.assertValid(input, items.length);
    const current = this.catalog.byId().get(id);
    const kept = new Set(items.filter((i): i is string => typeof i === 'string'));
    const processed = await this.processAll(items.filter((i): i is Blob | File => typeof i !== 'string'));
    const uploaded: string[] = [];
    try {
      for (const blob of processed) uploaded.push(await this.uploadProcessed(blob));
      // El orden final respeta `items`: cada archivo nuevo ocupa su lugar con la ruta que acaba de subirse.
      let next = 0;
      const finalPaths = items.map((i) => (typeof i === 'string' ? i : uploaded[next++]));
      const { error } = await this.sb.rpc('update_own_exercise', {
        p_id: id,
        p_exercise: this.payload(input, finalPaths),
      });
      if (error) throw toOwnExerciseError(error);
    } catch (e) {
      await this.removeObjects(uploaded);
      throw toOwnExerciseError(e);
    }
    await this.removeObjects((current?.images ?? []).filter((p) => !kept.has(p)));
    await this.catalog.refreshOne(id);
  }

  /** Cambia solo la visibilidad ('personal' o 'pareja'). */
  async setVisibility(id: string, visibility: OwnExerciseVisibility): Promise<void> {
    const { error } = await this.sb.rpc('set_own_exercise_visibility', { p_id: id, p_visibility: visibility });
    if (error) throw toOwnExerciseError(error);
    await this.catalog.refreshOne(id);
  }

  /**
   * Borra el ejercicio y sus imágenes. La base lo RECHAZA (`en_uso`) si aparece en alguna rutina, serie,
   * calificación o preferencia de cualquiera de las dos personas.
   */
  async remove(id: string): Promise<void> {
    const { data, error } = await this.sb.rpc('delete_own_exercise', { p_id: id });
    if (error) throw toOwnExerciseError(error);
    this.catalog.removeLocal(id);
    await this.removeObjects((data as string[] | null) ?? []);
  }

  /** Toda imagen pasa por processImage (redimensiona y recodifica: sin EXIF/GPS) ANTES de subirse. */
  private async processAll(images: (Blob | File)[]): Promise<Blob[]> {
    const out: Blob[] = [];
    for (const image of images) {
      try {
        out.push(await this.processImage(image));
      } catch (e) {
        throw new OwnExerciseError('invalido', e instanceof Error ? e.message : 'No se pudo preparar la imagen.', [], {
          cause: e,
        });
      }
    }
    return out;
  }

  /** Sube una imagen YA procesada y devuelve su ruta (`<uid>/<nombre>.webp|jpg`). No es API pública. */
  private async uploadProcessed(blob: Blob): Promise<string> {
    const uid = this.auth.user()?.id;
    if (!uid) throw new OwnExerciseError('sin_sesion', 'Inicia sesión para continuar.');
    if (!IMAGE_MIMES.includes(blob.type)) throw new OwnExerciseError('invalido', 'La imagen debe ser WebP o JPEG.');
    if (blob.size > MAX_IMAGE_BYTES) throw imageTooLargeError();
    const path = `${uid}/${crypto.randomUUID().replaceAll('-', '')}.${extensionFor(blob.type)}`;
    const { error } = await this.sb.storage.from(BUCKET).upload(path, blob, {
      contentType: blob.type,
      upsert: false,
      cacheControl: '3600',
    });
    if (error) throw new OwnExerciseError('desconocido', 'No se pudo subir la imagen.', [], { cause: error });
    return path;
  }

  /** URL firmada de lectura (por defecto 10 min). Exige ser la dueña o la pareja con visibilidad 'pareja'. */
  async signedUrl(path: string, seconds = 600): Promise<string> {
    const { data, error } = await this.sb.storage.from(BUCKET).createSignedUrl(path, seconds);
    if (error || !data) throw new OwnExerciseError('desconocido', 'No se pudo abrir la imagen.', [], { cause: error });
    return data.signedUrl;
  }

  /**
   * Descarga las imágenes de un ejercicio propio y las deja en `ExerciseService.storageUrls` como URL
   * blob: (la CSP de la app solo admite blob: y el dataset público para <img>). Después,
   * `ExerciseService.imageUrls(ex)` las devuelve. Las que ya están cargadas no se piden otra vez.
   */
  async loadImages(ex: Exercise): Promise<void> {
    if (!ex.owner_id) return;
    const loaded = this.catalog.storageUrls();
    await Promise.all((ex.images ?? []).filter((p) => !loaded.has(p)).map((p) => this.loadOne(p)));
  }

  /** Una descarga por ruta aunque se pida varias veces a la vez. */
  private loadOne(path: string): Promise<void> {
    let pending = this.inflight.get(path);
    if (!pending) {
      const epoch = this.catalog.currentEpoch();
      pending = (async () => {
        const { data, error } = await this.sb.storage.from(BUCKET).download(path);
        if (!error && data) this.catalog.setStorageUrl(path, URL.createObjectURL(data), epoch);
      })().finally(() => this.inflight.delete(path));
      this.inflight.set(path, pending);
    }
    return pending;
  }

  /** Libera las URL blob: y el catálogo en memoria (lo hace también el cierre de sesión). */
  releaseImages(): void {
    this.catalog.reset();
  }

  private assertValid(input: OwnExerciseInput, imageCount: number): void {
    const problems = validateOwnExercise(input);
    if (imageCount > OWN_EXERCISE_LIMITS.imagesMax)
      problems.push(`Se admiten hasta ${OWN_EXERCISE_LIMITS.imagesMax} imágenes.`);
    if (problems.length > 0) throw new OwnExerciseError('invalido', problems.join(' '));
  }

  private payload(input: OwnExerciseInput, images: string[]) {
    const { own_gear, ...rest } = input;
    return {
      ...rest,
      // Implemento propio que exige el ejercicio ('propio:<uuid>'); la base valida que sea del dueño.
      required_gear: own_gear ? [own_gear] : [],
      name: input.name.trim(),
      instructions: (input.instructions ?? []).map((s) => s.trim()),
      secondary_muscles: input.secondary_muscles ?? [],
      visibility: input.visibility ?? 'personal',
      images,
    };
  }

  /** Borra objetos de Storage; un fallo aquí no debe ocultar el resultado de la operación principal. */
  private async removeObjects(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    await this.sb.storage
      .from(BUCKET)
      .remove(paths)
      .catch(() => undefined);
  }
}
