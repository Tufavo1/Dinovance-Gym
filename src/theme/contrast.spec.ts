import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { contrastRatio, DARK, LIGHT, PAIRS, PASTELS, rgbTriplet, type Palette } from './palette';

const file = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

/** Clave de la paleta → variable de tokens.scss. */
const KEYS: Record<keyof Palette, string> = {
  bg: '--pz-bg',
  surface: '--pz-surface',
  text: '--pz-text',
  text2: '--pz-text-2',
  line: '--pz-line',
  lineStrong: '--pz-line-strong',
  shadow: '--pz-shadow-color',
  paper: '--pz-paper',
  ink: '--pz-ink',
  ink2: '--pz-ink-2',
  pink: '--pz-pink',
  sky: '--pz-sky',
  yellow: '--pz-yellow',
  mint: '--pz-mint',
  lav: '--pz-lav',
  pinkDeep: '--pz-pink-deep',
  skyDeep: '--pz-sky-deep',
  yellowDeep: '--pz-yellow-deep',
  mintDeep: '--pz-mint-deep',
  lavDeep: '--pz-lav-deep',
  accent: '--pz-accent',
  onAccent: '--pz-on-accent',
  accentText: '--pz-accent-text',
  ok: '--pz-ok',
  warn: '--pz-warn',
  danger: '--pz-danger',
  dangerFill: '--pz-danger-fill',
  okOnPastel: '--pz-ok-on-pastel',
  warnOnPastel: '--pz-warn-on-pastel',
  dangerOnPastel: '--pz-danger-on-pastel',
};

/** Variables `-rgb` de tokens.scss y la clave de la paleta de la que salen. */
const RGB: Record<string, keyof Palette> = {
  '--pz-bg-rgb': 'bg',
  '--pz-text-rgb': 'text',
  '--pz-text-2-rgb': 'text2',
  '--pz-ink-rgb': 'ink',
  '--pz-pink-rgb': 'pink',
  '--pz-sky-rgb': 'sky',
  '--pz-yellow-rgb': 'yellow',
  '--pz-mint-rgb': 'mint',
  '--pz-lav-rgb': 'lav',
  '--pz-accent-rgb': 'accent',
  '--pz-ok-rgb': 'ok',
  '--pz-warn-rgb': 'warn',
  '--pz-danger-rgb': 'danger',
  '--pz-danger-fill-rgb': 'dangerFill',
};

const scss = file('src/theme/tokens.scss');
const split = scss.indexOf('@media (prefers-color-scheme: dark)');
const lightCss = scss.slice(0, split);
const darkCss = scss.slice(split);

function read(css: string, name: string): string | undefined {
  return new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\b`).exec(css)?.[1];
}
function readRgb(css: string, name: string): string | undefined {
  return new RegExp(`${name}:\\s*(\\d+, \\d+, \\d+)\\s*;`).exec(css)?.[1];
}

describe.each([
  ['claro', LIGHT, lightCss],
  ['oscuro', DARK, darkCss],
] as const)('paleta %s', (_nombre, palette, css) => {
  it.each(PAIRS)('$name cumple el contraste mínimo', ({ fg, bg, min }) => {
    expect(contrastRatio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(min);
  });

  it.each(Object.entries(KEYS))('tokens.scss repite %s de palette.ts', (key, variable) => {
    // En oscuro solo se redefine lo que cambia; lo demás se hereda de :root (claro).
    const value = read(css, variable) ?? read(lightCss, variable);
    expect(value?.toLowerCase()).toBe(palette[key as keyof Palette].toLowerCase());
  });

  it.each(Object.entries(RGB))('tokens.scss: %s coincide con la paleta', (variable, key) => {
    const value = readRgb(css, variable) ?? readRgb(lightCss, variable);
    expect(value).toBe(rgbTriplet(palette[key]));
  });

  it('la tinta es la misma sobre todos los pasteles (los pasteles no cambian de tema)', () => {
    for (const p of PASTELS.filter((x) => x !== 'dangerFill')) expect(palette[p]).toBe(LIGHT[p]);
    expect(palette.ink).toBe(LIGHT.ink);
  });
});

describe('colores de marca obligatorios', () => {
  it('los cinco pasteles son los de la paleta del dueño', () => {
    expect([LIGHT.pink, LIGHT.sky, LIGHT.yellow, LIGHT.mint, LIGHT.lav]).toEqual([
      '#FFB5C5',
      '#B0E0E6',
      '#FFFACD',
      '#98FB98',
      '#E6E6FA',
    ]);
  });
});

describe('variables.scss (Ionic) corresponde a los tokens', () => {
  const vars = file('src/theme/variables.scss');
  /** color de Ionic → token del color base y token de su contraste. */
  const ION: Record<string, { base: keyof Palette; baseVar: string; contrast: keyof Palette; contrastVar: string }> = {
    primary: { base: 'accent', baseVar: 'accent', contrast: 'onAccent', contrastVar: 'ink' },
    secondary: { base: 'text', baseVar: 'text', contrast: 'bg', contrastVar: 'bg' },
    tertiary: { base: 'yellow', baseVar: 'yellow', contrast: 'ink', contrastVar: 'ink' },
    success: { base: 'mint', baseVar: 'mint', contrast: 'ink', contrastVar: 'ink' },
    warning: { base: 'yellow', baseVar: 'yellow', contrast: 'ink', contrastVar: 'ink' },
    danger: { base: 'dangerFill', baseVar: 'danger-fill', contrast: 'ink', contrastVar: 'ink' },
    dark: { base: 'text', baseVar: 'text', contrast: 'bg', contrastVar: 'bg' },
    medium: { base: 'text2', baseVar: 'text-2', contrast: 'bg', contrastVar: 'bg' },
  };
  const decl = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(vars)?.[1].trim();

  it.each(Object.entries(ION))('--ion-color-%s y su -rgb salen de los tokens', (name, m) => {
    expect(decl(`--ion-color-${name}`)).toBe(`var(--pz-${m.baseVar})`);
    expect(decl(`--ion-color-${name}-rgb`)).toBe(`var(--pz-${m.baseVar}-rgb)`);
    expect(decl(`--ion-color-${name}-contrast`)).toBe(`var(--pz-${m.contrastVar})`);
    expect(decl(`--ion-color-${name}-contrast-rgb`)).toBe(`var(--pz-${m.contrastVar}-rgb)`);
  });

  it.each(Object.entries(ION))('--ion-color-%s: texto de contraste ≥ 4.5 en claro y oscuro', (_name, m) => {
    for (const p of [LIGHT, DARK]) expect(contrastRatio(p[m.contrast], p[m.base])).toBeGreaterThanOrEqual(4.5);
  });

  it('no deja valores rgb escritos a mano', () => {
    expect(vars).not.toMatch(/-rgb:\s*\d/);
  });

  it('no usa los tokens heredados (pizarra y --dv-*)', () => {
    expect(vars).not.toMatch(/--dv-|--pz-board|--pz-chalk/);
  });
});

describe('PWA: colores literales de index.html y manifest', () => {
  const html = file('src/index.html');
  const manifest = JSON.parse(file('src/manifest.webmanifest')) as { theme_color: string; background_color: string };
  const known = new Set<string>([...Object.values(LIGHT), ...Object.values(DARK)].map((h) => h.toLowerCase()));

  it('el manifest usa el fondo claro de la paleta', () => {
    expect(manifest.theme_color.toLowerCase()).toBe(LIGHT.bg.toLowerCase());
    expect(manifest.background_color.toLowerCase()).toBe(LIGHT.bg.toLowerCase());
  });

  it('meta theme-color de claro y oscuro son los fondos de la paleta', () => {
    const light = /content="(#[0-9a-fA-F]{6})" media="\(prefers-color-scheme: light\)"/.exec(html)?.[1];
    const dark = /content="(#[0-9a-fA-F]{6})" media="\(prefers-color-scheme: dark\)"/.exec(html)?.[1];
    expect(light?.toLowerCase()).toBe(LIGHT.bg.toLowerCase());
    expect(dark?.toLowerCase()).toBe(DARK.bg.toLowerCase());
  });

  it('todo color literal de index.html está en la paleta', () => {
    const found = html.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
    expect(found.length).toBeGreaterThan(0);
    for (const c of found) expect(known.has(c.toLowerCase()), `${c} no está en palette.ts`).toBe(true);
  });

  it('la pantalla de carga usa el fondo y el texto de cada tema', () => {
    const dark = html.slice(html.indexOf('prefers-color-scheme: dark)', html.indexOf('<style>')));
    expect(html.toLowerCase()).toContain(`background: ${LIGHT.bg.toLowerCase()}`);
    expect(html.toLowerCase()).toContain(`color: ${LIGHT.text.toLowerCase()}`);
    expect(dark.toLowerCase()).toContain(`background: ${DARK.bg.toLowerCase()}`);
    expect(dark.toLowerCase()).toContain(`color: ${DARK.text.toLowerCase()}`);
  });
});
