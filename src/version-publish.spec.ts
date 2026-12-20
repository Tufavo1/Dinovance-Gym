import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const file = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('version.json se publica sin caché y solo con el CORS que la APK necesita', () => {
  const headers = file('src/_headers');
  const block = (path: string) =>
    new RegExp(`^${path.replace('.', '\\.')}\\n((?:[ \\t]+.+\\n?)+)`, 'm').exec(headers)?.[1] ?? '';

  it('no se guarda en caché (cabecera)', () => {
    expect(block('/version.json')).toContain('Cache-Control: no-store');
  });

  it('solo esa ruta abre CORS y solo para el origen de Capacitor', () => {
    expect(block('/version.json')).toContain('Access-Control-Allow-Origin: https://localhost');
    const withCors = headers.split('\n').filter((l) => /Access-Control-Allow-Origin/i.test(l));
    expect(withCors).toHaveLength(1);
    expect(withCors[0]).not.toContain('*');
  });

  it('el service worker no lo guarda: ni assetGroups ni dataGroups lo incluyen', () => {
    const cfg = JSON.parse(file('ngsw-config.json')) as {
      assetGroups: { resources: { files?: string[]; urls?: string[] } }[];
      dataGroups?: { urls: string[] }[];
    };
    const files = cfg.assetGroups.flatMap((g) => [...(g.resources.files ?? []), ...(g.resources.urls ?? [])]);
    for (const f of files) expect(f, `${f} cubriría version.json`).not.toMatch(/version\.json|^\/\*\*$|\/\*\.json/);
    for (const g of cfg.dataGroups ?? []) for (const u of g.urls) expect(u).not.toContain('version.json');
  });

  it('el script de apariencia sale en el arranque offline (grupo prefetch)', () => {
    const cfg = JSON.parse(file('ngsw-config.json')) as {
      assetGroups: { installMode: string; resources: { files: string[] } }[];
    };
    const app = cfg.assetGroups.find((g) => g.installMode === 'prefetch');
    expect(app?.resources.files).toContain('/theme-init.js');
  });

  it('la APK puede pedirlo: el sitio está en connect-src', () => {
    expect(file('src/index.html')).toContain('https://avanza.dinovance.cl');
    expect(headers).toContain('https://avanza.dinovance.cl');
  });
});

describe('los workflows generan version.json antes de compilar', () => {
  const wfs = ['deploy', 'ci'].map((n) => [n, file(`.github/workflows/${n}.yml`)] as const);
  for (const [name, yml] of wfs) {
    it(`${name}.yml: write-version.mjs va antes de ng build y se valida el resultado`, () => {
      const build = yml.search(/\bng build\b|npm run build/);
      const gen = yml.indexOf('node scripts/write-version.mjs');
      expect(build).toBeGreaterThan(-1);
      expect(gen).toBeGreaterThan(-1);
      expect(gen).toBeLessThan(build);
      expect(yml.indexOf('test -s www/version.json')).toBeGreaterThan(build);
    });
  }

  it('deploy.yml comprueba version.json publicado (JSON, versión y no-store)', () => {
    const yml = file('.github/workflows/deploy.yml');
    expect(yml).toContain('$SITE_URL/version.json');
    expect(yml).toMatch(/jq -er \.version/);
    expect(yml).toContain('no-store');
  });
});
