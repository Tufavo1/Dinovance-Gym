import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';

/**
 * Punta a punta del entrenamiento guiado con el motor adaptativo, SIN servidor real: todo el tráfico a
 * Supabase (http://127.0.0.1:54421) se intercepta con page.route y responde con datos sintéticos.
 * No hay usuarios ni datos reales. Los cuerpos enviados a la RPC log_workout se capturan y se verifican.
 */

const API = 'http://127.0.0.1:54421';
const UID = '00000000-0000-4000-8000-0000000000a1';
const DAY_ID = 'day-engine-1';
const EX_BENCH = 'ex-bench';
const EX_LEG = 'ex-legext';
const DAY_MS = 86_400_000;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeJwt = () =>
  `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', exp: 4_102_444_800 })}.firma`;

const USER = {
  id: UID,
  aud: 'authenticated',
  role: 'authenticated',
  email: 'sintetico@example.test',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
};
const session = () => ({
  access_token: fakeJwt(),
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: 'refresh-sintetico',
  user: USER,
});

const spec = (kind: string, reps: [number, number], rir: number | null, rest: number, pct?: number, vol = true) => ({
  kind,
  reps,
  rir,
  rest_sec: rest,
  counts_as_volume: vol,
  ...(pct ? { load_pct: pct } : {}),
});

const SHOTS = process.env['SHOTS'] ?? 'test-results/shots';
const shot = (name: string) => `${SHOTS}/${name}.png`;

const catalog = [
  {
    id: EX_BENCH,
    name: 'Barbell Bench Press',
    name_es: 'Press de banca',
    category: 'strength',
    level: 'beginner',
    force_type: 'push',
    mechanic: 'compound',
    equipment: 'barbell',
    primary_muscles: ['chest'],
    secondary_muscles: ['triceps'],
    instructions: ['Acuéstate en el banco.', 'Baja la barra al pecho.', 'Empuja hacia arriba.'],
    images: ['bench/0.jpg', 'bench/1.jpg'],
  },
  {
    id: EX_LEG,
    name: 'Leg Extensions',
    name_es: 'Extensión de piernas',
    category: 'strength',
    level: 'beginner',
    force_type: 'push',
    mechanic: 'isolation',
    equipment: 'machine',
    primary_muscles: ['quadriceps'],
    secondary_muscles: [],
    instructions: ['Siéntate en la máquina.', 'Extiende las piernas.'],
    images: ['legext/0.jpg', 'legext/1.jpg'],
  },
];

/** Los 37 ejercicios que usa la plantilla "Vuelta al Primer" (datos mínimos y coherentes, sin fotos). */
const TEMPLATE_EXERCISES: [id: string, es: string, muscle: string, equipment: string, level?: string][] = [
  ['Barbell_Bench_Press_-_Medium_Grip', 'Press de banca plano', 'chest', 'barbell'],
  ['Weighted_Pull_Ups', 'Dominadas con lastre', 'lats', 'body only', 'intermediate'],
  ['Incline_Dumbbell_Press', 'Press inclinado con mancuernas', 'chest', 'dumbbell'],
  ['Bent_Over_Barbell_Row', 'Remo con barra', 'middle back', 'barbell'],
  ['Ring_Dips', 'Fondos en anillas', 'triceps', 'body only', 'intermediate'],
  ['V-Bar_Pulldown', 'Jalón con agarre en V', 'lats', 'cable'],
  ['DV_Safety_Bar_Squat', 'Sentadilla con barra de seguridad', 'quadriceps', 'barbell'],
  ['Front_Barbell_Squat', 'Sentadilla frontal', 'quadriceps', 'barbell'],
  ['Dumbbell_Step_Ups', 'Subidas al cajón con mancuernas', 'quadriceps', 'dumbbell'],
  ['DV_Wall_Ball_Thruster', 'Thruster con balón medicinal', 'quadriceps', 'medicine ball'],
  ['Leg_Extensions', 'Extensión de cuádriceps', 'quadriceps', 'machine'],
  ['Standing_Barbell_Calf_Raise', 'Elevación de talones con barra', 'calves', 'barbell'],
  ['Crunches', 'Abdominales crunch', 'abdominals', 'body only'],
  ['DV_Football_Bar_Overhead_Press', 'Press militar con barra de fútbol', 'shoulders', 'barbell'],
  ['Side_Lateral_Raise', 'Elevaciones laterales', 'shoulders', 'dumbbell'],
  ['Face_Pull', 'Face pull', 'shoulders', 'cable'],
  ['Preacher_Curl', 'Curl predicador', 'biceps', 'e-z curl bar'],
  ['EZ-Bar_Skullcrusher', 'Press francés con barra Z', 'triceps', 'e-z curl bar'],
  ['Triceps_Pushdown_-_V-Bar_Attachment', 'Extensión de tríceps en polea', 'triceps', 'cable'],
  ['Standing_Biceps_Cable_Curl', 'Curl de bíceps en polea', 'biceps', 'cable'],
  ['Hanging_Leg_Raise', 'Elevación de piernas colgado', 'abdominals', 'body only', 'intermediate'],
  ['DV_Football_Bar_Row', 'Remo con barra de fútbol', 'middle back', 'barbell'],
  ['Seated_Cable_Rows', 'Remo sentado en polea', 'middle back', 'cable'],
  ['Suspended_Row', 'Remo suspendido', 'middle back', 'other'],
  ['Barbell_Incline_Bench_Press_-_Medium_Grip', 'Press inclinado con barra', 'chest', 'barbell'],
  ['Dumbbell_Flyes', 'Aperturas con mancuernas', 'chest', 'dumbbell'],
  ['Bent-Arm_Dumbbell_Pullover', 'Pullover con mancuerna', 'chest', 'dumbbell'],
  ['Rope_Climb', 'Trepar la cuerda', 'lats', 'other', 'intermediate'],
  ['Romanian_Deadlift', 'Peso muerto rumano', 'hamstrings', 'barbell'],
  ['Barbell_Hip_Thrust', 'Empuje de cadera con barra', 'glutes', 'barbell'],
  ['Split_Squat_with_Dumbbells', 'Sentadilla dividida con mancuernas', 'quadriceps', 'dumbbell'],
  ['Natural_Glute_Ham_Raise', 'Curl nórdico', 'hamstrings', 'body only', 'intermediate'],
  ['One-Arm_Kettlebell_Swings', 'Swing con kettlebell a una mano', 'glutes', 'kettlebells'],
  ['Arnold_Dumbbell_Press', 'Press Arnold', 'shoulders', 'dumbbell'],
  ['Hammer_Curls', 'Curl martillo', 'biceps', 'dumbbell'],
  ['Standing_Dumbbell_Triceps_Extension', 'Extensión de tríceps con mancuerna', 'triceps', 'dumbbell'],
  ['Barbell_Ab_Rollout', 'Rueda abdominal con barra', 'abdominals', 'barbell', 'intermediate'],
];

const catalogEntry = (id: string, es: string, muscle: string, equipment: string, level = 'beginner') => ({
  id,
  name: id.replace(/_/g, ' '),
  name_es: es,
  category: 'strength',
  level,
  force_type: 'push',
  mechanic: 'compound',
  equipment,
  primary_muscles: [muscle],
  secondary_muscles: [],
  instructions: ['Ejecuta con control.'],
  images: [],
});
const templateCatalog = () => TEMPLATE_EXERCISES.map((t) => catalogEntry(...t));

/** `longDay`: segundo ejercicio con 4 series y descansos largos, para que "menos tiempo" tenga algo que recortar. */
function buildRoutine(longDay = false) {
  const r = buildRoutineBase();
  if (!longDay) return r;
  const ex2 = r.routine_days[0].routine_exercises[1];
  ex2.sets = 4;
  ex2.rest_seconds = 150;
  ex2.prescription.set_plan = [
    spec('efectiva', [10, 12], 2, 5),
    spec('efectiva', [10, 12], 2, 5),
    spec('efectiva', [10, 12], 1, 5),
    spec('drop', [8, 12], 0, 0, 0.7),
  ];
  return r;
}

function buildRoutineBase() {
  return {
    id: 'routine-sint-1',
    name: 'Rutina sintética',
    goal: 'hipertrofia',
    place: 'gimnasio',
    notes: null,
    is_active: true,
    days_per_week: 3,
    created_at: new Date(Date.now() - 21 * DAY_MS).toISOString(),
    shared_by_name: null,
    routine_days: [
      {
        id: DAY_ID,
        day_index: 1,
        name: 'Empuje',
        estimated_minutes: 40,
        objective: null,
        routine_exercises: [
          {
            id: 're-1',
            exercise_id: EX_BENCH,
            position: 1,
            sets: 2,
            reps_min: 6,
            reps_max: 8,
            rest_seconds: 5,
            notes: null,
            rir_min: 1,
            rir_max: 2,
            tempo: null,
            rationale: 'Compuesto principal de pecho.',
            prescription: {
              role: 'compuesto_principal',
              rir_target: [1, 2],
              rule_ids: ['R-04'],
              engine_version: '2.0.0',
              set_plan: [
                spec('aproximacion', [5, 5], null, 5, 0.5, false),
                spec('aproximacion', [3, 3], null, 5, 0.7, false),
                spec('top', [6, 8], 1, 5),
                spec('backoff', [8, 10], 2, 5, 0.9),
              ],
            },
          },
          {
            id: 're-2',
            exercise_id: EX_LEG,
            position: 2,
            sets: 2,
            reps_min: 10,
            reps_max: 12,
            rest_seconds: 5,
            notes: null,
            rir_min: 1,
            rir_max: 2,
            tempo: null,
            rationale: null,
            prescription: {
              role: 'aislamiento',
              rir_target: [1, 2],
              rule_ids: ['R-08'],
              engine_version: '2.0.0',
              set_plan: [
                spec('efectiva', [10, 12], 2, 5),
                spec('efectiva', [10, 12], 1, 5),
                spec('drop', [8, 12], 0, 0, 0.7),
              ],
            },
          },
        ],
      },
    ],
  };
}

interface BackendOptions {
  /** true = todo lo que vaya a log_workout falla sin red. */
  offline?: boolean;
  /** true = el servidor guarda el entrenamiento pero la respuesta se pierde (la red cae justo después). */
  loseResponse?: boolean;
  /** Retraso (ms) de la respuesta de log_workout. */
  logDelay?: number;
}

class Backend {
  logCalls: Record<string, unknown>[] = [];
  /** client_id ya "guardados" en el servidor simulado (log_workout idempotente por client_id). */
  stored = new Set<string>();
  unhandled: string[] = [];
  offline: boolean;
  loseResponse: boolean;
  logDelay: number;
  /** Con historial, el plan sale de los registros previos. 'subir' = top set en 8 repeticiones con RIR 3 (el motor sube la carga). */
  history = true;
  historyMode: 'mantener' | 'subir' | 'dolor' = 'mantener';
  /** El historial cae en las semanas actual y anteriores (lunes a mediodía), no a días fijos atrás: el informe de "esta semana" lo ve siempre. */
  weekAnchored = false;
  /** Con vínculo de pareja aceptado y una oferta de rutina recibida (pantalla /pareja). */
  partnerOffers = false;
  places = ['gimnasio'];
  /** Modo de entrenamiento que devuelve health_profiles (columna training_mode). */
  trainingMode: 'basico' | 'avanzado' = 'avanzado';
  /** Ejercicios propios creados con la RPC create_own_exercise: se conservan entre recargas y salen en `exercises`. */
  ownExercises: Record<string, unknown>[] = [];
  /** Rutinas enviadas con save_routine (crear) y update_routine (editar). */
  ownGear: { id: string; name: string }[] = [];
  savedRoutines: Record<string, unknown>[] = [];
  /** Biblioteca: publicaciones de otras cuentas simuladas y las que se publican con publish_routine. */
  publications: Record<string, unknown>[] = [];
  publishCalls: Record<string, unknown>[] = [];
  copyCalls: string[] = [];
  /** Autorizaciones de ejercicios (exercise_clearances) y 1RM anotados (exercise_one_rm). */
  clearances = new Set<string>();
  grantCalls: Record<string, unknown>[] = [];
  oneRms: Record<string, unknown>[] = [];
  injuries: Record<string, unknown>[] = [];
  /** Ejercicios extra del catálogo para las pruebas de "ver todos". */
  extraCatalog: Record<string, unknown>[] = [];
  /** Rutina con require_effort. */
  requireEffort = false;
  pregnancy = 'no';
  /** Escala de esfuerzo del perfil (health_profiles.effort_scale). */
  effortScale: 'rir' | 'rpe' = 'rir';
  longDay = false;
  updatedRoutines: { id: string; routine: Record<string, unknown> }[] = [];

  constructor(opts: BackendOptions = {}) {
    this.offline = opts.offline ?? false;
    this.loseResponse = opts.loseResponse ?? false;
    this.logDelay = opts.logDelay ?? 0;
  }

  private history_() {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    monday.setHours(12, 0, 0, 0);
    const at = (daysAgo: number, anchored: number) =>
      new Date(this.weekAnchored ? monday.getTime() + anchored * DAY_MS : Date.now() - daysAgo * DAY_MS).toISOString();
    const w1 = { id: 'w-old-1', started_at: at(10, -14) };
    const w2 = { id: 'w-old-2', started_at: at(5, -7) };
    const w3 = { id: 'w-old-3', started_at: at(2, 0) };
    const up = this.historyMode !== 'mantener';
    const sets = (w: string, load: number) =>
      [
        [1, 5, null, load * 0.5, 'aproximacion'],
        [2, 3, null, load * 0.7, 'aproximacion'],
        [3, up ? 8 : 7, up ? 3 : 1, load, 'top'],
        [4, up ? 10 : 9, up ? 3 : 2, load * 0.9, 'backoff'],
      ].map(([n, reps, rir, l, kind]) => ({
        id: `${w}-s${n}`,
        workout_id: w,
        exercise_id: EX_BENCH,
        set_number: n,
        reps,
        rir,
        load_value: l,
        load_unit: 'kg',
        set_kind: kind,
        shortfall_reason: null,
        started_at: [w1, w2, w3].find((x) => x.id === w)!.started_at,
      }));
    return {
      workouts: [w1, w2, w3],
      sets: [...sets(w1.id, 60), ...sets(w2.id, 60), ...sets(w3.id, this.historyMode === 'mantener' ? 62.5 : 60)],
    };
  }

  private tableRows(table: string): unknown[] {
    const h = this.history ? this.history_() : { workouts: [], sets: [] };
    switch (table) {
      case 'profiles':
        return [
          {
            id: UID,
            full_name: 'Persona Sintética',
            phone: null,
            birth_date: '1995-05-05',
            gender: 'masculino',
            weight_kg: 75,
            height_cm: 175,
            country: 'CL',
          },
        ];
      case 'health_profiles':
        return [
          {
            user_id: UID,
            experience: 'intermedio',
            days_per_week: 3,
            session_minutes: 60,
            places: this.places,
            goal: 'hipertrofia',
            secondary_goals: [],
            focus_areas: [],
            sports: [],
            training_styles: ['pesas'],
            place_equipment: {},
            last_trained: 'esta_semana',
            past_activities: [],
            pregnancy_status: this.pregnancy,
            has_medical_condition: false,
            medical_notes: null,
            consent_health_data: true,
            consent_at: '2026-01-01T00:00:00Z',
            training_mode: this.trainingMode,
            effort_scale: this.effortScale,
          },
        ];
      case 'exercises':
        return [...catalog, ...this.extraCatalog, ...this.ownExercises];
      case 'area_muscles':
        return [{ area: 'pecho', muscle: 'chest', risk: 'alto' }];
      case 'routines':
        return [{ ...buildRoutine(this.longDay), require_effort: this.requireEffort }];
      case 'own_gear':
        return this.ownGear;
      case 'injury_records':
        return this.injuries;
      case 'exercise_clearances':
        return [...this.clearances].map((exercise_id) => ({ exercise_id }));
      case 'exercise_one_rm':
        return this.oneRms;
      case 'set_history':
        return h.sets;
      case 'workout_logs':
        return h.workouts.map((w, i) => {
          const pain = this.historyMode === 'dolor' && i === h.workouts.length - 1;
          return {
            ...w,
            routine_day_id: DAY_ID,
            finished_at: w.started_at,
            readiness: 4,
            fatigue: 2,
            session_rpe: 7,
            discomfort_areas: pain ? ['pecho'] : [],
            discomfort_score: pain ? 8 : null,
          };
        });
      case 'set_logs':
        return h.sets;
      case 'routine_share_offers':
        return this.partnerOffers
          ? [
              {
                id: 'offer-1',
                from_user: '00000000-0000-4000-8000-0000000000b2',
                to_user: UID,
                routine_name: 'Rutina de la pareja',
                status: 'pendiente',
                created_at: '2026-01-02T00:00:00Z',
                decided_at: null,
                accepted_routine_id: null,
              },
            ]
          : [];
      default:
        return [];
    }
  }

  private cors(route: Route): Record<string, string> {
    const req = route.request().headers()['access-control-request-headers'];
    return {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': req ?? '*',
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'access-control-expose-headers': 'content-range',
    };
  }

  private json(route: Route, body: unknown, status = 200) {
    return route.fulfill({
      status,
      contentType: 'application/json',
      headers: this.cors(route),
      body: JSON.stringify(body),
    });
  }

  async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: this.cors(route) });
    const path = url.pathname;

    if (path.startsWith('/auth/v1/user')) return this.json(route, USER);
    if (path.startsWith('/auth/v1/token')) return this.json(route, session());
    if (path.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: this.cors(route) });

    if (path === '/rest/v1/rpc/log_workout') {
      const body = req.postDataJSON() as { p_workout: Record<string, unknown> };
      this.logCalls.push(body.p_workout);
      if (this.logDelay) await new Promise((r) => setTimeout(r, this.logDelay));
      const cid = body.p_workout['client_id'] as string | undefined;
      if (this.loseResponse && cid && !this.stored.has(cid)) {
        this.stored.add(cid);
        return route.abort('connectionreset');
      }
      if (this.offline) return route.abort('internetdisconnected');
      if (cid && this.stored.has(cid))
        return this.json(
          route,
          {
            code: '23505',
            message: 'duplicate key value violates unique constraint "workout_logs_client_idx"',
            details: '',
            hint: null,
          },
          409,
        );
      if (cid) this.stored.add(cid);
      return this.json(route, 'wl-1');
    }
    if (path === '/rest/v1/rpc/exercise_recent_sessions') {
      const ids = (req.postDataJSON() as { p_exercise_ids: string[] }).p_exercise_ids;
      return this.json(
        route,
        (this.history ? this.history_().sets : []).filter((r) => ids.includes(r.exercise_id)),
      );
    }
    if (path === '/rest/v1/rpc/performed_exercise_ids') {
      return this.json(route, this.history ? [EX_BENCH] : []);
    }
    if (path === '/rest/v1/rpc/catalog_fingerprint') return this.json(route, 'e2e-fingerprint');
    if (path === '/rest/v1/rpc/my_consent_status') {
      // Política de privacidad ya aceptada: la hoja de volver a aceptar tiene su propia prueba (e2e/privacy.spec.ts).
      return this.json(route, {
        policy_version: '2026-12-21',
        policy_accepted_at: '2026-01-01T00:00:00Z',
        health_consent: true,
      });
    }
    if ((path === '/rest/v1/rpc/my_partner' || path === '/rest/v1/rpc/my_partner_v2') && this.partnerOffers)
      return this.json(route, [
        {
          link_id: 'link-1',
          partner_user_id: '00000000-0000-4000-8000-0000000000b2',
          partner_name: 'Pareja Sintética',
          status: 'aceptada',
          i_invited: true,
          i_share: true,
          partner_shares: true,
        },
      ]);
    if (path === '/rest/v1/rpc/save_routine') {
      this.savedRoutines.push((req.postDataJSON() as { p_routine: Record<string, unknown> }).p_routine);
      return this.json(route, 'routine-nueva');
    }
    if (path === '/rest/v1/rpc/update_routine') {
      const body = req.postDataJSON() as { p_routine_id: string; p_routine: Record<string, unknown> };
      this.updatedRoutines.push({ id: body.p_routine_id, routine: body.p_routine });
      return this.json(route, body.p_routine_id);
    }
    if (path === '/rest/v1/rpc/create_own_exercise') {
      const p = (req.postDataJSON() as { p_exercise: Record<string, unknown> }).p_exercise;
      const id = `own-e2e-${this.ownExercises.length + 1}`;
      this.ownExercises.push({
        id,
        name: p['name'],
        name_es: p['name'], // como la RPC real (migración 024): name_es = nombre

        category: p['category'] ?? 'strength',
        level: 'beginner',
        force_type: p['force_type'] ?? null,
        mechanic: p['mechanic'] ?? null,
        equipment: p['equipment'],
        primary_muscles: [p['primary_muscle']],
        secondary_muscles: p['secondary_muscles'] ?? [],
        instructions: p['instructions'] ?? [],
        images: [],
        movement_pattern: p['movement_pattern'] ?? null,
        review_status: 'pendiente_revision',
        owner_id: UID,
        visibility: p['visibility'] ?? 'personal',
      });
      return this.json(route, id);
    }
    if (path === '/rest/v1/rpc/list_routine_publications') {
      const b = (req.postDataJSON() ?? {}) as { p_limit?: number; p_offset?: number };
      const off = b.p_offset ?? 0;
      return this.json(route, this.publications.slice(off, off + (b.p_limit ?? 50)));
    }
    if (path === '/rest/v1/rpc/publish_routine') {
      const b = req.postDataJSON() as { p_fields: string[]; p_description: string; p_alias: string | null };
      this.publishCalls.push(b);
      const snap: Record<string, unknown> = {};
      if (b.p_fields.includes('peso')) snap['peso_kg'] = '70-74';
      if (b.p_fields.includes('nivel')) snap['nivel'] = 'intermedio';
      this.publications.push({
        id: `pub-${this.publications.length + 1}`,
        name: 'Rutina sintética',
        description: b.p_description,
        alias: b.p_alias ?? 'Anónimo',
        payload: { goal: 'hipertrofia', days_per_week: 1, place: 'gimnasio', days: [] },
        creator_snapshot: snap,
        require_effort: false,
        published_at: '2026-01-05T00:00:00Z',
        mine: true,
      });
      return this.json(route, `pub-${this.publications.length}`);
    }
    if (path === '/rest/v1/rpc/unpublish_routine') {
      const id = (req.postDataJSON() as { p_id: string }).p_id;
      this.publications = this.publications.filter((p) => p['id'] !== id);
      return this.json(route, null);
    }
    if (path === '/rest/v1/rpc/copy_published_routine') {
      this.copyCalls.push((req.postDataJSON() as { p_publication_id: string }).p_publication_id);
      return this.json(route, {
        routine_id: 'copied-1',
        omitted: [EX_BENCH],
        omitted_codes: [{ exercise_id: EX_BENCH, code: 'CONTRA_LESION' }],
      });
    }
    if (path === '/rest/v1/rpc/grant_exercise_clearance') {
      const b = req.postDataJSON() as { p_exercise_id: string; p_note: string | null };
      this.grantCalls.push(b);
      this.clearances.add(b.p_exercise_id);
      return this.json(route, null);
    }
    if (path === '/rest/v1/rpc/revoke_exercise_clearance') {
      this.clearances.delete((req.postDataJSON() as { p_exercise_id: string }).p_exercise_id);
      return this.json(route, null);
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      this.unhandled.push(`${method} ${path}`);
      return this.json(route, null);
    }
    if (path === '/rest/v1/own_gear' && method === 'POST') {
      const body = req.postDataJSON() as { name: string };
      const created = { id: `00000000-0000-4000-8000-00000000000${this.ownGear.length + 1}`, name: body.name };
      this.ownGear.push(created);
      return this.json(route, created, 201);
    }
    if (path === '/rest/v1/exercise_one_rm' && method === 'POST') {
      const b = req.postDataJSON() as { exercise_id: string; kg: number; measured_on: string };
      const row = { id: `rm-${this.oneRms.length + 1}`, created_at: new Date().toISOString(), ...b };
      this.oneRms.unshift(row);
      return this.json(route, row, 201);
    }
    if (path.startsWith('/rest/v1/')) {
      const table = path.slice('/rest/v1/'.length);
      if (method !== 'GET' && method !== 'HEAD')
        return route.fulfill({ status: 201, headers: this.cors(route), body: '' });
      let data = this.tableRows(table);
      if (table === 'exercises' && url.searchParams.get('owner_id') === 'not.is.null') {
        data = data.filter((r) => (r as { owner_id?: string | null }).owner_id);
      }
      const byId = url.searchParams.get('id');
      if (table === 'exercises' && byId?.startsWith('eq.')) {
        data = data.filter((r) => (r as { id: string }).id === byId.slice(3));
      }
      if ((req.headers()['accept'] ?? '').includes('vnd.pgrst.object')) {
        return data.length === 1
          ? this.json(route, data[0])
          : this.json(route, { code: 'PGRST116', message: 'no rows', details: '', hint: null }, 406);
      }
      return this.json(route, data);
    }
    this.unhandled.push(`${method} ${path}`);
    return this.json(route, {});
  }
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function boot(page: Page, backend: Backend, opts: { seedSession?: boolean } = {}) {
  // El permiso de avisos de descanso ya está decidido: la hoja explicativa tiene su propia prueba.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('dg-presence-perm', 'denied');
    } catch {
      /* sin almacenamiento */
    }
  });
  await page.route(`${API}/**`, (route) => backend.handle(route));
  await page.route('https://raw.githubusercontent.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
  if (opts.seedSession !== false) {
    await page.addInitScript((s) => {
      if (!localStorage.getItem('sb-127-auth-token')) localStorage.setItem('sb-127-auth-token', JSON.stringify(s));
    }, session());
  }
}

/**
 * Abre el entrenamiento y pasa la pantalla previa (resumen, movilidad omitida bajo responsabilidad y ▶ Empezar).
 * Si se restauró un borrador no hay pantalla previa y sigue de largo.
 */
async function openWorkout(page: Page) {
  await page.goto(`/entrenar/${DAY_ID}`);
  const prep = page.getByRole('heading', { name: 'Antes de empezar' });
  const exercise = page.locator('app-set-entry, ion-footer .main');
  await prep.or(exercise.first()).first().waitFor({ timeout: 15_000 });
  if (!(await prep.isVisible())) return;
  await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
  await page.getByRole('button', { name: 'Omitir la movilidad' }).click();
  await page.getByRole('button', { name: 'Omito la movilidad bajo mi responsabilidad' }).click();
  await page.getByRole('button', { name: /Empezar/ }).click();
}

/** Elige una opción de un desplegable (ion-select con ventana emergente). */
async function pickSelect(page: Page, label: string | RegExp, option: string | RegExp) {
  await page.locator('ion-select').filter({ hasText: label }).first().click();
  await page.getByRole('radio', { name: option }).click();
}

const main = (page: Page) => page.locator('ion-footer .main');
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name });
const WAIT = { timeout: 15_000 };
const draftKey = `avanza.draft.${UID}.session.${DAY_ID}`;
const pendingKey = `avanza.pending-workouts.${UID}`;

const nextBtn = (page: Page) => page.locator('ion-footer .main');

test('crear rutina por pasos: plan, buscar, series y revisión a 320 px', async ({ page }) => {
  const backend = new Backend();
  backend.places = ['otro_gimnasio'];
  await boot(page, backend);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/crear-rutina');

  // Paso 1: tu plan.
  await expect(heading(page, 'Tu plan')).toBeVisible(WAIT);
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'Paso 1 de 4: Tu plan');
  await page.getByLabel('Nombre de la rutina (opcional)').fill('Mi rutina e2e');
  await page.getByLabel('Día 1', { exact: true }).fill('Piernas');
  await nextBtn(page).click();

  // Paso 2: sin ejercicios no avanza y lo dice.
  await expect(heading(page, 'Ejercicios')).toBeFocused();
  await expect(nextBtn(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('Agrega al menos un ejercicio para seguir.')).toBeVisible();
  await expect(page.locator('app-body-map')).toHaveCount(0);
  await pickSelect(page, 'Día', /Día 2/);
  await expect(heading(page, 'Día 2 · Vacío')).toBeVisible();

  const search = page.getByRole('searchbox', { name: 'Buscar por nombre o por implemento' });
  await search.fill('extension de piernas');
  const results = page.getByRole('region', { name: 'Ejercicios' });
  await expect(results.getByText(/\d+ series de \d+ a \d+ · descanso/)).toBeVisible();
  const add = results.getByRole('button', { name: 'Agregar Extensión de piernas' });
  expect((await add.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await add.click();
  await expect(results.getByRole('button', { name: 'Quitar Extensión de piernas', exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Ejercicios de este día' })).toContainText('Extensión de piernas');
  await page.getByRole('button', { name: 'Borrar búsqueda' }).click();
  await expect(search).toBeFocused();

  // Paso 3: series y esfuerzo.
  await nextBtn(page).click();
  await expect(heading(page, 'Series y esfuerzo')).toBeFocused();
  await page.getByRole('button', { name: 'Más series de Extensión de piernas' }).click();
  await expect(page.getByText('Personalizado', { exact: true })).toBeVisible();

  // Paso 4: revisar y guardar.
  await nextBtn(page).click();
  await expect(heading(page, 'Revisar y guardar')).toBeFocused();
  await expect(page.getByText('Puedes guardar. Revisa lo de abajo antes.')).toBeVisible();
  await expect(page.getByText('Mi rutina e2e')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  // Atrás conserva todo.
  await page.getByRole('button', { name: 'Atrás' }).click();
  await expect(heading(page, 'Series y esfuerzo')).toBeVisible();
  await expect(page.getByText('Personalizado', { exact: true })).toBeVisible();
  await nextBtn(page).click();

  // Los días vacíos avisan pero no bloquean: se confirma y se guarda.
  await expect(page.getByText(/El Día 1 no tiene ejercicios/)).toBeVisible();
  await nextBtn(page).click();
  await page.locator('ion-alert').getByRole('button', { name: 'Guardar igual' }).click();
  await expect(page).toHaveURL(/\/rutina$/, WAIT);
  expect(backend.savedRoutines).toHaveLength(1);
  const saved = backend.savedRoutines[0] as { name: string; days: { name: string }[] };
  expect(saved.name).toBe('Mi rutina e2e');
  expect(saved.days).toHaveLength(1);
});

test('crear rutina: ofrece la lista de zonas cuando el mapa 3D no carga', async ({ page }) => {
  const backend = new Backend();
  backend.places = ['otro_gimnasio'];
  await boot(page, backend);
  await page.addInitScript(() => {
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null });
  });
  await page.goto('/crear-rutina');
  await nextBtn(page).click();
  await page.getByRole('button', { name: 'Elegir en el cuerpo (3D)' }).click();
  await expect(
    page.getByText('El mapa 3D no está disponible en este dispositivo. Usa la lista de zonas.'),
  ).toBeVisible();
  await pickSelect(page, 'Zona del cuerpo', /^Pecho/);
  await expect(page.getByRole('button', { name: 'Agregar Press de banca' })).toBeVisible();
});

test('crear rutina: un filtro de zona muestra ejercicios sin escribir nada', async ({ page }) => {
  const backend = new Backend();
  backend.places = ['otro_gimnasio'];
  await boot(page, backend);
  await page.goto('/crear-rutina');
  await nextBtn(page).click();
  await pickSelect(page, 'Zona del cuerpo', /^Pecho/);
  await expect(page.getByRole('button', { name: 'Agregar Press de banca' })).toBeVisible(WAIT);
});

test('editar una rutina desde Mis rutinas: precarga, cambia y guarda con "Rutina actualizada"', async ({ page }) => {
  const backend = new Backend();
  await boot(page, backend);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/rutinas');
  const edit = page
    .getByRole('button', { name: 'Editar Rutina sintética' })
    .or(page.getByRole('link', { name: 'Editar Rutina sintética' }));
  await expect(edit.first()).toBeVisible(WAIT);
  await edit.first().click();

  await expect(page).toHaveURL(/\/editar-rutina\/routine-sint-1$/);
  await expect(page.getByText('Editar rutina', { exact: true }).first()).toBeVisible(WAIT);
  await expect(page.getByLabel('Nombre de la rutina (opcional)')).toHaveValue('Rutina sintética');
  await nextBtn(page).click();
  await expect(page.getByRole('list', { name: 'Ejercicios de este día' })).toContainText('Press de banca');
  await nextBtn(page).click();
  await page.getByRole('button', { name: 'Más series de Press de banca' }).click();
  await nextBtn(page).click();
  await expect(nextBtn(page)).toContainText('Guardar cambios');
  await axeScan(page, 'editar rutina: revisar');
  await nextBtn(page).click();
  const confirm = page.locator('ion-alert').getByRole('button', { name: 'Guardar igual' });
  if (await confirm.isVisible({ timeout: 1500 }).catch(() => false)) await confirm.click();
  await expect(page).toHaveURL(/\/rutinas$/, WAIT);
  expect(backend.updatedRoutines).toHaveLength(1);
  expect(backend.updatedRoutines[0].id).toBe('routine-sint-1');
  const routine = backend.updatedRoutines[0].routine as { days: { dayId?: string; day_id?: string }[] };
  expect(JSON.stringify(routine)).toContain(DAY_ID);
});

test('editar una rutina: salir con cambios sin guardar pide confirmación', async ({ page }) => {
  await boot(page, new Backend());
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/editar-rutina/routine-sint-1');
  await expect(heading(page, 'Tu plan')).toBeVisible(WAIT);
  await page.getByLabel('Nombre de la rutina (opcional)').fill('Otro nombre');
  await page.getByRole('button', { name: 'Mis rutinas' }).first().click();
  const alert = page.locator('ion-alert');
  await expect(alert).toContainText('Tienes cambios sin guardar');
  await alert.getByRole('button', { name: 'Seguir editando' }).click();
  await expect(page.locator('ion-alert')).toHaveCount(0, WAIT);
  await expect(page).toHaveURL(/editar-rutina/);
  await page.getByRole('button', { name: 'Mis rutinas' }).first().click();
  await page.locator('ion-alert').getByRole('button', { name: 'Salir sin guardar' }).click();
  await expect(page).toHaveURL(/\/rutinas$/, WAIT);
});

const lsGet = (page: Page, key: string) =>
  page.evaluate((k) => {
    const raw = localStorage.getItem(k);
    return raw ? JSON.parse(raw) : null;
  }, key);

/** Pulsa "Empezar" y espera a la serie indicada (la cuenta regresiva dura unos 4 s). */
async function begin(page: Page, firstTitle: string | RegExp) {
  await main(page).click();
  await expect(heading(page, firstTitle)).toBeVisible(WAIT);
}

async function setReps(page: Page, reps: number) {
  const value = page.locator('app-set-entry .stepper .value');
  for (let i = 0; i < 40; i++) {
    const cur = Number(await value.innerText());
    if (cur === reps) return;
    const next = cur < reps ? cur + 1 : cur - 1;
    await page.getByRole('button', { name: cur < reps ? 'Más repeticiones' : 'Menos repeticiones' }).click();
    await expect(value).toHaveText(String(next));
  }
  throw new Error('no se pudo fijar el número de repeticiones');
}

async function setLoad(page: Page, kg: number) {
  const input = page.getByLabel('Carga', { exact: true });
  await input.fill(String(kg).replace('.', ','));
  await input.blur();
}

const loadValue = async (page: Page) =>
  (await page.getByLabel('Carga', { exact: true }).inputValue()).replace(',', '.');

async function pickRir(page: Page, text: string | RegExp) {
  await expect(heading(page, '¿Cuántas más podías hacer?')).toBeVisible(WAIT);
  await page.getByRole('button', { name: text }).click();
}

async function skipRest(page: Page) {
  await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
  await page.getByRole('button', { name: 'Saltar descanso' }).click();
}

/** Recorre el día completo con series "limpias" y llega a la pantalla de cierre. */
async function playWholeDay(page: Page, opts: { stopBefore?: 'top-rir' | 'backoff-rir' } = {}) {
  await begin(page, 'Calentamiento 1 de 2');
  await main(page).click(); // Calentamiento 1 lista
  await skipRest(page);
  await expect(heading(page, 'Calentamiento 2 de 2')).toBeVisible(WAIT);
  await main(page).click();
  await skipRest(page);
  await expect(heading(page, 'Serie principal')).toBeVisible(WAIT);
  await main(page).click();
  if (opts.stopBefore === 'top-rir') return;
  await pickRir(page, /Me quedaba 1/);
  await skipRest(page);
  await expect(heading(page, 'Serie más liviana')).toBeVisible(WAIT);
  await main(page).click();
  if (opts.stopBefore === 'backoff-rir') return;
  await pickRir(page, /Me quedaban 2/);
  await page.getByRole('radio', { name: '8', exact: true }).click(); // calificación del ejercicio
  await main(page).click(); // Siguiente ejercicio
  await expect(heading(page, 'Extensión de piernas')).toBeVisible(WAIT);
  await begin(page, 'Serie 1 de 2');
  await main(page).click();
  await pickRir(page, /Me quedaban 2/);
  await skipRest(page);
  await expect(heading(page, 'Serie 2 de 2')).toBeVisible(WAIT);
  await main(page).click();
  await pickRir(page, /Me quedaba 1/);
  // Antes del drop no hay descanso.
  await expect(heading(page, 'Bajada de peso')).toBeVisible(WAIT);
  await main(page).click();
  await pickRir(page, /No podía ni una más/);
  await page.getByRole('radio', { name: '9', exact: true }).click();
  await main(page).click(); // Terminar el día
  await expect(heading(page, '¡Terminaste!')).toBeVisible(WAIT);
}

/**
 * Responde todo lo obligatorio del cierre (calificaciones pendientes, esfuerzo, cómo llegó, fatiga,
 * "Sin molestias" y guía). Contrato de selectores: cada pregunta es un `[data-question="<clave>"]`.
 * `except` deja sin responder las claves indicadas.
 */
async function answerClosing(page: Page, except: string[] = []) {
  const q = (key: string) => page.locator(`[data-question="${key}"]`);
  const pendingRatings = await page.locator('[data-question^="rating:"]').all();
  for (const r of pendingRatings) {
    const key = (await r.getAttribute('data-question')) ?? '';
    if (!except.includes(key)) await r.getByRole('radio', { name: '8', exact: true }).click();
  }
  if (!except.includes('end_reasons') && (await q('end_reasons').count())) {
    await q('end_reasons').getByRole('button', { name: 'Me cansé / sin energía' }).click();
  }
  if (!except.includes('session_rpe')) await q('session_rpe').getByRole('radio', { name: '7', exact: true }).click();
  if (!except.includes('readiness')) await q('readiness').getByRole('radio', { name: '3', exact: true }).click();
  if (!except.includes('fatigue')) await q('fatigue').getByRole('radio', { name: '2', exact: true }).click();
  if (!except.includes('discomfort')) await q('discomfort').getByRole('button', { name: 'Sin molestias' }).click();
  if (!except.includes('guide_rating')) await q('guide_rating').getByRole('button').nth(3).click(); // "Buena"
}

/** Texto técnico que el modo básico no debe mostrar en ninguna parte de la pantalla. */
const JARGON = /\b(RIR|RPE|sRPE|1RM|e1RM)\b/;
const noJargon = (page: Page) => expect(page.locator('body')).not.toContainText(JARGON);

test.describe('modos de entrenamiento (backend simulado)', () => {
  test('modo básico: Fácil / Justo / Al límite guardan RIR 4 / 2 / 0, la carita guarda el sRPE y no hay siglas', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const backend = new Backend();
    backend.trainingMode = 'basico';
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await noJargon(page);
    await axeScan(page, 'básico: presentación del ejercicio');

    await begin(page, 'Calentamiento 1 de 2');
    await main(page).click();
    await skipRest(page);
    await expect(heading(page, 'Calentamiento 2 de 2')).toBeVisible(WAIT);
    await main(page).click();
    await skipRest(page);
    // Sin tipos de serie a la vista: "Serie 1 de 2" y no "Serie principal".
    await expect(heading(page, 'Serie 1 de 2')).toBeVisible(WAIT);
    await expect(page.getByText('Esfuerzo ideal hoy: Justo.')).toBeVisible();
    await noJargon(page);
    await main(page).click();

    await expect(heading(page, '¿Cómo te resultó la serie?')).toBeVisible(WAIT);
    await noJargon(page);
    await axeScan(page, 'básico: cómo te resultó la serie');
    await page.screenshot({ path: shot('10-basico-esfuerzo'), fullPage: true });
    const options = page.getByRole('group', { name: 'Cómo te resultó la serie' }).getByRole('button');
    await expect(options).toHaveCount(3);
    for (const b of await options.all()) expect((await b.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: /^Fácil/ }).click();
    await skipRest(page);
    await expect(heading(page, 'Serie 2 de 2')).toBeVisible(WAIT);
    await main(page).click();
    await page.getByRole('button', { name: /^Justo/ }).click();
    await page.getByRole('radio', { name: '8', exact: true }).click();
    await main(page).click();

    await expect(heading(page, 'Extensión de piernas')).toBeVisible(WAIT);
    await begin(page, 'Serie 1 de 2');
    await main(page).click();
    await page.getByRole('button', { name: /^Al límite/ }).click();
    await skipRest(page);
    await expect(heading(page, 'Serie 2 de 2')).toBeVisible(WAIT);
    await main(page).click();
    await page.getByRole('button', { name: /^Justo/ }).click();
    await expect(heading(page, 'Serie extra')).toBeVisible(WAIT);
    await expect(page.getByText('Serie extra: baja el peso y sigue sin descanso')).toHaveCount(1); // ayuda plegada
    await noJargon(page);
    await main(page).click();
    await page.getByRole('button', { name: /^Al límite/ }).click();
    await page.getByRole('radio', { name: '9', exact: true }).click();
    await main(page).click();
    await expect(heading(page, '¡Terminaste!')).toBeVisible(WAIT);

    // Cierre: caritas en lugar de la escala 1-10.
    const q = (key: string) => page.locator(`[data-question="${key}"]`);
    await expect(q('session_rpe').getByText('¿Cómo te sentiste?')).toBeVisible();
    await noJargon(page);
    await axeScan(page, 'básico: fin del día con caritas');
    await q('session_rpe').screenshot({ path: shot('11-basico-caritas') });
    await q('session_rpe').getByRole('radio', { name: /Duro/ }).click();
    await q('readiness').getByRole('radio', { name: '3', exact: true }).click();
    await q('fatigue').getByRole('radio', { name: '2', exact: true }).click();
    await q('discomfort').getByRole('button', { name: 'Sin molestias' }).click();
    await q('guide_rating').getByRole('button').nth(3).click();
    await main(page).click(); // Guardar
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    await noJargon(page);

    expect(backend.logCalls).toHaveLength(1);
    const w = backend.logCalls[0] as { sets: Record<string, unknown>[] } & Record<string, unknown>;
    expect(w.sets.map((s) => s['rir'])).toEqual([null, null, 4, 2, 0, 2, 0]);
    expect(w.sets.map((s) => s['set_kind'])).toEqual([
      'aproximacion',
      'aproximacion',
      'top',
      'backoff',
      'efectiva',
      'efectiva',
      'drop',
    ]);
    expect(w['session_rpe']).toBe(8); // carita "Duro"
    expect(backend.unhandled).toEqual([]);
  });

  test('modo avanzado: selector de 5 opciones con RIR y RPE, y escala 1-10 al cierre', async ({ page }) => {
    test.setTimeout(120_000);
    const backend = new Backend();
    backend.trainingMode = 'avanzado';
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });

    await playWholeDayUntilEffort(page);
    await expect(heading(page, '¿Cuántas más podías hacer?')).toBeVisible(WAIT);
    const options = page.getByRole('group', { name: 'Cuántas más podías hacer' }).getByRole('button');
    await expect(options).toHaveCount(5);
    await expect(page.getByText('Duro · RIR 2')).toBeVisible();
    await expect(page.getByText('Al máximo · RIR 0')).toBeVisible();
    await axeScan(page, 'avanzado: selector de esfuerzo con RIR y RPE');
    await page.getByRole('button', { name: /Me quedaba 1/ }).click();
    await skipRest(page);
    await expect(heading(page, 'Serie más liviana')).toBeVisible(WAIT);
    await main(page).click();
    await pickRir(page, /Me quedaban 2/);
    await page.getByRole('radio', { name: '8', exact: true }).click();
    await main(page).click();
    await expect(heading(page, 'Extensión de piernas')).toBeVisible(WAIT);
    await begin(page, 'Serie 1 de 2');
    await main(page).click();
    await pickRir(page, /Me quedaban 2/);
    await skipRest(page);
    await expect(heading(page, 'Serie 2 de 2')).toBeVisible(WAIT);
    await main(page).click();
    await pickRir(page, /Me quedaba 1/);
    await expect(heading(page, 'Bajada de peso')).toBeVisible(WAIT);
    await main(page).click();
    await pickRir(page, /No podía ni una más/);
    await page.getByRole('radio', { name: '9', exact: true }).click();
    await main(page).click();
    await expect(heading(page, '¡Terminaste!')).toBeVisible(WAIT);
    await expect(page.locator('[data-question="session_rpe"]').getByText('¿Qué tan duro fue hoy?')).toBeVisible();
    await expect(page.locator('[data-question="session_rpe"] app-faces-picker')).toHaveCount(0);
    await answerClosing(page);
    await axeScan(page, 'avanzado: fin del día con escala 1-10');
    await main(page).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);

    const w = backend.logCalls[0] as { sets: Record<string, unknown>[] } & Record<string, unknown>;
    expect(w.sets.map((s) => s['rir'])).toEqual([null, null, 1, 2, 2, 1, 0]);
    expect(w['session_rpe']).toBe(7);
  });
});

/** Avanzado: hasta dejar la serie principal hecha, esperando el esfuerzo. */
async function playWholeDayUntilEffort(page: Page) {
  await begin(page, 'Calentamiento 1 de 2');
  await main(page).click();
  await skipRest(page);
  await expect(heading(page, 'Calentamiento 2 de 2')).toBeVisible(WAIT);
  await main(page).click();
  await skipRest(page);
  await expect(heading(page, 'Serie principal')).toBeVisible(WAIT);
  await main(page).click();
}

test.describe('entrenamiento guiado con el motor adaptativo (backend simulado)', () => {
  test('sesión completa: aproximaciones, serie corta, descanso con explicación, drop, molestia y guardado', async ({
    page,
  }) => {
    const backend = new Backend();
    backend.historyMode = 'subir';
    await boot(page, backend);
    await openWorkout(page);

    // --- Presentación: explicaciones en lista
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Tu objetivo')).toBeVisible();
    await page.getByText('¿Por qué esta prescripción?').click();
    const items = page.locator('app-engine-notes details ul li');
    expect(await items.count()).toBeGreaterThan(0);
    await page.screenshot({ path: shot('01-presentacion'), fullPage: true });

    // --- Aproximaciones: sin RIR, directo al descanso
    await begin(page, 'Calentamiento 1 de 2');
    await expect(main(page)).toHaveText('Calentamiento 1 lista');
    await expect(page.getByText(/te quedan 1 o 2 más/)).toHaveCount(0); // aproximación: sin RIR objetivo
    await main(page).click();
    await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
    await expect(page.getByTestId('rest-reason')).toHaveCount(0); // antes de una aproximación: sin motivo de carga
    await skipRest(page);
    await expect(heading(page, 'Calentamiento 2 de 2')).toBeVisible(WAIT);
    await main(page).click();
    await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
    // Descanso previo a la serie top: aquí SÍ se explica la carga.
    await expect(page.getByTestId('rest-reason')).toContainText('Sube de 60 a 62,5 kg');
    await skipRest(page);

    // --- Top set corto: pregunta "¿Qué pasó?"
    await expect(heading(page, 'Serie principal')).toBeVisible(WAIT);
    await expect(page.getByText(/te quedan 1 o 2 más/)).toBeVisible();
    const topLoad = await loadValue(page);
    await setReps(page, 4); // por debajo del mínimo (6)
    await main(page).click();
    await expect(page.getByText('¿Qué pasó?')).toBeVisible();
    await page.screenshot({ path: shot('02-serie-corta'), fullPage: true });
    await page.getByRole('button', { name: 'Cansancio' }).click();
    await pickRir(page, /No podía ni una más/);

    // --- Descanso: explicación de la carga del motor
    await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
    await page.screenshot({ path: shot('03-descanso'), fullPage: true });
    // Antes del back-off no se muestra el motivo de carga del top.
    await expect(page.getByTestId('rest-reason')).toHaveCount(0);
    expect(topLoad).toBe('62.5');
    await page.getByRole('button', { name: 'Saltar descanso' }).click();

    // --- Serie más liviana a % del top set realmente usado
    await expect(heading(page, 'Serie más liviana')).toBeVisible(WAIT);
    const backoffLoad = Number(await loadValue(page));
    expect(Math.abs(backoffLoad - Number(topLoad) * 0.9)).toBeLessThanOrEqual(1.25); // redondeo al salto de 2,5
    await main(page).click();
    await pickRir(page, /Me quedaban 2/);
    await page.getByRole('radio', { name: '8', exact: true }).click();
    await main(page).click();

    // --- Ejercicio 2 con drop set sobre la carga REAL de la serie anterior
    await expect(heading(page, 'Extensión de piernas')).toBeVisible(WAIT);
    await begin(page, 'Serie 1 de 2');
    await main(page).click();
    await pickRir(page, /Me quedaban 2/);
    await skipRest(page);
    await expect(heading(page, 'Serie 2 de 2')).toBeVisible(WAIT);
    await setLoad(page, 40);
    await main(page).click();
    await pickRir(page, /Me quedaba 1/);
    await expect(heading(page, 'Bajada de peso')).toBeVisible(WAIT); // sin descanso previo
    const dropLoad = Number(await loadValue(page));
    expect(dropLoad).toBeGreaterThanOrEqual(27.5);
    expect(dropLoad).toBeLessThanOrEqual(28.5); // 40 kg x 0,7 = 28
    await main(page).click();
    await pickRir(page, /No podía ni una más/);
    await page.getByRole('radio', { name: '9', exact: true }).click();
    await main(page).click();

    // --- Cierre: esfuerzo, molestia con intensidad y guardado
    await expect(heading(page, '¡Terminaste!')).toBeVisible(WAIT);
    // Todo lo obligatorio está a la vista (ya no hay desplegable): esfuerzo, llegada, fatiga, molestias y guía.
    await expect(page.getByText('Contar más (opcional)')).toHaveCount(0);
    await page.locator('[data-question="session_rpe"]').getByRole('radio', { name: '8', exact: true }).click();
    await page.locator('[data-question="readiness"]').getByRole('radio', { name: '4', exact: true }).click();
    await page.locator('[data-question="fatigue"]').getByRole('radio', { name: '2', exact: true }).click();
    await page.locator('[data-question="guide_rating"]').getByRole('button').nth(4).click();
    await page.getByRole('button', { name: 'Hombro' }).click();
    await expect(page.getByText('Intensidad de la molestia')).toBeVisible();
    await page
      .getByRole('group', { name: /Intensidad de la molestia/ })
      .getByRole('button', { name: '6', exact: true })
      .click();
    await page.screenshot({ path: shot('04-cierre'), fullPage: true });
    await main(page).click(); // Guardar
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);

    expect(backend.logCalls).toHaveLength(1);
    const w = backend.logCalls[0] as { sets: Record<string, unknown>[] } & Record<string, unknown>;
    const sets = w.sets;
    expect(sets.map((s) => s['set_kind'])).toEqual([
      'aproximacion',
      'aproximacion',
      'top',
      'backoff',
      'efectiva',
      'efectiva',
      'drop',
    ]);
    expect(sets.map((s) => s['set_number'])).toEqual([1, 2, 3, 4, 1, 2, 3]);
    expect(sets[2]).toMatchObject({ reps: 4, rir: 0, shortfall_reason: 'fatiga' });
    expect(sets[3]['shortfall_reason']).toBeUndefined();
    expect(sets[6]).toMatchObject({ weight_kg: dropLoad, rir: 0 });
    expect(sets[0]['rir']).toBeNull();
    expect(w['discomfort_areas']).toEqual(['hombro']);
    expect(w['discomfort_score']).toBe(6);
    expect(w['session_rpe']).toBe(8);
    expect(w['readiness']).toBe(4);
    expect(w['fatigue']).toBe(2);
    expect(w['guide_rating']).toBe(5);
    expect(w['client_id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(w['ended_early']).toBe(false);
    expect(await lsGet(page, draftKey)).toBeNull(); // el borrador se borra al guardar
    expect(backend.unhandled).toEqual([]);
  });

  test('sin molestia marcada no se envía discomfort_score', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await playWholeDay(page);
    await answerClosing(page);
    await main(page).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    expect(backend.logCalls).toHaveLength(1);
    expect(backend.logCalls[0]['discomfort_areas']).toEqual([]);
    expect('discomfort_score' in backend.logCalls[0]).toBe(false);
  });

  test('guardar con respuestas pendientes: no guarda, avisa, marca lo que falta y lleva el foco; al completar guarda', async ({
    page,
  }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await playWholeDay(page);
    const counter = page.getByTestId('answer-counter');
    const alert = page.getByTestId('missing-answers');
    await expect(counter).toContainText('2 de 7 respondidas'); // las dos calificaciones ya se dieron en el flujo
    await expect(main(page)).toBeEnabled();

    await main(page).click(); // Guardar sin responder nada más
    await expect(alert).toBeVisible();
    await expect(alert).toHaveAttribute('role', 'alert');
    await expect(alert).toContainText('Te faltan 5 respuestas');
    await expect(page.getByText('Falta responder').first()).toBeVisible();
    await expect(page.locator('[data-question="session_rpe"]'))
      .toBeFocused({ timeout: 2000 })
      .catch(async () => {
        // el foco puede quedar en el primer control dentro de la pregunta
        const inside = await page.evaluate(
          () => document.activeElement?.closest('[data-question]')?.getAttribute('data-question') ?? null,
        );
        expect(inside).toBe('session_rpe');
      });
    expect(backend.logCalls).toHaveLength(0);
    expect(await lsGet(page, draftKey)).not.toBeNull(); // el borrador se conserva

    // Responde de a una: el contador sube y el aviso se recalcula al intentar de nuevo.
    await page.locator('[data-question="session_rpe"]').getByRole('radio', { name: '7', exact: true }).click();
    await expect(counter).toContainText('3 de 7 respondidas');
    await main(page).click();
    await expect(alert).toContainText('Te faltan 4 respuestas');
    expect(backend.logCalls).toHaveLength(0);

    await answerClosing(page, ['session_rpe']);
    await expect(counter).toContainText('7 de 7 respondidas');
    await main(page).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    expect(backend.logCalls).toHaveLength(1);
    const w = backend.logCalls[0];
    for (const k of ['session_rpe', 'readiness', 'fatigue', 'guide_rating']) expect(w[k], k).not.toBeNull();
    expect(w['discomfort_areas']).toEqual([]);
  });

  test('la serie corta exige elegir un motivo: no hay "Omitir" y no se sigue sin responder', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await begin(page, 'Calentamiento 1 de 2');
    await main(page).click();
    await skipRest(page);
    await main(page).click();
    await skipRest(page);
    await expect(heading(page, 'Serie principal')).toBeVisible(WAIT);
    await setReps(page, 4);
    await main(page).click();
    await expect(page.getByText('¿Qué pasó?')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Omitir' })).toHaveCount(0);
    await expect(page.locator('ion-footer ion-button.main')).toHaveCount(0); // sin motivo no hay acción principal
    await expect(heading(page, '¿Cuántas más podías hacer?')).toHaveCount(0);
    await page.getByRole('button', { name: 'Cansancio' }).click();
    await pickRir(page, /Me quedaba 1/);
  });

  test('DEFECTO D1: con historial "mantener", la serie top no debe arrancar con la carga del back-off', async ({
    page,
  }) => {
    // Historial: top 62,5 kg + back-off 56,25 kg (90 %). El motor dice "se mantiene la carga 62,5" pero propone 56,25.
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('section.load')).toContainText('Mantén la carga 62,5');
    expect(await loadValue(page)).toBe('62.5');
  });

  test('carga: se puede teclear decimales y miles tecla a tecla sin que el campo se vacíe', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    const input = page.getByLabel('Carga', { exact: true });
    for (const [typed, shown] of [
      ['12,5', '12,5'],
      ['7.25', '7.25'],
      ['1250', '1250'],
    ]) {
      await input.fill('');
      await input.pressSequentially(typed);
      await expect(input).toHaveValue(typed);
      await input.blur();
      await expect(input).toHaveValue(shown.replace('.', ','));
    }
  });

  test('carga inválida: avisa, no vacía la serie y al salir conserva el último valor válido', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    const input = page.getByLabel('Carga', { exact: true });
    await input.fill('');
    await input.pressSequentially('250');
    await input.pressSequentially('0'); // 2500 supera el máximo de 2000
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Valor no válido' })).toBeVisible();
    await input.blur();
    await expect(input).toHaveValue('250');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('dolor reciente en la zona: aviso de bloqueo de progresión y la carga no sube', async ({ page }) => {
    const backend = new Backend();
    backend.historyMode = 'dolor';
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByRole('note').filter({ hasText: 'Hoy no se subirá la carga de este ejercicio.' }),
    ).toBeVisible();
    // Con la misma historia (2 sesiones al tope con RIR 3) y sin dolor, subiría a 62,5: con dolor NO debe subir.
    // (Se espera 60 = "se mantiene"; hoy sale 54 por el defecto D1, que aquí no se vuelve a afirmar.)
    expect(Number(await loadValue(page))).toBeLessThanOrEqual(60);
  });

  test('borrador: recargar a mitad de sesión restaura el avance sin duplicar series ni cambiar client_id', async ({
    page,
  }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await begin(page, 'Calentamiento 1 de 2');
    await main(page).click(); // aproximación 1 hecha -> descanso
    await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
    const before = await lsGet(page, draftKey);
    expect(before.sets).toHaveLength(1);

    await page.reload(); // la app se cierra y se reabre en pleno descanso: se retoma en la serie que falta
    await expect(heading(page, 'Calentamiento 2 de 2')).toBeVisible({ timeout: 20_000 });
    await autoplay(page);
    await answerClosing(page);
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);

    expect(backend.logCalls).toHaveLength(1);
    const sets = backend.logCalls[0]['sets'] as Record<string, unknown>[];
    expect(backend.logCalls[0]['client_id']).toBe(before.clientId);
    const bench = sets.filter((x) => x['exercise_id'] === EX_BENCH).map((x) => x['set_number']);
    expect(bench).toEqual([1, 2, 3, 4]); // sin series repetidas ni perdidas
    expect(sets.filter((x) => x['rir'] === null && x['set_kind'] !== 'aproximacion')).toEqual([]);
    expect(await lsGet(page, draftKey)).toBeNull();
  });

  test('DEFECTO D2: recargar justo tras "Serie principal lista" (antes de elegir RIR) no debe duplicar la serie', async ({
    page,
  }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await playWholeDay(page, { stopBefore: 'top-rir' });
    await expect(heading(page, '¿Cuántas más podías hacer?')).toBeVisible();
    await page.reload();
    await expect(heading(page, /Serie principal|Serie más liviana/)).toBeVisible({ timeout: 20_000 });
    await autoplay(page);
    await answerClosing(page);
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    const sets = backend.logCalls[0]['sets'] as Record<string, unknown>[];
    const bench = sets.filter((x) => x['exercise_id'] === EX_BENCH).map((x) => x['set_number']);
    expect(bench).toEqual([1, 2, 3, 4]);
  });

  test('borrador de otra persona no se restaura', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend);
    await page.addInitScript(
      ([k, d]) => localStorage.setItem(k as string, d as string),
      [
        `avanza.draft.00000000-0000-4000-8000-0000000000b2.session.${DAY_ID}`,
        JSON.stringify({
          dayId: DAY_ID,
          startedAt: new Date().toISOString(),
          index: 1,
          setNumber: 2,
          phase: 'set',
          sets: [{ exercise_id: EX_BENCH, set_number: 1, reps: 5, weight_kg: 20, rir: null }],
          weights: {},
          clientId: 'ajeno',
        }),
      ],
    );
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Ya hiciste/)).toHaveCount(0);
    await expect(page.getByText('Ejercicio 1 de 2')).toBeVisible();
  });

  test('guardar sin conexión: queda en cola y al volver la red se reenvía UNA vez con el mismo client_id', async ({
    page,
  }) => {
    const backend = new Backend({ offline: true });
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await playWholeDay(page);
    await answerClosing(page);
    await main(page).click(); // Guardar (sin red)
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    await expect(page.getByText(/Sin conexión: lo guardamos en tu teléfono/)).toBeVisible();
    const queue = await lsGet(page, pendingKey);
    expect(queue).toHaveLength(1);
    const cid = queue[0].client_id as string;
    expect(cid).toMatch(/^[0-9a-f-]{36}$/);
    expect(await lsGet(page, draftKey)).toBeNull();
    expect(backend.logCalls).toHaveLength(1);

    backend.offline = false; // vuelve la red
    await page.getByRole('button', { name: 'Volver a Hoy' }).click();
    await expect.poll(() => backend.logCalls.length, { timeout: 20_000 }).toBe(2);
    expect(backend.logCalls.map((c) => c['client_id'])).toEqual([cid, cid]);
    await expect.poll(() => lsGet(page, pendingKey), { timeout: 10_000 }).toBeNull();

    // Otra visita al inicio no reenvía nada.
    await page.reload();
    await page.waitForTimeout(2500);
    expect(backend.logCalls).toHaveLength(2);
    expect(backend.stored.size).toBe(1);
  });

  test('respuesta perdida (el servidor sí guardó): el reintento recibe duplicado y no crea un segundo registro', async ({
    page,
  }) => {
    const backend = new Backend({ loseResponse: true });
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await playWholeDay(page);
    await answerClosing(page);
    await main(page).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    expect(await lsGet(page, pendingKey)).toHaveLength(1);
    await page.getByRole('button', { name: 'Volver a Hoy' }).click();
    await expect.poll(() => backend.logCalls.length, { timeout: 20_000 }).toBe(2);
    await expect.poll(() => lsGet(page, pendingKey), { timeout: 10_000 }).toBeNull();
    expect(backend.stored.size).toBe(1);
    expect(await lsGet(page, `${pendingKey}.rejected`)).toBeNull(); // 23505 del índice de client_id = ya guardado, no rechazo
  });

  test('doble toque en Guardar envía un solo entrenamiento', async ({ page }) => {
    const backend = new Backend({ logDelay: 1500 });
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await playWholeDay(page);
    await answerClosing(page);
    await main(page).dblclick();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    await page.waitForTimeout(500);
    expect(backend.logCalls).toHaveLength(1);
  });

  test('DEFECTO D3: doble toque en "Serie lista" de una aproximación no debe registrar también la siguiente', async ({
    page,
  }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await main(page).dblclick(); // Empezar
    await expect(heading(page, 'Calentamiento 1 de 2')).toBeVisible(WAIT);
    await main(page).dblclick(); // Calentamiento 1 lista
    await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
    const draft = await lsGet(page, draftKey);
    expect(draft.sets).toHaveLength(1);
  });

  test('doble toque en "Empezar" no se salta la cuenta regresiva ni duplica nada', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await main(page).dblclick();
    await expect(heading(page, 'Calentamiento 1 de 2')).toBeVisible(WAIT);
    expect((await lsGet(page, draftKey)).sets).toHaveLength(0);
  });

  test('capturas claro/oscuro (serie y descanso), desbordes y objetivos táctiles en Pixel 7 y 320 px', async ({
    page,
  }) => {
    const backend = new Backend();
    backend.historyMode = 'subir';
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await begin(page, 'Calentamiento 1 de 2');
    await main(page).click();
    await skipRest(page);
    await expect(heading(page, 'Calentamiento 2 de 2')).toBeVisible(WAIT);
    await main(page).click();
    await skipRest(page);
    await expect(heading(page, 'Serie principal')).toBeVisible(WAIT);
    await setReps(page, 4);

    const report: string[] = [];
    const audit = async (label: string) => {
      const r = await page.evaluate(() => {
        const vw = window.innerWidth;
        const over = [...document.querySelectorAll('ion-content *, ion-footer *')]
          .filter((e) => {
            const b = e.getBoundingClientRect();
            return b.width > 0 && (b.right > vw + 1 || b.left < -1);
          })
          .map((e) => `${e.tagName.toLowerCase()}.${(e as HTMLElement).className?.toString().split(' ')[0] ?? ''}`)
          .slice(0, 6);
        const small = [...document.querySelectorAll('button, ion-button, input')]
          .map((e) => ({ e, b: e.getBoundingClientRect() }))
          .filter(({ b }) => b.width > 0 && b.height > 0 && (b.height < 44 || b.width < 44))
          .map(
            ({ e, b }) =>
              `${e.tagName.toLowerCase()}[${(e.textContent ?? e.getAttribute('aria-label') ?? '').trim().slice(0, 20)}] ${Math.round(b.width)}x${Math.round(b.height)}`,
          );
        return { vw, scrollW: document.documentElement.scrollWidth, over, small };
      });
      report.push(
        `${label}: vw=${r.vw} scrollW=${r.scrollW} fuera=${JSON.stringify(r.over)} <44px=${JSON.stringify(r.small)}`,
      );
      expect(r.scrollW, `${label}: desborde horizontal`).toBeLessThanOrEqual(r.vw);
      expect(r.over, `${label}: elementos fuera de pantalla`).toEqual([]);
    };

    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const [vp, size] of [
        ['pixel7', { width: 412, height: 915 }],
        ['w320', { width: 320, height: 640 }],
      ] as const) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        await page.screenshot({ path: shot(`serie-${scheme}-${vp}`), fullPage: false });
        await audit(`serie ${scheme} ${vp}`);
      }
    }
    await page.setViewportSize({ width: 412, height: 915 });
    await main(page).click();
    await page.getByRole('button', { name: 'Cansancio' }).click();
    await pickRir(page, /Me quedaba 1/);
    await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const [vp, size] of [
        ['pixel7', { width: 412, height: 915 }],
        ['w320', { width: 320, height: 640 }],
      ] as const) {
        await page.setViewportSize(size);
        await page.waitForTimeout(300);
        await page.screenshot({ path: shot(`descanso-${scheme}-${vp}`), fullPage: false });
        await audit(`descanso ${scheme} ${vp}`);
      }
    }
    test.info().annotations.push({ type: 'auditoria', description: report.join('\n') });
  });

  test('medidas: título de cabecera sin recorte y control de carga >= 44 px a 320 px y en Pixel 7', async ({
    page,
  }) => {
    const backend = new Backend();
    backend.historyMode = 'subir';
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await begin(page, 'Calentamiento 1 de 2');
    const report: string[] = [];
    for (const [vp, size] of [
      ['pixel7', { width: 412, height: 915 }],
      ['w320', { width: 320, height: 640 }],
    ] as const) {
      await page.setViewportSize(size);
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => {
        const title = document.querySelector('ion-header ion-title') as HTMLElement;
        const inner = (title.shadowRoot?.querySelector('.toolbar-title') as HTMLElement | null) ?? title;
        // Elemento de título visible (el abreviado o el completo, según el ancho).
        const visible = [...title.querySelectorAll<HTMLElement>('span')].find(
          (e) => e.getBoundingClientRect().width > 4,
        );
        const box = (e: Element | null) => {
          const b = e?.getBoundingClientRect();
          return b ? { w: Math.round(b.width), h: Math.round(b.height) } : null;
        };
        return {
          scrollW: inner.scrollWidth,
          clientW: inner.clientWidth,
          visibleText: visible?.textContent?.trim() ?? '',
          input: box(document.querySelector('app-load-input input')),
          field: box(document.querySelector('app-load-input .field')),
          minus: box(document.querySelectorAll('app-load-input .row ion-button')[0]),
          plus: box(document.querySelectorAll('app-load-input .row ion-button')[1]),
        };
      });
      report.push(`${vp}: ${JSON.stringify(m)}`);
      expect(m.scrollW, `${vp}: título recortado`).toBeLessThanOrEqual(m.clientW);
      expect(m.visibleText, `${vp}: título visible`).toMatch(/^1 \/ 2$/);
      for (const k of ['input', 'field', 'minus', 'plus'] as const) {
        expect(m[k], `${vp}: ${k}`).toBeTruthy();
        expect(m[k]!.h, `${vp}: alto de ${k}`).toBeGreaterThanOrEqual(44);
      }
      await expect(page.getByText('Ejercicio 1 de 2')).toHaveCount(1); // el nombre completo sigue en el DOM
      const aria = await page.locator('ion-header ion-title .t-long').textContent();
      expect(aria?.trim()).toBe('Ejercicio 1 de 2');
    }
    test.info().annotations.push({ type: 'medidas', description: report.join('\n') });
  });
});

/** Completa lo que falte del día con respuestas neutras hasta llegar al cierre. */
async function autoplay(page: Page) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (await heading(page, '¡Terminaste!').isVisible()) return;
    if (await heading(page, 'Descansa').isVisible()) {
      await page.getByRole('button', { name: 'Saltar descanso' }).click();
    } else if (await page.getByText('¿Qué pasó?').isVisible()) {
      await page.getByRole('button', { name: 'Cansancio' }).click(); // el motivo es obligatorio
    } else if (await heading(page, '¿Cuántas más podías hacer?').isVisible()) {
      await page.getByRole('button', { name: /Me quedaban 2/ }).click();
    } else if (await heading(page, '¡Listo!').isVisible()) {
      await page.getByRole('radio', { name: '8', exact: true }).click();
      await main(page).click();
    } else if (await main(page).isVisible()) {
      const label = (await main(page).innerText()).trim();
      if (/^(Empezar|Continuar|Serie extra)/i.test(label)) {
        await main(page).click();
        await page.waitForTimeout(4500); // cuenta regresiva
      } else if (/lista$|^Listo$|^Terminar el día$|^Siguiente ejercicio$/i.test(label)) {
        await main(page).click();
      }
    }
    await page.waitForTimeout(250);
  }
  throw new Error('autoplay: no se llegó al cierre del día');
}

/**
 * Accesibilidad automática (axe, WCAG 2.0/2.1/2.2 A y AA) sobre las pantallas clave. Cada prueba falla si
 * hay violaciones y las lista (regla, impacto, nodo) para que el equipo de interfaz las corrija.
 */
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function axeScan(page: Page, screen: string) {
  // Deja terminar las transiciones de página de Ionic antes de medir contraste.
  await page.waitForTimeout(700);
  const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const report = violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 140) })),
  }));
  if (report.length) console.warn(`AXE[${screen}] ${JSON.stringify(report)}`);
  expect(report, `violaciones axe en ${screen}`).toEqual([]);
}

test.describe('accesibilidad (axe) con backend simulado', () => {
  test('inicio de sesión', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByText('Bienvenido/a')).toBeVisible();
    await axeScan(page, 'login');
  });

  test('registro', async ({ page }) => {
    await page.goto('/registro');
    await expect(page.locator('input[formcontrolname=password]')).toBeVisible();
    await axeScan(page, 'registro');
  });

  test('entrenamiento: presentación, serie, serie corta, descanso, RIR y fin', async ({ page }) => {
    test.setTimeout(120_000);
    const backend = new Backend();
    backend.historyMode = 'subir';
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    const failures: string[] = [];
    const scan = async (name: string) => {
      try {
        await axeScan(page, name);
      } catch (e) {
        failures.push(`${name}: ${(e as Error).message.split('\n')[0]}`);
      }
    };
    await scan('presentación del ejercicio');

    await begin(page, 'Calentamiento 1 de 2');
    await main(page).click();
    await skipRest(page);
    await main(page).click();
    await skipRest(page);
    await expect(heading(page, 'Serie principal')).toBeVisible(WAIT);
    await scan('serie (top)');

    await setReps(page, 4);
    await main(page).click();
    await expect(page.getByText('¿Qué pasó?')).toBeVisible();
    await scan('serie corta (¿qué pasó?)');
    await page.getByRole('button', { name: 'Cansancio' }).click();
    await expect(heading(page, '¿Cuántas más podías hacer?')).toBeVisible(WAIT);
    await scan('pregunta de RIR');
    await page.getByRole('button', { name: /No podía ni una más/ }).click();
    await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
    await scan('descanso');
    await page.getByRole('button', { name: 'Saltar descanso' }).click();

    // Resto del día con respuestas limpias (igual que playWholeDay, desde el back-off).
    await expect(heading(page, 'Serie más liviana')).toBeVisible(WAIT);
    await main(page).click();
    await pickRir(page, /Me quedaban 2/);
    await page.getByRole('radio', { name: '8', exact: true }).click();
    await main(page).click();
    await expect(heading(page, 'Extensión de piernas')).toBeVisible(WAIT);
    await begin(page, 'Serie 1 de 2');
    await main(page).click();
    await pickRir(page, /Me quedaban 2/);
    await skipRest(page);
    await expect(heading(page, 'Serie 2 de 2')).toBeVisible(WAIT);
    await main(page).click();
    await pickRir(page, /Me quedaba 1/);
    await expect(heading(page, 'Bajada de peso')).toBeVisible(WAIT);
    await main(page).click();
    await pickRir(page, /No podía ni una más/);
    await page.getByRole('radio', { name: '9', exact: true }).click();
    await main(page).click();
    await expect(heading(page, '¡Terminaste!')).toBeVisible(WAIT);
    await scan('fin del día');
    await main(page).click(); // Guardar sin responder: el aviso también debe cumplir accesibilidad
    await expect(page.getByTestId('missing-answers')).toBeVisible(WAIT);
    await scan('fin del día con aviso de respuestas pendientes');
    expect(failures, failures.join('\n')).toEqual([]);
  });

  test('pantalla de pareja con ofertas', async ({ page }) => {
    const backend = new Backend();
    backend.partnerOffers = true;
    await boot(page, backend);
    await page.goto('/pareja');
    await expect(page.getByText('Rutina de la pareja').first()).toBeVisible({ timeout: 20_000 });
    await axeScan(page, 'pareja con ofertas');
  });
});

/**
 * Rama feat/ux-optimizacion: cabecera compacta del creador manual, ejercicio propio, diálogo de salida
 * del entrenamiento y accesibilidad de las pantallas nuevas (mismo backend simulado, sin red real).
 * Las capturas se guardan en SHOTS (por defecto test-results/shots).
 */
async function openManual(page: Page, size = { width: 360, height: 640 }) {
  const backend = new Backend();
  backend.places = ['otro_gimnasio'];
  await boot(page, backend);
  await page.setViewportSize(size);
  await page.goto('/crear-rutina');
  await expect(heading(page, 'Tu plan')).toBeVisible(WAIT);
  await nextBtn(page).click();
  await expect(page.getByRole('searchbox', { name: 'Buscar por nombre o por implemento' })).toBeVisible(WAIT);
  return backend;
}

async function openOwnForm(page: Page, query: string) {
  await page.getByRole('searchbox', { name: 'Buscar por nombre o por implemento' }).fill(query);
  await page.getByRole('button', { name: 'Crear ejercicio' }).click();
  const nameInput = page.getByLabel('Nombre del ejercicio');
  await expect(nameInput).toBeVisible(WAIT);
  return nameInput;
}

test.describe('UX: creador manual, ejercicio propio, salida y ajustes de carga', () => {
  test('crear mi rutina a 360x640: cabecera compacta, progreso y contenido no tapado', async ({ page }) => {
    await openManual(page);
    const header = await page.locator('ion-header').first().boundingBox();
    expect(header, 'ion-header visible').toBeTruthy();
    expect(header!.height, `alto de ion-header = ${header!.height}`).toBeLessThanOrEqual(130);
    // Dos barras fijas: título y "Paso X de 4".
    await expect(page.locator('ion-header ion-toolbar')).toHaveCount(2);
    await expect(page.getByText('Paso 2 de 4')).toBeVisible();
    await expect(page.locator('ion-select').filter({ hasText: 'Día' }).first()).toBeVisible();
    const first = page.locator('ion-content #step-title').first();
    await expect(first).toBeVisible();
    const fb = await first.boundingBox();
    expect(fb!.y, 'el contenido no queda bajo la cabecera').toBeGreaterThanOrEqual(header!.y + header!.height - 1);
    const covered = await first.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 10));
      return !!top && !el.contains(top) && top !== el;
    });
    expect(covered, 'el primer elemento del contenido no está tapado').toBe(false);
    // Los botones fijos de abajo no tapan el último contenido y miden al menos 44 px.
    const next = await nextBtn(page).boundingBox();
    expect(next!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });

  test('"¿No está? Crear ejercicio" abre el formulario con el nombre buscado', async ({ page }) => {
    await openManual(page);
    const nameInput = await openOwnForm(page, 'zzz remo inventado');
    await expect(nameInput).toHaveValue('zzz remo inventado');
    await expect(
      page.getByRole('heading', { name: 'Crear ejercicio' }).or(page.getByText('Crear ejercicio').first()),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    // Con el nombre precargado el formulario cuenta como modificado: pide confirmar antes de descartar.
    await page.locator('ion-alert').getByRole('button', { name: 'Descartar' }).click();
    await expect(nameInput).toBeHidden(WAIT);
  });

  test('diálogo de salida del entrenamiento: "Seguir entrenando" es el primer botón', async ({ page }) => {
    await boot(page, new Backend());
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Salir del entrenamiento' }).click();
    const alert = page.locator('ion-alert');
    await expect(alert).toBeVisible(WAIT);
    const labels = (await alert.locator('.alert-button').allTextContents()).map((t) => t.trim());
    expect(labels).toEqual(['Seguir entrenando', 'Salir y seguir después', 'Terminar el día ahora']);
    await expect(alert).toContainText('Tu avance queda guardado en este teléfono.');
    await alert.getByRole('button', { name: 'Seguir entrenando' }).click();
    await expect(alert).toBeHidden(WAIT);
    await expect(page).toHaveURL(/\/entrenar\//);
  });

  async function openLoadSettings(page: Page) {
    await boot(page, new Backend());
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await begin(page, 'Calentamiento 1 de 2');
    await page.getByRole('button', { name: /Ajustar kg \/ lb/ }).click();
    await expect(page.getByText('Ajustar carga')).toBeVisible(WAIT);
  }

  test('ajustes de carga: Guardar en el pie y Cancelar en la cabecera', async ({ page }) => {
    await openLoadSettings(page);
    const modal = page.locator('ion-modal').filter({ hasText: 'Ajustar carga' });
    await expect(modal.locator('ion-footer').getByRole('button', { name: 'Guardar' })).toBeVisible();
    await expect(modal.locator('ion-header').getByRole('button', { name: 'Cancelar' })).toBeVisible();
  });

  test.describe('accesibilidad (axe) de las pantallas nuevas', () => {
    test('creador manual, los 4 pasos', async ({ page }) => {
      await openManual(page);
      await axeScan(page, 'manual: ejercicios');
      await page.getByRole('searchbox', { name: 'Buscar por nombre o por implemento' }).fill('press de banca');
      await page.getByRole('button', { name: 'Agregar Press de banca' }).click();
      // El aviso "Agregado" tapa la cabecera unos segundos: se mide cuando ya se fue.
      await expect(page.locator('ion-toast')).toHaveCount(0, WAIT);
      await axeScan(page, 'manual: ejercicios con resultados');
      await page.getByRole('button', { name: 'Atrás' }).click();
      await axeScan(page, 'manual: tu plan');
      await nextBtn(page).click();
      await nextBtn(page).click();
      await expect(heading(page, 'Series y esfuerzo')).toBeVisible();
      await axeScan(page, 'manual: series');
      await nextBtn(page).click();
      await expect(heading(page, 'Revisar y guardar')).toBeVisible();
      await axeScan(page, 'manual: revisar');
    });
    test('formulario de ejercicio propio', async ({ page }) => {
      await openManual(page);
      await openOwnForm(page, 'press de prueba');
      await axeScan(page, 'formulario de ejercicio propio');
    });
    test('ajustes de carga', async ({ page }) => {
      await openLoadSettings(page);
      await axeScan(page, 'ajustes de carga');
    });
  });

  test('capturas 360x640 claro/oscuro y manual a 768 y 1280', async ({ page }) => {
    test.setTimeout(120_000);
    await openManual(page);
    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 360, height: 640 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: shot(`manual-360-${scheme}`) });
    }
    await page.emulateMedia({ colorScheme: 'light' });
    for (const [w, h] of [
      [768, 1024],
      [1280, 800],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(400);
      await page.screenshot({ path: shot(`manual-${w}`) });
    }
    await page.setViewportSize({ width: 360, height: 640 });
    await openOwnForm(page, 'press de prueba');
    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: shot(`ejercicio-propio-360-${scheme}`) });
    }
  });

  test('capturas de los 4 pasos del creador, claro y oscuro', async ({ page }) => {
    test.setTimeout(120_000);
    await boot(page, Object.assign(new Backend(), { places: ['otro_gimnasio'] }));
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/crear-rutina');
    await expect(heading(page, 'Tu plan')).toBeVisible(WAIT);
    const snap = async (name: string) => {
      for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(300);
        await page.screenshot({ path: shot(`creador-${name}-${scheme}`) });
      }
      await page.emulateMedia({ colorScheme: 'light' });
    };
    /** El último elemento del paso, ya desplazado, queda sobre la barra fija de Atrás/Siguiente. */
    const lastVisibleAboveBar = async (last: Locator) => {
      await last.scrollIntoViewIfNeeded();
      const box = await last.boundingBox();
      const bar = await page.locator('ion-footer').boundingBox();
      expect(box!.y + box!.height, 'el contenido no queda bajo la barra fija').toBeLessThanOrEqual(bar!.y + 1);
    };
    await snap('1-plan');
    await lastVisibleAboveBar(page.getByRole('link', { name: 'Editar mis respuestas' }));
    await nextBtn(page).click();
    const search = page.getByRole('searchbox', { name: 'Buscar por nombre o por implemento' });
    for (const [q, add] of [
      ['press de banca', 'Agregar Press de banca'],
      ['extension de piernas', 'Agregar Extensión de piernas'],
    ]) {
      await search.fill(q);
      await page.getByRole('button', { name: add }).click();
      await expect(page.locator('ion-toast')).toHaveCount(0, WAIT);
    }
    await search.fill('');
    const list = page.getByRole('list', { name: 'Ejercicios de este día' });
    await expect(list.locator('li')).toHaveCount(2);
    await expect(list.getByRole('button', { name: /^Subir / })).toHaveCount(2);
    await expect(list.getByRole('button', { name: /^Bajar / })).toHaveCount(2);
    await list.scrollIntoViewIfNeeded();
    await snap('2-ejercicios');
    await search.fill('press');
    await expect(page.getByRole('button', { name: /^(Agregar|Quitar) Press de banca/ }).last()).toBeVisible();
    await page
      .getByRole('button', { name: /^Quitar Press de banca$/ })
      .last()
      .scrollIntoViewIfNeeded();
    await snap('2-resultados');
    await nextBtn(page).click();
    await snap('3-series');
    await nextBtn(page).click();
    await expect(page.getByText('Puedes guardar. Revisa lo de abajo antes.')).toBeVisible();
    await expect(page.getByText(/Todo en orden/)).toHaveCount(0);
    await snap('4-revisar');
    await lastVisibleAboveBar(page.getByText('Series por músculo a la semana'));
  });

  test('captura del modal de equipo con Mis implementos', async ({ page }) => {
    const backend = Object.assign(new Backend(), { places: ['otro_gimnasio'] });
    backend.ownGear.push({ id: '00000000-0000-4000-8000-000000000001', name: 'Máquina de aductores' });
    await boot(page, backend);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/crear-rutina');
    await page.getByRole('button', { name: 'Mi equipo disponible' }).click();
    const modal = page.locator('ion-modal').filter({ hasText: 'Tu equipo' });
    await expect(modal.getByText('Máquina de aductores')).toBeVisible(WAIT);
    await modal.getByText('Mis implementos', { exact: true }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot('equipo-mis-implementos-light') });
  });

  test('capturas: ajustes de carga y evolución (metas y chips de rango), claro y oscuro', async ({ page }) => {
    test.setTimeout(120_000);
    await boot(page, new Backend());
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/evolucion');
    await expect(page.getByRole('button', { name: '4 semanas' })).toBeVisible(WAIT);
    await page.getByRole('button', { name: '12 semanas' }).click();
    await expect(page.getByRole('button', { name: '12 semanas' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: '4 semanas' })).toHaveAttribute('aria-pressed', 'false');
    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: shot(`evolucion-chips-360-${scheme}`) });
    }
    await page.locator('summary', { hasText: 'Metas' }).click();
    await page.locator('summary', { hasText: 'Metas' }).scrollIntoViewIfNeeded();
    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: shot(`evolucion-metas-360-${scheme}`) });
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await begin(page, 'Calentamiento 1 de 2');
    await page.getByRole('button', { name: /Ajustar kg \/ lb/ }).click();
    await expect(page.getByText('Ajustar carga')).toBeVisible(WAIT);
    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(500);
      await page.screenshot({ path: shot(`ajustes-carga-360-${scheme}`) });
    }
  });
});

const QA_SHOTS = '/tmp/claude-1000/s/767703701152/scratchpad/ux/capturas';

test.describe('cuenta: recuperación, registro sin teléfono, aviso de exportación y borrado (backend simulado)', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('recuperar contraseña muestra el mensaje neutro, sin revelar si la cuenta existe', async ({ page }) => {
    await boot(page, new Backend(), { seedSession: false });
    await page.goto('/recuperar');
    await expect(
      page.getByRole('heading', { name: 'Recuperar contraseña' }).or(page.getByText('Recuperar contraseña').first()),
    ).toBeVisible(WAIT);
    await page.locator('#rec-email').fill('alguien@example.test');
    await page.getByRole('button', { name: 'Enviar enlace' }).click();
    await expect(
      page.getByText('Si el correo tiene una cuenta, te llegará un enlace para crear una contraseña nueva.'),
    ).toBeVisible(WAIT);
  });

  test('/restablecer sin enlace redirige a /recuperar con el aviso de enlace inválido', async ({ page }) => {
    await boot(page, new Backend(), { seedSession: false });
    await page.goto('/restablecer');
    await expect(page).toHaveURL(/\/recuperar\?enlace=invalido/, WAIT);
    await expect(page.getByText('El enlace no es válido o ya venció. Pide uno nuevo.')).toBeVisible();
  });

  test('registro no tiene campo de teléfono', async ({ page }) => {
    await boot(page, new Backend(), { seedSession: false });
    await page.goto('/registro');
    await expect(page.locator('input[formcontrolname=password]')).toBeVisible(WAIT);
    await expect(page.locator('input[type=tel], [formcontrolname=phone], [formcontrolname=telefono]')).toHaveCount(0);
    await expect(page.getByText(/tel[eé]fono/i)).toHaveCount(0);
  });

  test('Mis datos: aviso de exportación con Cancelar no descarga; "Eliminar mi cuenta" exige ELIMINAR', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await boot(page, new Backend());
    let downloads = 0;
    page.on('download', () => downloads++);
    await page.goto('/mis-datos');
    await page.getByRole('button', { name: 'Descargar todo mi respaldo' }).click({ timeout: 20_000 });
    await expect(page.getByText(/queda sin protección en este teléfono/)).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await page.waitForTimeout(800);
    expect(downloads, 'Cancelar no debe descargar').toBe(0);

    await page.getByRole('button', { name: 'Eliminar mi cuenta' }).click();
    const modal = page.locator('ion-modal');
    const confirmBtn = modal.getByRole('button', { name: 'Eliminar mi cuenta' });
    await expect(confirmBtn).toBeVisible(WAIT);
    await expect(confirmBtn).toBeDisabled();
    await modal.locator('#del-confirm').fill('eliminar');
    await expect(confirmBtn).toBeDisabled();
    await modal.locator('#del-confirm').fill('ELIMINAR');
    await expect(confirmBtn).toBeDisabled(); // falta la contraseña (VULN-004)
    await modal.locator('#del-password').fill('Clave123');
    await expect(confirmBtn).toBeEnabled();
    await modal.locator('#del-confirm').fill('ELIMINA');
    await expect(confirmBtn).toBeDisabled();

    await page.waitForTimeout(700);
    await axeScan(page, 'modal eliminar cuenta');
    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${QA_SHOTS}/eliminar-cuenta-360-${scheme}.png` });
    }
  });

  test('axe y capturas 360x640 de /recuperar y login, claro y oscuro', async ({ page }) => {
    await boot(page, new Backend(), { seedSession: false });
    await page.goto('/recuperar');
    await expect(page.locator('#rec-email')).toBeVisible(WAIT);
    await axeScan(page, 'recuperar');
    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${QA_SHOTS}/recuperar-360-${scheme}.png` });
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/login');
    await expect(page.getByText('Bienvenido/a')).toBeVisible(WAIT);
    for (const scheme of [process.env['SCHEME'] === 'dark' ? 'dark' : 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${QA_SHOTS}/login-360-${scheme}.png` });
    }
  });
});

test.describe('Mis ejercicios y crear ejercicio sin buscar (backend simulado)', () => {
  /** Rellena y guarda el formulario de ejercicio propio (modo avanzado: todos los campos visibles). */
  async function fillAndSave(page: Page, name: string) {
    const modal = page.locator('ion-modal').filter({ has: page.locator('#oe-name') });
    const nameInput = modal.getByLabel('Nombre del ejercicio');
    await expect(nameInput).toBeVisible(WAIT);
    await nameInput.fill(name);
    await modal.locator('#oe-primary').selectOption('chest');
    await modal.locator('#oe-equipment').selectOption('dumbbell');
    await modal.locator('#oe-pattern').selectOption('empuje_horizontal');
    await modal.getByRole('button', { name: 'Crear ejercicio' }).click();
    await expect(page.locator('#oe-name')).toHaveCount(0, WAIT);
  }

  test('Perfil, Mis ejercicios, crear, aparece en la lista y en el buscador del creador manual', async ({ page }) => {
    const backend = new Backend();
    backend.places = ['otro_gimnasio'];
    await boot(page, backend);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/tu');

    const row = page.getByRole('link', { name: /Mis ejercicios/ });
    await expect(row).toBeVisible(WAIT);
    await expect(row).toContainText('Crea los que faltan');
    await row.click();
    await expect(page).toHaveURL(/\/ejercicios-propios$/);
    await expect(page.getByText('Aún no tienes ejercicios propios')).toBeVisible(WAIT);
    const create = page.locator('ion-footer').getByRole('button', { name: 'Crear ejercicio' });
    expect((await create.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await axeScan(page, 'mis ejercicios (vacío)');

    await create.click();
    await fillAndSave(page, 'Press sueco propio');
    const item = page.getByRole('button', { name: /Press sueco propio.*Abrir opciones/ });
    await expect(item).toBeVisible(WAIT);
    await expect(item).toContainText('Propio');
    await expect(item).toContainText('Sin revisar');
    expect(backend.ownExercises).toHaveLength(1);
    await axeScan(page, 'mis ejercicios (con lista)');

    await page.goto('/crear-rutina');
    await nextBtn(page).click();
    const search = page.getByRole('searchbox', { name: 'Buscar por nombre o por implemento' });
    await expect(search).toBeVisible(WAIT);
    await search.fill('press sueco');
    await expect(
      page.getByRole('region', { name: 'Ejercicios' }).getByRole('button', {
        name: 'Agregar Press sueco propio',
      }),
    ).toBeVisible(WAIT);
  });

  test('creador manual con el buscador vacío: Crear ejercicio lo deja agregado al día', async ({ page }) => {
    const backend = new Backend();
    backend.places = ['otro_gimnasio'];
    await boot(page, backend);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/crear-rutina');
    await nextBtn(page).click();
    await expect(page.getByRole('searchbox', { name: 'Buscar por nombre o por implemento' })).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Crear ejercicio' }).click();
    await fillAndSave(page, 'Aperturas propias');
    await expect(page.getByRole('list', { name: 'Ejercicios de este día' })).toContainText('Aperturas propias', WAIT);
    expect(backend.ownExercises).toHaveLength(1);
  });
});

test.describe('Fotos e implementos propios', () => {
  test('ordenar fotos del ejercicio propio: Portada y botones Mover foto', async ({ page }) => {
    await openManual(page);
    await openOwnForm(page, 'press de prueba');
    const modal = page.locator('ion-modal').filter({ has: page.locator('#oe-name') });
    await modal.locator('input[type=file]:not([capture])').setInputFiles([
      { name: 'a.png', mimeType: 'image/png', buffer: PNG },
      { name: 'b.png', mimeType: 'image/png', buffer: PNG },
    ]);
    await expect(modal.locator('.cover')).toHaveCount(1, WAIT);
    await expect(modal.getByRole('button', { name: 'Mover foto 1 antes' })).toBeDisabled();
    const before = modal.getByRole('button', { name: 'Mover foto 2 antes' });
    expect((await before.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await before.click();
    await expect(modal.getByText('Foto 2 ahora es la portada.')).toBeAttached();
    await axeScan(page, 'ejercicio propio con fotos');
  });

  test('equipo: aparecen todos los "Más implementos" y se puede agregar uno propio', async ({ page }) => {
    const backend = new Backend();
    backend.places = ['otro_gimnasio'];
    await boot(page, backend);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/crear-rutina');
    await expect(heading(page, 'Tu plan')).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Mi equipo disponible' }).click();
    const modal = page.locator('ion-modal').filter({ hasText: 'Tu equipo' });
    await expect(modal.getByText('Más implementos')).toBeVisible(WAIT);
    await expect(modal.getByText('Bosu / tabla de equilibrio')).toBeAttached();
    await expect(modal.getByText('Cuerda para trepar')).toBeAttached();
    await expect(modal.getByText('Solo para tus ejercicios propios.')).toBeAttached();
    await modal.getByRole('button', { name: 'Agregar implemento' }).click();
    await modal.getByLabel('Nombre del implemento').fill('Rueda casera');
    await modal.getByRole('button', { name: 'Agregar', exact: true }).click();
    await expect(modal.getByText('Rueda casera')).toBeVisible(WAIT);
    expect(backend.ownGear).toHaveLength(1);
    await expect(modal.getByRole('button', { name: 'Renombrar Rueda casera' })).toBeAttached();
    await axeScan(page, 'equipo con implementos propios');
  });
});

test.describe('plantilla, comunidad, autorización y glosario (backend simulado)', () => {
  test('plantilla Vuelta al Primer: se ve, tiene compatibilidad y se abre en el creador', async ({ page }) => {
    await boot(page, new Backend());
    await page.goto('/plantilla/vuelta-al-primer');
    await expect(page.getByRole('button', { name: 'Usar rutina' })).toBeVisible(WAIT);
    await expect(page.getByText('¿Es recomendable para mí?').first()).toBeVisible(WAIT);
    await axeScan(page, 'plantilla Vuelta al Primer');
    await page.screenshot({ path: shot('plantilla-360-light') });
    await page.getByRole('button', { name: 'Usar rutina' }).click();
    await expect(page).toHaveURL(/crear-rutina\?plantilla=vuelta-al-primer/);
  });

  test('glosario: explica RIR y drop set', async ({ page }) => {
    await boot(page, new Backend());
    await page.goto('/glosario');
    await expect(page.getByText(/RIR/).first()).toBeVisible(WAIT);
    await expect(page.getByText(/drop set/i).first()).toBeVisible();
    await axeScan(page, 'glosario');
  });

  test('comunidad: publicación de otra persona con compatibilidad, copia y aviso de lo omitido', async ({ page }) => {
    const backend = new Backend();
    backend.publications.push({
      id: 'pub-x',
      name: 'Empuje de la comunidad',
      description: 'Para empezar',
      alias: 'Alguien',
      payload: { goal: 'hipertrofia', days_per_week: 1, place: 'gimnasio', days: [] },
      creator_snapshot: { edad: '30-34', peso_kg: '80-84' },
      require_effort: false,
      published_at: '2026-01-05T00:00:00Z',
      mine: false,
    });
    await boot(page, backend);
    await page.goto('/comunidad');
    await expect(page.getByText('Empuje de la comunidad')).toBeVisible(WAIT);
    await expect(page.getByText(/no verificada/).first()).toBeVisible();
    await expect(page.getByText(/30-34/).first()).toBeVisible();
    await axeScan(page, 'comunidad');
    await page.screenshot({ path: shot('comunidad-360-light') });
    await page.getByRole('button', { name: 'Copiar a mis rutinas' }).click();
    await expect.poll(() => backend.copyCalls).toEqual(['pub-x']);
  });

  test('ejercicio bloqueado por embarazo: aviso fuerte y casilla obligatoria antes de autorizar', async ({ page }) => {
    const backend = new Backend();
    backend.pregnancy = 'embarazada';
    await boot(page, backend);
    await page.goto('/crear-rutina');
    await expect(heading(page, 'Tu plan')).toBeVisible(WAIT);
    await nextBtn(page).click();
    const search = page.getByRole('searchbox', { name: 'Buscar por nombre o por implemento' });
    await search.fill('press de banca');
    await page.getByRole('button', { name: 'Me lo autorizaron: Press de banca' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'embarazada' })).toBeVisible(WAIT);
    const confirm = page.getByRole('button', { name: 'Autorizar', exact: true });
    await expect(confirm).toBeDisabled();
    await page.getByRole('checkbox', { name: /Lo conversé con mi profesional de salud/ }).click();
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect.poll(() => backend.grantCalls.length).toBe(1);
  });

  test('compartir con todos: todo sin marcar, vista previa completa, nada sale sin elegirlo', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend);
    await page.goto('/rutinas');
    await page
      .getByRole('button', { name: /^Compartir con todos/ })
      .first()
      .click();
    const sheet = page.locator('ion-modal');
    await expect(sheet.getByText(/datos personales/i).first()).toBeVisible(WAIT);
    for (const box of await sheet.getByRole('checkbox').all()) {
      await expect(box).toHaveAttribute('aria-checked', 'false');
    }
    await axeScan(page, 'hoja de compartir');
    await page.screenshot({ path: shot('compartir-360-light') });
    await sheet.getByRole('button', { name: 'Publicar para todos' }).click();
    await expect.poll(() => backend.publishCalls.length).toBe(1);
    expect(backend.publishCalls[0]['p_fields']).toEqual([]);
  });
});

/** Abre el entrenamiento y deja la pantalla previa ("Antes de empezar") a la vista, sin avanzar. */
async function openPrestart(page: Page) {
  await page.goto(`/entrenar/${DAY_ID}`);
  await expect(heading(page, 'Antes de empezar')).toBeVisible({ timeout: 20_000 });
}

/** Juega la serie principal del primer ejercicio hasta dejar el selector de esfuerzo a la vista. */
async function reachTopSetEffort(page: Page) {
  await begin(page, 'Calentamiento 1 de 2');
  await main(page).click();
  await skipRest(page);
  await expect(heading(page, 'Calentamiento 2 de 2')).toBeVisible(WAIT);
  await main(page).click();
  await skipRest(page);
  await expect(heading(page, 'Serie principal')).toBeVisible(WAIT);
  await main(page).click();
}

test.describe('esfuerzo obligatorio, 1RM, movilidad previa y tiempo (backend simulado)', () => {
  test('esfuerzo obligatorio: sin RIR no se confirma la serie y el aviso es accesible', async ({ page }) => {
    test.setTimeout(90_000);
    const backend = new Backend();
    backend.requireEffort = true;
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await reachTopSetEffort(page);

    await expect(heading(page, '¿Cuántas más podías hacer?')).toBeVisible(WAIT);
    const note = page.getByRole('note').filter({ hasText: 'Esta rutina pide anotar el esfuerzo de cada serie' });
    await expect(note).toBeVisible();
    // No hay forma de saltarse la pregunta: ni "Omitir" ni botón de avance, y se sigue en la pregunta.
    await expect(page.getByRole('button', { name: /omitir|saltar|después|no sé/i })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Cuántas más podías hacer' }).getByRole('button')).toHaveCount(5);
    await expect(heading(page, 'Descansa')).toHaveCount(0);
    // Sin elegir nada el avance principal no registra la serie (no aparece descanso ni la serie siguiente).
    if (await main(page).isVisible())
      await main(page)
        .click({ force: true })
        .catch(() => undefined);
    await expect(heading(page, '¿Cuántas más podías hacer?')).toBeVisible();
    await expect(heading(page, 'Descansa')).toHaveCount(0);
    expect(backend.logCalls).toHaveLength(0);
    await axeScan(page, 'esfuerzo obligatorio');
    // Con una opción sí avanza.
    await page.getByRole('button', { name: /Me quedaba 1/ }).click();
    await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
  });

  test('sin require_effort el aviso de esfuerzo obligatorio no aparece', async ({ page }) => {
    test.setTimeout(90_000);
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await reachTopSetEffort(page);
    await expect(heading(page, '¿Cuántas más podías hacer?')).toBeVisible(WAIT);
    await expect(page.getByText('Esta rutina pide anotar el esfuerzo')).toHaveCount(0);
  });

  test('escala RPE: las opciones se muestran como RPE y se guarda el RIR equivalente', async ({ page }) => {
    test.setTimeout(90_000);
    const backend = new Backend();
    backend.requireEffort = true;
    backend.effortScale = 'rpe';
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await reachTopSetEffort(page);

    await expect(heading(page, '¿Qué tan duro fue?')).toBeVisible(WAIT);
    const group = page.getByRole('group', { name: 'Cuántas más podías hacer' });
    await expect(group.getByRole('button')).toHaveCount(5);
    await expect(group.getByText('Máximo esfuerzo')).toBeVisible();
    await expect(group.getByText('Liviano')).toBeVisible();
    await expect(page.getByText('Esta rutina pide anotar el esfuerzo de cada serie')).toBeVisible();
    await axeScan(page, 'esfuerzo RPE');
    await group.getByRole('button', { name: /Muy duro/ }).click(); // RPE 9 = RIR 1
    await skipRest(page);
    await expect(heading(page, 'Serie más liviana')).toBeVisible(WAIT);
    await main(page).click();
    await expect(heading(page, '¿Qué tan duro fue?')).toBeVisible(WAIT);
  });

  test('1RM: anotar kg y fecha, y la sugerencia de carga dice "según tu 1RM"', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });

    const card = page.locator('app-one-rm-card').first();
    await card.locator('summary').click();
    await card.getByLabel('Kilos de tu 1RM').fill('100');
    const d = new Date(Date.now() - 14 * DAY_MS);
    const p2 = (n: number) => String(n).padStart(2, '0');
    const iso = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
    await card.getByLabel('Fecha de la medición').fill(iso);
    await card.getByRole('button', { name: 'Guardar' }).click();
    await expect(card.getByText('Vigente:')).toBeVisible(WAIT);
    expect(backend.oneRms).toHaveLength(1);
    expect(backend.oneRms[0]).toMatchObject({ exercise_id: EX_BENCH, kg: 100, measured_on: iso });

    // La sugerencia de carga (presentación del ejercicio) dice de dónde sale y qué porcentaje del máximo es.
    await expect(page.getByText(/Según tu 1RM del/)).toBeVisible(WAIT);
    await expect(page.getByText(/esta carga es un \d+ % de tu 1RM\./)).toBeVisible();
  });

  test('1RM: sin marca no se muestra "según tu 1RM"', async ({ page }) => {
    await boot(page, new Backend());
    await openWorkout(page);
    await expect(heading(page, 'Press de banca')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Propuesta:/).first()).toBeVisible(WAIT);
    await expect(page.getByText(/Según tu 1RM/)).toHaveCount(0);
  });

  /** Recorre la movilidad guiada: Empezar y un movimiento por pantalla (Listo o Saltar este) hasta "Todo listo". */
  async function walkMobility(page: Page) {
    await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
    await expect(heading(page, 'Movilidad')).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Empezar', exact: true }).click();
    const progress = page.getByTestId('mobility-progress');
    await expect(progress).toBeVisible(WAIT);
    const total = Number(/de (\d+)/.exec(await progress.innerText())![1]);
    expect(total).toBeGreaterThan(1);
    for (let n = 1; n <= total; n++) {
      await expect(progress).toHaveText(`${n} de ${total}`);
      await page.getByRole('button', { name: 'Saltar este' }).click();
    }
    await expect(heading(page, 'Todo listo')).toBeVisible();
    await expect(page.getByText('Movilidad hecha.')).toBeVisible();
  }

  test('previa al Play: movilidad hecha de punta a punta y el entrenamiento guarda mobility_status "hecha"', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const backend = new Backend();
    await boot(page, backend);
    await openPrestart(page);
    await expect(page.getByText(/unos \d+ min/).first()).toBeVisible();
    await walkMobility(page);
    await page.getByRole('button', { name: /Empezar/ }).click();
    await expect(heading(page, 'Press de banca')).toBeVisible(WAIT);
    await begin(page, 'Calentamiento 1 de 2');
    await autoplay(page);
    await answerClosing(page);
    await main(page).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    expect(backend.logCalls).toHaveLength(1);
    expect(backend.logCalls[0]['mobility_status']).toBe('hecha');
    expect(backend.logCalls[0]).not.toHaveProperty('available_minutes');
  });

  test('previa al Play: omitir la movilidad pide confirmación y guarda "omitida"', async ({ page }) => {
    test.setTimeout(120_000);
    const backend = new Backend();
    await boot(page, backend);
    await openPrestart(page);
    await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
    await page.getByRole('button', { name: 'Omitir la movilidad' }).click();
    await expect(heading(page, '¿Omitir la movilidad?')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'bajo tu responsabilidad' })).toBeVisible();
    // "Volver" no omite: regresa a la movilidad sin avanzar al Play.
    await page.getByRole('button', { name: 'Volver a la movilidad' }).click();
    await expect(heading(page, 'Movilidad')).toBeVisible();
    await expect(page.getByRole('button', { name: /▶/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Omitir la movilidad' }).click();
    await page.getByRole('button', { name: 'Omito la movilidad bajo mi responsabilidad' }).click();
    await expect(page.getByText('Movilidad omitida bajo tu responsabilidad.')).toBeVisible();
    await page.getByRole('button', { name: /Empezar/ }).click();
    await expect(heading(page, 'Press de banca')).toBeVisible(WAIT);
    await begin(page, 'Calentamiento 1 de 2');
    await autoplay(page);
    await answerClosing(page);
    await main(page).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    expect(backend.logCalls[0]['mobility_status']).toBe('omitida');
  });

  test('previa al Play: sin tocar "menos tiempo" no se recorta ni se guarda available_minutes', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend);
    await openPrestart(page);
    await expect(page.getByText(/Lo que harás hoy \(2\)/)).toBeVisible();
    await expect(page.getByText('Ajustado para')).toHaveCount(0);
    // Abrir y cerrar el panel sin aplicar tampoco recorta.
    await page.getByRole('button', { name: 'Hoy tengo menos tiempo' }).click();
    await page.getByRole('button', { name: 'Mejor hago el día completo' }).click();
    await expect(page.getByText(/Lo que harás hoy \(2\)/)).toBeVisible();
    await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
    await page.getByRole('button', { name: 'Omitir la movilidad' }).click();
    await page.getByRole('button', { name: 'Omito la movilidad bajo mi responsabilidad' }).click();
    await page.getByRole('button', { name: /Empezar/ }).click();
    await expect(heading(page, 'Press de banca')).toBeVisible(WAIT);
    await begin(page, 'Calentamiento 1 de 2');
    await autoplay(page);
    await answerClosing(page);
    await main(page).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    expect(backend.logCalls[0]).not.toHaveProperty('available_minutes');
    expect((backend.logCalls[0]['sets'] as unknown[]).length).toBe(7);
  });

  test('previa al Play: "Hoy tengo menos tiempo" explica el recorte, se aplica y guarda available_minutes', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const backend = new Backend();
    backend.longDay = true;
    await boot(page, backend);
    await openPrestart(page);
    await page.getByRole('button', { name: 'Hoy tengo menos tiempo' }).click();
    await pickSelect(page, 'Minutos disponibles', /^30 min/);
    const preview = page.getByRole('status').filter({ hasText: /Qué se recorta|te alcanza el día completo/ });
    await expect(preview).toBeVisible(WAIT);
    // Con un día de 40 min y la movilidad, 30 min obliga a recortar y lo explica (no se recorta en silencio).
    await expect(preview.getByText('Qué se recorta:')).toBeVisible();
    await expect(preview.getByRole('listitem').first()).toBeVisible();
    await page.getByRole('button', { name: 'Aplicar este ajuste' }).click();
    await expect(heading(page, 'Ajustado para 30 min')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Volver al día completo' })).toBeVisible();
    await walkMobility(page);
    await page.getByRole('button', { name: /Empezar/ }).click();
    await expect(heading(page, 'Press de banca')).toBeVisible(WAIT);
    await begin(page, 'Calentamiento 1 de 2');
    await autoplay(page);
    await answerClosing(page);
    await main(page).click();
    await expect(heading(page, '¡Buen trabajo!')).toBeVisible(WAIT);
    expect(backend.logCalls[0]['available_minutes']).toBe(30);
    expect(backend.logCalls[0]['mobility_status']).toBe('hecha');
    // El recorte quitó series: hay menos de las 7 del día completo.
    expect((backend.logCalls[0]['sets'] as unknown[]).length).toBeLessThan(7);
  });

  test('previa al Play: "Volver al día completo" deshace el recorte y no guarda available_minutes', async ({
    page,
  }) => {
    const backend = new Backend();
    backend.longDay = true;
    await boot(page, backend);
    await openPrestart(page);
    await page.getByRole('button', { name: 'Hoy tengo menos tiempo' }).click();
    await pickSelect(page, 'Minutos disponibles', /^30 min/);
    await page.getByRole('button', { name: 'Aplicar este ajuste' }).click();
    await page.getByRole('button', { name: 'Volver al día completo' }).click();
    await expect(page.getByText('Ajustado para')).toHaveCount(0);
    await expect(page.getByText(/Lo que harás hoy \(2\)/)).toBeVisible();
  });

  test('comunidad: paginación con "Ver más" trae la página siguiente y desaparece al terminar', async ({ page }) => {
    const backend = new Backend();
    for (let n = 1; n <= 13; n++) {
      backend.publications.push({
        id: `pub-${n}`,
        name: `Rutina comunitaria ${String(n).padStart(2, '0')}`,
        description: 'Sintética',
        alias: 'Alguien',
        payload: { goal: 'hipertrofia', days_per_week: 1, place: 'gimnasio', days: [] },
        creator_snapshot: {},
        require_effort: n === 2,
        published_at: '2026-01-05T00:00:00Z',
        mine: false,
      });
    }
    await boot(page, backend);
    await page.goto('/comunidad');
    await expect(page.getByRole('heading', { name: 'Rutina comunitaria 01' })).toBeVisible(WAIT);
    await expect(page.getByRole('button', { name: /^Copiar a mis rutinas/ })).toHaveCount(10);
    await expect(page.getByText('Anota el esfuerzo en cada serie.')).toBeVisible();
    const more = page.getByRole('button', { name: 'Ver más' });
    await expect(more).toBeVisible();
    await more.click();
    await expect(page.getByRole('heading', { name: 'Rutina comunitaria 13' })).toBeVisible(WAIT);
    await expect(page.getByRole('button', { name: /^Copiar a mis rutinas/ })).toHaveCount(13);
    await expect(more).toHaveCount(0);
  });

  /** Abre el creador en el paso de ejercicios (360x640) con el catálogo de la prueba. */
  async function openCreatorStep2(page: Page, backend: Backend) {
    await boot(page, backend);
    await page.goto('/crear-rutina');
    await expect(heading(page, 'Tu plan')).toBeVisible(WAIT);
    await nextBtn(page).click();
    const search = page.getByRole('searchbox', { name: 'Buscar por nombre o por implemento' });
    await expect(search).toBeVisible(WAIT);
    return search;
  }

  test('creador: muestra todos los ejercicios con aviso de nivel o equipo y se pueden agregar', async ({ page }) => {
    const backend = new Backend();
    backend.extraCatalog = [
      catalogEntry('ex-adv', 'Arrancada de potencia', 'shoulders', 'barbell', 'expert'),
      catalogEntry('ex-kb', 'Swing con kettlebell', 'glutes', 'kettlebells'),
    ];
    const search = await openCreatorStep2(page, backend);
    await search.fill('arrancada');
    const adv = page.getByRole('button', { name: 'Agregar Arrancada de potencia' });
    await expect(adv).toBeVisible(WAIT);
    await expect(page.getByText(/Nivel/).first()).toBeVisible();
    await search.fill('swing');
    const kb = page.getByRole('button', { name: 'Agregar Swing con kettlebell' });
    await expect(kb).toBeVisible();
    await expect(page.getByText(/Falta: kettlebells/)).toBeVisible();
    await kb.click();
    await expect(page.getByRole('button', { name: 'Quitar Swing con kettlebell', exact: true })).toBeVisible();
    await search.fill('arrancada');
    await adv.click();
    await expect(page.getByRole('list', { name: 'Ejercicios de este día' })).toContainText('Arrancada de potencia');
    await expect(page.getByRole('list', { name: 'Ejercicios de este día' })).toContainText('Swing con kettlebell');
  });

  test('creador: lesión activa bloquea el ejercicio y "Mi profesional lo autorizó" lo habilita y se puede guardar', async ({
    page,
  }) => {
    const backend = new Backend();
    backend.injuries = [
      { id: 'inj-1', body_area: 'pecho', kind: 'lesion', year: 2025, status: 'activa', description: null },
    ];
    const search = await openCreatorStep2(page, backend);
    await search.fill('press de banca');
    await expect(page.getByRole('button', { name: 'Agregar Press de banca' })).toHaveCount(0);
    await expect(page.getByText(/No recomendado/).first()).toBeAttached();
    await page.getByRole('button', { name: 'Me lo autorizaron: Press de banca' }).click();
    const dialog = page.locator('ion-modal');
    await expect(dialog.getByText('Autorización de tu profesional')).toBeVisible(WAIT);
    // Lesión normal: no hay casilla de embarazo; "Autorizar" está habilitado y la autorización se registra.
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Autorizar', exact: true }).click();
    await expect.poll(() => backend.grantCalls.length).toBe(1);
    expect(backend.grantCalls[0]['p_exercise_id']).toBe(EX_BENCH);
    const add = page.getByRole('button', { name: 'Agregar Press de banca' });
    await expect(add).toBeVisible(WAIT);
    await add.click();
    await expect(page.getByRole('list', { name: 'Ejercicios de este día' })).toContainText('Press de banca');
    await expect(page.getByText(/Autorizado por tu profesional/).first()).toBeVisible();
    // Guardar la rutina con el ejercicio autorizado.
    await nextBtn(page).click();
    await nextBtn(page).click();
    await expect(heading(page, 'Revisar y guardar')).toBeVisible(WAIT);
    await nextBtn(page).click();
    // Los días 2 y 3 quedaron vacíos: avisa y pide confirmar.
    await page.locator('ion-alert').getByRole('button', { name: 'Guardar igual' }).click(WAIT);
    await expect(page).toHaveURL(/\/rutina$/, WAIT);
    expect(backend.savedRoutines).toHaveLength(1);
    expect(JSON.stringify(backend.savedRoutines[0])).toContain(EX_BENCH);
  });

  test('creador: buscar "barra" muestra la sección "Por implemento"', async ({ page }) => {
    const search = await openCreatorStep2(page, new Backend());
    await search.fill('barra');
    await expect(page.getByRole('heading', { name: /Por implemento/ }).first()).toBeVisible(WAIT);
    await expect(page.getByRole('button', { name: 'Agregar Press de banca' })).toBeVisible();
  });

  test('plantilla: con todos los ids en el catálogo no avisa de faltantes, se usa y se guarda', async ({ page }) => {
    test.setTimeout(90_000);
    const backend = new Backend();
    backend.extraCatalog = templateCatalog();
    await boot(page, backend);
    await page.goto('/plantilla/vuelta-al-primer');
    await expect(page.getByRole('button', { name: 'Usar rutina' })).toBeVisible(WAIT);
    await expect(page.getByText(/no están? en el catálogo/)).toHaveCount(0);
    await expect(page.getByText('Día 1 · Pecho y espalda')).toBeVisible();
    await page.getByRole('button', { name: 'Usar rutina' }).click();
    await expect(page).toHaveURL(/crear-rutina\?plantilla=vuelta-al-primer/);
    await expect(heading(page, 'Revisar y guardar')).toBeVisible(WAIT);
    await expect(page.getByText(/no está en el catálogo y se omitió/)).toHaveCount(0);
    await nextBtn(page).click();
    const confirm = page.locator('ion-alert').getByRole('button', { name: /Guardar igual|Guardar/ });
    if (
      await confirm
        .first()
        .isVisible({ timeout: 2000 })
        .catch(() => false)
    )
      await confirm.first().click();
    await expect(page).toHaveURL(/\/rutina$/, WAIT);
    expect(backend.savedRoutines).toHaveLength(1);
    const saved = backend.savedRoutines[0] as {
      name: string;
      require_effort?: boolean;
      days: { exercises?: unknown[] }[];
    };
    expect(saved.name).toBe('Vuelta al Primer');
    expect(saved.days).toHaveLength(5);
    expect(saved.require_effort).toBe(true);
    expect(JSON.stringify(saved)).toContain('Barbell_Bench_Press_-_Medium_Grip');
  });

  test('modo oscuro 360x640: axe (serious/critical) y capturas de comunidad, glosario, plantilla, compartir y previa', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const backend = new Backend();
    backend.extraCatalog = templateCatalog();
    backend.publications.push({
      id: 'pub-x',
      name: 'Empuje de la comunidad',
      description: 'Para empezar',
      alias: 'Alguien',
      payload: { goal: 'hipertrofia', days_per_week: 1, place: 'gimnasio', days: [] },
      creator_snapshot: { edad: '30-34', peso_kg: '80-84' },
      require_effort: true,
      published_at: '2026-01-05T00:00:00Z',
      mine: false,
    });
    await boot(page, backend);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.emulateMedia({ colorScheme: 'dark' });
    const failures: string[] = [];
    const darkScan = async (name: string) => {
      await page.waitForTimeout(700);
      const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      for (const v of bad)
        failures.push(
          `${name} · ${v.id} (${v.impact}): ${v.nodes
            .map((n) => n.target.join(' '))
            .slice(0, 4)
            .join(' | ')}`,
        );
      await page.screenshot({ path: shot(`oscuro-${name}`), fullPage: false });
    };
    const overflow = async (name: string) => {
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      if (w > 360) failures.push(`${name}: desborde horizontal (scrollWidth ${w})`);
    };

    await page.goto('/comunidad');
    await expect(page.getByText('Empuje de la comunidad')).toBeVisible(WAIT);
    await darkScan('comunidad');
    await overflow('comunidad');

    await page.goto('/glosario');
    await expect(page.getByText(/RIR/).first()).toBeVisible(WAIT);
    await darkScan('glosario');
    await overflow('glosario');

    await page.goto('/plantilla/vuelta-al-primer');
    await expect(page.getByRole('button', { name: 'Usar rutina' })).toBeVisible(WAIT);
    await darkScan('plantilla');
    await overflow('plantilla');

    await page.goto('/rutinas');
    await page
      .getByRole('button', { name: /^Compartir con todos/ })
      .first()
      .click();
    await expect(
      page
        .locator('ion-modal')
        .getByText(/datos personales/i)
        .first(),
    ).toBeVisible(WAIT);
    await darkScan('compartir');

    await page.goto(`/entrenar/${DAY_ID}`);
    await expect(heading(page, 'Antes de empezar')).toBeVisible(WAIT);
    await darkScan('previa-resumen');
    await page.getByRole('button', { name: 'Hoy tengo menos tiempo' }).click();
    await darkScan('previa-menos-tiempo');
    await page.getByRole('button', { name: 'Mejor hago el día completo' }).click();
    await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
    await darkScan('previa-movilidad');
    await overflow('previa-movilidad');
    await page.getByRole('button', { name: 'Empezar', exact: true }).click();
    await darkScan('previa-movimiento');
    await overflow('previa-movimiento');
    await page.getByRole('button', { name: 'Omitir la movilidad' }).click();
    await darkScan('previa-omitir');
    await page.getByRole('button', { name: 'Omito la movilidad bajo mi responsabilidad' }).click();
    await darkScan('previa-listo');
    expect(failures, failures.join('\n')).toEqual([]);
  });

  test('plantilla: sin los ejercicios en el catálogo lo dice (omitidos)', async ({ page }) => {
    await boot(page, new Backend());
    await page.goto('/plantilla/vuelta-al-primer');
    await expect(page.getByText(/no están en el catálogo y se omitieron/)).toBeVisible(WAIT);
  });
});

// ------------------------------------------------------------------ desbordes y símbolos (320 a 414 px)

const AUDIT_WIDTHS = [320, 360, 375, 390, 414];

/**
 * Revisa la pantalla abierta: sin desborde horizontal, ningún elemento visible fuera del ancho y sin símbolos
 * prohibidos (";" "=" "≈" "~" "→" "≥" "≤") en el texto visible ni en aria-label, title y placeholder.
 */
async function auditScreen(page: Page, screen: string, failures: string[], symbols = true) {
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => {
    const W = window.innerWidth;
    const bad: string[] = [];
    const describe = (el: Element) => {
      const t = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : ''}${t ? ` "${t}"` : ''}`;
    };
    const scrollsX = (el: Element) => {
      const o = getComputedStyle(el).overflowX;
      return (o === 'auto' || o === 'scroll') && el.scrollWidth > el.clientWidth;
    };
    const hidden = (el: Element) =>
      !(el as HTMLElement).checkVisibility?.({ checkOpacity: false, checkVisibilityCSS: true }) ||
      !!el.closest('.ion-page-hidden, [hidden], [inert], ion-toast, ion-popover:not(.overlay-hidden), .pz-sr-only') ||
      el.closest('ion-modal')?.classList.contains('overlay-hidden') === true;
    const offending: Element[] = [];
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
      if (['SCRIPT', 'STYLE', 'ION-RIPPLE-EFFECT', 'CANVAS'].includes(el.tagName)) continue;
      if (hidden(el)) continue;
      let scrollParent = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (scrollsX(p)) {
          scrollParent = true;
          break;
        }
      }
      if (scrollParent) continue;
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      if (b.right > W + 1 || b.left < -1) offending.push(el);
    }
    for (const el of offending) {
      if (el.parentElement && offending.includes(el.parentElement)) continue;
      bad.push(`fuera de ancho: ${describe(el)}`);
    }
    // iOS hace zoom al enfocar un campo con letra menor de 16 px. Los botones del pie deben medir al menos 44 px.
    for (const f of Array.from(
      document.body.querySelectorAll(
        'input:not([type=hidden]):not([type=radio]):not([type=checkbox]), textarea, select',
      ),
    )) {
      if (hidden(f)) continue;
      const fs = parseFloat(getComputedStyle(f).fontSize);
      if (fs < 16) bad.push(`letra de ${fs} px (iOS hace zoom): ${describe(f)}`);
    }
    for (const t of Array.from(document.querySelectorAll('ion-footer ion-button, ion-footer button'))) {
      if (hidden(t)) continue;
      const bx = t.getBoundingClientRect();
      if (bx.height < 44 || bx.width < 44)
        bad.push(`objetivo menor de 44 px: ${describe(t)} (${Math.round(bx.width)}x${Math.round(bx.height)})`);
    }
    const sw = document.documentElement.scrollWidth;
    if (sw > W) bad.push(`scrollWidth ${sw} > ${W}`);
    const syms: string[] = [];
    const re = /[;≈~→≥≤×]|\s=\s/;
    const lines = (document.body.innerText ?? '').split('\n');
    for (const l of lines) if (re.test(l)) syms.push(`texto: ${l.trim().slice(0, 90)}`);
    for (const el of Array.from(document.body.querySelectorAll('[aria-label],[title],[placeholder]'))) {
      if (hidden(el)) continue;
      for (const a of ['aria-label', 'title', 'placeholder']) {
        const v = el.getAttribute(a);
        if (v && re.test(v)) syms.push(`${a}: ${v.slice(0, 90)}`);
      }
    }
    return { bad: Array.from(new Set(bad)), syms: Array.from(new Set(syms)), W };
  });
  for (const b of r.bad) failures.push(`[${r.W}px] ${screen} · ${b}`);
  if (symbols) for (const s of r.syms) failures.push(`[${r.W}px] ${screen} · símbolo · ${s}`);
}

test.describe('desbordes y símbolos en todas las pantallas', () => {
  test('sin sesión: inicio de sesión, registro y recuperar a 320 y 414 px', async ({ page }) => {
    const failures: string[] = [];
    await boot(page, new Backend(), { seedSession: false });
    for (const width of [320, 414]) {
      await page.setViewportSize({ width, height: 700 });
      for (const [n, u] of [
        ['login', '/login'],
        ['registro', '/registro'],
        ['recuperar', '/recuperar'],
      ] as const) {
        await page.goto(u);
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await auditScreen(page, n, failures);
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });

  for (const width of AUDIT_WIDTHS) {
    test(`ancho ${width}: rutas y estados clave sin desborde ni símbolos`, async ({ page }) => {
      test.setTimeout(420_000);
      const failures: string[] = [];
      const backend = new Backend();
      backend.extraCatalog = templateCatalog();
      backend.partnerOffers = true;
      backend.pregnancy = 'embarazada';
      backend.publications.push({
        id: 'pub-x',
        name: 'Empuje de la comunidad',
        description: 'Para empezar',
        alias: 'Alguien',
        payload: { goal: 'hipertrofia', days_per_week: 1, place: 'gimnasio', days: [] },
        creator_snapshot: { edad: '30-34', peso_kg: '80-84' },
        require_effort: true,
        published_at: '2026-01-05T00:00:00Z',
        mine: false,
      });
      await boot(page, backend);
      await page.setViewportSize({ width, height: 700 });
      const visit = async (name: string, url: string) => {
        await page.goto(url);
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await auditScreen(page, name, failures);
      };
      const step = async (name: string, fn: () => Promise<void>) => {
        try {
          await fn();
        } catch (e) {
          failures.push(`[${width}px] ${name} · no se pudo recorrer: ${(e as Error).message.split('\n')[0]}`);
        }
      };

      for (const [n, u] of [
        ['home', '/home'],
        ['rutina', '/rutina'],
        ['rutinas', '/rutinas'],
        ['plantilla', '/plantilla/vuelta-al-primer'],
        ['comunidad', '/comunidad'],
        ['progreso', '/progreso'],
        ['informe', '/informe'],
        ['evolucion', '/evolucion'],
        ['tu', '/tu'],
        ['perfil', '/perfil'],
        ['mis-datos', '/mis-datos'],
        ['pareja', '/pareja'],
        ['ejercicios-propios', '/ejercicios-propios'],
        ['mensajes', '/mensajes'],
        ['ciencia', '/ciencia'],
        ['glosario', '/glosario'],
      ] as const)
        await step(n, () => visit(n, u));

      await step('ejercicio propio (formulario)', async () => {
        await page.goto('/ejercicios-propios');
        await page
          .getByRole('button', { name: /Crear|Nuevo|Agregar/ })
          .first()
          .click({ timeout: 8000 });
        await auditScreen(page, 'formulario de ejercicio propio', failures);
      });

      await step('equipo', async () => {
        await page.goto('/tu');
        await page.getByRole('button', { name: /Equipo de entrenamiento/ }).click({ timeout: 8000 });
        await auditScreen(page, 'equipo (modal)', failures);
      });

      await step('creador', async () => {
        await page.goto('/crear-rutina');
        await expect(heading(page, 'Tu plan')).toBeVisible(WAIT);
        await auditScreen(page, 'crear 1 plan', failures);
        await nextBtn(page).click();
        await auditScreen(page, 'crear 2 ejercicios', failures);
        const search = page.getByRole('searchbox', { name: /Buscar/ });
        await search.fill('press de banca');
        await auditScreen(page, 'crear 2 buscar (bloqueado por embarazo)', failures);
        await page
          .getByRole('button', { name: /Me lo autorizaron: Press de banca/ })
          .first()
          .click({ timeout: 8000 });
        await auditScreen(page, 'autorización (embarazo)', failures);
        await page
          .getByRole('button', { name: /Cancelar/ })
          .first()
          .click({ timeout: 4000 })
          .catch(() => undefined);
        await page
          .getByRole('button', { name: /Agregar Extensión/ })
          .first()
          .click({ timeout: 3000 })
          .catch(() => undefined);
      });

      await step('publicar', async () => {
        await page.goto('/rutinas');
        await page
          .getByRole('button', { name: /^Compartir con todos/ })
          .first()
          .click();
        await expect(
          page
            .locator('ion-modal')
            .getByText(/datos personales|cuentas verán/i)
            .first(),
        ).toBeVisible(WAIT);
        await auditScreen(page, 'publicar (hoja)', failures);
      });

      await step('entrenamiento', async () => {
        await page.goto(`/entrenar/${DAY_ID}`);
        await expect(heading(page, 'Antes de empezar')).toBeVisible(WAIT);
        await auditScreen(page, 'previa', failures);
        await page.getByRole('button', { name: 'Hoy tengo menos tiempo' }).click();
        await auditScreen(page, 'previa menos tiempo', failures);
        await page.getByRole('button', { name: 'Mejor hago el día completo' }).click();
        await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
        await auditScreen(page, 'movilidad', failures);
        await page.getByRole('button', { name: 'Empezar', exact: true }).click();
        await auditScreen(page, 'movilidad: movimiento', failures);
        await page.getByRole('button', { name: 'Empezar ya' }).click();
        await auditScreen(page, 'movilidad: en curso', failures);
        await page.getByRole('button', { name: 'Omitir la movilidad' }).click();
        await auditScreen(page, 'omitir movilidad', failures);
        await page.getByRole('button', { name: 'Omito la movilidad bajo mi responsabilidad' }).click();
        await page.getByRole('button', { name: /Empezar/ }).click();
        await expect(heading(page, 'Press de banca')).toBeVisible(WAIT);
        await auditScreen(page, 'presentación del ejercicio', failures);
        await begin(page, 'Calentamiento 1 de 2');
        await auditScreen(page, 'serie de calentamiento', failures);
        await main(page).click();
        await expect(heading(page, 'Descansa')).toBeVisible(WAIT);
        await auditScreen(page, 'descanso', failures);
        await skipRest(page);
        await main(page).click();
        await skipRest(page);
        await expect(heading(page, 'Serie principal')).toBeVisible(WAIT);
        await auditScreen(page, 'serie principal', failures);
        await main(page).click();
        await expect(heading(page, '¿Cuántas más podías hacer?')).toBeVisible(WAIT);
        await auditScreen(page, 'pregunta de esfuerzo', failures);
        await page.getByRole('button', { name: /Me quedaba 1/ }).click();
        await skipRest(page);
        await expect(heading(page, 'Serie más liviana')).toBeVisible(WAIT);
        await main(page).click();
        await page.getByRole('button', { name: /Me quedaban 2/ }).click();
        await page
          .getByRole('radio', { name: '8', exact: true })
          .click({ timeout: 2000 })
          .catch(() => undefined);
        await main(page).click();
        await expect(heading(page, 'Extensión de piernas')).toBeVisible(WAIT);
        await begin(page, 'Serie 1 de 2');
        await main(page).click();
        await page.getByRole('button', { name: /Me quedaban 2/ }).click();
        await skipRest(page);
        await main(page).click();
        await page.getByRole('button', { name: /Me quedaba 1/ }).click();
        await expect(heading(page, 'Bajada de peso')).toBeVisible(WAIT);
        await main(page).click();
        await page.getByRole('button', { name: /No podía ni una más/ }).click();
        await page
          .getByRole('radio', { name: '8', exact: true })
          .click({ timeout: 2000 })
          .catch(() => undefined);
        await main(page).click();
        await expect(heading(page, '¡Terminaste!')).toBeVisible(WAIT);
        await auditScreen(page, 'fin del día', failures);
      });

      expect(failures, failures.join('\n')).toEqual([]);
    });
  }
});

// ------------------------------------------------------------------ esta semana, versión y apariencia

const FORBIDDEN = /[;=≈~→≥≤×]/;

test.describe('tarjeta Esta semana', () => {
  async function openReport(page: Page, width = 360) {
    const backend = new Backend();
    backend.historyMode = 'subir';
    backend.weekAnchored = true;
    await boot(page, backend);
    await page.setViewportSize({ width, height: 640 });
    await page.goto('/informe');
    await expect(heading(page, 'Esta semana')).toBeVisible(WAIT);
    return backend;
  }

  test('muestra frases cortas, abre el motivo y no usa símbolos', async ({ page }) => {
    await openReport(page);
    const card = page.locator('app-weekly-card');
    const lines = card.locator('details.line > summary');
    await expect(lines.first()).toBeVisible(WAIT);
    expect(await lines.count()).toBeLessThanOrEqual(6);
    const first = lines.first();
    expect(((await first.textContent()) ?? '').trim().split(/\s+/).length).toBeLessThanOrEqual(8);
    expect(await card.innerText()).not.toMatch(FORBIDDEN);
    await first.click();
    await expect(card.locator('details.line[open] .detail')).toBeVisible();
    await page.screenshot({ path: shot('semana-tarjeta-light'), fullPage: false });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot('semana-tarjeta-dark'), fullPage: false });
    await axeScan(page, 'informe con la tarjeta Esta semana');
  });

  test('aplicar a la rutina: hoja con casillas, frases del cambio y guardado solo al confirmar', async ({ page }) => {
    const backend = await openReport(page);
    await page.getByRole('button', { name: 'Aplicar a mi rutina' }).click();
    const sheet = page.locator('ion-modal');
    await expect(sheet.getByText('Nada se guarda aún.')).toBeVisible(WAIT);
    await page.waitForTimeout(700);
    await expect(sheet.getByText('El peso nuevo se usa en tu próxima sesión.')).toBeVisible();
    const box = sheet.getByRole('checkbox').first();
    await expect(box).toBeChecked();
    await expect(sheet.getByText(/pasa de 2 a 3 series/)).toBeVisible();
    expect(await sheet.innerText()).not.toMatch(FORBIDDEN);
    await page.screenshot({ path: shot('semana-aplicar-light'), fullPage: false });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot('semana-aplicar-dark'), fullPage: false });
    await axeScan(page, 'hoja aplicar a mi rutina');
    // Nada cambió todavía.
    expect(backend.updatedRoutines).toHaveLength(0);
    // Sin casillas marcadas no se puede guardar.
    await box.click();
    await expect(box).not.toBeChecked();
    await expect(sheet.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    await box.click();
    await expect(box).toBeChecked();
    await sheet.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Rutina actualizada.')).toBeVisible(WAIT);
    expect(backend.updatedRoutines).toHaveLength(1);
    const days = backend.updatedRoutines[0].routine['days'] as { exercises: { exercise_id: string; sets: number }[] }[];
    expect(days[0].exercises.find((e) => e.exercise_id === EX_BENCH)?.sets).toBe(3);
  });

  test('cancelar la hoja no guarda nada', async ({ page }) => {
    const backend = await openReport(page);
    await page.getByRole('button', { name: 'Aplicar a mi rutina' }).click();
    await page.locator('ion-modal').getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.locator('ion-modal.show-modal')).toHaveCount(0);
    expect(backend.updatedRoutines).toHaveLength(0);
  });
});

test.describe('versión de la app', () => {
  const route = (page: Page, version: string) =>
    page.route('**/version.json*', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ version, notes: ['Textos más cortos', 'Apariencia clara u oscura'] }),
      }),
    );

  test('muestra la versión y dice que estás al día', async ({ page }) => {
    await boot(page, new Backend());
    const pkg = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
    await route(page, pkg);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/tu');
    await expect(page.getByText(`Versión ${pkg}`)).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Buscar actualización' }).click();
    await expect(page.getByText('Estás al día.')).toBeVisible(WAIT);
  });

  test('con una versión nueva muestra las novedades y el botón Actualizar', async ({ page }) => {
    await boot(page, new Backend());
    await route(page, '99.0.0');
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/tu');
    await page.getByRole('button', { name: 'Buscar actualización' }).click();
    await expect(page.getByText('Hay una versión nueva: 99.0.0')).toBeVisible(WAIT);
    await expect(page.getByText('Textos más cortos')).toBeVisible();
    await page.getByText('Versión de la app').scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot('tu-version-light'), fullPage: false });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot('tu-version-dark'), fullPage: false });
    const reload = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Actualizar' }).click();
    await reload;
  });

  test('sin internet no inventa nada', async ({ page }) => {
    await boot(page, new Backend());
    await page.route('**/version.json*', (r) => r.abort());
    await page.goto('/tu');
    await page.getByRole('button', { name: 'Buscar actualización' }).click();
    await expect(page.getByText('No pudimos buscar. Revisa tu internet.')).toBeVisible(WAIT);
  });
});

test.describe('apariencia', () => {
  const bg = (page: Page) =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--pz-bg').trim());

  test('Oscura se aplica al instante y sigue tras recargar', async ({ page }) => {
    await boot(page, new Backend());
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/tu');
    expect(await bg(page)).toBe('#fffdf0');
    await page.getByRole('radio', { name: /Oscura/ }).check({ force: true });
    await expect(page.locator('html')).toHaveClass(/dg-dark/);
    expect(await bg(page)).toBe('#15121c');
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dg-dark/);
    expect(await bg(page)).toBe('#15121c');
    await page.screenshot({ path: shot('tu-apariencia-dark'), fullPage: false });
  });

  test('Clara gana al teléfono oscuro y Automática lo sigue', async ({ page }) => {
    await boot(page, new Backend());
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/tu');
    expect(await bg(page)).toBe('#15121c');
    await page.getByRole('radio', { name: /Clara/ }).check({ force: true });
    expect(await bg(page)).toBe('#fffdf0');
    await page.reload();
    expect(await bg(page)).toBe('#fffdf0');
    await page.getByRole('radio', { name: /Automática/ }).check({ force: true });
    expect(await bg(page)).toBe('#15121c');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => bg(page)).toBe('#fffdf0');
    await expect(page.locator('html')).not.toHaveClass(/ion-palette-dark/);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/ion-palette-dark/);
  });
});

test.describe('revisión final a 360 px: pantallas nuevas y pendientes', () => {
  test('previa de movilidad: botones de 44 px, un movimiento por pantalla y Cómo se nota tocable', async ({ page }) => {
    await boot(page, new Backend());
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto(`/entrenar/${DAY_ID}`);
    await expect(heading(page, 'Antes de empezar')).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
    await expect(heading(page, 'Movilidad')).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Empezar', exact: true }).click();
    await expect(page.getByTestId('mobility-progress')).toHaveText(/^1 de \d+$/);
    for (const name of ['Empezar ya', 'Pausa', 'Saltar este']) {
      const box = await page.getByRole('button', { name }).boundingBox();
      expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
    }
    await expect(page.locator('.head')).not.toContainText('·');
    const how = page.locator('.step-note summary').first();
    await expect(how).toBeVisible();
    expect((await how.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(300);
      await page.screenshot({ path: shot(`previa-movilidad-${scheme}`), fullPage: false });
    }
    await axeScan(page, 'previa: movilidad');
  });

  test('creador con ejercicios: cabecera con objetivos de 44 px y sin Limpiar todos', async ({ page }) => {
    const backend = new Backend();
    backend.places = ['otro_gimnasio'];
    backend.extraCatalog = templateCatalog();
    await boot(page, backend);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/crear-rutina');
    await expect(heading(page, 'Tu plan')).toBeVisible(WAIT);
    await nextBtn(page).click();
    const search = page.getByRole('searchbox', { name: /Buscar/ });
    await search.fill('press de banca');
    await page.getByRole('button', { name: 'Agregar Press de banca', exact: true }).click();
    await search.fill('remo');
    await page
      .getByRole('button', { name: /^Agregar / })
      .first()
      .click();
    await expect(page.locator('ion-toast')).toHaveCount(0, WAIT);
    await expect(page.getByRole('button', { name: /Limpiar todos/ })).toHaveCount(0);
    for (const b of await page.locator('ion-header ion-button:visible').all()) {
      const box = await b.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(300);
      await page.screenshot({ path: shot(`creador-ejercicios-${scheme}`), fullPage: false });
    }
    await axeScan(page, 'creador con ejercicios agregados');
  });

  for (const width of AUDIT_WIDTHS) {
    test(`ancho ${width}: informe con Esta semana, hoja de aplicar y versión sin desborde ni símbolos`, async ({
      page,
    }) => {
      const failures: string[] = [];
      const backend = new Backend();
      backend.historyMode = 'subir';
      backend.weekAnchored = true;
      await boot(page, backend);
      await page.route('**/version.json*', (r) =>
        r.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ version: '99.0.0', notes: ['Textos más cortos', 'Apariencia clara u oscura'] }),
        }),
      );
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/informe');
      await expect(page.locator('app-weekly-card details.line').first()).toBeVisible(WAIT);
      await page.locator('app-weekly-card details.line > summary').first().click();
      await auditScreen(page, 'informe: esta semana', failures);
      await page.getByRole('button', { name: 'Aplicar a mi rutina' }).click();
      await expect(page.getByText('Nada se guarda aún.')).toBeVisible(WAIT);
      await auditScreen(page, 'hoja: aplicar a mi rutina', failures);
      await page.locator('ion-modal').getByRole('button', { name: 'Cancelar' }).click();
      await page.goto('/tu');
      await page.getByRole('button', { name: 'Buscar actualización' }).click();
      await expect(page.getByText('Hay una versión nueva: 99.0.0')).toBeVisible(WAIT);
      await auditScreen(page, 'tú: versión y apariencia', failures);
      await page.goto('/home');
      await expect(page.getByRole('link', { name: 'Ver sugerencias' })).toBeVisible(WAIT);
      await auditScreen(page, 'home con sugerencias', failures);
      expect(failures, failures.join('\n')).toEqual([]);
    });
  }
});
