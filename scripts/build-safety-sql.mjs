// Vuelca las reglas de contraindicación de src/app/core/safety/contraindications.ts (fuente única) a
// dos secciones GENERADAS: las de la 020 (supabase/migrations/020_safety_validation.sql, publicada) y las que agrega la
// 031 (supabase/migrations/031_biblioteca_1rm_esfuerzo.sql, auditoría M-3: embarazo y posparto).
//
// Uso:  node scripts/build-safety-sql.mjs           (reescribe las secciones)
//       node scripts/build-safety-sql.mjs --check   (falla si el SQL no coincide con el TS)
// Node 22.18+ importa los .ts directamente. No toca ninguna base de datos.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { safetyRuleRowsAdded031, safetyRuleRowsBase } from '../src/app/core/safety/contraindications.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;

const sections = [
  {
    file: resolve(root, 'supabase/migrations/020_safety_validation.sql'),
    begin: '-- BEGIN GENERATED safety_rules (scripts/build-safety-sql.mjs; no editar a mano)',
    end: '-- END GENERATED safety_rules',
    rows: safetyRuleRowsBase(),
  },
  {
    file: resolve(root, 'supabase/migrations/031_biblioteca_1rm_esfuerzo.sql'),
    begin: '-- BEGIN GENERATED safety_rules 031 (scripts/build-safety-sql.mjs; no editar a mano)',
    end: '-- END GENERATED safety_rules 031',
    rows: safetyRuleRowsAdded031(),
  },
];

let failed = false;
for (const s of sections) {
  const keys = new Set(s.rows.map((r) => `${r.rule}|${r.area}|${r.kind}|${r.value}`));
  if (keys.size !== s.rows.length) {
    console.error('Reglas duplicadas en safetyRuleRows()');
    process.exit(1);
  }
  const block = [
    s.begin,
    'insert into public.safety_rules (rule, area, kind, value) values',
    s.rows.map((r) => `  (${[r.rule, r.area, r.kind, r.value].map(q).join(', ')})`).join(',\n'),
    'on conflict do nothing;',
    s.end,
  ].join('\n');

  const current = readFileSync(s.file, 'utf8');
  const a = current.indexOf(s.begin);
  const b = current.indexOf(s.end);
  if (a < 0 || b < 0) {
    console.error(`Faltan los marcadores en ${s.file}`);
    process.exit(1);
  }
  const next = current.slice(0, a) + block + current.slice(b + s.end.length);
  if (check) {
    if (next !== current) {
      console.error(`${s.file} no coincide con contraindications.ts: ejecuta node scripts/build-safety-sql.mjs`);
      failed = true;
    } else {
      console.log(`OK: ${s.rows.length} reglas de seguridad de ${s.file.split('/').pop()} coinciden con el TS.`);
    }
  } else {
    writeFileSync(s.file, next);
    console.log(`Escritas ${s.rows.length} reglas en ${s.file}`);
  }
}
if (failed) process.exit(1);
