import { ALIAS_ERROR, isValidAlias } from './alias-rule';

describe('regla del nombre público (igual a la del servidor, VULN-006)', () => {
  it('acepta letras latinas con tildes y ñ, dígitos, espacio, punto y guion', () => {
    for (const a of ['Ana', 'María José', 'Ñandú-2.0', 'ÁÉÍÓÚ ñ', 'a'.repeat(40)])
      expect(isValidAlias(a), a).toBe(true);
  });

  it('vacío es válido: se publica como Anónimo', () => {
    expect(isValidAlias('')).toBe(true);
    expect(isValidAlias('   ')).toBe(true);
  });

  it('rechaza símbolos, emojis, invisibles y más de 40', () => {
    for (const a of ['Ana!', 'a_b', '<b>', 'Ana😀', 'Ana\u200B', 'a@b', 'a'.repeat(41), 'Привет']) {
      expect(isValidAlias(a), a).toBe(false);
    }
  });

  it('el mensaje es corto y sin símbolos prohibidos', () => {
    expect(ALIAS_ERROR).toBe('Usa letras, números, espacio, punto o guion. Hasta 40 caracteres.');
    expect(ALIAS_ERROR).not.toMatch(/[;=≈~→×≥≤]/);
  });
});
