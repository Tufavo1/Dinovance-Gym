import { registerPlugin } from '@capacitor/core';

/** Contrato del plugin nativo `SecureStore` (android/.../SecureStorePlugin.java). */
export interface SecureStorePlugin {
  getItem(options: { key: string }): Promise<{ value: string | null }>;
  setItem(options: { key: string; value: string }): Promise<void>;
  removeItem(options: { key: string }): Promise<void>;
}

/** Proxy al plugin nativo. Solo existe en Android; en web nunca se invoca. */
export const SecureStore = registerPlugin<SecureStorePlugin>('SecureStore');

/** Forma del `auth.storage` de supabase-js (async). */
export interface AsyncAuthStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/**
 * Adaptador de la sesión de Supabase al almacén cifrado del teléfono. Sin respaldo en localStorage:
 * si el plugin falla, la lectura devuelve null (la app pide iniciar sesión) y nunca se lanza una excepción
 * que rompa el flujo de autenticación. No se registra ningún valor.
 */
export function createSecureAuthStorage(plugin: SecureStorePlugin): AsyncAuthStorage {
  /**
   * Claves cuyo borrado falló (también tras reintentar). Mientras estén aquí, la sesión NO se lee aunque siga
   * en el teléfono, y el borrado se reintenta en cada lectura: cerrar sesión nunca puede "revivir".
   */
  const failedRemovals = new Set<string>();

  const remove = async (key: string): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await plugin.removeItem({ key });
        failedRemovals.delete(key);
        return true;
      } catch {
        // se reintenta una vez
      }
    }
    failedRemovals.add(key);
    // Constancia sin datos sensibles: ni clave ni valor.
    console.error('SecureStore: no se pudo borrar la sesión guardada; se reintentará');
    return false;
  };

  return {
    async getItem(key) {
      if (failedRemovals.has(key)) {
        await remove(key);
        return null;
      }
      try {
        const { value } = await plugin.getItem({ key });
        return typeof value === 'string' ? value : null;
      } catch {
        return null;
      }
    },
    async setItem(key, value) {
      try {
        await plugin.setItem({ key, value });
        failedRemovals.delete(key);
      } catch {
        // No se pudo cifrar o guardar: la sesión sigue viva en memoria hasta cerrar la app.
      }
    },
    async removeItem(key) {
      await remove(key);
    },
  };
}

export interface AuthOptions {
  persistSession: boolean;
  autoRefreshToken: true;
  detectSessionInUrl: boolean;
  flowType?: 'pkce';
  storage?: AsyncAuthStorage;
}

/**
 * Opciones de `auth` según la plataforma:
 *  - Android nativo: sesión persistente en el almacén cifrado (sobrevive a que el sistema mate el proceso).
 *  - Otro nativo: solo en memoria.
 *  - Web: persistencia por defecto de supabase-js (localStorage).
 */
export function buildAuthOptions(
  native: boolean,
  platform: string,
  plugin: SecureStorePlugin = SecureStore,
): AuthOptions {
  // El enlace de recuperación de contraseña (y de confirmación de correo) abre la PWA, no la APK: solo la web
  // lee la URL (es lo que dispara el evento PASSWORD_RECOVERY). Flujo PKCE: el enlace trae `?code=` (de un
  // solo uso, solo canjeable por el navegador que lo pidió) en vez de tokens en el hash, así un enlace ajeno
  // no puede fijar una sesión y no quedan tokens en el historial.
  const base = { autoRefreshToken: true } as const;
  if (!native) return { ...base, detectSessionInUrl: true, persistSession: true, flowType: 'pkce' };
  if (platform === 'android') {
    return { ...base, detectSessionInUrl: false, persistSession: true, storage: createSecureAuthStorage(plugin) };
  }
  return { ...base, detectSessionInUrl: false, persistSession: false };
}
