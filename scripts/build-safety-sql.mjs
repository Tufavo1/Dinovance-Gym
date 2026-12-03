// Vuelca las reglas de contraindicación de src/app/core/safety/contraindications.ts (fuente única) a
// la sección GENERADA de supabase/migrations/020_safety_validation.sql.
//
// Uso:  node scripts/build-safety-sql.mjs           (reescribe la sección)
//       node scripts/build-safety-sql.mjs --check   (falla si el SQL no coincide con el TS)
// Node 22.18+ importa los .ts directamente. No toca ninguna base de datos.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { safetyRuleRows } from '../src/app/core/safety/contraindications.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = resolve(root, 'supabase/migrations/020_safety_validation.sql');
const BEGIN = '-- BEGIN GENERATED safety_rules (scripts/build-safety-sql.mjs; no editar a mano)';
const END = '-- END GENERATED safety_rules';
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;

const rows = safetyRuleRows();
const keys = new Set(rows.map((r) => `${r.rule}|${r.area}|${r.kind}|${r.value}`));
if (keys.size !== rows.length) {
  console.error('Reglas duplicadas en safetyRuleRows()');
  process.exit(1);
}
const block = [
  BEGIN,
  'insert into public.safety_rules (rule, area, kind, value) values',
  rows.map((r) => `  (${[r.rule, r.area, r.kind, r.value].map(q).join(', ')})`).join(',\n'),
  'on conflict do nothing;',
  END,
].join('\n');

const current = readFileSync(file, 'utf8');
const a = current.indexOf(BEGIN);
const b = current.indexOf(END);
if (a < 0 || b < 0) {
  console.error(`Faltan los marcadores en ${file}`);
  process.exit(1);
}
const next = current.slice(0, a) + block + current.slice(b + END.length);
if (process.argv.includes('--check')) {
  if (next !== current) {
    console.error('020_safety_validation.sql no coincide con contraindications.ts: ejecuta node scripts/build-safety-sql.mjs');
    process.exit(1);
  }
  console.log(`OK: ${rows.length} reglas de seguridad coinciden con el TS.`);
} else {
  writeFileSync(file, next);
  console.log(`Escritas ${rows.length} reglas en ${file}`);
}
