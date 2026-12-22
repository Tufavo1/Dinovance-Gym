export const environment = {
  production: true,
  // Project URL y anon public key (Supabase > Project Settings > API).
  // NUNCA pongas aquí la service_role key.
  supabaseUrl: 'https://qwpwjyboeauoohwbtytk.supabase.co',
  supabaseAnonKey:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF3cHdqeWJvZWF1b29od2J0eXRrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQwNzgwMTAsImV4cCI6MjEwOTY1NDAxMH0.dlHA2tPyN2CMsmKnFQ89bV77vOeTkWxOTP9IYqkqt_s',
  // URL pública de la PWA (sin barra final). La APK la usa para el enlace de recuperar contraseña; vacía = se
  // usa la Site URL del panel de Supabase. En la web se usa el origen actual.
  publicAppUrl: 'https://avanza.dinovance.cl',
  exerciseImagesBaseUrl:
    'https://raw.githubusercontent.com/yuhonas/free-exercise-db/a304abf2afcf2d2e89db658431f2a1ae52b5ebf1/exercises/',
};
