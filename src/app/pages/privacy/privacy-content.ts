/**
 * Texto de la pantalla /privacidad. La fuente es docs/POLITICA-PRIVACIDAD.md: si cambia el texto allá, se cambia aquí
 * (privacy.page.spec.ts compara ambos) y se sube `PRIVACY_POLICY_VERSION` para que las personas con cuenta lo acepten
 * de nuevo.
 */

/**
 * Correo de contacto de la política. PENDIENTE DEL DUEÑO: reemplazar por el correo real antes de publicar (y subir la
 * versión de la política si ya estaba publicada).
 */
export const CONTACT_EMAIL = '[correo de contacto que completa el dueño]';

/** Resumen que se ve primero (5 viñetas). */
export const PRIVACY_SUMMARY: readonly string[] = [
  'Guardamos lo necesario para armar tu rutina y seguir tu avance.',
  'Tus datos de salud solo se guardan si das tu permiso, y puedes retirarlo cuando quieras.',
  'Tus datos se usan para tu rutina y para analizar y mejorar la app. No se venden ni se usan para publicidad.',
  'Sin cuenta, tus respuestas no salen de este teléfono.',
  'Puedes descargar tus datos o borrar tu cuenta desde la app.',
];

/** Un punto de lista: `lead` va en negrita, antes de los dos puntos. */
export interface PolicyItem {
  lead?: string;
  /** Lo que va entre el lead y el texto (por defecto, dos puntos). */
  sep?: string;
  text: string;
}

/** Un párrafo o una lista. */
export type PolicyBlock = { p: string } | { items: readonly PolicyItem[] };

export interface PolicySection {
  title: string;
  blocks: readonly PolicyBlock[];
}

export const PRIVACY_SECTIONS: readonly PolicySection[] = [
  {
    title: 'Quién es responsable',
    blocks: [{ p: `Dinovance, responsable de la app Avanza. Contacto: ${CONTACT_EMAIL}.` }],
  },
  {
    title: 'Qué datos guardamos',
    blocks: [
      {
        items: [
          { lead: 'Cuenta', text: 'correo y contraseña protegida. Nunca vemos tu contraseña.' },
          { lead: 'Perfil', text: 'nivel, objetivo, días y lugar de entrenamiento, equipo.' },
          {
            lead: 'Datos de salud (solo con tu permiso)',
            text: 'lesiones, condiciones médicas, embarazo y notas que escribas.',
          },
          {
            lead: 'Entrenamientos',
            text: 'series, repeticiones, cargas, esfuerzo, descansos y tus evaluaciones.',
          },
          { lead: 'Fotos de tus ejercicios propios', sep: ',', text: 'si las agregas.' },
          {
            lead: 'En tu teléfono',
            text: 'la sesión, los entrenamientos pendientes sin conexión, el tema de la app y tu decisión sobre los avisos. No usamos cookies de publicidad ni rastreadores.',
          },
        ],
      },
    ],
  },
  {
    title: 'Para qué los usamos',
    blocks: [
      {
        items: [
          { text: 'Armar, validar y adaptar tu rutina de forma segura.' },
          { text: 'Mostrar tu progreso y sugerencias.' },
          { text: 'Analizar y mejorar la app.' },
        ],
      },
      {
        p: 'No vendemos tus datos, no los usamos para publicidad y no tomamos decisiones sobre ti fuera de tu rutina.',
      },
    ],
  },
  {
    title: 'Con quién se comparten',
    blocks: [
      {
        items: [
          { text: 'Con nadie para fines comerciales.' },
          { text: 'Con tu pareja, solo lo que tú decidas compartir en el modo pareja.' },
          {
            text: 'En la comunidad, solo lo que publiques: el nombre, la descripción y los días de la rutina los puede ver cualquier persona. Las notas de cada ejercicio no.',
          },
          {
            text: 'Con los proveedores técnicos que alojan la app y la base de datos, que solo los procesan para que funcione.',
          },
          {
            text: 'Al cargar imágenes de ejercicios y referencias científicas, tu teléfono se conecta a servicios públicos que pueden ver tu dirección IP. No les enviamos tus datos.',
          },
        ],
      },
    ],
  },
  {
    title: 'Cómo los protegemos',
    blocks: [
      { p: 'Conexión cifrada, acceso solo a tus propios datos, sesión cifrada en Android y registro de cambios.' },
    ],
  },
  {
    title: 'Cuánto tiempo',
    blocks: [
      {
        p: 'Mientras tengas tu cuenta. Al borrarla, tus datos se eliminan y las copias de seguridad desaparecen en un plazo breve.',
      },
    ],
  },
  {
    title: 'Tus derechos',
    blocks: [
      { p: 'Desde la app puedes:' },
      {
        items: [
          { text: 'Ver y corregir tus datos (Mis datos).' },
          { text: 'Descargar una copia (Exportar).' },
          { text: 'Retirar el permiso de datos de salud: se borran y la app te los vuelve a pedir para seguir.' },
          { text: 'Borrar tu cuenta y todo lo asociado.' },
        ],
      },
      { p: 'Para cualquier otra solicitud, escribe al contacto de arriba.' },
    ],
  },
  {
    title: 'Sin cuenta',
    blocks: [
      {
        p: 'En el modo sin cuenta, tus respuestas y entrenamientos quedan solo en la memoria del teléfono y se borran al cerrar la app. Nada se envía a nuestros servidores.',
      },
    ],
  },
  {
    title: 'Cambios',
    blocks: [{ p: 'Si esta política cambia, te lo avisaremos en la app para que la aceptes de nuevo.' }],
  },
];

/** Texto plano de una sección (sin formato), para compararlo con el documento fuente. */
export function flattenSection(s: PolicySection): string {
  return s.blocks
    .flatMap((b) => ('p' in b ? [b.p] : b.items.map((i) => (i.lead ? `${i.lead}${i.sep ?? ':'} ${i.text}` : i.text))))
    .join(' ');
}
