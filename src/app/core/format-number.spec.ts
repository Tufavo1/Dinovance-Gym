import { formatDecimal, plural } from './format-number';

describe('formatDecimal', () => {
  it('usa coma decimal y quita los ceros sobrantes', () => {
    expect(formatDecimal(12.5)).toBe('12,5');
    expect(formatDecimal(8)).toBe('8');
    expect(formatDecimal(0.55)).toBe('0,55');
  });

  it('redondea al máximo de decimales indicado', () => {
    expect(formatDecimal(102.46, 1)).toBe('102,5');
    expect(formatDecimal(1.005, 2)).toBe('1');
    expect(formatDecimal(3.14159)).toBe('3,14');
  });
});

describe('plural', () => {
  it('usa singular solo con exactamente 1', () => {
    expect(plural(1, 'serie', 'series')).toBe('serie');
    expect(plural(0, 'serie', 'series')).toBe('series');
    expect(plural(2, 'serie', 'series')).toBe('series');
    expect(plural(1.5, 'serie', 'series')).toBe('series');
  });
});
