import { truncateText } from './truncate-text';

const lone = /[\ud800-\udfff]/;
const noLoneSurrogates = (s: string) =>
  !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s);

describe('truncateText', () => {
  it('no toca el texto que ya cabe', () => {
    expect(truncateText('hola', 4)).toBe('hola');
    expect(truncateText('', 4)).toBe('');
  });

  it('recorta texto simple al máximo', () => {
    expect(truncateText('abcdef', 3)).toBe('abc');
  });

  it('no deja un surrogate suelto cuando el emoji cae justo en el borde', () => {
    const text = 'a'.repeat(299) + '💪' + 'fin';
    const out = truncateText(text, 300);
    expect(out).toBe('a'.repeat(299));
    expect(lone.test(out)).toBe(false);
    expect(noLoneSurrogates(out)).toBe(true);
  });

  it('conserva el emoji si cabe completo', () => {
    const out = truncateText('a'.repeat(298) + '💪' + 'fin', 300);
    expect(out).toBe('a'.repeat(298) + '💪');
    expect(noLoneSurrogates(out)).toBe(true);
  });

  it('max <= 0 devuelve vacío', () => {
    expect(truncateText('abc', 0)).toBe('');
  });
});
