/**
 * Compatibilidad de una rutina compartida con quien la mira. TypeScript puro y determinista.
 *
 * No duplica reglas de seguridad: la salud, el embarazo y el equipo salen de `exerciseAvailability`, que a su vez
 * usa el núcleo compartido (`safety/validate.ts`, `equipment.ts`). Aquí solo se suman la comparación de nivel,
 * tiempo y datos del creador. Los textos son cortos y sin alarmismo; no sustituyen a un profesional.
 */
import { exerciseAvailability, type AvailabilityContext } from '../catalog/availability';
import { estimateMinutesFor } from '../routine/estimate';
import type { Exercise, HealthProfile, InjuryRecord, TrainingMode } from '../models';
import { BODY_AREA_OPTIONS } from '../models';
import { LEVEL_RANK } from '../routine/rules';
import type { SetSpec } from '../prescription/set-plan';
import { bandMidpoint } from './ranges';

/**
 * Datos del creador que ve quien mira la rutina (los produce el servidor; todo es opcional). La edad, el peso y la
 * estatura llegan en RANGOS de 5 ("30-34", "80-84", "170-174"): nunca el dato exacto. Un número suelto se acepta
 * por compatibilidad y se trata como valor exacto.
 */
export interface CreatorSnapshot {
  alias?: string;
  edad?: number | string;
  sexo?: string;
  peso_kg?: number | string;
  estatura_cm?: number | string;
  nivel?: string;
  objetivo?: string;
  dias?: number;
  lesiones?: { zona: string; estado: string }[];
  condiciones?: string[];
  /** Etapa que el creador decidió mostrar. Ausente = no la mostró. */
  embarazo?: 'no' | 'embarazada' | 'posparto';
}

export interface CompatItem {
  exercise_id: string;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  notes?: string | null;
  rir_min?: number | null;
  rir_target?: [number, number];
  set_plan?: SetSpec[];
}

export interface CompatRoutine {
  days: { day_index: number; name?: string; exercises: CompatItem[] }[];
}

export interface CompatViewer {
  profile: HealthProfile;
  injuries: InjuryRecord[];
  gear: string[];
  age?: number | null;
  gender?: string | null;
  weightKg?: number | null;
  trainingMode?: TrainingMode;
  /** Minutos que le caben a cada sesión; por defecto, los del perfil. */
  sessionMinutes?: number | null;
}

export type CompatVerdict = 'recomendable' | 'con_ajustes' | 'no_recomendable';
export type CompatReasonKind = 'seguridad' | 'nivel' | 'tiempo' | 'equipo' | 'diferencia';

export interface CompatReason {
  kind: CompatReasonKind;
  text: string;
}

export interface CompatBlocked {
  exerciseId: string;
  dayIndex: number;
  reason: string;
}

export interface CompatDifference {
  field: 'peso' | 'estatura' | 'edad' | 'nivel' | 'objetivo' | 'dias' | 'lesiones' | 'condiciones' | 'embarazo';
  creator: string;
  viewer: string;
  text: string;
}

export interface CompatibilityResult {
  verdict: CompatVerdict;
  reasons: CompatReason[];
  blocked: CompatBlocked[];
  missingGear: string[];
  differences: CompatDifference[];
}

/** Fracción de ejercicios bloqueados desde la cual la rutina deja de ser recomendable. */
export const BLOCKED_SHARE_LIMIT = 0.3;
/** Diferencia de peso corporal (fracción) desde la cual se comenta. */
const WEIGHT_GAP = 0.15;
const LEVEL_ES = ['principiante', 'intermedio', 'avanzado'];
const AREA_LABEL = new Map(BODY_AREA_OPTIONS.map((o) => [o.value, o.label.split(' / ')[0].toLowerCase()]));
const area = (c: string): string => AREA_LABEL.get(c) ?? c;
const rankOf = (level: string | null | undefined): number => LEVEL_RANK[level ?? ''] ?? 0;

/** Qué tan exigente es la rutina: 0 suave, 1 intermedia, 2 avanzada (RIR 0-1 y drop sets). */
function demandRank(routine: CompatRoutine): { rank: number; hardShare: number; drops: number } {
  let withRir = 0;
  let hard = 0;
  let drops = 0;
  for (const d of routine.days) {
    for (const e of d.exercises) {
      const rir = e.rir_target?.[0] ?? e.rir_min ?? null;
      if (rir !== null && !(e.reps_min === 1 && e.reps_max === 1)) {
        withRir++;
        if (rir <= 1) hard++;
      }
      drops += (e.set_plan ?? []).filter((s) => s.kind === 'drop').length;
    }
  }
  const hardShare = withRir ? hard / withRir : 0;
  const rank = hardShare >= 0.5 && drops >= 1 ? 2 : hardShare >= 0.3 ? 1 : 0;
  return { rank, hardShare, drops };
}

function compareDifferences(creator: CreatorSnapshot, v: CompatViewer, vRank: number): CompatDifference[] {
  const out: CompatDifference[] = [];
  const name = creator.alias ? creator.alias : 'Quien la creó';
  const vw = v.weightKg ?? null;
  // Con rangos se compara el punto medio: la diferencia es aproximada (el rango mide 5), por eso los textos dicen "unos".
  const creatorKg = bandMidpoint(creator.peso_kg);
  if (creatorKg && vw && Math.abs(creatorKg - vw) / vw > WEIGHT_GAP) {
    out.push({
      field: 'peso',
      creator: `${creator.peso_kg} kg`,
      viewer: `${vw} kg`,
      text: `${name} pesa unos ${creator.peso_kg} kg y tú ${vw} kg: sus cargas no sirven de referencia, parte con las tuyas.`,
    });
  }
  const creatorAge = bandMidpoint(creator.edad);
  if (creatorAge !== undefined && v.age !== null && v.age !== undefined && Math.abs(creatorAge - v.age) >= 15) {
    out.push({
      field: 'edad',
      creator: `${creator.edad} años`,
      viewer: `${v.age} años`,
      text: `Hay unos ${Math.round(Math.abs(creatorAge - v.age))} años de diferencia: la recuperación puede ser distinta.`,
    });
  }
  if (creator.nivel && rankOf(creator.nivel) !== vRank) {
    out.push({
      field: 'nivel',
      creator: creator.nivel,
      viewer: LEVEL_ES[vRank],
      text:
        rankOf(creator.nivel) > vRank
          ? `${name} entrena a nivel ${creator.nivel} y tú a nivel ${LEVEL_ES[vRank]}: conviene partir con menos series y más margen.`
          : `${name} entrena a nivel ${creator.nivel} y tú a nivel ${LEVEL_ES[vRank]}: puede quedarte corta.`,
    });
  }
  if (creator.objetivo && v.profile.goal && creator.objetivo !== v.profile.goal) {
    out.push({
      field: 'objetivo',
      creator: creator.objetivo,
      viewer: v.profile.goal,
      text: 'Su objetivo es distinto al tuyo: revisa que los rangos de repeticiones te sirvan.',
    });
  }
  if (creator.dias && v.profile.days_per_week && creator.dias !== v.profile.days_per_week) {
    out.push({
      field: 'dias',
      creator: `${creator.dias} días`,
      viewer: `${v.profile.days_per_week} días`,
      text: `La rutina es de ${creator.dias} días y tú entrenas ${v.profile.days_per_week} por semana.`,
    });
  }
  const mine = [...new Set(v.injuries.filter((i) => i.status === 'activa').map((i) => i.body_area))].sort();
  const theirs = [...new Set((creator.lesiones ?? []).filter((l) => l.estado === 'activa').map((l) => l.zona))].sort();
  const onlyMine = mine.filter((z) => !theirs.includes(z));
  if (onlyMine.length) {
    out.push({
      field: 'lesiones',
      creator: theirs.map(area).join(', ') || 'sin lesiones activas',
      viewer: mine.map(area).join(', '),
      text: `Tienes una lesión activa en ${onlyMine.map(area).join(' y ')} y quien la creó no: la rutina no la consideró.`,
    });
  }
  if (v.profile.has_medical_condition && !(creator.condiciones ?? []).length) {
    out.push({
      field: 'condiciones',
      creator: 'ninguna',
      viewer: 'con condición médica',
      text: 'Tienes una condición médica que la rutina no consideró. Consúltalo con tu profesional de salud.',
    });
  }
  const pregnant = v.profile.pregnancy_status === 'embarazada' || v.profile.pregnancy_status === 'posparto';
  if (pregnant && creator.embarazo !== v.profile.pregnancy_status) {
    out.push({
      field: 'embarazo',
      creator: creator.embarazo ?? 'no',
      viewer: v.profile.pregnancy_status,
      text:
        v.profile.pregnancy_status === 'posparto'
          ? 'Estás en posparto y la rutina no fue pensada para esta etapa: ajústala con tu profesional de salud.'
          : 'La rutina no fue pensada para embarazo.',
    });
  }
  return out;
}

export function assessCompatibility(args: {
  routine: CompatRoutine;
  creator?: CreatorSnapshot;
  viewer: CompatViewer;
  catalogById: ReadonlyMap<string, Exercise>;
}): CompatibilityResult {
  const { routine, creator, viewer, catalogById } = args;
  const reasons: CompatReason[] = [];
  const blocked: CompatBlocked[] = [];
  const missingGear = new Set<string>();
  const ctx: AvailabilityContext = {
    health: viewer.profile,
    injuries: viewer.injuries,
    age: viewer.age ?? null,
    gender: viewer.gender ?? null,
    gear: viewer.gear,
  };

  let total = 0;
  let fullyBlockedDay = false;
  for (const d of routine.days) {
    let blockedInDay = 0;
    for (const e of d.exercises) {
      const ex = catalogById.get(e.exercise_id);
      if (!ex) continue;
      total++;
      const a = exerciseAvailability(ex, ctx);
      for (const r of a.reasons) if (r.kind === 'equipo') for (const g of r.gear ?? []) missingGear.add(g);
      if (a.status === 'bloqueado') {
        blockedInDay++;
        blocked.push({ exerciseId: e.exercise_id, dayIndex: d.day_index, reason: a.reasons[0].text });
      }
    }
    if (d.exercises.length > 0 && blockedInDay === d.exercises.length) fullyBlockedDay = true;
  }

  let verdict: CompatVerdict = 'recomendable';
  const bump = (to: CompatVerdict) => {
    if (verdict === 'no_recomendable' || to === 'recomendable') return;
    verdict = to === 'no_recomendable' ? to : 'con_ajustes';
  };

  // Seguridad (salud, embarazo, condición).
  if (blocked.length) {
    const share = total ? blocked.length / total : 0;
    if (share > BLOCKED_SHARE_LIMIT || fullyBlockedDay) {
      bump('no_recomendable');
      reasons.push({
        kind: 'seguridad',
        text: fullyBlockedDay
          ? 'Hay un día completo con ejercicios que hoy no te convienen por tu salud. Mejor elige otra rutina.'
          : `${blocked.length} de ${total} ejercicios no te convienen por tu salud. Mejor elige otra rutina.`,
      });
    } else {
      bump('con_ajustes');
      reasons.push({
        kind: 'seguridad',
        text: `${blocked.length} ${blocked.length === 1 ? 'ejercicio no te conviene' : 'ejercicios no te convienen'} por tu salud: hay que cambiarlos por otros antes de usarla.`,
      });
    }
  }

  // Nivel.
  const vRank = rankOf(viewer.profile.experience);
  const demand = demandRank(routine);
  const creatorRank = creator?.nivel ? rankOf(creator.nivel) : 0;
  const required = Math.max(demand.rank, creatorRank);
  if (vRank < required) {
    bump('con_ajustes');
    const jargon =
      viewer.trainingMode === 'basico'
        ? 'series muy cerca del límite y series extra'
        : 'series con RIR 0-1 y drop sets';
    reasons.push({
      kind: 'nivel',
      text: `La rutina es de nivel ${LEVEL_ES[required]} (${jargon}) y tú estás en nivel ${LEVEL_ES[vRank]}: deja más margen en cada serie y parte con menos series.`,
    });
  }

  // Tiempo.
  const minutes = viewer.sessionMinutes ?? viewer.profile.session_minutes ?? null;
  if (minutes) {
    const longest = Math.max(
      0,
      ...routine.days.map((d) =>
        estimateMinutesFor(
          d.exercises.map((e) => ({ ...e, notes: e.notes ?? null })),
          catalogById as Map<string, Exercise>,
        ),
      ),
    );
    if (longest > minutes) {
      bump('con_ajustes');
      reasons.push({
        kind: 'tiempo',
        text: `El día más largo dura unos ${longest} min y tú tienes ${minutes}: se puede adaptar por tiempo quitando series de los ejercicios finales.`,
      });
    }
  }

  // Equipo.
  if (missingGear.size) {
    bump('con_ajustes');
    reasons.push({
      kind: 'equipo',
      text: `Te falta equipo en el lugar donde entrenas (${[...missingGear].sort().join(', ')}): se cambian esos ejercicios por equivalentes.`,
    });
  }

  const differences = creator ? compareDifferences(creator, viewer, vRank) : [];
  for (const dif of differences) reasons.push({ kind: 'diferencia', text: dif.text });

  return { verdict, reasons, blocked, missingGear: [...missingGear].sort(), differences };
}
