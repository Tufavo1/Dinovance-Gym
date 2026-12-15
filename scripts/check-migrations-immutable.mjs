// Guarda: una migración ya publicada no se edita. scripts/migrate.sh registra por NOMBRE en public.app_migrations,
// así que un cambio en 0NN_*.sql existente nunca llega a producción. Lo nuevo va en una migración con número mayor.
//
// Compara contra `git merge-base HEAD main` (sin red). Falla si se MODIFICA, BORRA o RENOMBRA un
// supabase/migrations/NNN_*.sql que ya existía en esa base; agregar archivos nuevos es válido. Mira los commits de la
// rama, el índice y el árbol de trabajo. En `main` (merge-base == HEAD) solo cuentan los cambios sin commitear.
// Excepciones: lista EXCEPTIONS (vacía por defecto; cada entrada con el motivo en un comentario).
// Corre en `npm run lint` (rápido, solo git local). Si no hay git o no existe `main`, avisa y sale sin fallar.
import { execFileSync } from 'node:child_process';

const EXCEPTIONS = []; // p. ej. '014_catalog_seed.sql' (con justificación)

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
let base;
try {
  base = git('merge-base', 'HEAD', 'main');
} catch {
  console.warn('check-migrations-immutable: sin git o sin rama main; se omite.');
  process.exit(0);
}
const out = git('diff', '--name-status', '--no-renames', base, '--', 'supabase/migrations');
const bad = out
  .split('\n')
  .filter(Boolean)
  .map((l) => l.split('\t'))
  .filter(([status, file]) => status !== 'A' && /^supabase\/migrations\/\d{3}_[^/]+\.sql$/.test(file))
  .map(([status, file]) => ({ status, name: file.split('/').pop() }))
  .filter(({ name }) => !EXCEPTIONS.includes(name));
if (bad.length) {
  console.error('Migraciones ya publicadas modificadas (no se reaplican en producción):');
  for (const b of bad) console.error(`  ${b.status}  ${b.name}`);
  console.error('Crea una migración nueva con número mayor, o agrega una excepción justificada en este script.');
  process.exit(1);
}
console.log('check-migrations-immutable: ok');
