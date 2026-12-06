import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareReview, stagingSql } from './prepare-logpress.mjs';

function exercise(id, fields = {}) {
  return {
    id,
    name: 'Dumbbell lateral raise',
    target: 'delts',
    category: 'shoulders',
    equipment: 'dumbbell',
    instruction_steps: { es: ['Túmbate en la esterilla.', 'Sube las mancuernas con control.'] },
    secondary_muscles: ['traps', 'ankle stabilizers'],
    ...fields,
  };
}

test('prepara candidatos pendientes con datos localizados y sin copiar medios', () => {
  const review = prepareReview(
    [
      exercise('0001', { gif_url: 'https://example.test/demo.gif', image: 'private-image.jpg' }),
      exercise('0002', { name: 'Special move', target: 'spine', equipment: 'assisted' }),
    ],
    [],
  );
  const [known, unknown] = review.candidates;
  assert.equal(known.review_status, 'pendiente_revision');
  assert.equal(known.name_es, 'Elevación lateral con mancuernas');
  assert.deepEqual(known.instructions_es, ['Recuéstate en la colchoneta.', 'Sube las mancuernas con control.']);
  assert.equal(known.primary_muscle_code, 'deltoides');
  assert.deepEqual(known.secondary_muscle_codes, ['trapecio']);
  assert.ok(known.review_notes.includes('anatomia_por_confirmar'));
  assert.equal(known.equipment, 'dumbbell');
  assert.equal(unknown.name_es, null);
  assert.equal(unknown.primary_muscle_code, null);
  assert.equal(unknown.equipment, null);
  assert.doesNotMatch(JSON.stringify(review), /demo\.gif|private-image\.jpg/);
});

test('omite coincidencias claras y conserva variantes dudosas para revisión', () => {
  const [duplicate, first, exact, similar] = [
    exercise('0001', { name: 'Dumbbell lateral raise (female)' }),
    exercise('0002', { name: 'Cable side raise', equipment: 'cable' }),
    exercise('0003', { name: 'Cable side raise', equipment: 'cable' }),
    exercise('0004', {
      name: 'Cable side raise',
      equipment: 'cable',
      instruction_steps: { es: ['Usa la polea baja.'] },
    }),
  ];
  const existing = [{ id: 'lateral-raise', name: 'Dumbbell Lateral Raise', equipment: 'dumbbell' }];
  const review = prepareReview([duplicate, first, exact, similar], existing);
  assert.deepEqual(
    review.skipped.map((entry) => [entry.reason, entry.duplicate_of]),
    [
      ['duplicado_catalogo', 'lateral-raise'],
      ['duplicado_fuente', '0002'],
    ],
  );
  assert.deepEqual(
    review.candidates.map(({ source_id }) => source_id),
    ['0002', '0004'],
  );
  assert.ok(review.candidates[1].review_notes.includes('posible_duplicado_fuente'));
});

test('SQL restringe la preparación a staging privado, idempotente y pendiente', () => {
  const review = prepareReview([exercise('0001', { name: "Press d'un bras" })], []);
  const sql = stagingSql(review);
  assert.match(sql, /starts_with\(current_database\(\), 'dinovance_catalog_review_'\)/);
  assert.match(sql, /from public, anon, authenticated/);
  assert.match(sql, /'pendiente_revision'/);
  assert.match(sql, /on conflict \(source_revision, source_id\) do nothing/);
  assert.match(sql, /Press d''un bras/);
  assert.doesNotMatch(sql, /public\.exercises/);
});
