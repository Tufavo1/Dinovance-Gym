import { Injectable, computed, inject, signal } from '@angular/core';

import { environment } from '../../environments/environment';
import type { AreaMuscle, Exercise, ExerciseContraindication, ExerciseMuscle } from './models';
import { fetchAllRows } from './paginate';
import { postgrestFailure } from './postgrest-failure';
import { SupabaseService } from './supabase.service';

const BASE_COLUMNS =
  'id,name,name_es,category,level,force_type,mechanic,equipment,primary_muscles,secondary_muscles,instructions,images';
const CATALOG_COLUMNS =
  'instructions_es,movement_pattern,review_status,muscle_function,common_errors,variants,precautions,safety_notes,rep_range_min,rep_range_max,required_gear';

/** Columnas de ejercicios propios (migración 024). Si la base aún no las tiene, se pide sin ellas. */
const OWN_COLUMNS = 'owner_id,visibility';

type MuscleRow = Omit<ExerciseMuscle, 'code'> & { exercise_id: string; muscle_code: string };

/** Catálogo de ejercicios (≈880 filas). Se descarga una vez por sesión y se guarda en memoria. */
@Injectable({ providedIn: 'root' })
export class ExerciseService {
  private readonly sb = inject(SupabaseService).client;

  readonly exercises = signal<Exercise[]>([]);
  readonly areaMuscles = signal<AreaMuscle[]>([]);
  readonly contraindications = signal<ExerciseContraindication[]>([]);
  readonly byId = computed(() => new Map(this.exercises().map((e) => [e.id, e])));
  /**
   * Ruta de Storage -> URL local (blob:) lista para <img>. La llena OwnExerciseService.loadImages: el
   * bucket es privado y la CSP solo admite blob: para imágenes de la propia app.
   */
  readonly storageUrls = signal<ReadonlyMap<string, string>>(new Map());

  private loading: Promise<void> | null = null;
  /** Sube cada vez que se vacía el catálogo (cambio de cuenta): descarta respuestas de la sesión anterior. */
  private epoch = 0;

  ensureLoaded(): Promise<void> {
    if (!this.loading) {
      this.loading = this.fetchAll().catch((e) => {
        this.loading = null;
        throw e;
      });
    }
    return this.loading;
  }

  /**
   * Vacía todo lo cargado en memoria (catálogo con los ejercicios propios y de la pareja, y las imágenes
   * blob:). Se llama al cerrar sesión o al entrar otra cuenta en la misma pestaña: la siguiente
   * ensureLoaded() vuelve a pedirlo con la sesión nueva.
   */
  reset(): void {
    this.epoch++;
    this.loading = null;
    for (const url of this.storageUrls().values()) URL.revokeObjectURL(url);
    this.storageUrls.set(new Map());
    this.exercises.set([]);
    this.areaMuscles.set([]);
    this.contraindications.set([]);
  }

  /** Época actual del catálogo (ver reset). */
  currentEpoch(): number {
    return this.epoch;
  }

  /**
   * Registra la URL blob: de una imagen de Storage. Si la época cambió (se cerró sesión mientras se
   * descargaba) o ya había una, libera la URL y devuelve false.
   */
  setStorageUrl(path: string, url: string, epoch: number): boolean {
    if (epoch !== this.epoch || this.storageUrls().has(path)) {
      URL.revokeObjectURL(url);
      return false;
    }
    this.storageUrls.update((m) => new Map(m).set(path, url));
    return true;
  }

  /** Carga ejercicios desde la copia local (modo sin conexión) si el catálogo está vacío. */
  seed(list: Exercise[]) {
    if (this.exercises().length === 0) this.exercises.set(list);
  }

  /**
   * Todas las imágenes del ejercicio listas para mostrar. En el catálogo (dataset) son rutas relativas a
   * `exerciseImagesBaseUrl`; en un ejercicio propio son rutas de Storage y solo se devuelven las que ya se
   * descargaron (OwnExerciseService.loadImages).
   */
  imageUrls(ex: Exercise | undefined): string[] {
    const images = ex?.images ?? [];
    if (ex?.owner_id) {
      const loaded = this.storageUrls();
      return images.flatMap((path) => loaded.get(path) ?? []);
    }
    return images.map((i) => environment.exerciseImagesBaseUrl + i);
  }

  imageUrl(ex: Exercise | undefined): string | null {
    return this.imageUrls(ex)[0] ?? null;
  }

  /** ¿Sus imágenes están en Storage (ejercicio propio) y no en el dataset público? */
  hasStorageImages(ex: Exercise | undefined): boolean {
    return !!ex?.owner_id && (ex.images?.length ?? 0) > 0;
  }

  /** Incorpora o reemplaza un ejercicio en el catálogo en memoria (tras crearlo o editarlo). */
  upsertLocal(ex: Exercise): void {
    const list = this.exercises();
    this.exercises.set(list.some((e) => e.id === ex.id) ? list.map((e) => (e.id === ex.id ? ex : e)) : [...list, ex]);
  }

  removeLocal(id: string): void {
    this.exercises.set(this.exercises().filter((e) => e.id !== id));
  }

  /** Vuelve a pedir un ejercicio (propio) y lo deja en el catálogo en memoria. */
  async refreshOne(id: string): Promise<Exercise | null> {
    const { data, error, status } = await this.sb
      .from('exercises')
      .select(BASE_COLUMNS + ',' + CATALOG_COLUMNS + ',' + OWN_COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) throw postgrestFailure(error, status);
    if (!data) {
      this.removeLocal(id);
      return null;
    }
    const ex = { ...(data as unknown as Exercise), muscles: [] };
    this.upsertLocal(ex);
    return ex;
  }

  /** Músculos detallados de todos los ejercicios (por páginas). Sin la tabla, lista vacía. */
  private fetchMuscles(): Promise<MuscleRow[]> {
    return fetchAllRows<MuscleRow>((from, to) =>
      this.sb
        .from('exercise_muscles')
        .select('exercise_id,muscle_code,role,position,source')
        .order('exercise_id')
        .order('muscle_code')
        .range(from, to),
    ).catch(() => []);
  }

  private async fetchAll(): Promise<void> {
    const epoch = this.epoch;
    const [exOwn, am, ci, em] = await Promise.all([
      this.sb
        .from('exercises')
        .select(BASE_COLUMNS + ',' + CATALOG_COLUMNS + ',' + OWN_COLUMNS)
        .range(0, 1999),
      this.sb.from('area_muscles').select('area,muscle,risk'),
      this.sb.from('exercise_contraindications').select('exercise_id,body_area,severity'),
      this.fetchMuscles(),
    ]);
    // Sin la migración 024 (ejercicios propios) se pide sin esas columnas; sin la 013, el catálogo básico.
    const exFull = exOwn.error
      ? await this.sb
          .from('exercises')
          .select(BASE_COLUMNS + ',' + CATALOG_COLUMNS)
          .range(0, 1999)
      : exOwn;
    const ex = exFull.error ? await this.sb.from('exercises').select(BASE_COLUMNS).range(0, 1999) : exFull;
    if (ex.error) throw postgrestFailure(ex.error, ex.status);
    if (am.error) throw postgrestFailure(am.error, am.status);
    if (ci.error) throw postgrestFailure(ci.error, ci.status);
    const muscles = new Map<string, ExerciseMuscle[]>();
    for (const row of em) {
      const list = muscles.get(row.exercise_id) ?? [];
      list.push({ code: row.muscle_code, role: row.role, position: row.position, source: row.source });
      muscles.set(row.exercise_id, list);
    }
    const list = ((ex.data ?? []) as unknown as Exercise[]).map((e) => ({
      ...e,
      muscles: (muscles.get(e.id) ?? []).sort((a, b) => a.position - b.position),
    }));
    if (epoch !== this.epoch) return; // se cerró sesión mientras se descargaba: no se publica
    this.exercises.set(list);
    this.areaMuscles.set((am.data ?? []) as AreaMuscle[]);
    this.contraindications.set((ci.data ?? []) as ExerciseContraindication[]);
  }
}
