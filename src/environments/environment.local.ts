// Supabase local en Docker (npm run db:start). Las claves son las de demo de la CLI de Supabase,
// públicas y válidas solo en tu máquina.
export const environment = {
  production: false,
  supabaseUrl: 'http://127.0.0.1:54421',
  supabaseAnonKey:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0',
  // URL pública de la PWA (sin barra final). La APK la usa para el enlace de recuperar contraseña; vacía = se
  // usa la Site URL del panel de Supabase. En la web se usa el origen actual.
  publicAppUrl: 'http://localhost:4200',
  exerciseImagesBaseUrl:
    'https://raw.githubusercontent.com/yuhonas/free-exercise-db/a304abf2afcf2d2e89db658431f2a1ae52b5ebf1/exercises/',
};
