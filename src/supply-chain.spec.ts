import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const file = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('cadena de suministro (VULN-007, VULN-008, VULN-012)', () => {
  it('cada `uses:` de los workflows está fijado a un SHA de 40 caracteres', () => {
    for (const wf of ['ci.yml', 'codeql.yml', 'deploy.yml']) {
      const uses = [...file(`.github/workflows/${wf}`).matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)/gm)].map((m) => m[1]);
      expect(uses.length, wf).toBeGreaterThan(0);
      for (const u of uses) expect(u, `${wf}: ${u}`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
    }
  });

  it('Dependabot sigue cubriendo github-actions', () => {
    expect(file('.github/dependabot.yml')).toMatch(/package-ecosystem:\s*github-actions/);
  });

  it('las fotos del catálogo se piden a un commit fijo, no a la rama main', () => {
    for (const env of ['environment.ts', 'environment.prod.ts', 'environment.local.ts']) {
      const url = /exerciseImagesBaseUrl:\s*'([^']+)'/.exec(file(`src/environments/${env}`))?.[1] ?? '';
      expect(url, env).toMatch(/free-exercise-db\/[0-9a-f]{40}\//);
    }
  });

  it('plist está forzado a una versión sin GHSA-rwwr-mcmf-whxp (>= 5.0.1)', () => {
    const pkg = JSON.parse(file('package.json')) as { overrides?: Record<string, unknown> };
    expect(String(pkg.overrides?.['plist'] ?? '')).toMatch(/^\^?(?:[5-9]|\d{2,})\./);
  });

  it('CI audita también las dependencias de desarrollo y comprueba los SHA', () => {
    const ci = file('.github/workflows/ci.yml');
    expect(ci).toMatch(/npm audit --audit-level=high/);
    expect(ci).toContain('scripts/check-actions-pinned.mjs');
  });

  describe('workflows públicos (registros y artefactos los ve cualquiera)', () => {
    const wfs = ['ci.yml', 'codeql.yml', 'deploy.yml'];
    /** Bloques de job: [nombre, texto] */
    const jobs = (wf: string): [string, string][] => {
      const t = file(`.github/workflows/${wf}`);
      const body = t.slice(t.indexOf('\njobs:'));
      return body
        .split(/\n(?=  [\w-]+:\n)/)
        .slice(1)
        .map((b) => [b.trim().split(':')[0], b] as [string, string]);
    };

    it('ningún workflow usa pull_request_target', () => {
      for (const wf of wfs) expect(file(`.github/workflows/${wf}`), wf).not.toMatch(/pull_request_target/);
    });

    it('todo job declara permissions y timeout-minutes', () => {
      for (const wf of wfs) {
        const list = jobs(wf);
        expect(list.length, wf).toBeGreaterThan(0);
        for (const [name, text] of list) {
          expect(text, `${wf}:${name} permissions`).toMatch(/^ {4}permissions:/m);
          expect(text, `${wf}:${name} timeout`).toMatch(/^ {4}timeout-minutes:\s*\d+/m);
        }
      }
    });

    it('todo checkout usa persist-credentials: false', () => {
      for (const wf of wfs) {
        const t = file(`.github/workflows/${wf}`);
        const n = [...t.matchAll(/uses: actions\/checkout@/g)].length;
        const ok = [...t.matchAll(/persist-credentials:\s*false/g)].length;
        expect(n, wf).toBeGreaterThan(0);
        expect(ok, `${wf}: checkouts sin persist-credentials`).toBe(n);
      }
    });

    it('los artefactos se suben solo si falla y con retención de 7 días o menos', () => {
      for (const wf of wfs) {
        const t = file(`.github/workflows/${wf}`);
        for (const step of t.split(/\n(?= {6}- )/)) {
          if (!step.includes('actions/upload-artifact@')) continue;
          const m = [step];
          expect(m[0], `${wf}: artefacto sin if: failure()`).toMatch(/if:\s*failure\(\)/);
          const days = Number(/retention-days:\s*(\d+)/.exec(m[0])?.[1] ?? 99);
          expect(days, `${wf}: retención`).toBeLessThanOrEqual(7);
          expect(m[0], `${wf}: no debe subir el build`).not.toMatch(/path:\s*www/);
        }
      }
    });

    it('CI cancela corridas viejas de la misma rama y no despliega con secretos', () => {
      const ci = file('.github/workflows/ci.yml');
      expect(ci).toMatch(/concurrency:/);
      expect(ci).toMatch(/cancel-in-progress:/);
      expect(ci).not.toMatch(/\$\{\{\s*secrets\./);
    });

    it('el despliegue es solo desde main, sin cancelar uno en curso y con el entorno production', () => {
      const d = file('.github/workflows/deploy.yml');
      expect(d).toMatch(/github\.ref == 'refs\/heads\/main'/);
      expect(d).toMatch(/cancel-in-progress:\s*false/);
      expect(d).toMatch(/name:\s*production/);
    });

    it('el despliegue no imprime la salida cruda de las migraciones y enmascara el host', () => {
      const d = file('.github/workflows/deploy.yml');
      expect(d).toContain('::add-mask::');
      expect(d).not.toMatch(/^\s*scripts\/migrate\.sh\s*$/m);
    });

    it('CI corre las pruebas SQL en un Postgres desechable, sin secretos', () => {
      const ci = file('.github/workflows/ci.yml');
      expect(ci).toContain('scripts/test-db.sh');
      expect(ci).toContain('supabase/setup-cli');
    });

    it('CI revisa el build y la CSP', () => {
      const ci = file('.github/workflows/ci.yml');
      expect(ci).toContain('scripts/check-build.mjs');
      expect(ci).toContain('scripts/check-csp.mjs');
    });

    it('check-build recorre sin stat→read (carrera de archivos) y no sigue enlaces simbólicos', () => {
      const s = file('scripts/check-build.mjs');
      expect(s).not.toContain('statSync');
      expect(s).toContain('withFileTypes');
      expect(s).toContain('isSymbolicLink()');
      expect(s).toContain('isDirectory()');
      expect(s).toContain('isFile()');
    });

    it('Dependabot agrupa Capacitor y las acciones', () => {
      const d = file('.github/dependabot.yml');
      expect(d).toMatch(/capacitor:/);
      expect(d).toContain("'@capacitor/*'");
      expect(d).toMatch(/package-ecosystem:\s*github-actions[\s\S]*groups:/);
    });
  });
});
