/**
 * Compara versiones «1.2.3». Función pura. Una versión con sufijo («1.2.3-beta») va antes que la misma sin sufijo.
 * Si alguna no se entiende, no se considera nueva (no se avisa por error).
 */
const PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/;

export function parseVersion(text: string): { parts: [number, number, number]; pre: string | null } | null {
  const m = PATTERN.exec(text.trim());
  if (!m) return null;
  return { parts: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? null };
}

/** Negativo si `a` es menor que `b`, 0 si son iguales, positivo si es mayor. NaN si alguna no se entiende. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return NaN;
  for (let i = 0; i < 3; i++) {
    if (x.parts[i] !== y.parts[i]) return x.parts[i] - y.parts[i];
  }
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre < y.pre ? -1 : 1;
}

/** `remote` es una versión más nueva que `installed`. */
export function isNewerVersion(remote: string, installed: string): boolean {
  return compareVersions(remote, installed) > 0;
}
