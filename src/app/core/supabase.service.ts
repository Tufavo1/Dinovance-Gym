import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  readonly client: SupabaseClient = createClient(environment.supabaseUrl, environment.supabaseAnonKey, {
    auth: {
      persistSession: !Capacitor.isNativePlatform(),
      autoRefreshToken: true,
      // No usamos OAuth ni magic links, así que no hace falta leer tokens de la URL.
      detectSessionInUrl: false,
    },
  });
}
