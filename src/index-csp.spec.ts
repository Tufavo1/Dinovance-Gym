import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const file = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const metaCsp = (html: string) => /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? '';
const directives = (csp: string) =>
  Object.fromEntries(
    csp
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const [name, ...values] = d.split(/\s+/);
        return [name, values];
      }),
  ) as Record<string, string[]>;

describe('Política de contenido de la PWA y la APK', () => {
  const prod = directives(metaCsp(file('src/index.html')));
  const headers = directives(/Content-Security-Policy: (.+)/.exec(file('src/_headers'))?.[1] ?? '');

  it('la etiqueta meta de index.html existe y no admite scripts ni estilos remotos o en línea de scripts', () => {
    expect(prod['default-src']).toEqual(["'self'"]);
    expect(prod['script-src']).toEqual(["'self'"]);
    expect(prod['object-src']).toEqual(["'none'"]);
  });

  it('coincide con src/_headers salvo las directivas que una meta no admite', () => {
    const expected = { ...headers };
    delete expected['frame-ancestors'];
    delete expected['upgrade-insecure-requests'];
    expect(prod).toEqual(expected);
  });

  it('la de producción no abre orígenes de desarrollo', () => {
    expect(metaCsp(file('src/index.html'))).not.toMatch(/127\.0\.0\.1|localhost/);
  });

  it('index.local.html solo añade el Supabase local y es igual en todo lo demás', () => {
    const local = file('src/index.local.html');
    const localCsp = directives(metaCsp(local));
    expect(localCsp['connect-src']).toEqual(expect.arrayContaining(['http://127.0.0.1:54421', 'ws://127.0.0.1:54421']));
    const { 'connect-src': lc, ...restLocal } = localCsp;
    const { 'connect-src': pc, ...restProd } = prod;
    expect(restLocal).toEqual(restProd);
    expect(lc.filter((v) => !v.includes('127.0.0.1'))).toEqual(pc);
    // El resto del documento, idéntico: sin la meta ni su comentario.
    const body = (html: string) => html.replace(/<!--[\s\S]*?-->/, '').replace(/<meta\s+http-equiv[^>]*\/>/, '');
    expect(body(local)).toEqual(body(file('src/index.html')));
  });
});
