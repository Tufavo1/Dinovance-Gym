import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PRIVACY_POLICY_VERSION } from './privacy-policy-version';

const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations');

/** Versiones de la ÚLTIMA definición de `_published_policy_versions()` en las migraciones numeradas (la que rige en la base). */
export function latestPublishedVersions(): string[] {
  const files = readdirSync(MIGRATIONS)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();
  let versions: string[] | null = null;
  for (const f of files) {
    const sql = readFileSync(join(MIGRATIONS, f), 'utf8');
    const m = /function public\._published_policy_versions\(\)[\s\S]*?array\[([^\]]*)\]/.exec(sql);
    if (m) versions = [...m[1].matchAll(/'(\d{4}-\d{2}-\d{2})'/g)].map((x) => x[1]);
  }
  return versions ?? [];
}

describe('sincronía de la versión de la política (cliente y base)', () => {
  it('la migración que define la lista cerrada existe y trae al menos una versión', () => {
    expect(latestPublishedVersions().length).toBeGreaterThan(0);
  });

  it('PRIVACY_POLICY_VERSION está en la lista de _published_policy_versions() de la última migración', () => {
    expect(latestPublishedVersions(), 'agrega la versión en una migración nueva junto con la constante').toContain(
      PRIVACY_POLICY_VERSION,
    );
  });
});
