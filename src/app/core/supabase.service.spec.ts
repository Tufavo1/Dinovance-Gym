import { Capacitor } from '@capacitor/core';
import { createClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SupabaseService } from './supabase.service';

vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn() }));

describe('Almacenamiento de sesión de Supabase', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it.each([
    { native: true, persistSession: false },
    { native: false, persistSession: true },
  ])('configura la persistencia según la plataforma (nativo: $native)', (platform) => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(platform.native);

    new SupabaseService();

    expect(createClient).toHaveBeenCalledWith(expect.any(String), expect.any(String), {
      auth: {
        persistSession: platform.persistSession,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  });
});
