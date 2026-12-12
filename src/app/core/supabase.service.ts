import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { environment } from '../../environments/environment';
import { buildAuthOptions } from './secure-session-storage';

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  /**
   * Sesión: en la web, localStorage (comportamiento por defecto de supabase-js). En la APK de Android,
   * almacén cifrado con AES-GCM y clave no exportable del AndroidKeyStore (plugin SecureStore), para que
   * la sesión sobreviva a que el sistema mate el proceso. Ver buildAuthOptions.
   */
  readonly client: SupabaseClient = createClient(environment.supabaseUrl, environment.supabaseAnonKey, {
    auth: buildAuthOptions(Capacitor.isNativePlatform(), Capacitor.getPlatform()),
  });
}
