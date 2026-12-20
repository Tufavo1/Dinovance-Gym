// Escribe src/version.json (se publica como /version.json) con la versión de package.json y sus novedades.
// Las novedades salen de src/release-notes.json (versionado en el repo). Sin servicios externos.
// Si la versión no tiene novedades, falla: así no se publica una versión sin explicar qué trae.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

const { version } = read('package.json');
const notes = read('src/release-notes.json')[version];
if (!Array.isArray(notes) || notes.length === 0) {
  console.error(`write-version: faltan las novedades de la versión ${version} en src/release-notes.json.`);
  process.exit(1);
}
writeFileSync(join(root, 'src/version.json'), JSON.stringify({ version, notes }, null, 2) + '\n');
console.log(`write-version: ${version} con ${notes.length} novedades.`);
