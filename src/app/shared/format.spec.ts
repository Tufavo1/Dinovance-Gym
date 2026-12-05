import { formatDay, formatKg, formatNumber, formatSigned } from './format';

describe('format', () => {
  it('usa coma decimal y quita los ceros sobrantes', () => {
    expect(formatNumber(87.5)).toBe('87,5');
    expect(formatNumber(64)).toBe('64');
    expect(formatNumber(64.0)).toBe('64');
    expect(formatNumber(0.333, 2)).toBe('0,33');
    expect(formatNumber(69.5)).toBe('69,5');
  });
  it('redondea a los decimales pedidos', () => {
    expect(formatNumber(22.46, 1)).toBe('22,5');
    expect(formatNumber(22.96, 0)).toBe('23');
  });
  it('no deja "-0" ni muestra NaN', () => {
    expect(formatNumber(-0.001, 1)).toBe('0');
    expect(formatNumber(Number.NaN)).toBe('–');
  });
  it('kg con coma y sin ",0"', () => {
    expect(formatKg(87.5)).toBe('87,5 kg');
    expect(formatKg(60)).toBe('60 kg');
    expect(formatKg(64.5)).toBe('64,5 kg');
  });
  it('cambios con signo', () => {
    expect(formatSigned(2.5)).toBe('+2,5');
    expect(formatSigned(-1)).toBe('−1');
    expect(formatSigned(0)).toBe('0');
    expect(formatSigned(0.04)).toBe('0');
  });
  it('fechas humanas, sin desfase de zona horaria', () => {
    expect(formatDay('2026-11-30')).toMatch(/^30 nov/);
    expect(formatDay('2026-11-30')).not.toContain('2026');
    expect(formatDay('2026-11-30', true)).toContain('2026');
    expect(formatDay('2026-01-01')).toMatch(/^1 ene/);
  });
  it('un texto que no es fecha se devuelve tal cual', () => {
    expect(formatDay('hoy')).toBe('hoy');
  });
});
