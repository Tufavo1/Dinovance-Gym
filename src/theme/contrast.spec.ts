import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { contrastRatio, DARK, LIGHT, PAIRS, type Palette } from './palette';

const KEYS: Record<keyof Palette, string> = {
  bg: '--pz-bg',
  surface: '--pz-surface',
  text: '--pz-text',
  text2: '--pz-text-2',
  line: '--pz-line',
  lineStrong: '--pz-line-strong',
  accent: '--pz-accent',
  onAccent: '--pz-on-accent',
  accentText: '--pz-accent-text',
  ok: '--pz-ok',
  warn: '--pz-warn',
  danger: '--pz-danger',
};

const scss = readFileSync(join(process.cwd(), 'src/theme/tokens.scss'), 'utf8');
const split = scss.indexOf('@media (prefers-color-scheme: dark)');
const lightCss = scss.slice(0, split);
const darkCss = scss.slice(split);

function read(css: string, name: string): string | undefined {
  return new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\b`).exec(css)?.[1];
}

describe.each([
  ['claro', LIGHT, lightCss],
  ['oscuro', DARK, darkCss],
] as const)('paleta %s', (_nombre, palette, css) => {
  it.each(PAIRS)('$name cumple el contraste mínimo', ({ fg, bg, min }) => {
    expect(contrastRatio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(min);
  });

  it.each(Object.entries(KEYS))('tokens.scss repite %s de palette.ts', (key, variable) => {
    expect(read(css, variable)?.toLowerCase()).toBe(palette[key as keyof Palette].toLowerCase());
  });
});

describe('pizarra fija (hero)', () => {
  const board = (css: string) => read(css, '--pz-board');

  it('repite la pizarra y la tiza de la paleta oscura', () => {
    expect(board(lightCss)?.toLowerCase()).toBe(DARK.bg.toLowerCase());
    expect(board(darkCss)?.toLowerCase()).toBe(DARK.surface.toLowerCase());
    expect(read(lightCss, '--pz-chalk')?.toLowerCase()).toBe(DARK.text.toLowerCase());
    expect(read(lightCss, '--pz-chalk-2')?.toLowerCase()).toBe(DARK.text2.toLowerCase());
    expect(read(lightCss, '--pz-board-accent')?.toLowerCase()).toBe(DARK.accent.toLowerCase());
  });

  it.each([
    ['tiza / pizarra', DARK.text, DARK.bg, 4.5],
    ['tiza-2 / pizarra', DARK.text2, DARK.bg, 4.5],
    ['tiza-2 / pizarra (hero en oscuro)', DARK.text2, DARK.surface, 4.5],
    ['acento / pizarra', DARK.accent, DARK.bg, 4.5],
  ])('%s cumple el contraste mínimo', (_n, fg, bg, min) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(min);
  });
});
