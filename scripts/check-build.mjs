// Revisa la carpeta compilada (www/) antes de publicar: sin mapas de código y sin secretos o cadenas de conexión.
// Los registros de CI son públicos: solo imprime el nombre del archivo y el tipo de hallazgo, nunca el contenido.
// Uso: node scripts/check-build.mjs [carpeta]   (por defecto www)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'www';
const PATTERNS = [
  ['cadena de conexión de Postgres', /postgres(?:ql)?:\/\/[^\s"'`]+:[^\s"'`]+@/i],
  ['clave service_role', /service_role/i],
  ['clave secreta de Supabase', /sb_secret_[A-Za-z0-9_-]{10,}/],
  ['token de Cloudflare/GitHub', /\b(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/],
  ['clave privada', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

const found = [];
// Se decide con el tipo que informa readdir (sin comprobar y luego usar) y se ignoran los enlaces simbólicos,
// para no salir de la carpeta revisada.
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const n = entry.name;
    const p = join(dir, n);
    if (entry.isDirectory()) {
      walk(p);
      continue;
    }
    if (!entry.isFile()) continue;
    if (/\.map$/.test(n)) found.push(`${p}: mapa de código publicado`);
    if (/\.(js|css|html|json|webmanifest|txt|svg)$/.test(n) || n === '_headers') {
      const text = readFileSync(p, 'utf8');
      for (const [label, re] of PATTERNS) if (re.test(text)) found.push(`${p}: ${label}`);
    }
  }
};
walk(root);

if (found.length > 0) {
  console.error('El build contiene material que no debe publicarse:\n - ' + found.join('\n - '));
  process.exit(1);
}
console.log(`Build de ${root}: sin mapas de código ni secretos.`);
