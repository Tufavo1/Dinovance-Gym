import { describe, expect, it } from 'vitest';
import { goalLabel } from './goal-label';

describe('goalLabel', () => {
  it('traduce los objetivos conocidos a lenguaje llano', () => {
    expect(goalLabel('ganar_musculo')).toBe('Ganar músculo');
    expect(goalLabel('hipertrofia')).toBe('Ganar músculo');
    expect(goalLabel('perder_grasa')).toBe('Perder grasa');
    expect(goalLabel('salud_general')).toBe('Cuidar tu salud');
  });
  it('devuelve vacío sin objetivo', () => {
    expect(goalLabel(null)).toBe('');
    expect(goalLabel(undefined)).toBe('');
    expect(goalLabel('')).toBe('');
  });
  it('un objetivo desconocido se devuelve tal cual, sin inventar texto', () => {
    expect(goalLabel('inexistente')).toBe('inexistente');
  });
});
