import { Capacitor } from '@capacitor/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildAuthOptions, createSecureAuthStorage, type SecureStorePlugin } from './secure-session-storage';
import { SupabaseService } from './supabase.service';

function fakePlugin(): SecureStorePlugin & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: vi.fn(async ({ key }) => ({ value: data.get(key) ?? null })),
    setItem: vi.fn(async ({ key, value }) => void data.set(key, value)),
    removeItem: vi.fn(async ({ key }) => void data.delete(key)),
  };
}

describe('Almacenamiento de sesión de Supabase', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    { native: true, platform: 'android', persistSession: true, secure: true },
    { native: true, platform: 'ios', persistSession: false, secure: false },
    { native: false, platform: 'web', persistSession: true, secure: false },
  ])('configura la persistencia según la plataforma ($platform)', (p) => {
    const opts = buildAuthOptions(p.native, p.platform, fakePlugin());
    expect(opts.persistSession).toBe(p.persistSession);
    expect(opts.autoRefreshToken).toBe(true);
    expect(opts.detectSessionInUrl).toBe(!p.native);
    // En web no hay adaptador: supabase-js usa su localStorage; en Android, siempre el almacén cifrado.
    expect(opts.storage !== undefined).toBe(p.secure);
  });

  it('SupabaseService usa la plataforma real de Capacitor', () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('web');
    expect(new SupabaseService().client.auth).toHaveProperty('persistSession', true);
  });

  describe('adaptador del plugin SecureStore', () => {
    it('lee, escribe y borra a través del plugin', async () => {
      const plugin = fakePlugin();
      const storage = createSecureAuthStorage(plugin);
      expect(await storage.getItem('sb-x-auth-token')).toBeNull();
      await storage.setItem('sb-x-auth-token', '{"a":1}');
      expect(await storage.getItem('sb-x-auth-token')).toBe('{"a":1}');
      await storage.removeItem('sb-x-auth-token');
      expect(plugin.removeItem).toHaveBeenCalledWith({ key: 'sb-x-auth-token' });
      expect(await storage.getItem('sb-x-auth-token')).toBeNull();
    });

    it('si el plugin falla, getItem devuelve null y set/remove no lanzan (sin respaldo en localStorage)', async () => {
      const boom = () => Promise.reject(new Error('fallo nativo con contenido'));
      const storage = createSecureAuthStorage({ getItem: boom, setItem: boom, removeItem: boom });
      const spy = vi.spyOn(Storage.prototype, 'setItem');
      expect(await storage.getItem('sb-x')).toBeNull();
      await expect(storage.setItem('sb-x', 'v')).resolves.toBeUndefined();
      await expect(storage.removeItem('sb-x')).resolves.toBeUndefined();
      expect(spy).not.toHaveBeenCalled();
    });

    it('removeItem reintenta una vez; si sigue fallando deja constancia, no lanza y la sesión no se lee más', async () => {
      const plugin = fakePlugin();
      plugin.data.set('sb-x', 'valor');
      plugin.removeItem = vi.fn().mockRejectedValue(new Error('x'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const storage = createSecureAuthStorage(plugin);

      await expect(storage.removeItem('sb-x')).resolves.toBeUndefined();
      expect(plugin.removeItem).toHaveBeenCalledTimes(2);
      expect(err).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(err.mock.calls)).not.toContain('valor');
      expect(JSON.stringify(err.mock.calls)).not.toContain('sb-x');

      // El borrado pendiente se reintenta al leer, y mientras falle no se devuelve la sesión.
      expect(await storage.getItem('sb-x')).toBeNull();
      expect(plugin.removeItem).toHaveBeenCalledTimes(4);
      // Cuando el borrado por fin funciona, todo vuelve a la normalidad.
      plugin.removeItem = vi.fn(async ({ key }) => void plugin.data.delete(key));
      expect(await storage.getItem('sb-x')).toBeNull();
      expect(plugin.data.has('sb-x')).toBe(false);
      await storage.setItem('sb-x', 'nuevo');
      expect(await storage.getItem('sb-x')).toBe('nuevo');
    });

    it('removeItem que falla una vez y funciona al reintentar no deja constancia', async () => {
      const plugin = fakePlugin();
      plugin.data.set('sb-x', 'v');
      const original = plugin.removeItem;
      plugin.removeItem = vi.fn().mockRejectedValueOnce(new Error('x')).mockImplementation(original);
      const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await createSecureAuthStorage(plugin).removeItem('sb-x');
      expect(plugin.data.has('sb-x')).toBe(false);
      expect(err).not.toHaveBeenCalled();
    });

    it('un valor no textual del plugin se trata como sin sesión', async () => {
      const plugin = { ...fakePlugin(), getItem: vi.fn(async () => ({ value: 5 as unknown as string })) };
      expect(await createSecureAuthStorage(plugin).getItem('sb-x')).toBeNull();
    });
  });
});
