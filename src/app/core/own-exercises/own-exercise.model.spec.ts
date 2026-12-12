import { OWN_EXERCISE_LIMITS, validateOwnExercise, type OwnExerciseInput } from './own-exercise.model';

const base: OwnExerciseInput = {
  name: 'Remo con mancuerna',
  category: 'strength',
  equipment: 'dumbbell',
  primary_muscle: 'lats',
  secondary_muscles: ['biceps'],
  movement_pattern: 'traccion_horizontal',
  instructions: ['Apoya la rodilla en el banco.'],
};

describe('validateOwnExercise', () => {
  it('acepta un ejercicio completo', () => {
    expect(validateOwnExercise(base)).toEqual([]);
  });

  it('acepta los límites exactos (nombre 2 y 60, 8 pasos de 300)', () => {
    expect(validateOwnExercise({ ...base, name: 'ab' })).toEqual([]);
    expect(validateOwnExercise({ ...base, name: 'x'.repeat(60) })).toEqual([]);
    expect(validateOwnExercise({ ...base, instructions: Array.from({ length: 8 }, () => 'p'.repeat(300)) })).toEqual(
      [],
    );
  });

  it.each([
    ['nombre vacío', { name: '   ' }],
    ['nombre de 1 carácter', { name: 'a' }],
    ['nombre de 61 caracteres', { name: 'x'.repeat(61) }],
    ['nombre con salto de línea', { name: 'Remo\nraro' }],
    ['categoría inválida', { category: 'nope' as never }],
    ['equipo inválido', { equipment: 'other' as never }],
    ['músculo principal inválido', { primary_muscle: 'alas' as never }],
    ['patrón inexistente', { movement_pattern: 'volar' }],
    ['patrón vacío', { movement_pattern: '' }],
    ['secundario repetido del principal', { secondary_muscles: ['lats'] }],
    ['secundario inválido', { secondary_muscles: ['alas'] }],
    ['más de 5 secundarios', { secondary_muscles: ['biceps', 'triceps', 'chest', 'glutes', 'calves', 'neck'] }],
    ['9 pasos', { instructions: Array.from({ length: 9 }, () => 'paso') }],
    ['paso de 301 caracteres', { instructions: ['p'.repeat(301)] }],
    ['paso vacío', { instructions: [' '] }],
  ] as [string, Partial<OwnExerciseInput>][])('rechaza %s', (_n, over) => {
    expect(validateOwnExercise({ ...base, ...over }).length).toBeGreaterThan(0);
  });

  it('expone los límites que usa la base', () => {
    expect(OWN_EXERCISE_LIMITS).toMatchObject({ nameMin: 2, nameMax: 60, stepsMax: 8, stepMax: 300, imagesMax: 3 });
  });
});
