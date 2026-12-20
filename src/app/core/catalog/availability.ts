/**
 * Disponibilidad de un ejercicio para una persona: ÚNICO punto de verdad para mostrar el catálogo completo
 * con el motivo de cada restricción. TypeScript puro y determinista.
 *
 * Reutiliza, sin copiarlas, las mismas reglas que filtran el generador:
 *  - nivel y pausa: `buildAthleteProfile` (`maxRank`) y `LEVEL_RANK`;
 *  - equipo: `availableGear` + `gearFor` (con el ajuste `adapt` de máquinas especiales);
 *  - salud: `exerciseBlockReasons` (lesión, embarazo, posparto, condición, 60+) y `injuryBlocks`;
 *  - contraindicaciones manuales del catálogo.
 *
 * Política: nivel y equipo son 'aviso' (el ejercicio se ve y se puede agregar a mano, sabiendo el motivo);
 * salud, embarazo y condición son 'bloqueado' (se ve, pero no se puede agregar), salvo que la persona tenga una
 * autorización activa de su profesional para ese ejercicio (`clearances`): entonces es 'aviso' con el motivo original. El generador automático NO usa
 * esto: sigue usando solo lo disponible (`allowedExerciseIds`).
 */
import { ALL_GEAR, availableGear, gearFor, isPullUp } from '../equipment';
import type { AreaMuscle, Exercise, ExerciseContraindication, HealthProfile, InjuryRecord } from '../models';
import { BODY_AREA_OPTIONS } from '../models';
import { buildAthleteProfile, type AthleteProfile } from '../routine/athlete-profile';
import { adapt } from '../routine/generator';
import { LEVEL_RANK } from '../routine/rules';
import { exerciseBlockReasons, type SafetyContext } from '../safety/validate';
import { injuryBlocks } from '../safety/contraindications';

export type AvailabilityStatus = 'disponible' | 'aviso' | 'bloqueado';
export type AvailabilityReasonKind = 'nivel' | 'equipo' | 'salud' | 'embarazo' | 'otro';

export interface AvailabilityReason {
  kind: AvailabilityReasonKind;
  /** Texto corto para mostrar junto al ejercicio. */
  text: string;
  /** Explicación un poco más larga (opcional). */
  detail?: string;
  /** Solo en 'equipo': códigos de los implementos que faltan. */
  gear?: string[];
}

export interface ExerciseAvailability {
  status: AvailabilityStatus;
  reasons: AvailabilityReason[];
}

export interface AvailabilityContext {
  health: HealthProfile;
  injuries: InjuryRecord[];
  age: number | null;
  gender?: string | null;
  /** Equipo marcado en el lugar de entrenamiento. */
  gear: string[];
  /** Tabla zona -> músculos (la misma que usa el generador). Por defecto, la de referencia. */
  areaMuscles?: AreaMuscle[];
  exerciseContraindications?: ExerciseContraindication[];
  /** Ejercicios que la persona marcó como "no me gusta". */
  avoid?: string[];
  /** Ejercicios con autorización activa de su profesional (`ExerciseClearanceService.list`). */
  clearances?: ReadonlySet<string>;
}

const LEVEL_ES: Record<number, string> = { 0: 'principiante', 1: 'intermedio', 2: 'avanzado' };
const GEAR_LABEL = new Map(ALL_GEAR.map((g) => [g.value, g.label.replace(/\s*\(.*\)\s*$/, '').toLowerCase()]));
const AREA_LABEL = new Map(BODY_AREA_OPTIONS.map((o) => [o.value, o.label.split(' / ')[0].toLowerCase()]));

const gearName = (code: string): string => GEAR_LABEL.get(code) ?? code;
const areaName = (code: string): string => AREA_LABEL.get(code) ?? code;

/** Por qué el nivel máximo permitido quedó por debajo de lo que pide el ejercicio. */
function levelCause(p: AthleteProfile): string {
  if (p.pregnant) return 'estás embarazada';
  if (p.goals.includes('retomar')) return 'estás en modo retomar';
  if (p.longLayoff) return 'llevas más de 6 meses sin entrenar';
  if (p.midLayoff) return 'llevas entre 1 y 6 meses sin entrenar';
  if (p.cautious) return 'tu perfil pide más cuidado';
  return `tu experiencia es ${LEVEL_ES[p.rank] ?? 'principiante'}`;
}

function levelReason(ex: Exercise, p: AthleteProfile): AvailabilityReason | null {
  const rank = LEVEL_RANK[ex.level ?? 'intermediate'] ?? 1;
  if (rank <= p.maxRank) return null;
  const cause = levelCause(p);
  return {
    kind: 'nivel',
    text: `Nivel ${LEVEL_ES[rank] ?? 'intermedio'}: ${cause}`,
    detail: `Este ejercicio es de nivel ${LEVEL_ES[rank] ?? 'intermedio'} y hoy se recomiendan hasta los de nivel ${LEVEL_ES[p.maxRank] ?? 'principiante'}.`,
  };
}

function gearReason(raw: Exercise, ex: Exercise, gear: Set<string>, p: AthleteProfile): AvailabilityReason | null {
  const need = gearFor(ex, gear, p.maxRank);
  if (need === null) {
    if (isPullUp(raw.name)) {
      return {
        kind: 'nivel',
        text: 'La dominada completa es de nivel intermedio: empieza con la máquina asistida',
      };
    }
    return { kind: 'equipo', text: 'Pide un implemento que la app no puede confirmar' };
  }
  const missing = need.filter((g) => !gear.has(g));
  if (missing.length === 0) return null;
  return { kind: 'equipo', text: `Falta: ${missing.map(gearName).join(', ')}`, gear: missing };
}

function healthReasons(raw: Exercise, ctx: AvailabilityContext, p: AthleteProfile): AvailabilityReason[] {
  const out: AvailabilityReason[] = [];
  const safety: SafetyContext = {
    injuries: ctx.injuries,
    pregnancy_status: ctx.health.pregnancy_status,
    has_medical_condition: ctx.health.has_medical_condition,
    age: ctx.age,
    equipment: ctx.gear,
    level: Math.min(2, p.rank) as 0 | 1 | 2,
    exercise_contraindications: (ctx.exerciseContraindications ?? []).filter((c) => c.exercise_id === raw.id),
  };
  const areas = new Set<string>();
  for (const i of ctx.injuries.filter((x) => x.status === 'activa')) {
    if (injuryBlocks(raw, [i], ctx.areaMuscles)) areas.add(i.body_area);
  }
  for (const c of safety.exercise_contraindications ?? []) {
    // Mismas reglas del generador: 'evitar' vale con cualquier lesión registrada; 'precaucion', solo con una activa.
    if (c.severity === 'evitar' && p.allInjuryAreas.has(c.body_area)) areas.add(c.body_area);
    if (c.severity === 'precaucion' && p.activeInjuryAreas.has(c.body_area)) areas.add(c.body_area);
  }
  if (areas.size) {
    const names = [...areas].sort().map(areaName).join(' y ');
    out.push({
      kind: 'salud',
      text: `No recomendado por tu lesión de ${names}`,
      detail: 'Este ejercicio carga esa zona. Consulta con tu profesional de salud antes de usarlo.',
    });
  }
  for (const r of exerciseBlockReasons(raw, { ...safety, injuries: [] })) {
    if (r.code === 'CONTRA_EMBARAZO') {
      out.push({ kind: 'embarazo', text: 'No recomendado durante el embarazo', detail: r.message });
    } else if (r.code === 'CONTRA_CONDICION') {
      out.push({ kind: 'salud', text: 'No recomendado por tu condición de salud', detail: r.message });
    }
  }
  return out;
}

/**
 * Estado de un ejercicio para esta persona. 'bloqueado' si lo bloquea la salud; 'aviso' si solo hay motivos de
 * nivel, equipo u otros; 'disponible' si el generador lo podría proponer.
 */
export function exerciseAvailability(ex: Exercise, ctx: AvailabilityContext): ExerciseAvailability {
  const p = buildAthleteProfile(ctx.health, ctx.injuries, ctx.age, ctx.gender ?? null);
  const gear = availableGear(ctx.gear);
  const { ex: adapted } = adapt(ex, gear);

  const health = healthReasons(ex, ctx, p);
  const soft: AvailabilityReason[] = [];
  const level = levelReason(adapted, p);
  if (level) soft.push(level);
  const equip = gearReason(ex, adapted, gear, p);
  if (equip && !(equip.kind === 'nivel' && level)) soft.push(equip);
  if ((ctx.avoid ?? []).includes(ex.id)) soft.push({ kind: 'otro', text: 'Lo marcaste como "no me gusta"' });

  // Una autorización activa de su profesional levanta el bloqueo por salud (solo en el creador manual: el generador
  // no usa esto). El motivo original se conserva en el detalle.
  if (health.length && ctx.clearances?.has(ex.id)) {
    const authorized: AvailabilityReason = {
      kind: 'salud',
      text: 'Autorizado por tu profesional',
      detail: `Tu profesional lo autorizó. Motivo original: ${health.map((h) => h.text).join(', ')}.`,
    };
    return { status: 'aviso', reasons: [authorized, ...soft] };
  }

  const reasons = [...health, ...soft];
  const status: AvailabilityStatus = health.length ? 'bloqueado' : soft.length ? 'aviso' : 'disponible';
  return { status, reasons };
}
