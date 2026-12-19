import { InjectionToken } from '@angular/core';

import type { AreaMuscle, Exercise, ExerciseContraindication } from './models';

/**
 * Copia local del catálogo GLOBAL de ejercicios (≈1,5 MB). Solo contiene datos públicos del catálogo
 * (ejercicios sin dueño, músculos, áreas y contraindicaciones): nunca ejercicios propios ni datos de la persona,
 * por eso no se borra al cerrar sesión. Se invalida con `fingerprint` (huella del servidor, RPC catalog_fingerprint).
 */
export interface CatalogCache {
  /** Versión del formato/columnas: si cambia el código, la copia vieja se descarta. */
  format: number;
  fingerprint: string;
  exercises: Exercise[];
  areaMuscles: AreaMuscle[];
  contraindications: ExerciseContraindication[];
}

export const CATALOG_CACHE_FORMAT = 1;

export interface CatalogCacheStore {
  load(): Promise<CatalogCache | null>;
  save(cache: CatalogCache): Promise<void>;
}

const DB = 'dinovance-catalog';
const STORE = 'catalog';
const KEY = 'global';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** IndexedDB sin dependencias. Cualquier fallo (modo privado, sin soporte) equivale a "sin copia": nunca lanza. */
export const indexedDbCatalogCache: CatalogCacheStore = {
  async load() {
    try {
      if (typeof indexedDB === 'undefined') return null;
      const db = await open();
      const value = await new Promise<unknown>((resolve, reject) => {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      const c = value as CatalogCache | undefined;
      return c && c.format === CATALOG_CACHE_FORMAT && typeof c.fingerprint === 'string' && Array.isArray(c.exercises)
        ? c
        : null;
    } catch {
      return null;
    }
  },
  async save(cache) {
    try {
      if (typeof indexedDB === 'undefined') return;
      const db = await open();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(cache, KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Sin espacio o sin soporte: el catálogo se vuelve a descargar la próxima vez.
    }
  },
};

export const CATALOG_CACHE = new InjectionToken<CatalogCacheStore>('CATALOG_CACHE', {
  providedIn: 'root',
  factory: () => indexedDbCatalogCache,
});
