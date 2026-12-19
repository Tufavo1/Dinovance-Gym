import { describe, expect, it } from 'vitest';

import { isQuotaError, quotaMessage } from './quota-error';

describe('quota-error', () => {
  it('reconoce el SQLSTATE DG010 y devuelve el mensaje del servidor', () => {
    const e = { code: 'DG010', message: 'Llegaste al máximo de 20000 entrenamientos guardados' };
    expect(isQuotaError(e)).toBe(true);
    expect(quotaMessage(e)).toBe('Llegaste al máximo de 20000 entrenamientos guardados');
  });

  it('usa un mensaje genérico si el servidor no manda texto', () => {
    expect(quotaMessage({ code: 'DG010', message: '  ' })).toMatch(/Llegaste al máximo/);
    expect(quotaMessage({ code: 'DG010' })).toMatch(/Llegaste al máximo/);
  });

  it('ignora otros errores y valores raros', () => {
    expect(quotaMessage({ code: '23505', message: 'x' })).toBeNull();
    expect(quotaMessage({ code: 'DG004', message: 'tope de ejercicios' })).toBeNull();
    expect(isQuotaError(null)).toBe(false);
    expect(isQuotaError(undefined)).toBe(false);
    expect(isQuotaError('DG010')).toBe(false);
  });
});
