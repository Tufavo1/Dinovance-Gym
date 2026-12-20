import { compareVersions, isNewerVersion, parseVersion } from './semver';

describe('semver', () => {
  it('lee versiones con y sin sufijo', () => {
    expect(parseVersion('1.2.3')?.parts).toEqual([1, 2, 3]);
    expect(parseVersion('v0.10.0-beta.1')).toEqual({ parts: [0, 10, 0], pre: 'beta.1' });
    expect(parseVersion('1.2')).toBeNull();
    expect(parseVersion('abc')).toBeNull();
  });

  it('compara número a número, no como texto', () => {
    expect(isNewerVersion('0.10.0', '0.9.9')).toBe(true);
    expect(isNewerVersion('0.0.10', '0.0.9')).toBe(true);
    expect(isNewerVersion('1.0.0', '0.99.99')).toBe(true);
    expect(isNewerVersion('0.0.9', '0.0.9')).toBe(false);
    expect(isNewerVersion('0.0.8', '0.0.9')).toBe(false);
  });

  it('una versión con sufijo es anterior a la final', () => {
    expect(compareVersions('1.0.0-beta', '1.0.0')).toBeLessThan(0);
    expect(isNewerVersion('1.0.0', '1.0.0-beta')).toBe(true);
    expect(isNewerVersion('1.0.0-beta', '1.0.0')).toBe(false);
  });

  it('si no se entiende, no avisa', () => {
    expect(isNewerVersion('nueva', '0.0.9')).toBe(false);
    expect(isNewerVersion('1.0.0', '')).toBe(false);
    expect(compareVersions('x', '1.0.0')).toBeNaN();
  });
});
