/**
 * Protocolo de movilidad previo al entrenamiento (10-12 min), definido por el dueño y transcrito tal cual como datos.
 * No depende del catálogo de ejercicios. Todo es dinámico y controlado (RPE 3-4): no hay RIR ni drop sets.
 */

/** Zonas que pueden tener una lesión activa y que cargan algunos pasos. */
export type MobilityInjuryZone = 'hombro' | 'rodilla' | 'columna';

export interface MobilityStep {
  /** Número del ejercicio en el protocolo (1 a 16); los del bloque 7 usan 17 y 18. */
  n: number;
  name: string;
  dose: string;
  note: string;
  /** Zonas que carga el paso: con lesión activa en una de ellas se marca "solo sin dolor". */
  zones: MobilityInjuryZone[];
}

export interface MobilityBlockDef {
  id: string;
  title: string;
  /** Duración aproximada del bloque en minutos (texto del dueño entre paréntesis). */
  minutes: number;
  /** Texto de la duración como la escribió el dueño. */
  minutesLabel: string;
  steps: MobilityStep[];
}

export const MOBILITY_INTRO = {
  risk: 'Convertir la movilidad en un estiramiento largo y pasivo antes de entrenar. Los estiramientos estáticos largos (más de 60 segundos por músculo) justo antes de levantar pesado pueden bajar un poco la fuerza. Por eso todo aquí es dinámico y controlado.',
  recommendation:
    'Hazlo completo antes de cada sesión, en este orden: de lo general a lo específico, de arriba hacia abajo.',
  howToRead:
    'La intensidad es baja (RPE 3-4, sin fatiga). En movilidad no hay RIR ni drop sets, porque el objetivo es preparar las articulaciones, no cansar el músculo. Las reps son referencia: haz el recorrido que sea cómodo y amplíalo de a poco.',
} as const;

/** RPE de la movilidad (no hay RIR). */
export const MOBILITY_RPE: [number, number] = [3, 4];

const step = (n: number, name: string, dose: string, note: string, zones: MobilityInjuryZone[] = []): MobilityStep => ({
  n,
  name,
  dose,
  note,
  zones,
});

export const MOBILITY_BLOCKS: MobilityBlockDef[] = [
  {
    id: 'activacion',
    title: 'Activación general',
    minutes: 1.5,
    minutesLabel: '2 min',
    steps: [
      step(
        1,
        'Trote suave o jumping jacks',
        '60-90 s',
        'Solo para subir la temperatura. Debes poder hablar sin problema.',
        ['rodilla'],
      ),
    ],
  },
  {
    id: 'columna',
    title: 'Columna y cuello',
    minutes: 2,
    minutesLabel: '2 min',
    steps: [
      step(
        2,
        'Movilidad de cuello',
        '5 por dirección',
        'Sí y no lento, inclinaciones de oreja al hombro. Sin círculos completos rápidos.',
        ['columna'],
      ),
      step(
        3,
        'Gato-vaca (en cuatro apoyos)',
        '8 reps',
        'Redondea y arquea la espalda vértebra por vértebra, con la respiración.',
        ['columna'],
      ),
      step(
        4,
        'Rotación torácica en cuatro apoyos',
        '6 por lado',
        'Una mano detrás de la nuca y abre el codo hacia el techo, siguiéndolo con la mirada. La cadera no se mueve.',
        ['columna'],
      ),
    ],
  },
  {
    id: 'hombros',
    title: 'Hombros y manguito rotador',
    minutes: 3,
    minutesLabel: '3-4 min',
    steps: [
      step(
        5,
        'Círculos de brazos',
        '10 hacia adelante y 10 hacia atrás',
        'Empieza con círculos chicos y ve agrandándolos.',
        ['hombro'],
      ),
      step(
        6,
        'Retracción y protracción escapular (en la pared o en cuatro apoyos)',
        '10 reps',
        'Con los brazos estirados, junta y separa las escápulas. No se doblan los codos.',
        ['hombro'],
      ),
      step(
        7,
        'Rotación externa con banda o sin carga',
        '12-15 por lado',
        'Codo pegado al costado a 90°, gira el antebrazo hacia afuera. Es el ejercicio clave del manguito rotador: lento y sin dolor.',
        ['hombro'],
      ),
      step(
        8,
        'Pass-through con banda o palo',
        '10 reps',
        'Brazos estirados, pásalos de adelante hacia atrás por sobre la cabeza. Si te cuesta, abre más el agarre.',
        ['hombro'],
      ),
      step(
        9,
        'Wall slides (deslizamiento en la pared)',
        '10 reps',
        'Espalda, codos y dorso de las manos contra la pared, sube y baja en forma de Y. Si se te despega la espalda baja, baja menos.',
        ['hombro'],
      ),
    ],
  },
  {
    id: 'codos_munecas',
    title: 'Codos y muñecas',
    minutes: 1,
    minutesLabel: '1 min',
    steps: [
      step(
        10,
        'Círculos de muñecas y flexoextensión apoyada',
        '10 por dirección',
        'En cuatro apoyos, balancéate suave hacia adelante y atrás sobre las palmas. Clave antes de press, fondos y front squat.',
      ),
    ],
  },
  {
    id: 'cadera',
    title: 'Cadera',
    minutes: 1.5,
    minutesLabel: '2 min',
    steps: [
      step(
        11,
        'Balanceos de pierna',
        '10 adelante-atrás y 10 lateral por pierna',
        'Sujétate de la pared. La amplitud aumenta poco a poco, sin patear.',
      ),
      step(
        12,
        "Estocada con rotación (world's greatest stretch)",
        '4 por lado',
        'Estocada larga, codo hacia el tobillo de adelante y luego abre el brazo al techo. Moviliza cadera, isquiotibiales y columna torácica a la vez.',
        ['rodilla', 'columna'],
      ),
      step(
        13,
        'Rotaciones 90/90 de cadera (sentado en el suelo)',
        '6 por lado',
        'Con las dos piernas a 90°, gira las rodillas de un lado al otro sin usar las manos si puedes.',
        ['rodilla'],
      ),
    ],
  },
  {
    id: 'rodillas_tobillos',
    title: 'Rodillas y tobillos',
    minutes: 2,
    minutesLabel: '2 min',
    steps: [
      step(
        14,
        'Movilidad de tobillo en la pared',
        '10 por pie',
        'Pie a un palmo de la pared, lleva la rodilla a tocarla sin despegar el talón. Un tobillo rígido hace que la rodilla compense en la sentadilla.',
        ['rodilla'],
      ),
      step(
        15,
        'Sentadilla con pausa abajo (peso corporal)',
        '8 reps con 2-3 s abajo',
        'Rodillas siguiendo la línea de los pies. Si te sirve, abajo empuja las rodillas hacia afuera con los codos.',
        ['rodilla', 'columna'],
      ),
      step(
        16,
        'Puente de glúteo',
        '10 reps',
        'Activa los glúteos para que no compensen la rodilla ni la espalda baja en los ejercicios de pierna.',
        ['columna'],
      ),
    ],
  },
];

/** Bloque 7: específico del día. Los pasos 7, 9, 14 y 15 se repiten del protocolo general. */
export const SPECIFIC_UPPER = {
  title: 'Día de torso o empuje',
  repeat: [7, 9],
  extra: step(17, 'Flexiones lentas', '10 reps', 'Día de torso o empuje: agrega 10 flexiones lentas.', ['hombro']),
  minutes: 1.5,
} as const;

export const SPECIFIC_LOWER = {
  title: 'Día de pierna',
  repeat: [14, 15],
  extra: step(18, 'Sentadillas goblet livianas', '10 reps', 'Día de pierna: agrega 10 sentadillas goblet livianas.', [
    'rodilla',
    'columna',
  ]),
  minutes: 1.5,
} as const;

/** Series de aproximación antes del primer básico (porcentaje del peso de trabajo). */
export const APPROACH_SETS = {
  text: 'Antes del primer básico, haz 2-3 series de aproximación (50%, 70% y 85% del peso de trabajo).',
  percents: [50, 70, 85],
} as const;

export const MOBILITY_RULES: string[] = [
  'El dolor punzante o en la articulación significa detenerse o achicar el recorrido. Una tensión muscular suave sí es normal.',
  'Con lesión activa de hombro, rodilla o columna, esta rutina no reemplaza la indicación de un kinesiólogo.',
  'Los estiramientos estáticos largos se dejan para después del entrenamiento o para otro momento del día.',
];

export const MOBILITY_CONFIDENCE: string[] = [
  'Movilidad dinámica antes y estática después: alta. Es consenso en la literatura de calentamiento.',
  'Rotación externa para el manguito: alta como activación.',
  'Selección y orden de los ejercicios: media-alta. Es práctica habitual de entrenadores, no un protocolo único validado. Ajusta los bloques según lo que te cueste más.',
];

/** Referencias reales de `evidence/references.ts` sobre estiramiento estático vs dinámico antes de entrenar. */
export const MOBILITY_REFERENCE_IDS = ['behm2016-stretching', 'simic2013-static'];

/** Aviso de arriba cuando hay una lesión activa en hombro, rodilla o columna. */
export const KINESIOLOGIST_NOTICE = 'Esta rutina no reemplaza la indicación de tu kinesiólogo.';
