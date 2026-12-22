import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const java = readFileSync(
  join(process.cwd(), 'android/app/src/main/java/cl/dinovance/gym/WorkoutForegroundService.java'),
  'utf8',
);

describe('VULN-009 notificación del entrenamiento: nada de salud en la pantalla bloqueada', () => {
  it('nunca usa VISIBILITY_PUBLIC (ni en la notificación ni en el canal)', () => {
    expect(java).not.toContain('VISIBILITY_PUBLIC');
  });

  it('la notificación y los canales son VISIBILITY_PRIVATE', () => {
    expect(java).toContain('NotificationCompat.VISIBILITY_PRIVATE');
    expect(java.match(/setLockscreenVisibility\(Notification\.VISIBILITY_PRIVATE\)/g)?.length).toBe(2);
  });

  it('ofrece una versión pública genérica (setPublicVersion) en las notificaciones que llevan el nombre', () => {
    expect(java.match(/setPublicVersion\(/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('la versión pública no incluye el nombre del ejercicio', () => {
    const start = java.indexOf('private Notification publicVersion');
    expect(start).toBeGreaterThan(-1);
    const body = java.slice(start, java.indexOf('\n    }\n', start));
    expect(body).not.toMatch(/\btitle\b/);
  });
});
