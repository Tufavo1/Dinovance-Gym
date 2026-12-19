import { Injectable, computed, inject, signal } from '@angular/core';

import { environment } from '../../environments/environment';
import type { AreaMuscle, Exercise, ExerciseContraindication, ExerciseMuscle } from './models';
import { CATALOG_CACHE, CATALOG_CACHE_FORMAT, type CatalogCache } from './catalog-cache';
import { fetchAllRows } from './paginate';
import { postgrestFailure } from './postgrest-failure';
import { SupabaseService } from './supabase.service';

const BASE_COLUMNS =
  'id,name,name_es,category,level,force_type,mechanic,equipment,primary_muscles,secondary_muscles,instructions,images';
const CATALOG_COLUMNS =
  'instructions_es,movement_pattern,review_status,muscle_function,common_errors,variants,precautions,safety_notes,rep_range_min,rep_range_max,required_gear';

/** Columnas de ejercicios propios (migración 024). Si la base aún no las tiene, se pide sin ellas. */
const OWN_COLUMNS = 'owner_id,visibility';

/** 42703 (Postgres) o PGRST204 (PostgREST): la columna pedida no existe en el esquema. */
function isMissingColumn(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return code === '42703' || code === 'PGRST204';
}

type CatalogData = Omit<CatalogCache, 'fingerprint' | 'format'>;
type MuscleRow = Omit<ExerciseMuscle, 'code'> & { exercise_id: string; muscle_code: string };

/** Catálogo de ejercicios (≈880 filas). Se descarga una vez por sesión y se guarda en memoria. */
@Injectable({ providedIn: 'root' })
export class ExerciseService {
  private readonly sb = inject(SupabaseService).client;
  private readonly cache = inject(CATALOG_CACHE);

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

  /**
   * Catálogo global desde el servidor, por páginas con orden estable por id (la API corta en 1000 filas) y con los
   * músculos incluidos en la misma consulta. Sin las migraciones 024/013 se pide con menos columnas.
   * Devuelve también los ejercicios propios que RLS deje ver (dueño distinto de null).
   */
  private async downloadExercises(): Promise<{ list: Exercise[]; withOwner: boolean }> {
    const embed = ',exercise_muscles(muscle_code,role,position,source)';
    const full = BASE_COLUMNS + ',' + CATALOG_COLUMNS;
    const attempts = [full + ',' + OWN_COLUMNS + embed, full + ',' + OWN_COLUMNS, full, BASE_COLUMNS];
    let failure: unknown;
    for (const columns of attempts) {
      try {
        const rows = await fetchAllRows<Exercise & { exercise_muscles?: Omit<MuscleRow, 'exercise_id'>[] }>(
          (from, to) => this.sb.from('exercises').select(columns).order('id').range(from, to),
        );
        const list = rows.map(({ exercise_muscles, ...e }) => ({
          ...e,
          muscles: (exercise_muscles ?? [])
            .map((m) => ({ code: m.muscle_code, role: m.role, position: m.position, source: m.source }))
            .sort((a, b) => a.position - b.position),
        }));
        return { list, withOwner: columns.includes(OWN_COLUMNS) };
      } catch (e) {
        // Solo una columna inexistente (migración sin aplicar) justifica pedir menos columnas. Cualquier otro
        // fallo (red, 5xx, permisos) se propaga: pedir menos columnas dejaría ejercicios propios o de la pareja
        // sin owner_id, tratados como globales.
        if (!isMissingColumn(e)) throw e;
        failure = e;
      }
    }
    throw failure;
  }

  /** Solo los ejercicios propios y de la pareja (pocas filas): se piden siempre, nunca se guardan en la copia local. */
  private async downloadOwn(): Promise<Exercise[]> {
    try {
      const rows = await fetchAllRows<Exercise & { exercise_muscles?: Omit<MuscleRow, 'exercise_id'>[] }>((from, to) =>
        this.sb
          .from('exercises')
          .select(BASE_COLUMNS + ',' + CATALOG_COLUMNS + ',' + OWN_COLUMNS)
          .not('owner_id', 'is', null)
          .order('id')
          .range(from, to),
      );
      return rows.map((e) => ({ ...e, muscles: [] }));
    } catch {
      return []; // sin conexión o sin la migración 024
    }
  }

  private async downloadCatalog(): Promise<CatalogData & { own: Exercise[]; cacheable: boolean }> {
    const [{ list, withOwner }, am, ci] = await Promise.all([
      this.downloadExercises(),
      this.sb.from('area_muscles').select('area,muscle,risk'),
      fetchAllRows<ExerciseContraindication>((from, to) =>
        this.sb
          .from('exercise_contraindications')
          .select('exercise_id,body_area,severity')
          .order('exercise_id')
          .order('body_area')
          .order('severity')
          .range(from, to),
      ),
    ]);
    if (am.error) throw postgrestFailure(am.error, am.status);
    return {
      exercises: list.filter((e) => !e.owner_id),
      areaMuscles: (am.data ?? []) as AreaMuscle[],
      contraindications: ci,
      // Los propios vienen en la misma descarga: se devuelven aparte para publicarlos sin guardarlos.
      own: list.filter((e) => !!e.owner_id),
      cacheable: withOwner,
    };
  }

  private async fetchAll(): Promise<void> {
    const epoch = this.epoch;
    const [fp, cached] = await Promise.all([this.sb.rpc('catalog_fingerprint'), this.cache.load()]);
    const fingerprint = fp.error || typeof fp.data !== 'string' ? null : fp.data;

    let catalog: CatalogData;
    let own: Exercise[];
    if (cached && fingerprint && cached.fingerprint === fingerprint) {
      // La copia local está al día: solo se piden los ejercicios propios (unas pocas filas).
      catalog = cached;
      own = await this.downloadOwn();
    } else {
      try {
        const fresh = await this.downloadCatalog();
        own = fresh.own;
        catalog = fresh;
        // Sin owner_id en la descarga (esquema antiguo) no se distingue lo global de lo ajeno: no se guarda.
        if (fingerprint && fresh.cacheable) {
          void this.cache.save({
            format: CATALOG_CACHE_FORMAT,
            fingerprint,
            exercises: fresh.exercises,
            areaMuscles: fresh.areaMuscles,
            contraindications: fresh.contraindications,
          });
        }
      } catch (e) {
        if (!cached) throw e;
        // Sin conexión: se usa la última copia (el catálogo global no contiene datos de la persona).
        catalog = cached;
        own = [];
      }
    }
    if (epoch !== this.epoch) return; // se cerró sesión mientras se descargaba: no se publica
    this.exercises.set([...catalog.exercises, ...own]);
    this.areaMuscles.set(catalog.areaMuscles);
    this.contraindications.set(catalog.contraindications);
  }
}
