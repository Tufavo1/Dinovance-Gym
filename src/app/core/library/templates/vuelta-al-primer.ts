/**
 * Plantilla "Vuelta al Primer": la rutina de 5 días del dueño, transcrita tal cual (series, repeticiones, descanso,
 * RIR, drop sets y notas). TypeScript puro y determinista.
 *
 * - RPE se guarda como RIR (RPE = 10 - RIR): RPE 9 = RIR 1, RPE 8 = RIR 2, RPE 10 = RIR 0.
 * - "por pierna" no tiene campo propio en el modelo: se conserva en la nota ("Por pierna.").
 * - Los 4 ejercicios "(propio)" pasan al catálogo general; sus ids están en `NEW_CATALOG_IDS`.
 * - `templateToRoutine` reutiliza `toManualExercise` (el mismo camino del creador manual), así que lo que
 *   produce lo acepta `RoutineService.saveManual` y lo revisa `validatePlan`.
 */
import type { Exercise } from '../../models';
import { estimateMinutesFor } from '../../routine/estimate';
import { MAX_DROPS_PER_SESSION } from '../../prescription/set-plan';
import type { AthleteProfile } from '../../routine/athlete-profile';
import type { GeneratedExercise, GeneratedRoutine } from '../../routine/generator';
import { toManualExercise, MAX_NOTES_LENGTH } from '../../manual/manual-prescription';
import type { PlanItem } from '../../manual/manual-plan';

/** Ids de los ejercicios nuevos del catálogo general (migración 031 y la 027 ya existente). */
export const NEW_CATALOG_IDS = {
  safetyBarSquat: 'DV_Safety_Bar_Squat',
  wallBallThruster: 'DV_Wall_Ball_Thruster',
  footballBarPress: 'DV_Football_Bar_Overhead_Press',
  footballBarRow: 'DV_Football_Bar_Row',
} as const;

export interface TemplateExercise {
  exercise_id: string;
  /** Implemento o lugar indicado junto al ejercicio ("con la SSB", "en el abs mat"). */
  setup?: string;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  /** RIR objetivo [mín, máx]. Con RPE 9-10 = RIR 1-0. */
  rir: [number, number];
  /** Las repeticiones son por pierna. */
  per_leg?: boolean;
  /** Drop set: indicación original ("baja dos placas"). Ausente = sin drop. */
  drop?: string;
  note: string;
}

export interface TemplateDay {
  name: string;
  /** Duración aproximada que indicó el dueño. */
  minutes: number;
  exercises: TemplateExercise[];
}

export interface RoutineTemplate {
  id: string;
  name: string;
  goal: string;
  place: string;
  require_effort: boolean;
  days: TemplateDay[];
}

/** La plantilla convertida es una `GeneratedRoutine` (ya trae `require_effort?`). */
export type TemplateRoutine = GeneratedRoutine;

const I = NEW_CATALOG_IDS;

interface Spec {
  id: string;
  sets: number;
  reps: [number, number];
  rest: string;
  rir: [number, number];
  note: string;
  drop?: string;
  setup?: string;
  perLeg?: boolean;
}

const secs = (clock: string): number => {
  const [m, s] = clock.split(':').map(Number);
  return m * 60 + s;
};

const ex = (s: Spec): TemplateExercise => ({
  exercise_id: s.id,
  ...(s.setup ? { setup: s.setup } : {}),
  sets: s.sets,
  reps_min: s.reps[0],
  reps_max: s.reps[1],
  rest_seconds: secs(s.rest),
  rir: s.rir,
  ...(s.perLeg ? { per_leg: true } : {}),
  ...(s.drop ? { drop: s.drop } : {}),
  note: s.note,
});

export const VUELTA_AL_PRIMER: RoutineTemplate = {
  id: 'vuelta-al-primer',
  name: 'Vuelta al Primer',
  goal: 'ganar_musculo',
  place: 'otro_gimnasio',
  require_effort: true,
  days: [
    {
      name: 'Pecho y espalda',
      minutes: 80,
      exercises: [
        ex({
          id: 'Barbell_Bench_Press_-_Medium_Grip',
          sets: 4,
          reps: [8, 10],
          rest: '2:30',
          rir: [2, 2],
          note: 'Escápulas juntas y abajo, pies firmes. La barra baja a la línea del pezón y sube sin rebotar en el pecho.',
        }),
        ex({
          id: 'Weighted_Pull_Ups',
          sets: 4,
          reps: [6, 10],
          rest: '2:30',
          rir: [1, 2],
          note: 'Elige el lastre para llegar a 6 reps con RIR 2 en la primera serie. Cuando hagas 10 en todas las series, súbele 2,5 kg.',
        }),
        ex({
          id: 'Incline_Dumbbell_Press',
          sets: 3,
          reps: [10, 12],
          rest: '2:00',
          rir: [1, 1],
          note: 'Banca a 30°, no más, para que trabaje el pecho alto y no el hombro. Baja las mancuernas hasta sentir el estiramiento.',
        }),
        ex({
          id: 'Bent_Over_Barbell_Row',
          sets: 3,
          reps: [10, 12],
          rest: '2:00',
          rir: [1, 2],
          note: 'Torso a unos 45° y la espalda baja neutra. Lleva la barra al ombligo sin levantar el torso para ayudarte.',
        }),
        ex({
          id: 'Ring_Dips',
          sets: 3,
          reps: [10, 12],
          rest: '2:00',
          rir: [1, 1],
          drop: 'sácate el lastre y sigue hasta RIR 0-1',
          note: 'Torso inclinado adelante para cargar el pecho. Anillas pegadas al cuerpo y, si te molesta el hombro abajo, acorta el recorrido.',
        }),
        ex({
          id: 'V-Bar_Pulldown',
          sets: 3,
          reps: [12, 15],
          rest: '1:30',
          rir: [0, 1],
          drop: 'baja dos placas',
          note: 'Codos pegados, V al pecho alto y 2-3 s de subida. Si te sobra peso en el stack, haz la bajada más lenta antes de sumar reps.',
        }),
      ],
    },
    {
      name: 'Piernas A (cuádriceps) + core',
      minutes: 85,
      exercises: [
        ex({
          id: I.safetyBarSquat,
          setup: 'En la media jaula',
          sets: 4,
          reps: [8, 10],
          rest: '3:00',
          rir: [2, 2],
          note: 'Con la SSB el torso queda más vertical y trabaja más el cuádriceps. Baja hasta que el muslo pase la paralela si tu movilidad lo permite.',
        }),
        ex({
          id: 'Front_Barbell_Squat',
          sets: 3,
          reps: [8, 10],
          rest: '2:30',
          rir: [2, 2],
          note: 'Codos altos durante todo el movimiento. Usa 60-70% del peso de la SSB, porque llegas con el cuádriceps cansado.',
        }),
        ex({
          id: 'Dumbbell_Step_Ups',
          sets: 3,
          reps: [10, 12],
          perLeg: true,
          rest: '2:00',
          rir: [1, 1],
          note: 'Empuja solo con la pierna de arriba, sin impulsarte con la de abajo. Cajón a la altura de la rodilla.',
        }),
        ex({
          id: I.wallBallThruster,
          sets: 3,
          reps: [12, 15],
          rest: '1:30',
          rir: [1, 1],
          drop: '15 → 10 → 5 kg',
          note: 'Sentadilla completa y sube la pelota sobre la cabeza en un solo movimiento. Es un ejercicio de volumen metabólico, no de fuerza.',
        }),
        ex({
          id: 'Leg_Extensions',
          sets: 3,
          reps: [15, 20],
          rest: '1:00',
          rir: [0, 0],
          drop: 'baja dos placas',
          note: 'Solo si tu multifuncional tiene el módulo. Haz 1 s de pausa arriba. Si no tienes el módulo, sácalo y suma una serie al ejercicio 3.',
        }),
        ex({
          id: 'Standing_Barbell_Calf_Raise',
          setup: 'Con la SSB',
          sets: 4,
          reps: [12, 15],
          rest: '1:00',
          rir: [0, 1],
          note: 'Pon la punta del pie sobre un disco, haz 2 s de pausa abajo en estiramiento y 1 s arriba. Sin rebote.',
        }),
        ex({
          id: 'Crunches',
          setup: 'Con wall ball, en el abs mat',
          sets: 3,
          reps: [15, 20],
          rest: '1:00',
          rir: [1, 1],
          note: 'Wall ball de 5 kg contra el pecho. Enrolla la columna, sin tirar del cuello.',
        }),
      ],
    },
    {
      name: 'Hombros y brazos + core',
      minutes: 85,
      exercises: [
        ex({
          id: I.footballBarPress,
          sets: 4,
          reps: [8, 10],
          rest: '2:30',
          rir: [2, 2],
          note: 'Con agarre neutro cuidas más el hombro. Glúteos apretados para no arquear la espalda baja.',
        }),
        ex({
          id: 'Side_Lateral_Raise',
          sets: 4,
          reps: [12, 20],
          rest: '1:00',
          rir: [0, 1],
          drop: 'baja 2 kg las veces que puedas',
          note: 'Lleva el codo un poco delante del cuerpo y sube hasta la altura del hombro. Peso que puedas controlar en la bajada.',
        }),
        ex({
          id: 'Face_Pull',
          setup: 'Con la recta corta',
          sets: 3,
          reps: [15, 20],
          rest: '1:00',
          rir: [1, 1],
          note: 'Polea a la altura de la cara. Tira hacia la frente y abre los codos. Es para el deltoide posterior y la salud del hombro.',
        }),
        ex({
          id: 'Preacher_Curl',
          setup: 'Con la barra EZ en el arms blaster',
          sets: 4,
          reps: [10, 12],
          rest: '1:30',
          rir: [1, 1],
          note: 'Baja hasta casi extender el codo, sin bloquearlo. La parte de abajo es la que más estimula.',
        }),
        ex({
          id: 'EZ-Bar_Skullcrusher',
          sets: 3,
          reps: [10, 12],
          rest: '1:30',
          rir: [1, 1],
          note: 'Baja la barra detrás de la cabeza, no a la frente: estira más el tríceps largo. Codos fijos.',
        }),
        ex({
          id: 'Triceps_Pushdown_-_V-Bar_Attachment',
          setup: 'Con la V de tríceps',
          sets: 3,
          reps: [12, 15],
          rest: '1:00',
          rir: [0, 1],
          drop: 'baja dos placas',
          note: 'Codos pegados a los costados. Extiende completo y aprieta 1 s abajo.',
        }),
        ex({
          id: 'Standing_Biceps_Cable_Curl',
          setup: 'Con la recta corta',
          sets: 2,
          reps: [15, 20],
          rest: '1:00',
          rir: [0, 0],
          note: 'Serie de bombeo al final. Tensión constante, sin balancear el torso.',
        }),
        ex({
          id: 'Hanging_Leg_Raise',
          sets: 3,
          reps: [10, 15],
          rest: '1:00',
          rir: [1, 1],
          note: 'Enrolla la pelvis hacia arriba, no solo subas las piernas. Sin balanceo.',
        }),
      ],
    },
    {
      name: 'Espalda y pecho (volumen)',
      minutes: 80,
      exercises: [
        ex({
          id: I.footballBarRow,
          sets: 4,
          reps: [8, 12],
          rest: '2:00',
          rir: [1, 2],
          note: 'Con agarre neutro trabajas más los dorsales. Pausa de 1 s con la barra pegada al abdomen.',
        }),
        ex({
          id: 'Seated_Cable_Rows',
          setup: 'Con la V doble',
          sets: 3,
          reps: [12, 15],
          rest: '1:30',
          rir: [0, 1],
          drop: 'baja dos placas',
          note: 'Deja que los hombros se estiren hacia adelante en la vuelta y tira con los codos, no con las manos.',
        }),
        ex({
          id: 'Suspended_Row',
          setup: 'Con los pies en el cajón',
          sets: 3,
          reps: [12, 15],
          rest: '1:30',
          rir: [1, 1],
          note: 'Cuerpo rígido como una tabla. Mientras más horizontal quedes, más difícil es.',
        }),
        ex({
          id: 'Barbell_Incline_Bench_Press_-_Medium_Grip',
          sets: 3,
          reps: [8, 10],
          rest: '2:30',
          rir: [2, 2],
          note: 'Banca a 30°. Baja la barra a la clavícula baja y controla la bajada.',
        }),
        ex({
          id: 'Dumbbell_Flyes',
          sets: 3,
          reps: [12, 15],
          rest: '1:30',
          rir: [1, 1],
          drop: 'baja 2-4 kg',
          note: 'Codos un poco flexionados y fijos. Abre hasta sentir el estiramiento del pecho, sin llevar el hombro más allá.',
        }),
        ex({
          id: 'Bent-Arm_Dumbbell_Pullover',
          sets: 2,
          reps: [12, 15],
          rest: '1:30',
          rir: [1, 1],
          note: 'Cadera baja y costillas abajo. Lleva la mancuerna atrás solo hasta donde controles el movimiento.',
        }),
        // 4 subidas = 4 series de 1 repetición (RPE 8 = RIR 2).
        ex({
          id: 'Rope_Climb',
          sets: 4,
          reps: [1, 1],
          rest: '2:00',
          rir: [2, 2],
          note: 'Hazla al final y con agarre fresco. Si no llegas arriba, haz trepadas parciales o subidas solo con los brazos sentado en el suelo.',
        }),
      ],
    },
    {
      name: 'Posterior y glúteo + hombros, brazos y core',
      minutes: 90,
      exercises: [
        ex({
          id: 'Romanian_Deadlift',
          sets: 4,
          reps: [8, 10],
          rest: '3:00',
          rir: [2, 2],
          note: 'Lleva la cadera hacia atrás, rodillas apenas flexionadas y la barra pegada a las piernas. Baja hasta sentir el estiramiento del isquiotibial, no hasta tocar el suelo.',
        }),
        ex({
          id: 'Barbell_Hip_Thrust',
          setup: 'En el banco',
          sets: 4,
          reps: [10, 12],
          rest: '2:00',
          rir: [1, 1],
          note: 'Barbilla al pecho y pausa de 1 s arriba. Las espinillas quedan verticales arriba.',
        }),
        ex({
          id: 'Split_Squat_with_Dumbbells',
          setup: 'Con el pie de atrás en el cajón',
          sets: 3,
          reps: [10, 12],
          perLeg: true,
          rest: '2:00',
          rir: [1, 1],
          note: 'Torso un poco inclinado adelante para cargar más el glúteo. Empieza por la pierna más débil.',
        }),
        ex({
          id: 'Natural_Glute_Ham_Raise',
          setup: 'Con los pies trabados en la multifuncional',
          sets: 3,
          reps: [5, 8],
          rest: '2:00',
          rir: [1, 1],
          note: 'Lo que importa es la bajada lenta, de 3-5 s. Frena con las manos y vuelve a subir ayudándote. Quedarte en pocas reps es intencional.',
        }),
        ex({
          id: 'One-Arm_Kettlebell_Swings',
          setup: 'Con la de 10 kg',
          sets: 3,
          reps: [15, 20],
          rest: '1:30',
          rir: [2, 2],
          note: 'Es una bisagra explosiva de cadera, no una sentadilla. Con 10 kg te queda liviano: sirve como bombeo de glúteo y condición, no para fuerza.',
        }),
        ex({
          id: 'Arnold_Dumbbell_Press',
          sets: 3,
          reps: [10, 12],
          rest: '1:30',
          rir: [1, 1],
          drop: 'baja 2-4 kg',
          note: 'Gira las palmas mientras subes. Es la tercera sesión de hombro de la semana, así que no lo lleves al fallo técnico.',
        }),
        ex({
          id: 'Hammer_Curls',
          sets: 3,
          reps: [12, 15],
          rest: '1:00',
          rir: [1, 1],
          drop: 'baja 2-4 kg',
          note: 'Trabaja el braquial y el antebrazo. Codos fijos, sin balanceo.',
        }),
        ex({
          id: 'Standing_Dumbbell_Triceps_Extension',
          sets: 3,
          reps: [12, 15],
          rest: '1:00',
          rir: [1, 1],
          note: 'Una mancuerna con las dos manos. Baja bien atrás para estirar el tríceps largo.',
        }),
        ex({
          id: 'Barbell_Ab_Rollout',
          setup: 'Con discos redondos en la barra',
          sets: 3,
          reps: [8, 12],
          rest: '1:00',
          rir: [1, 1],
          note: 'Empieza de rodillas y avanza solo hasta donde no se arquee la espalda baja.',
        }),
      ],
    },
  ],
};

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Nota final de un ejercicio: implemento, "por pierna", nota del dueño e indicación del drop set. */
export function templateNote(t: TemplateExercise): string {
  const parts: string[] = [];
  if (t.setup) parts.push(`${upper(t.setup)}.`);
  if (t.per_leg) parts.push('Por pierna.');
  parts.push(t.note);
  if (t.drop) parts.push(`Drop: ${t.drop}.`);
  return parts.join(' ');
}

/** Drop sets por día de la plantilla (el tope del creador manual es `MAX_DROPS_PER_SESSION`). */
export const dropsPerDay = (template: RoutineTemplate): number[] =>
  template.days.map((d) => d.exercises.filter((e) => e.drop).length);

export const DROP_CAP = MAX_DROPS_PER_SESSION;

/**
 * Convierte la plantilla en una rutina lista para `saveManual`. Reutiliza `toManualExercise` (set_plan, drop,
 * rol y reglas) y fija el RIR de la plantilla. Los ejercicios que no estén en el catálogo se omiten y se
 * devuelven en `missing` (nunca se inventan).
 */
export function templateToRoutine(
  template: RoutineTemplate,
  catalogById: ReadonlyMap<string, Exercise>,
  p: AthleteProfile,
): { routine: TemplateRoutine; missing: string[] } {
  const missing: string[] = [];
  const byId = new Map(catalogById);
  const days = template.days.map((day, i) => {
    const exercises: GeneratedExercise[] = [];
    for (const t of day.exercises) {
      const exercise = catalogById.get(t.exercise_id);
      if (!exercise) {
        if (!missing.includes(t.exercise_id)) missing.push(t.exercise_id);
        continue;
      }
      const note = templateNote(t);
      const item: PlanItem = {
        exercise,
        sets: t.sets,
        reps_min: t.reps_min,
        reps_max: t.reps_max,
        rest_seconds: t.rest_seconds,
        notes: note.length > MAX_NOTES_LENGTH ? note.slice(0, MAX_NOTES_LENGTH) : note,
        rir: t.rir[0],
        drop: !!t.drop,
        recommended: { sets: t.sets, reps_min: t.reps_min, reps_max: t.reps_max, rest_seconds: t.rest_seconds },
      };
      const g = toManualExercise(item, p);
      // El rango completo de la plantilla (p. ej. RIR 1-2) en lugar del RIR fijo del creador manual.
      exercises.push({ ...g, rir_target: t.rir, rir_max: g.rir_min === null ? null : t.rir[1] });
    }
    return {
      day_index: i + 1,
      name: day.name,
      estimated_minutes: estimateMinutesFor(exercises, byId as Map<string, Exercise>),
      exercises,
    };
  });
  return {
    routine: {
      name: template.name,
      goal: template.goal,
      days_per_week: days.length,
      place: template.place,
      notes: [],
      days,
      require_effort: template.require_effort,
    },
    missing,
  };
}
