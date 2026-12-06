import { Capacitor } from '@capacitor/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SupabaseService } from './supabase.service';

describe('Almacenamiento de sesión de Supabase', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    { native: true, persistSession: false },
    { native: false, persistSession: true },
  ])('configura la persistencia según la plataforma (nativo: $native)', (platform) => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(platform.native);

    const { auth } = new SupabaseService().client;

    expect(auth).toHaveProperty('persistSession', platform.persistSession);
  });
});
