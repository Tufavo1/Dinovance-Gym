/**
 * Glosario de la app: cada término técnico con una explicación corta, pensada para quien nunca ha oído la palabra.
 * `simple` es la frase con palabras de todos los días (modo básico); `detail` amplía para quien quiere saber más.
 * TypeScript puro: lo usan el botón "¿Qué es esto?" (`app-explain`) y la página /glosario.
 */
export type GlossaryId =
  | 'rir'
  | 'rpe'
  | 'dropset'
  | 'rm'
  | 'porcentaje_rm'
  | 'aproximacion'
  | 'movilidad'
  | 'por_pierna'
  | 'descanso'
  | 'tempo'
  | 'serie'
  | 'repeticion'
  | 'autorizacion';

export interface GlossaryEntry {
  id: GlossaryId;
  /** Nombre del término tal como aparece en la app. */
  term: string;
  /** Cómo se dice con palabras simples (modo básico): reemplaza a la sigla. */
  plain: string;
  /** Una frase. */
  simple: string;
  /** Un párrafo para quien quiere más. */
  detail: string;
}

export const GLOSSARY: readonly GlossaryEntry[] = [
  {
    id: 'rir',
    term: 'RIR',
    plain: 'Repeticiones que te quedan',
    simple: 'Cuántas repeticiones te quedan en el tanque al terminar la serie.',
    detail:
      'RIR viene de "repeticiones en reserva". RIR 2 significa que pudiste hacer 2 repeticiones más con buena técnica. RIR 0 es el límite: no podías hacer otra. Entrenar con 1 a 3 de reserva rinde casi igual que llegar al límite y cansa mucho menos.',
  },
  {
    id: 'rpe',
    term: 'RPE',
    plain: 'Qué tan duro fue (1 a 10)',
    simple: 'Qué tan duro fue la serie, del 1 al 10.',
    detail:
      'RPE 10 es el máximo: no podías más. RPE 8 equivale a 2 repeticiones en reserva, y RPE 9 a 1. Es la misma idea que el RIR contada al revés: elige la escala que te resulte más natural en tu perfil.',
  },
  {
    id: 'dropset',
    term: 'Drop set',
    plain: 'Serie con bajada de peso',
    simple: 'Al terminar la serie, bajas el peso y sigues sin descansar.',
    detail:
      'Cuando ya no puedes más repeticiones con el peso de trabajo, lo reduces (por ejemplo, quitas una placa) y haces otra tanda enseguida. Es muy exigente: se usa pocas veces por sesión y solo en ejercicios seguros para eso.',
  },
  {
    id: 'rm',
    term: '1RM',
    plain: 'Tu máximo de una repetición',
    simple: 'El máximo peso que puedes levantar 1 vez con buena técnica.',
    detail:
      'Sirve de referencia para calcular cuánto peso usar. No hace falta probarlo: la app puede estimarlo con tus series, o puedes anotar uno que ya conozcas.',
  },
  {
    id: 'porcentaje_rm',
    term: '% de 1RM',
    plain: 'Porcentaje de tu máximo',
    simple: 'Qué parte de tu máximo estás usando: 70 % es el 70 % del peso que levantas 1 vez.',
    detail: 'Con 100 kg de 1RM, un 70 % son 70 kg. Entre 60 y 80 % es lo normal para series de 5 a 12 repeticiones.',
  },
  {
    id: 'aproximacion',
    term: 'Series de aproximación',
    plain: 'Series livianas de preparación',
    simple: 'Series livianas para preparar el cuerpo antes del peso de trabajo.',
    detail:
      'Se hacen antes del primer ejercicio fuerte, con pocas repeticiones: por ejemplo 50 %, 70 % y 85 % del peso de trabajo. Calientan el movimiento sin cansarte.',
  },
  {
    id: 'movilidad',
    term: 'Movilidad',
    plain: 'Calentamiento de articulaciones',
    simple: 'Movimientos suaves y controlados para preparar las articulaciones antes de entrenar.',
    detail:
      'Es un calentamiento activo de 10 a 12 minutos, de baja intensidad. No son estiramientos largos: esos se dejan para después de entrenar. Si algo te duele de forma punzante, detente o achica el recorrido.',
  },
  {
    id: 'por_pierna',
    term: 'Por pierna',
    plain: 'Las repeticiones son de cada lado',
    simple: 'Las repeticiones que ves se hacen con cada pierna por separado.',
    detail: '"10 por pierna" son 10 con la derecha y 10 con la izquierda: 20 en total.',
  },
  {
    id: 'descanso',
    term: 'Descanso',
    plain: 'Pausa entre series',
    simple: 'El tiempo que esperas entre una serie y la siguiente.',
    detail:
      'Descansar lo suficiente deja que repitas el peso con buena técnica. En ejercicios grandes, de 2 a 3 minutos. En los pequeños, 1 a 2.',
  },
  {
    id: 'tempo',
    term: 'Tempo',
    plain: 'Velocidad del movimiento',
    simple: 'Qué tan rápido o lento haces cada parte de la repetición.',
    detail: 'Un tempo de 3 segundos al bajar significa controlar el descenso en vez de dejar caer el peso.',
  },
  {
    id: 'serie',
    term: 'Serie',
    plain: 'Una tanda de repeticiones',
    simple: 'Un grupo de repeticiones seguidas, sin parar.',
    detail: '3 series de 10 son tres tandas de 10 repeticiones, con descanso entre ellas.',
  },
  {
    id: 'repeticion',
    term: 'Repetición',
    plain: 'Una vez el movimiento',
    simple: 'Una vez completo el movimiento: bajar y subir.',
    detail: 'Se cuentan dentro de cada serie.',
  },
  {
    id: 'autorizacion',
    term: 'Autorización de tu profesional',
    plain: 'Permiso de tu entrenador o médico',
    simple:
      'Tu entrenador, médico o kinesiólogo te dijo que puedes hacer este ejercicio aunque tu perfil lo desaconseje.',
    detail:
      'La app avisa con prudencia cuando una lesión o condición hace que un ejercicio no sea buena idea. Si un profesional que te conoce lo autorizó, puedes marcarlo: queda registrado, es responsabilidad tuya y lo puedes retirar cuando quieras.',
  },
];

const BY_ID = new Map(GLOSSARY.map((g) => [g.id, g]));

export const glossaryEntry = (id: GlossaryId): GlossaryEntry => BY_ID.get(id)!;
