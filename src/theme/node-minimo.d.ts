// Tipos mínimos de Node para leer tokens.scss desde contrast.spec.ts y las migraciones desde privacy-policy-version.spec.ts (el proyecto no usa @types/node).
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function readdirSync(path: string): string[];
}
declare module 'node:path' {
  export function join(...parts: string[]): string;
}
declare const process: { cwd(): string };
