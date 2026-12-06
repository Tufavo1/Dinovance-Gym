import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const repository = 'https://github.com/hasaneyldrm/exercises-dataset';
const revision = '7455efae41b330c265e7cd4b78dfa848e7ce5ebd';
const checksum = '656634224b8977b99a6d765470ee123260d4979715eaa4e7c0b7c8bb0d79f93d';
const license = readFileSync(new URL('LOGPRESS-LICENSE.txt', import.meta.url), 'utf8')
  .split(/^---+$/mu)[0]
  .trim();
const origin = {
  source: 'logpress-exercises-dataset',
  repository,
  revision,
  checksum,
  license: 'MIT',
  license_notice: license,
};

// Los códigos son los de la anatomía interna. Las etiquetas amplias o sin código
// (p. ej. espalda alta, columna y estabilizadores) requieren revisión humana.
const muscleCodes = new Map(
  Object.entries({
    abductors: 'abductores_cadera',
    adductors: 'aductores',
    biceps: 'biceps_braquial',
    brachialis: 'braquial',
    chest: 'pectoral_mayor',
    deltoids: 'deltoides',
    delts: 'deltoides',
    forearms: 'antebrazo',
    glutes: 'gluteos',
    hamstrings: 'isquiotibiales',
    'hip flexors': 'flexores_cadera',
    'latissimus dorsi': 'dorsal_ancho',
    lats: 'dorsal_ancho',
    'lower back': 'lumbar',
    pectorals: 'pectoral_mayor',
    quadriceps: 'cuadriceps',
    quads: 'cuadriceps',
    'rear deltoids': 'deltoides_posterior',
    rhomboids: 'romboides',
    soleus: 'soleo',
    trapezius: 'trapecio',
    traps: 'trapecio',
    triceps: 'triceps',
    'upper chest': 'pectoral_clavicular',
    'wrist extensors': 'extensores_antebrazo',
    'wrist flexors': 'flexores_antebrazo',
  }),
);

// Claves reconocidas por el catálogo. Los nombres crudos de equipo se conservan
// para confirmar máquinas específicas y accesorios en cada ficha.
const equipmentCodes = new Map(
  Object.entries({
    band: 'bands',
    barbell: 'barbell',
    'body weight': 'body only',
    cable: 'cable',
    dumbbell: 'dumbbell',
    'elliptical machine': 'machine',
    'ez barbell': 'e-z curl bar',
    kettlebell: 'kettlebells',
    'leverage machine': 'machine',
    'medicine ball': 'medicine ball',
    'olympic barbell': 'barbell',
    'resistance band': 'bands',
    'smith machine': 'machine',
    'stability ball': 'exercise ball',
    'stationary bike': 'machine',
    'stepmill machine': 'machine',
  }),
);

const spanishNames = new Map(
  Object.entries({
    'barbell bench press': 'Press de banca con barra',
    'barbell bent over row': 'Remo inclinado con barra',
    'barbell deadlift': 'Peso muerto con barra',
    'barbell full squat': 'Sentadilla profunda con barra',
    'barbell romanian deadlift': 'Peso muerto rumano con barra',
    'dumbbell bench press': 'Press de banca con mancuernas',
    'dumbbell deadlift': 'Peso muerto con mancuernas',
    'dumbbell lateral raise': 'Elevación lateral con mancuernas',
    'dumbbell romanian deadlift': 'Peso muerto rumano con mancuernas',
    'pull up': 'Dominadas',
    'push up': 'Flexiones de brazos',
  }),
);

function normalizeName(name) {
  return name
    .toLowerCase()
    .replace(/\s*\((?:male|female)\)\s*$/u, '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function cleanInstructions(steps) {
  if (!Array.isArray(steps)) return [];
  return steps
    .filter((step) => typeof step === 'string' && !/https?:\/\//iu.test(step))
    .map((step) =>
      step
        .trim()
        .replace(/\bTúmbate\b/gu, 'Recuéstate')
        .replace(/\besterilla\b/gu, 'colchoneta')
        .replace(/\bal suelo\b/gu, 'al piso'),
    )
    .filter(Boolean);
}

function buildNameIndex(existing) {
  const index = new Map();
  for (const exercise of existing) {
    for (const name of [exercise.name, exercise.name_es].filter(Boolean)) {
      const key = normalizeName(name);
      const matches = index.get(key) ?? new Map();
      matches.set(exercise.id, exercise);
      index.set(key, matches);
    }
  }
  return index;
}

export function prepareReview(upstream, existing) {
  const names = buildNameIndex(existing);
  const sourceVariants = new Map();
  const candidates = [];
  const skipped = [];
  const uniqueIds = new Set();

  for (const entry of upstream) {
    if (!/^\d{4}$/u.test(entry.id) || uniqueIds.has(entry.id) || !entry.name?.trim()) {
      throw new Error(`Identificador inválido, repetido o sin nombre: ${entry.id}`);
    }
    uniqueIds.add(entry.id);
    const name = normalizeName(entry.name);
    const translated = spanishNames.get(name) ?? null;
    const equipment = equipmentCodes.get(entry.equipment) ?? null;
    const strictEquipment = equipment !== null && equipment !== 'machine';
    const equivalents = [
      ...(names.get(name)?.values() ?? []),
      ...(translated ? (names.get(normalizeName(translated))?.values() ?? []) : []),
    ];
    const existingExercise = strictEquipment && equivalents.find((record) => record.equipment === equipment);
    const variantKey = JSON.stringify([name, entry.equipment, entry.target]);
    const instructions = cleanInstructions(entry.instruction_steps?.es);
    const priorVariants = sourceVariants.get(variantKey) ?? new Map();
    const instructionsKey = JSON.stringify(instructions);
    const sourceVariant = instructions.length > 0 ? priorVariants.get(instructionsKey) : undefined;

    if (existingExercise || sourceVariant) {
      skipped.push({
        source_id: entry.id,
        name: entry.name,
        reason: existingExercise ? 'duplicado_catalogo' : 'duplicado_fuente',
        duplicate_of: existingExercise?.id ?? sourceVariant,
      });
      continue;
    }
    const hasSourceHomonym = priorVariants.size > 0;
    priorVariants.set(instructionsKey, entry.id);
    sourceVariants.set(variantKey, priorVariants);

    const primary = muscleCodes.get(entry.target) ?? null;
    const secondary = [...new Set([entry.muscle_group, ...(entry.secondary_muscles ?? [])].filter(Boolean))];
    const secondaryCodes = [
      ...new Set(secondary.map((key) => muscleCodes.get(key)).filter((code) => code && code !== primary)),
    ];
    candidates.push({
      id: `logpress_${entry.id}`,
      source_id: entry.id,
      review_status: 'pendiente_revision',
      name: entry.name,
      name_es: translated,
      instructions_es: instructions,
      equipment,
      source_equipment: entry.equipment,
      source_category: entry.category,
      primary_muscle_code: primary,
      source_target: entry.target,
      secondary_muscle_codes: secondaryCodes,
      source_secondary_muscles: secondary,
      review_notes: [
        ...(!translated ? ['nombre_es_pendiente'] : []),
        ...(instructions.length ? ['instrucciones_es_por_revisar'] : ['instrucciones_es_pendientes']),
        ...(!strictEquipment ? ['equipo_por_confirmar'] : []),
        ...(!primary || secondary.some((key) => !muscleCodes.has(key)) ? ['anatomia_por_confirmar'] : []),
        ...(equivalents.length ? ['posible_duplicado_catalogo'] : []),
        ...(hasSourceHomonym ? ['posible_duplicado_fuente'] : []),
      ],
    });
  }

  return {
    origin,
    totals: {
      upstream: upstream.length,
      existing: existing.length,
      candidates: candidates.length,
      skipped: skipped.length,
      names_es_pending: candidates.filter((candidate) => !candidate.name_es).length,
    },
    candidates,
    skipped,
  };
}

const stagingStart = `begin;
set local standard_conforming_strings = on;
do $guard$
begin
  if not starts_with(current_database(), 'dinovance_catalog_review_') then
    raise exception 'Usa una copia desechable con prefijo dinovance_catalog_review_';
  end if;
end;
$guard$;
`;

export function stagingSql(review) {
  const payload = JSON.stringify(review.candidates).replaceAll("'", "''");
  const attribution = license
    .split('\n')
    .map((line) => `-- ${line}`)
    .join('\n');
  return `-- Revisión LogPress ${revision}, datos MIT. Solo para una copia desechable.
${attribution}
${stagingStart}
create schema if not exists catalog_review;
revoke all on schema catalog_review from public, anon, authenticated;
create table if not exists catalog_review.logpress_candidates (
  source_revision text not null,
  source_id text not null,
  payload jsonb not null check ((payload->>'review_status') is not distinct from 'pendiente_revision'),
  primary key (source_revision, source_id)
);
revoke all on catalog_review.logpress_candidates from public, anon, authenticated;
insert into catalog_review.logpress_candidates (source_revision, source_id, payload)
select '${revision}', candidate->>'source_id', candidate
from jsonb_array_elements('${payload}'::jsonb) as candidate
on conflict (source_revision, source_id) do nothing;
commit;
`;
}

export function undoStagingSql() {
  return `${stagingStart}
delete from catalog_review.logpress_candidates where source_revision = '${revision}';
commit;
`;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { existing: { type: 'string' }, sql: { type: 'boolean' }, 'undo-sql': { type: 'boolean' } },
  });
  if (values['undo-sql'] && positionals.length === 0 && !values.existing && !values.sql) {
    process.stdout.write(undoStagingSql());
    return;
  }
  if (positionals.length !== 1 || !values.existing || values['undo-sql']) {
    throw new Error(
      'Uso: node scripts/catalog-review/prepare-logpress.mjs DATA.json --existing CATALOGO.json [--sql] | --undo-sql',
    );
  }
  const input = await readFile(positionals[0]);
  const actual = createHash('sha256').update(input).digest('hex');
  if (actual !== checksum) throw new Error(`El JSON no coincide con la revisión fijada: ${actual}`);
  const existing = JSON.parse(await readFile(values.existing, 'utf8'));
  if (!Array.isArray(existing)) throw new Error('Se esperaba un catálogo existente como arreglo JSON');
  const review = prepareReview(JSON.parse(input), existing);
  process.stdout.write(values.sql ? stagingSql(review) : `${JSON.stringify(review, null, 2)}\n`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main();
}
