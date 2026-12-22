// Falla si algún `uses:` de .github/workflows/*.yml no está fijado a un SHA de commit de 40 caracteres.
// Un tag (@v4) es mutable: si el repositorio de la acción se compromete, el workflow ejecutaría código ajeno con
// los secretos de despliegue. Las acciones locales (./...) y las imágenes docker:// quedan fuera.
import { readdirSync, readFileSync } from 'node:fs';

const dir = '.github/workflows';
const bad = [];
let total = 0;
for (const f of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
  readFileSync(`${dir}/${f}`, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const m = /^\s*(?:-\s+)?uses:\s*(\S+)/.exec(line);
      if (!m || m[1].startsWith('./') || m[1].startsWith('docker://')) return;
      total++;
      if (!/@[0-9a-f]{40}$/.test(m[1])) bad.push(`${dir}/${f}:${i + 1}: ${m[1]}`);
    });
}

if (bad.length > 0) {
  console.error('Acciones sin fijar por SHA de 40 caracteres:\n - ' + bad.join('\n - '));
  process.exit(1);
}
console.log(`${total} acciones fijadas por SHA.`);
