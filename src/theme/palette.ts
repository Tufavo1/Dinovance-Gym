/**
 * Paleta "Pizarra de entrenador": fuente única de los colores del tema.
 * Claro = papel cálido y tinta; oscuro = pizarra y tiza.
 * `tokens.scss` repite estos valores como variables `--pz-*` y `contrast.spec.ts`
 * comprueba que ambos archivos coinciden y que cada par cumple WCAG 2.2 AA.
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
  /** Línea decorativa (separadores, bordes de tarjeta). */
  line: string;
  /** Borde de controles (≥3:1 contra el fondo). */
  lineStrong: string;
  /** Relleno de botones primarios. */
  accent: string;
  /** Texto sobre el acento. */
  onAccent: string;
  /** Acento como texto o enlace sobre el fondo. */
  accentText: string;
  ok: string;
  warn: string;
  danger: string;
}

export const LIGHT: Palette = {
  bg: '#F6F1E8',
  surface: '#FFFDF8',
  text: '#1B1A17',
  text2: '#4A463F',
  line: '#D9D1C3',
  lineStrong: '#8C8373',
  accent: '#C23E1B',
  onAccent: '#FFFFFF',
  accentText: '#B83A18',
  ok: '#3F5A1F',
  warn: '#8A5A00',
  danger: '#A8321E',
};

export const DARK: Palette = {
  bg: '#161A17',
  surface: '#1F2420',
  text: '#EDE8DC',
  text2: '#B9B3A6',
  line: '#2E342F',
  lineStrong: '#7A8479',
  accent: '#FF7A52',
  onAccent: '#161A17',
  accentText: '#FF7A52',
  ok: '#A3C46A',
  warn: '#E3B04B',
  danger: '#FF8A75',
};

/** Par texto/fondo con el mínimo exigido (4.5 texto normal, 3 texto grande o componente de UI). */
export interface ContrastPair {
  name: string;
  fg: keyof Palette;
  bg: keyof Palette;
  min: 4.5 | 3;
}

export const PAIRS: readonly ContrastPair[] = [
  { name: 'tinta / papel', fg: 'text', bg: 'bg', min: 4.5 },
  { name: 'tinta / papel-2', fg: 'text', bg: 'surface', min: 4.5 },
  { name: 'tinta-2 / papel', fg: 'text2', bg: 'bg', min: 4.5 },
  { name: 'tinta-2 / papel-2', fg: 'text2', bg: 'surface', min: 4.5 },
  { name: 'texto sobre acento / acento', fg: 'onAccent', bg: 'accent', min: 4.5 },
  { name: 'acento-texto / papel', fg: 'accentText', bg: 'bg', min: 4.5 },
  { name: 'acento-texto / papel-2', fg: 'accentText', bg: 'surface', min: 4.5 },
  { name: 'acento / papel (botón, trazo, texto)', fg: 'accent', bg: 'bg', min: 4.5 },
  { name: 'acento / papel-2', fg: 'accent', bg: 'surface', min: 4.5 },
  { name: 'éxito / papel', fg: 'ok', bg: 'bg', min: 4.5 },
  { name: 'éxito / papel-2', fg: 'ok', bg: 'surface', min: 4.5 },
  { name: 'aviso / papel', fg: 'warn', bg: 'bg', min: 4.5 },
  { name: 'aviso / papel-2', fg: 'warn', bg: 'surface', min: 4.5 },
  { name: 'peligro / papel', fg: 'danger', bg: 'bg', min: 4.5 },
  { name: 'peligro / papel-2', fg: 'danger', bg: 'surface', min: 4.5 },
  { name: 'borde de control / papel', fg: 'lineStrong', bg: 'bg', min: 3 },
  { name: 'borde de control / papel-2', fg: 'lineStrong', bg: 'surface', min: 3 },
  // Cinta "Hoy": texto del fondo sobre una cinta del color del texto.
  { name: 'cinta (fondo / texto)', fg: 'bg', bg: 'text', min: 4.5 },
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
