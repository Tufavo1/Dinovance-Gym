import { OwnExerciseError, toOwnExerciseError } from './own-exercise-errors';

describe('toOwnExerciseError', () => {
  it.each([
    ['42501', 'sin_sesion'],
    ['P0002', 'no_encontrado'],
    ['23505', 'nombre_repetido'],
    ['DG004', 'tope'],
    ['DG002', 'en_uso'],
    ['DG003', 'usa_pareja'],
    ['DG006', 'campos_bloqueados'],
    ['DG001', 'compartir_personal'],
  ])('traduce %s a %s', (code, expected) => {
    const e = toOwnExerciseError({ code, message: 'texto del servidor' });
    expect(e).toBeInstanceOf(OwnExerciseError);
    expect(e.errorCode).toBe(expected);
    expect(e.message.length).toBeGreaterThan(10);
  });

  it('DG010 (cuota por persona) es un tope con el mensaje del servidor', () => {
    const e = toOwnExerciseError({ code: 'DG010', message: 'Llegaste al máximo de 200 ejercicios propios' });
    expect(e.errorCode).toBe('tope');
    expect(e.message).toBe('Llegaste al máximo de 200 ejercicios propios');
  });

  it('22023 conserva el mensaje del servidor (ya está en español)', () => {
    const e = toOwnExerciseError({ code: '22023', message: 'El nombre debe tener entre 2 y 60 caracteres' });
    expect(e.errorCode).toBe('invalido');
    expect(e.message).toBe('El nombre debe tener entre 2 y 60 caracteres');
  });

  it('DG001 trae los ids de los ejercicios personales', () => {
    const e = toOwnExerciseError({ code: 'DG001', message: 'x', details: '["own_a","own_b"]' });
    expect(e.exerciseIds).toEqual(['own_a', 'own_b']);
  });

  it('un detalle ilegible no rompe', () => {
    expect(toOwnExerciseError({ code: 'DG001', details: 'no es json' }).exerciseIds).toEqual([]);
    expect(toOwnExerciseError({ code: 'DG001', details: '{"a":1}' }).exerciseIds).toEqual([]);
    expect(toOwnExerciseError({ code: 'DG001', details: 42 }).exerciseIds).toEqual([]);
  });

  it('un error desconocido o nulo da "desconocido" y no se vuelve a envolver', () => {
    expect(toOwnExerciseError(new Error('red caída')).errorCode).toBe('desconocido');
    expect(toOwnExerciseError(null).errorCode).toBe('desconocido');
    const e = new OwnExerciseError('tope', 'x');
    expect(toOwnExerciseError(e)).toBe(e);
  });
});
