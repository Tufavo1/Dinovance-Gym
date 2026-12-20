import type { Exercise, Option } from './models';

export interface GearOption extends Option {
  group: string;
}

/** Equipamiento que la persona puede tener disponible en un lugar. */
export const GEAR_OPTIONS: GearOption[] = [
  { value: 'barra', label: 'Barra olímpica y discos', group: 'Pesas libres' },
  { value: 'mancuernas', label: 'Mancuernas', group: 'Pesas libres' },
  { value: 'barra_ez', label: 'Barra EZ (curl)', group: 'Pesas libres' },
  { value: 'kettlebells', label: 'Kettlebells (pesas rusas)', group: 'Pesas libres' },
  { value: 'banco', label: 'Banco (plano o inclinable)', group: 'Pesas libres' },
  { value: 'rack', label: 'Rack o jaula de sentadillas', group: 'Pesas libres' },
  { value: 'plataforma', label: 'Plataforma de halterofilia y discos bumper', group: 'Pesas libres' },
  { value: 'barra_romana', label: 'Barra romana / multiagarre (football bar)', group: 'Pesas libres' },
  { value: 'arms_blaster', label: 'Arms blaster (curl)', group: 'Pesas libres' },
  { value: 'smith', label: 'Máquina Smith', group: 'Máquinas y cardio' },
  { value: 'poleas', label: 'Poleas / cables', group: 'Máquinas y cardio' },
  {
    value: 'maquinas',
    label: 'Máquinas guiadas (prensa, jalón, extensión, etc.)',
    group: 'Máquinas y cardio',
  },
  {
    value: 'cardio',
    label: 'Máquinas de cardio (trotadora, bicicleta, elíptica)',
    group: 'Máquinas y cardio',
  },
  { value: 'hip_thrust', label: 'Máquina de hip thrust (glúteos)', group: 'Máquinas y cardio' },
  { value: 'dominadas_asistidas', label: 'Dominadas / fondos asistidos', group: 'Máquinas y cardio' },
  { value: 'multifuncional', label: 'Estación multifuncional', group: 'Máquinas y cardio' },
  { value: 'barra_dominadas', label: 'Barra de dominadas', group: 'Calistenia' },
  { value: 'paralelas', label: 'Paralelas / barras de fondos', group: 'Calistenia' },
  { value: 'bandas', label: 'Bandas elásticas', group: 'Accesorios' },
  { value: 'pelota', label: 'Pelota de pilates (fitball)', group: 'Accesorios' },
  { value: 'balon_medicinal', label: 'Balón medicinal', group: 'Accesorios' },
  { value: 'foam_roller', label: 'Rodillo de espuma', group: 'Accesorios' },
  { value: 'abs_mat', label: 'Colchoneta abdominal (abs mat)', group: 'Accesorios' },
  {
    value: 'accesorios_polea',
    label: 'Accesorios de polea (V, barra recta corta, V doble, cuerda)',
    group: 'Máquinas y cardio',
  },
];

/**
 * Implementos adicionales que aparecen en el dataset de ejercicios. Cada uno se reconoce por el
 * nombre del ejercicio: si lo marcas, se desbloquean esos ejercicios; si no, nunca se recomiendan.
 * En la pantalla solo se ofrecen los que el dataset cargado realmente usa.
 */
export const EXTRA_GEAR: (GearOption & { match: RegExp })[] = [
  { value: 'cadenas', label: 'Cadenas para barra', group: 'Más implementos', match: /chains?\b/ },
  { value: 'cajon', label: 'Cajón o plataforma (box)', group: 'Más implementos', match: /\bbox(es)?\b/ },
  { value: 'bosu', label: 'Bosu / tabla de equilibrio', group: 'Más implementos', match: /bosu|balance board/ },
  { value: 'barra_trampa', label: 'Barra hexagonal (trap bar)', group: 'Más implementos', match: /trap bar/ },
  { value: 'barra_seguridad', label: 'Barra de seguridad (safety bar)', group: 'Más implementos', match: /safety bar/ },
  { value: 'trineo', label: 'Trineo o rickshaw', group: 'Más implementos', match: /\bsled|rickshaw/ },
  { value: 'rueda_abdominal', label: 'Rueda abdominal', group: 'Más implementos', match: /ab roller|ab wheel/ },
  {
    value: 'anillas',
    label: 'Anillas o TRX (suspensión)',
    group: 'Más implementos',
    match: /suspended|ring dips?|ring rows?/,
  },
  {
    value: 'strongman',
    label: 'Strongman (yugo, neumático, piedras, tronco, farmer, jammer)',
    group: 'Más implementos',
    match: /axle|atlas|\blog\b|yoke|\btires?\b|stones?\b|farmer|jammer|conan/,
  },
  { value: 'cuerda_trepar', label: 'Cuerda para trepar', group: 'Más implementos', match: /rope climb/ },
];

/** Implementos extra que el dataset usa, con cuántos ejercicios desbloquea cada uno. */
export function gearCounts(exercises: Exercise[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const ex of exercises) for (const g of requiredGear(ex) ?? []) out.set(g, (out.get(g) ?? 0) + 1);
  return out;
}

/** Prefijo del código de un implemento propio: `propio:<uuid>` (migración 030). */
export const OWN_GEAR_PREFIX = 'propio:';
export const OWN_GEAR_GROUP = 'Mis implementos';
export const EXTRA_GEAR_GROUP = 'Más implementos';

const OWN_GEAR_CODE = /^propio:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** ¿Es el código de un implemento propio (`propio:<uuid>`)? */
export const isOwnGearCode = (code: string): boolean => OWN_GEAR_CODE.test(code);

/** Un grupo de implementos con cuántos ejercicios del catálogo cargado exige cada uno (0 si ninguno). */
export interface GearGroupView {
  name: string;
  items: (GearOption & { count: number })[];
}

/**
 * TODOS los grupos de implementos para la pantalla de equipo, aunque el catálogo cargado no los use: lo básico,
 * "Más implementos" completo y "Mis implementos" (los de la persona; el grupo va siempre, aunque esté vacío, para
 * poder agregar uno). `counts` sale de `gearCounts`; `count` = 0 se muestra como "0 ejercicios". Función pura.
 */
export function gearGroupsFor(counts: ReadonlyMap<string, number>, ownGear: readonly GearOption[]): GearGroupView[] {
  const withCount = (g: GearOption) => ({ ...g, count: counts.get(g.value) ?? 0 });
  const groups: GearGroupView[] = GEAR_GROUPS.map((g) => ({ name: g.name, items: g.items.map(withCount) }));
  groups.push({
    name: EXTRA_GEAR_GROUP,
    items: EXTRA_GEAR.map((g) => withCount({ value: g.value, label: g.label, group: g.group })),
  });
  groups.push({ name: OWN_GEAR_GROUP, items: ownGear.map(withCount) });
  return groups;
}

export const GEAR_GROUPS = ['Pesas libres', 'Máquinas y cardio', 'Calistenia', 'Accesorios'].map((name) => ({
  name,
  items: GEAR_OPTIONS.filter((g) => g.group === name),
}));

/** Todo lo que se puede marcar: lo básico más los implementos extra del dataset. */
export const ALL_GEAR: GearOption[] = [...GEAR_OPTIONS, ...EXTRA_GEAR];

/**
 * Smart Fit no publica un listado de máquinas (su web solo muestra zonas: cardio, peso integrado,
 * peso libre). Este equipo lo confirmó el dueño del proyecto: trotadora con inclinación, escaladora,
 * spinning, máquinas de bíceps/tríceps, mancuernas, Smith, semi jaula, barras olímpicas, banca plana
 * e inclinable, poleas, dominadas asistidas, multifuncional, hip thrust y prensas de piernas.
 * NO se asume plataforma de halterofilia, kettlebells ni accesorios.
 */
const SMARTFIT_PRESET = [
  'barra',
  'mancuernas',
  'banco',
  'rack',
  'smith',
  'poleas',
  'maquinas',
  'cardio',
  'hip_thrust',
  'dominadas_asistidas',
  'multifuncional',
  'barra_dominadas',
];
const GYM_PRESET = ['barra', 'mancuernas', 'banco', 'rack', 'smith', 'poleas', 'maquinas', 'cardio'];

export const PLACE_PRESETS: Record<string, string[]> = {
  smartfit: SMARTFIT_PRESET,
  otro_gimnasio: GYM_PRESET,
  plaza: [],
  casa: [],
};

export const CALISTHENICS_GEAR = ['barra_dominadas', 'paralelas', 'bandas'];

/**
 * Equipo que exige un ejercicio del dataset. Devuelve null si no se puede saber
 * (equipo "other": trineos, piedras Atlas, etc.), y ese ejercicio no se recomienda.
 * El dataset solo trae categorías gruesas, así que se afina por el nombre.
 */
/**
 * Movimientos que necesitan implementos que ni siquiera ofrecemos marcar (cadenas, cajones,
 * trineos, piedras, barras especiales, etc.). Se descartan para no recomendar algo inviable.
 */
const EXOTIC = /zercher|car driver|speed |\bcar\b|kneeling squat/;

export function requiredGear(ex: Exercise): string[] | null {
  // Un ejercicio propio que exige implementos propios solo es elegible donde esos implementos estén marcados: el
  // implemento propio define el equipo (reemplaza el equipo grueso y las pistas del nombre).
  if (ex.owner_id) {
    const own = (ex.required_gear ?? []).filter(isOwnGearCode);
    if (own.length > 0) return own;
  }
  const name = ex.name.toLowerCase();
  if (EXOTIC.test(name)) return null;
  const need = new Set<string>();
  const extras = EXTRA_GEAR.filter((x) => x.match.test(name));
  for (const x of extras) need.add(x.value);
  if (/\bpins?\b/.test(name)) need.add('rack');
  if (/hanging bar/.test(name)) need.add('barra_dominadas');
  // Ejercicios con un disco como única carga ("Front Plate Raise", "Plate Twist"): exigen discos. No hay un implemento
  // aparte: 'barra' ("Barra olímpica y discos") ya cuenta los discos, así que quien tiene barra los conserva y quien
  // solo tiene mancuernas o bandas no los ve.
  if (/\bplates?\b/.test(name)) need.add('barra');

  let unknownEquipment = false;
  switch (ex.equipment) {
    case 'barbell':
      need.add('barra');
      break;
    case 'dumbbell':
      need.add('mancuernas');
      break;
    case 'cable':
      need.add('poleas');
      break;
    case 'machine':
      need.add(ex.category === 'cardio' ? 'cardio' : 'maquinas');
      break;
    case 'kettlebells':
      need.add('kettlebells');
      break;
    case 'bands':
      need.add('bandas');
      break;
    case 'e-z curl bar':
      need.add('barra_ez');
      break;
    case 'exercise ball':
      need.add('pelota');
      break;
    case 'medicine ball':
      need.add('balon_medicinal');
      break;
    case 'foam roll':
      need.add('foam_roller');
      break;
    case 'body only':
    case null:
    case '':
      break;
    default:
      // "other" y valores desconocidos: se afinan por nombre más abajo; si no queda nada, se descartan.
      unknownEquipment = true;
  }

  if (/\bbands?\b/.test(name)) need.add('bandas');
  if (/inverted row/.test(name)) need.add('barra_dominadas');

  const isSmith = name.includes('smith');
  if (isSmith) {
    need.delete('maquinas');
    need.delete('barra');
    need.add('smith');
  }

  const weighted = ex.equipment === 'barbell' || ex.equipment === 'dumbbell' || isSmith;
  if (weighted && /bench|incline|decline/.test(name) && !/bench dip|bench jump|bench sprint/.test(name)) {
    need.add('banco');
  }

  if (ex.equipment === 'barbell' && /squat/.test(name) && !/goblet|split/.test(name)) {
    need.add('rack');
  }

  if (!ex.equipment || ex.equipment === 'body only' || unknownEquipment) {
    if (/pull-?up|chin-?up/.test(name) || (unknownEquipment && /weighted pull ?ups?|\bchins?\b|muscle up/.test(name))) {
      need.add('barra_dominadas');
    } else if (/bench dip/.test(name)) need.add('banco');
    else if (/\bdips?\b/.test(name) && !/ring dips?/.test(name)) need.add('paralelas');
    if (/rope climb/.test(name)) need.add('cuerda_trepar');
  }
  if (unknownEquipment && /hyperextension/.test(name)) need.add('maquinas');

  if (ex.category === 'olympic weightlifting') need.add('plataforma');

  // Equipo adicional declarado en la ficha curada (por ejemplo, un banco para la plancha Copenhague). Los códigos
  // `propio:` solo valen en ejercicios propios (arriba): en el catálogo global se ignoran.
  for (const g of ex.required_gear ?? []) if (!isOwnGearCode(g)) need.add(g);
  // La barra romana (multiagarre) reemplaza a la olímpica: no hace falta tener las dos.
  if (need.has('barra_romana')) need.delete('barra');

  // Equipo "other"/desconocido sin ninguna pista: no se sabe qué hace falta, así que no se recomienda
  // (salvo los estiramientos, que se hacen en el suelo).
  if (unknownEquipment && ex.category !== 'stretching' && need.size === 0) return null;

  return [...need];
}

/** Las dominadas completas no existen en el dataset como máquina: se identifican por nombre. */
export const isPullUp = (name: string) => /^(pullups|chin-up)$/i.test(name);

/**
 * Equipo realmente disponible a partir de lo que la persona marcó. Una estación multifuncional trae
 * poleas, así que cuenta como 'poleas'; NO cuenta como 'maquinas' (guiadas). Lógica ÚNICA: la usan el
 * generador, el núcleo de seguridad y la pantalla de equipo.
 */
export function availableGear(gear: Iterable<string>): Set<string> {
  const out = new Set(gear);
  if (out.has('multifuncional')) out.add('poleas');
  return out;
}

/**
 * Equipo que exige un ejercicio, ajustado a lo que hay en el lugar. Algunas máquinas de gimnasio (hip
 * thrust, dominadas asistidas) no existen en el dataset y se resuelven aquí. Lógica ÚNICA: la usan el
 * generador y el núcleo de seguridad (`safety/validate.ts`). `maxRank` es el nivel máximo permitido.
 */
export function gearFor(ex: Exercise, gear: Set<string>, maxRank: number): string[] | null {
  if (ex.name === 'Barbell Hip Thrust' && gear.has('hip_thrust')) return ['hip_thrust'];
  if (isPullUp(ex.name)) {
    // Una dominada completa es difícil: los principiantes solo la hacen con asistencia.
    if (gear.has('dominadas_asistidas')) return ['dominadas_asistidas'];
    return maxRank >= 1 ? ['barra_dominadas'] : null;
  }
  return requiredGear(ex);
}
