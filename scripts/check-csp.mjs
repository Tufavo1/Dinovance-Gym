// Falla si la CSP de src/_headers permite un destino que no esté en la lista revisada.
// Ampliar la CSP exige tocar también esta lista, así que el cambio queda a la vista en la revisión.
// Uso: node scripts/check-csp.mjs [ruta/_headers]
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'src/_headers';

// Orígenes permitidos (revisados). Los esquemas sueltos (data:, blob:) y las palabras clave ('self') van aparte.
const ALLOWED_HOSTS = new Set([
  'https://eutils.ncbi.nlm.nih.gov', // PubMed (solo términos científicos)
  'https://raw.githubusercontent.com', // fotos del catálogo
  'https://qwpwjyboeauoohwbtytk.supabase.co', // API del proyecto
  'wss://qwpwjyboeauoohwbtytk.supabase.co',
  'https://avanza.dinovance.cl', // el propio sitio (la APK lo consulta)
]);
const ALLOWED_KEYWORDS = new Set(["'self'", "'none'", "'unsafe-inline'", 'data:', 'blob:']);
// Directivas donde 'unsafe-inline' sigue tolerado (Ionic/Angular inyectan estilos); en script-src jamás.
const NO_UNSAFE = new Set(['script-src', 'default-src', 'connect-src']);

const line = readFileSync(file, 'utf8')
  .split('\n')
  .find((l) => /^\s*Content-Security-Policy:/i.test(l));
if (!line) {
  console.error(`Falta Content-Security-Policy en ${file}`);
  process.exit(1);
}

const problems = [];
const directives = line
  .replace(/^\s*Content-Security-Policy:\s*/i, '')
  .split(';')
  .map((d) => d.trim())
  .filter(Boolean);

for (const d of directives) {
  const [name, ...values] = d.split(/\s+/);
  for (const v of values) {
    if (name === 'upgrade-insecure-requests') continue;
    if (ALLOWED_KEYWORDS.has(v)) {
      if (v === "'unsafe-inline'" && NO_UNSAFE.has(name)) problems.push(`${name}: 'unsafe-inline' no permitido`);
      continue;
    }
    if (!ALLOWED_HOSTS.has(v)) problems.push(`${name}: destino no revisado ${v}`);
  }
  if (name === 'script-src' && values.some((v) => v.includes('unsafe-eval')))
    problems.push("script-src: 'unsafe-eval'");
}
for (const must of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"]) {
  if (!directives.includes(must)) problems.push(`falta la directiva ${must}`);
}

if (problems.length > 0) {
  console.error(`CSP de ${file} no cumple:\n - ` + problems.join('\n - '));
  console.error('Si el cambio es intencional, revisa el destino y agrégalo a scripts/check-csp.mjs.');
  process.exit(1);
}
console.log(`CSP de ${file}: ${directives.length} directivas, todos los destinos están en la lista revisada.`);
