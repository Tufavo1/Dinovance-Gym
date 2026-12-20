import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { APP_NOTES, APP_VERSION, RELEASE_NOTES } from './app-version';
import { FORBIDDEN_SYMBOLS } from './analysis/weekly-summary';

const json = (file: string) => JSON.parse(readFileSync(join(process.cwd(), file), 'utf8'));

describe('versión y novedades', () => {
  it('la versión de la app es la de package.json', () => {
    expect(APP_VERSION).toBe(json('package.json').version);
  });

  it('la versión actual tiene de 2 a 4 novedades cortas y sin símbolos', () => {
    expect(APP_NOTES.length).toBeGreaterThanOrEqual(2);
    expect(APP_NOTES.length).toBeLessThanOrEqual(4);
    for (const text of Object.values(RELEASE_NOTES).flat()) {
      expect(text.split(/\s+/).length).toBeLessThanOrEqual(8);
      expect(text).not.toMatch(FORBIDDEN_SYMBOLS);
    }
  });
});
