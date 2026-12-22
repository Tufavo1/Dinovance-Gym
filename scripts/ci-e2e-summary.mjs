// Resume el JSON del reporter de Playwright en el resumen del job (GITHUB_STEP_SUMMARY).
// Solo muestra conteos y títulos de pruebas (texto del propio repositorio): nunca mensajes de error, trazas ni respuestas.
// Uso: node scripts/ci-e2e-summary.mjs resultados.json "etiqueta"
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const [file, label = 'e2e'] = process.argv.slice(2);
if (!file || !existsSync(file)) {
  console.log(`Sin resultados de Playwright (${label}).`);
  process.exit(0);
}

const report = JSON.parse(readFileSync(file, 'utf8'));
const flaky = [];
const failed = [];
const walk = (suite, trail) => {
  const here = suite.title && !/\.spec\.ts$/.test(suite.title) ? [...trail, suite.title] : trail;
  for (const spec of suite.specs ?? []) {
    const name = `${suite.file ?? ''} › ${[...here, spec.title].join(' › ')}`;
    for (const t of spec.tests ?? []) {
      if (t.status === 'flaky') flaky.push(name);
      if (t.status === 'unexpected') failed.push(name);
    }
  }
  for (const child of suite.suites ?? []) walk(child, here);
};
for (const s of report.suites ?? []) walk(s, []);

const st = report.stats ?? {};
const lines = [
  `### e2e ${label}`,
  '',
  `Correctas: ${st.expected ?? 0} · Fallidas: ${st.unexpected ?? 0} · Inestables: ${st.flaky ?? 0} · Omitidas: ${st.skipped ?? 0}`,
];
if (failed.length) lines.push('', '**Fallidas**', ...failed.map((n) => `- ${n}`));
if (flaky.length)
  lines.push('', '**Inestables (pasaron al reintentar; conviene arreglarlas)**', ...flaky.map((n) => `- ${n}`));
const out = lines.join('\n') + '\n';
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out);
console.log(out);
