import { version } from '../../../package.json';
import releaseNotes from '../../release-notes.json';

/** Versión de esta compilación: sale de package.json al compilar, no se escribe a mano. */
export const APP_VERSION: string = version;

/** Novedades de cada versión (src/release-notes.json), frases cortas sin símbolos. */
export const RELEASE_NOTES: Readonly<Record<string, readonly string[]>> = releaseNotes;

/** Novedades de la versión instalada. */
export const APP_NOTES: readonly string[] = RELEASE_NOTES[APP_VERSION] ?? [];

/** Dónde se publica la versión actual del sitio (PWA y APK la leen de aquí). */
export const VERSION_URL = 'https://avanza.dinovance.cl/version.json';
/** Descarga de la APK nueva. */
export const RELEASES_URL = 'https://github.com/Tufavo1/Dinovance-Gym/releases/latest';
