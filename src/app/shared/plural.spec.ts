import { count, plural } from './plural';

describe('plural', () => {
  it('usa el singular solo con 1', () => {
    expect(plural(1, 'ejercicio', 'ejercicios')).toBe('ejercicio');
  });

  it('usa el plural con 0, 2 y más', () => {
    expect(plural(0, 'ejercicio', 'ejercicios')).toBe('ejercicios');
    expect(plural(2, 'ejercicio', 'ejercicios')).toBe('ejercicios');
    expect(plural(12, 'serie', 'series')).toBe('series');
  });

  it('count antepone la cantidad', () => {
    expect(count(1, 'ejercicio', 'ejercicios')).toBe('1 ejercicio');
    expect(count(5, 'ejercicio', 'ejercicios')).toBe('5 ejercicios');
  });
});
