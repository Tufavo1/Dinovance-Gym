/**
 * Paleta "Stickers con borde": fuente única de los colores del tema.
 * Los cinco pasteles de marca (rosa, celeste, amarillo, menta, lavanda) van SOLO como relleno y siempre con
 * tinta encima. Para texto, enlaces e íconos sobre fondos neutros se usan las variantes "deep".
 * `tokens.scss` repite estos valores como variables `--pz-*` y `contrast.spec.ts` comprueba que ambos archivos
 * coinciden y que cada par cumple WCAG 2.2 AA.
 */
export interface Palette {
  /** Fondo de la pantalla. */
  bg: string;
  /** Superficies: tarjetas, listas, inputs. */
  surface: string;
  /** Texto principal. */
  text: string;
  /** Texto secundario. */
  text2: string;
  /** Línea decorativa (separadores internos). */
  line: string;
  /** Borde de sticker y de controles (≥3:1 contra bg y surface). */
  lineStrong: string;
  /** Color de la sombra sólida del sticker (≥3:1 contra bg). */
  shadow: string;

  /** Papel: superficie blanca fija para controles dentro de un pastel (igual en claro y oscuro). */
  paper: string;

  /** Tinta: texto sobre cualquier pastel. Igual en claro y oscuro. */
  ink: string;
  /** Tinta secundaria sobre pastel. */
  ink2: string;

  /** Pasteles de marca (relleno). */
  pink: string;
  sky: string;
  yellow: string;
  mint: string;
  lav: string;
  /** Variantes deep: texto de acento, enlaces e íconos sobre bg y surface (≥4.5:1). */
  pinkDeep: string;
  skyDeep: string;
  yellowDeep: string;
  mintDeep: string;
  lavDeep: string;

  /** Relleno de botones primarios (rosa). */
  accent: string;
  /** Texto sobre el acento (tinta). */
  onAccent: string;
  /** Acento como texto o enlace sobre el fondo. */
  accentText: string;

  /** Estados como texto o ícono sobre bg y surface. */
  ok: string;
  warn: string;
  danger: string;
  /** Relleno del estado de peligro (rojo suave); ok y warn rellenan con menta y amarillo. */
  dangerFill: string;
  /** Estados como texto sobre un pastel (variantes oscuras, iguales en claro y oscuro; ≥4.5:1 sobre los seis pasteles). */
  okOnPastel: string;
  warnOnPastel: string;
  dangerOnPastel: string;
}

const INK = '#1A1423';
const INK_2 = '#3D3447';
const PINK = '#FFB5C5';
const SKY = '#B0E0E6';
const YELLOW = '#FFFACD';
const MINT = '#98FB98';
const LAV = '#E6E6FA';
const OK_ON_PASTEL = '#0F4A1B';
const WARN_ON_PASTEL = '#4F3800';
const DANGER_ON_PASTEL = '#7A1510';

export const LIGHT: Palette = {
  bg: '#FFFDF0',
  surface: '#FFFFFF',
  text: INK,
  text2: '#4B4357',
  line: '#E6DFCC',
  lineStrong: INK,
  shadow: INK,
  paper: '#FFFFFF',
  ink: INK,
  ink2: INK_2,
  pink: PINK,
  sky: SKY,
  yellow: YELLOW,
  mint: MINT,
  lav: LAV,
  pinkDeep: '#B01E5A',
  skyDeep: '#0B6577',
  yellowDeep: '#7F5800',
  mintDeep: '#1D6B2F',
  lavDeep: '#5B3FB5',
  accent: PINK,
  onAccent: INK,
  accentText: '#B01E5A',
  ok: '#1D6B2F',
  warn: '#7F5800',
  danger: '#B3261E',
  dangerFill: '#FF8A8A',
  okOnPastel: OK_ON_PASTEL,
  warnOnPastel: WARN_ON_PASTEL,
  dangerOnPastel: DANGER_ON_PASTEL,
};

export const DARK: Palette = {
  bg: '#15121C',
  surface: '#211C2D',
  text: '#F4F0FF',
  text2: '#BDB4D1',
  line: '#352E45',
  lineStrong: '#F4F0FF',
  shadow: '#7C6FB0',
  paper: '#FFFFFF',
  ink: INK,
  ink2: INK_2,
  pink: PINK,
  sky: SKY,
  yellow: YELLOW,
  mint: MINT,
  lav: LAV,
  // En oscuro el pastel mismo ya contrasta con el fondo.
  pinkDeep: PINK,
  skyDeep: SKY,
  yellowDeep: YELLOW,
  mintDeep: MINT,
  lavDeep: LAV,
  accent: PINK,
  onAccent: INK,
  accentText: PINK,
  ok: MINT,
  warn: YELLOW,
  danger: '#FF9AA2',
  dangerFill: '#FF8A8A',
  okOnPastel: OK_ON_PASTEL,
  warnOnPastel: WARN_ON_PASTEL,
  dangerOnPastel: DANGER_ON_PASTEL,
};

/** Pasteles de relleno (siempre con tinta encima). */
export const PASTELS = [
  'pink',
  'sky',
  'yellow',
  'mint',
  'lav',
  'dangerFill',
] as const satisfies readonly (keyof Palette)[];
/** Variantes deep (texto de acento sobre bg y surface). */
export const DEEPS = [
  'pinkDeep',
  'skyDeep',
  'yellowDeep',
  'mintDeep',
  'lavDeep',
] as const satisfies readonly (keyof Palette)[];

/** Par texto/fondo con el mínimo exigido (4.5 texto normal, 3 texto grande o componente de UI). */
export interface ContrastPair {
  name: string;
  fg: keyof Palette;
  bg: keyof Palette;
  min: 4.5 | 3;
}

export const PAIRS: readonly ContrastPair[] = [
  { name: 'texto / bg', fg: 'text', bg: 'bg', min: 4.5 },
  { name: 'texto / surface', fg: 'text', bg: 'surface', min: 4.5 },
  { name: 'texto-2 / bg', fg: 'text2', bg: 'bg', min: 4.5 },
  { name: 'texto-2 / surface', fg: 'text2', bg: 'surface', min: 4.5 },
  { name: 'tinta / papel', fg: 'ink', bg: 'paper', min: 4.5 },
  // Tinta sobre cada pastel.
  ...[...PASTELS].flatMap((p): ContrastPair[] => [
    { name: `tinta / ${p}`, fg: 'ink', bg: p, min: 4.5 },
    { name: `tinta-2 / ${p}`, fg: 'ink2', bg: p, min: 4.5 },
  ]),
  // Variantes deep sobre bg y surface.
  ...[...DEEPS].flatMap((d): ContrastPair[] => [
    { name: `${d} / bg`, fg: d, bg: 'bg', min: 4.5 },
    { name: `${d} / surface`, fg: d, bg: 'surface', min: 4.5 },
  ]),
  // Botón primario y acento.
  { name: 'texto del botón primario / relleno', fg: 'onAccent', bg: 'accent', min: 4.5 },
  { name: 'acento-texto / bg', fg: 'accentText', bg: 'bg', min: 4.5 },
  { name: 'acento-texto / surface', fg: 'accentText', bg: 'surface', min: 4.5 },
  // Estados (texto).
  { name: 'ok / bg', fg: 'ok', bg: 'bg', min: 4.5 },
  { name: 'ok / surface', fg: 'ok', bg: 'surface', min: 4.5 },
  { name: 'warn / bg', fg: 'warn', bg: 'bg', min: 4.5 },
  { name: 'warn / surface', fg: 'warn', bg: 'surface', min: 4.5 },
  { name: 'danger / bg', fg: 'danger', bg: 'bg', min: 4.5 },
  { name: 'danger / surface', fg: 'danger', bg: 'surface', min: 4.5 },
  // Estados como texto dentro de un pastel (.pz-on-pastel y .pz-fill-*): sobre los seis pasteles.
  ...(['okOnPastel', 'warnOnPastel', 'dangerOnPastel'] as const).flatMap((s) =>
    [...PASTELS].map((p): ContrastPair => ({ name: `${s} / ${p}`, fg: s, bg: p, min: 4.5 })),
  ),
  // Borde de sticker y sombra.
  { name: 'borde de sticker / bg', fg: 'lineStrong', bg: 'bg', min: 3 },
  { name: 'borde de sticker / surface', fg: 'lineStrong', bg: 'surface', min: 3 },
  { name: 'sombra de sticker / bg', fg: 'shadow', bg: 'bg', min: 3 },
];

/** Luminancia relativa (WCAG 2.x). */
export function luminance(hex: string): number {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrastRatio(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** "#RRGGBB" → "R, G, B" (formato de las variables `-rgb`). */
export function rgbTriplet(hex: string): string {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');
}
