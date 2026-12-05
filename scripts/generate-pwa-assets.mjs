#!/usr/bin/env node
/**
 * Genera los recursos de la PWA (iconos y pantallas de arranque de iOS) a partir de
 * scripts/pwa-assets/sticker.svg y scripts/pwa-assets/marca-tinta.png, con los colores de src/theme/palette.ts.
 *
 * Uso (desde la raíz del repositorio):
 *   node scripts/generate-pwa-assets.mjs
 *
 * Renderiza con el Chrome o Chromium que ya usa Playwright (`channel: 'chrome'`, como los e2e); no instala nada
 * ni usa servicios externos. Escribe sobre src/assets/icon/ y src/assets/splash/ con los mismos nombres y tamaños.
 *
 * scripts/pwa-assets/sticker.svg: marca en estilo "sticker con borde" (recuadro con borde de tinta y sombra sólida
 * desplazada, sin desenfoque, con la marca dentro). Caja de diseño de 100 x 100. Los colores salen de variables CSS
 * que fija este script (valores de src/theme/palette.ts): --tile (relleno), --stroke (borde), --shadow (sombra).
 * {{MARK}} se reemplaza por la imagen de la marca (data URI). El SVG se inserta en línea en el HTML, así que no debe
 * llevar declaración <?xml ...?> ni comentarios: el script falla si los encuentra.
 *
 * Origen de scripts/pwa-assets/marca-tinta.png (una sola vez, con ImageMagick, desde el icono anterior):
 *   magick icon-512.png -colorspace Gray -negate -level 12%,62% -trim +repage alpha.png
 *   magick alpha.png \( +clone -fill '#1A1423' -colorize 100 \) +swap -compose CopyOpacity -composite marca-tinta.png
 * y src/assets/wordmark.png = el wordmark anterior teñido con la tinta: magick wordmark.png -fill '#1A1423' -colorize 100
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = (p) => join(root, 'src/assets', p);

// Colores: se leen de src/theme/palette.ts para que no haya valores sueltos.
const paletteSrc = await readFile(join(root, 'src/theme/palette.ts'), 'utf8');
function color(mode, key) {
  const block = paletteSrc.slice(paletteSrc.indexOf(`export const ${mode}: Palette`));
  const m = new RegExp(`\\n  ${key}: (?:'(#[0-9A-Fa-f]{6})'|([A-Z_0-9]+)),`).exec(block);
  if (!m) throw new Error(`No encuentro ${key} en ${mode}`);
  if (m[1]) return m[1];
  // Constante nombrada (INK, PINK, ...) definida al principio de palette.ts.
  return new RegExp(`const ${m[2]} = '(#[0-9A-Fa-f]{6})'`).exec(paletteSrc)[1];
}
const L = (k) => color('LIGHT', k);
const D = (k) => color('DARK', k);

const THEME = {
  light: { bg: L('bg'), tile: L('pink'), stroke: L('lineStrong'), shadow: L('shadow'), text: L('text') },
  dark: { bg: D('bg'), tile: D('pink'), stroke: D('lineStrong'), shadow: D('shadow'), text: D('text') },
};
// Iconos: fondo rosa y recuadro crema.
const ICON = { bg: L('pink'), tile: L('bg'), stroke: L('lineStrong'), shadow: L('shadow') };

const svgSource = await readFile(join(root, 'scripts/pwa-assets/sticker.svg'), 'utf8');
const mark = `data:image/png;base64,${(await readFile(join(root, 'scripts/pwa-assets/marca-tinta.png'))).toString('base64')}`;
const font = `data:font/woff2;base64,${(await readFile(join(root, 'src/assets/fonts/barlow-condensed-latin-700-normal.woff2'))).toString('base64')}`;
if (svgSource.includes('<?xml') || svgSource.includes('<!--')) {
  throw new Error('scripts/pwa-assets/sticker.svg no debe contener "<?xml" ni comentarios "<!--"; explícalo en la cabecera del script.');
}
const svg = svgSource.replace('{{MARK}}', mark);

/** Una página con la marca centrada en una caja de `box` px y, si hay, el nombre debajo. */
function html({ w, h, bg, tile, stroke, shadow, box, text, textColor, dy = 0 }) {
  return `<!doctype html><meta charset="utf-8"><style>
    @font-face { font-family: 'Barlow Condensed'; font-weight: 700; src: url(${font}) format('woff2'); }
    html, body { margin: 0; width: ${w}px; height: ${h}px; background: ${bg ?? 'transparent'}; overflow: hidden; }
    .c { width: ${w}px; height: ${h}px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${Math.round(box * 0.08)}px; transform: translateY(${dy}px); }
    svg { width: ${box}px; height: ${box}px; --tile: ${tile}; --stroke: ${stroke}; --shadow: ${shadow}; }
    p { margin: 0; font: 700 ${Math.round(box * 0.2)}px/1 'Barlow Condensed', sans-serif; letter-spacing: 0.08em; text-transform: uppercase; color: ${textColor}; }
  </style><div class="c">${svg}${text ? `<p>${text}</p>` : ''}</div>`;
}

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
async function render(file, opts) {
  const page = await browser.newPage({ viewport: { width: opts.w, height: opts.h }, deviceScaleFactor: 1 });
  await page.setContent(html(opts));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out(file), omitBackground: opts.bg === undefined });
  await page.close();
  console.log('ok', file, `${opts.w}x${opts.h}`);
}

// Iconos
const icon = (size, ratio) => ({ w: size, h: size, box: Math.round(size * ratio), ...ICON });
await render('icon/icon-512.png', icon(512, 0.68));
await render('icon/icon-192.png', icon(192, 0.68));
await render('icon/apple-touch-icon.png', icon(180, 0.68));
await render('icon/favicon.png', icon(64, 0.8));
// Maskable: todo el contenido (con su sombra) dentro del círculo de zona segura del 80 %.
await render('icon/icon-maskable-512.png', icon(512, 0.5));
// Marca para la interfaz (login, cabecera de Hoy): recuadro con borde y sombra sobre fondo transparente.
await render('icon/icon-mark.png', {
  w: 256,
  h: 256,
  box: 256,
  tile: ICON.tile,
  stroke: ICON.stroke,
  shadow: ICON.shadow,
});

// Pantallas de arranque de iOS (mismos nombres y tamaños que declara index.html).
const SPLASH = [
  ['se', 750, 1334],
  ['iphone-12-14', 1170, 2532],
  ['iphone-15', 1179, 2556],
  ['iphone-15-max', 1290, 2796],
];
for (const [name, w, h] of SPLASH) {
  for (const [suffix, mode] of [
    ['claro', 'light'],
    ['oscuro', 'dark'],
  ]) {
    const t = THEME[mode];
    await render(`splash/${name}-${suffix}.png`, {
      w,
      h,
      bg: t.bg,
      tile: t.tile,
      stroke: t.stroke,
      shadow: t.shadow,
      box: Math.round(w * 0.46),
      text: 'Dinovance',
      textColor: t.text,
      dy: -Math.round(h * 0.03),
    });
  }
}
await browser.close();
