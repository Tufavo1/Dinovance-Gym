import { Injectable, inject } from '@angular/core';

import type { AreaMuscle, Exercise, ExerciseContraindication } from './models';
import type { PublishedPayload } from './routine-library.service';
import { postgrestFailure } from './postgrest-failure';
import { SupabaseService } from './supabase.service';

type DropFree<T, K extends string> = T extends object ? Omit<T, K> : T;
export type GuestPayload = Omit<PublishedPayload, 'days'> & {
  days: (Omit<PublishedPayload['days'][number], 'objective' | 'exercises'> & {
    exercises: DropFree<PublishedPayload['days'][number]['exercises'][number], 'notes' | 'rationale'>[];
  })[];
};

/**
 * Rutina publicada por la comunidad tal como la ve una persona SIN cuenta (migración 032): solo el contenido y metadatos
 * no personales. No existe alias, ficha del creador, ni ids de usuario o de rutina.
 */
export interface GuestPublication {
  id: string;
  name: string;
  description: string;
  /** Estructura sin texto libre: sin `notes`/`rationale` por ejercicio ni `objective` por día. */
  payload: GuestPayload;
  require_effort: boolean;
  published_at: string;
}

/** Catálogo aprobado (ejercicios `verificado` del catálogo global) y sus datos de seguridad, para el invitado. */
export interface GuestCatalog {
  exercises: Exercise[];
  areaMuscles: AreaMuscle[];
  contraindications: ExerciseContraindication[];
}

/** Filas por página: el máximo de cada función del servidor (`guest_*` de la migración 032). */
export const GUEST_PAGE = {
  exercises: 300,
  contraindications: 1000,
  publications: 100,
} as const;

/** Tope de páginas por lectura (defensa contra un bucle si el servidor no termina de devolver páginas parciales). */
const MAX_PAGES = 50;

type MuscleRow = {
  muscle_code: string;
  role: 'principal' | 'secundario';
  position: number;
  source: 'dataset' | 'curado';
};
type ExerciseRow = Omit<Exercise, 'muscles'> & { exercise_muscles?: MuscleRow[] };

/**
 * Lecturas SIN sesión para el modo invitado. Solo llama a las cinco funciones `guest_*` que la base concede a `anon`:
 * ninguna tabla se consulta directo. Nada de lo que se lee aquí se guarda en el servidor. Sin escrituras.
 */
@Injectable({ providedIn: 'root' })
export class GuestDataService {
  private readonly sb = inject(SupabaseService).client;

  /** Una página de rutinas publicadas (más recientes primero). */
  async listPublications(limit: number = GUEST_PAGE.publications, offset = 0): Promise<GuestPublication[]> {
    const { data, error, status } = await this.sb.rpc('guest_list_publications', {
      p_limit: Math.min(Math.max(1, Math.trunc(limit)), GUEST_PAGE.publications),
      p_offset: Math.max(0, Math.trunc(offset)),
    });
    if (error) throw postgrestFailure(error, status);
    return (data ?? []) as GuestPublication[];
  }

  /** Todas las publicaciones, por páginas. */
  async listAllPublications(): Promise<GuestPublication[]> {
    return this.collect<GuestPublication>(GUEST_PAGE.publications, (limit, offset) =>
      this.listPublications(limit, offset),
    );
  }

  /** Una publicación, o `null` si no existe (P0002). */
  async getPublication(id: string): Promise<GuestPublication | null> {
    const { data, error, status } = await this.sb.rpc('guest_get_publication', { p_id: id });
    if (error) {
      if ((error as { code?: string }).code === 'P0002') return null;
      throw postgrestFailure(error, status);
    }
    const rows = (data ?? []) as GuestPublication[];
    return rows[0] ?? null;
  }

  /** Catálogo aprobado completo con músculos, áreas y contraindicaciones (tres lecturas en paralelo). */
  async loadCatalog(): Promise<GuestCatalog> {
    const [rows, areaMuscles, contraindications] = await Promise.all([
      this.collect<ExerciseRow>(GUEST_PAGE.exercises, (limit, offset) =>
        this.rpcArray('guest_catalog_exercises', limit, offset),
      ),
      this.rpcArray<AreaMuscle>('guest_area_muscles'),
      this.collect<ExerciseContraindication>(GUEST_PAGE.contraindications, (limit, offset) =>
        this.rpcArray('guest_catalog_contraindications', limit, offset),
      ),
    ]);
    const exercises: Exercise[] = rows.map(({ exercise_muscles, ...e }) => ({
      ...e,
      muscles: (exercise_muscles ?? [])
        .map((m) => ({ code: m.muscle_code, role: m.role, position: m.position, source: m.source }))
        .sort((a, b) => a.position - b.position),
    }));
    return { exercises, areaMuscles, contraindications };
  }

  private async rpcArray<T>(fn: string, limit?: number, offset?: number): Promise<T[]> {
    const args = limit === undefined ? undefined : { p_limit: limit, p_offset: offset ?? 0 };
    const { data, error, status } = await this.sb.rpc(fn, args);
    if (error) throw postgrestFailure(error, status);
    return (data ?? []) as T[];
  }

  /** Recorre páginas hasta que una llega incompleta (o hasta MAX_PAGES). */
  private async collect<T>(pageSize: number, page: (limit: number, offset: number) => Promise<T[]>): Promise<T[]> {
    const all: T[] = [];
    for (let i = 0; i < MAX_PAGES; i++) {
      const rows = await page(pageSize, i * pageSize);
      all.push(...rows);
      if (rows.length < pageSize) break;
    }
    return all;
  }
}
