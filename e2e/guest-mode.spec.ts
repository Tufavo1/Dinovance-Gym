import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * Modo invitado punta a punta, SIN servidor real: el tráfico a Supabase (http://127.0.0.1:54421) se intercepta y
 * responde con datos sintéticos. Verifica que el invitado solo llama a las funciones guest_*, que no escribe nada en
 * el navegador y que las pantallas nuevas no se desbordan ni usan símbolos prohibidos.
 */

const API = 'http://127.0.0.1:54421';
const WAIT = { timeout: 15_000 };

const BENCH = 'Barbell_Bench_Press_-_Medium_Grip';
const LEG = 'Leg_Extensions';
const CURL = 'Standing_Biceps_Cable_Curl';

const exercise = (id: string, es: string, muscle: string, equipment: string, mechanic = 'compound') => ({
  id,
  name: id.replace(/_/g, ' '),
  name_es: es,
  category: 'strength',
  level: 'beginner',
  force_type: 'push',
  mechanic,
  equipment,
  primary_muscles: [muscle],
  secondary_muscles: [],
  instructions: ['Ejecuta con control.'],
  images: [],
  exercise_muscles: [{ muscle_code: muscle, role: 'principal', position: 1, source: 'dataset' }],
});

const CATALOG = [
  exercise(BENCH, 'Press de banca plano', 'chest', 'barbell'),
  exercise(LEG, 'Extensión de cuádriceps', 'quadriceps', 'machine', 'isolation'),
  exercise(CURL, 'Curl de bíceps en polea', 'biceps', 'cable', 'isolation'),
];

const item = (exercise_id: string) => ({ exercise_id, sets: 2, reps_min: 8, reps_max: 12, rest_seconds: 30 });
const pub = (id: string, name: string, ids: string[]) => ({
  id,
  name,
  description: 'Rutina sintética de prueba',
  require_effort: false,
  published_at: '2026-01-05T00:00:00Z',
  payload: {
    goal: 'salud_general',
    days_per_week: 1,
    place: 'otro_gimnasio',
    days: [{ day_index: 1, name: 'Día A', exercises: ids.map(item) }],
  },
});
const PUBLICATIONS = [
  pub('pub-brazos', 'Brazos sintéticos', [CURL, BENCH]),
  pub('pub-piernas', 'Piernas sintéticas', [LEG]),
];

/** Todo lo que el navegador le pide al servidor simulado, para comprobar que solo hay lecturas guest_*. */
class GuestBackend {
  calls: string[] = [];
  withAuth = 0;

  private json(route: Route, body: unknown) {
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
      },
      body: JSON.stringify(body),
    });
  }

  async handle(route: Route) {
    const req = route.request();
    if (req.method() === 'OPTIONS') return this.json(route, null);
    const path = new URL(req.url()).pathname;
    this.calls.push(`${req.method()} ${path}`);
    if ((req.headers()['authorization'] ?? '').includes('authenticated')) this.withAuth++;
    switch (path) {
      case '/rest/v1/rpc/guest_catalog_exercises':
        return this.json(route, CATALOG);
      case '/rest/v1/rpc/guest_area_muscles':
        return this.json(route, [{ area: 'rodilla', muscle: 'quadriceps', risk: 'alto' }]);
      case '/rest/v1/rpc/guest_catalog_contraindications':
        return this.json(route, []);
      case '/rest/v1/rpc/guest_list_publications':
        return this.json(route, PUBLICATIONS);
      default:
        return this.json(route, null);
    }
  }
}

async function boot(page: Page): Promise<GuestBackend> {
  const backend = new GuestBackend();
  await page.route(`${API}/**`, (route) => backend.handle(route));
  await page.route('https://raw.githubusercontent.com/**', (route) => route.fulfill({ status: 200, body: '' }));
  // Permiso de avisos sin decidir, igual en cualquier navegador de prueba.
  await page.addInitScript(() => {
    if (typeof Notification !== 'undefined')
      Object.defineProperty(Notification, 'permission', { get: () => 'default' });
  });
  return backend;
}

/** Pestaña de la barra inferior de la pantalla visible (Ionic conserva las anteriores en el DOM). */
const tab = (page: Page, name: string) => page.locator('app-tab-bar').getByRole('link', { name, exact: true }).last();

/** Botón de Ionic: según tenga o no ruta, el navegador lo ve como botón o como enlace. */
const action = (page: Page, name: string) =>
  page
    .getByRole('button', { name, exact: true })
    .or(page.getByRole('link', { name, exact: true }))
    .first();

const card = (page: Page, name: string) => page.locator('a.card', { hasText: name });

/** Al abrir la app sin sesión se entra directo a la lista de rutinas, sin login ni preguntas. */
async function openApp(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/invitado$/, WAIT);
  await expect(page.getByRole('heading', { name: 'Para empezar' })).toBeVisible(WAIT);
}

/** Cuestionario temporal de una sola pantalla: nivel intermedio, gimnasio y, si se pide, lesión de rodilla. */
async function answerQuiz(page: Page, opts: { knee: boolean }) {
  await expect(page).toHaveURL(/\/invitado\/cuestionario/, WAIT);
  await expect(page.getByRole('heading', { name: 'Para saber si te conviene' })).toBeVisible(WAIT);
  await page.waitForTimeout(800); // deja terminar la transición de página de Ionic
  await page.getByRole('radio', { name: /Intermedio/ }).check({ force: true });
  await page.getByRole('radio', { name: 'Otro gimnasio' }).check({ force: true });
  const injury = page.getByRole('group', { name: '¿Tienes una lesión activa?' });
  if (opts.knee) {
    await injury.getByRole('radio', { name: /^Sí/ }).check({ force: true });
    await page.getByRole('checkbox', { name: 'Rodilla' }).check({ force: true });
  } else {
    await injury.getByRole('radio', { name: 'No', exact: true }).check({ force: true });
  }
  await page
    .getByRole('group', { name: '¿Embarazo o posparto?' })
    .getByRole('radio', { name: 'No', exact: true })
    .check({ force: true });
  await page.getByRole('button', { name: 'Listo' }).click();
}

/** Abre una rutina de la lista, toca Empezar y responde el cuestionario: vuelve a la rutina con su veredicto. */
async function openAndAnswer(page: Page, name: string, opts: { knee: boolean }) {
  await card(page, name).click();
  await expect(page.getByRole('button', { name: /^Empezar/ })).toBeVisible(WAIT);
  await page.getByRole('button', { name: /^Empezar/ }).click();
  await answerQuiz(page, opts);
  await expect(page).toHaveURL(/\/invitado\/(comunidad|plantilla)\//, WAIT);
}

async function startGuest(page: Page, opts: { knee: boolean }) {
  await openApp(page);
  await openAndAnswer(page, 'Brazos sintéticos', opts);
  await tab(page, 'Rutinas').click();
  await expect(page).toHaveURL(/\/invitado$/);
}

/** Lo que quedó guardado en el navegador: localStorage, sessionStorage y nombres de bases IndexedDB con datos. */
async function browserStorage(page: Page) {
  return page.evaluate(async () => {
    const dbs = (await indexedDB.databases?.()) ?? [];
    return {
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
      idb: dbs.map((d) => d.name ?? ''),
    };
  });
}

const main = (page: Page) => page.locator('ion-footer .main');

/** Recorre el día con respuestas neutras hasta el cierre. */
async function autoplay(page: Page) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (await page.getByRole('heading', { name: '¡Terminaste!' }).isVisible()) return;
    if (await page.getByRole('heading', { name: 'Descansa' }).isVisible()) {
      await page.getByRole('button', { name: 'Saltar descanso' }).click();
    } else if (await page.getByText('¿Qué pasó?').isVisible()) {
      await page.getByRole('button', { name: 'Cansancio' }).click();
    } else if (await page.getByRole('heading', { name: '¿Cómo te resultó la serie?' }).isVisible()) {
      await page.getByRole('button', { name: /^Justo/ }).click();
    } else if (await page.getByRole('heading', { name: '¡Listo!' }).isVisible()) {
      await page.getByRole('radio', { name: '8', exact: true }).click();
      await main(page).click();
    } else if (await main(page).isVisible()) {
      const label = (await main(page).innerText()).trim();
      if (/^(Empezar|Continuar|Serie extra)/i.test(label)) {
        await main(page).click();
        await page.waitForTimeout(4500);
      } else if (/lista$|^Listo$|^Terminar el día$|^Siguiente ejercicio$/i.test(label)) {
        await main(page).click();
      }
    }
    await page.waitForTimeout(250);
  }
  throw new Error('autoplay: no se llegó al cierre del día');
}

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function axeScan(page: Page, screen: string) {
  await page.waitForTimeout(800); // deja terminar la transición de página de Ionic
  const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(
    violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    `violaciones axe en ${screen}`,
  ).toEqual([]);
}

test.describe('modo invitado (backend simulado)', () => {
  test('flujo completo: abrir sin login, rutinas, Empezar, cuestionario, veredicto, entrenar, resumen y Tú', async ({
    page,
  }) => {
    const backend = await boot(page);
    await openApp(page);

    // Sin login ni preguntas: la lista se ve de inmediato, sin veredicto y con una línea corta.
    await expect(page.getByText('Responde 4 preguntas para saber si te conviene').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'De la comunidad' })).toBeVisible(WAIT);
    await expect(card(page, 'Brazos sintéticos')).toBeVisible(WAIT);
    await expect(page.getByText('Recomendable para ti')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link')).toHaveText([
      'Rutinas',
      'Tú',
    ]);

    // Empezar pide el cuestionario (una sola pantalla) y vuelve a la rutina con su veredicto.
    await openAndAnswer(page, 'Brazos sintéticos', { knee: true });
    await expect(page.getByText('Recomendable para ti').first()).toBeVisible(WAIT);

    // La otra rutina, con la rodilla lesionada, trae la advertencia de salud a la vista y no se puede copiar ni publicar.
    await tab(page, 'Rutinas').click();
    await expect(card(page, 'Piernas sintéticas')).toContainText('No recomendable para ti', WAIT);
    await expect(card(page, 'Brazos sintéticos')).toContainText('Recomendable para ti');
    await expect(card(page, 'Vuelta al Primer')).toContainText(/recomendable|ajustes/i);
    await card(page, 'Piernas sintéticas').click();
    await expect(page.getByText('No recomendable para ti').first()).toBeVisible(WAIT);
    await expect(page.getByText('rodilla').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /copiar|publicar|compartir/i })).toHaveCount(0);
    await tab(page, 'Rutinas').click();

    // Entrenar la rutina de brazos con un solo toque en Empezar.
    await card(page, 'Brazos sintéticos').click();
    await page.getByRole('button', { name: 'Empezar Día A' }).click();
    await expect(page).toHaveURL(/\/invitado\/entrenar\//);
    await expect(page.getByRole('heading', { name: 'Antes de empezar' })).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
    await page.getByRole('button', { name: 'Omitir la movilidad' }).click();
    await page.getByRole('button', { name: 'Omito la movilidad bajo mi responsabilidad' }).click();
    await page.getByRole('button', { name: /Empezar/ }).click();
    // Explicación del permiso de avisos: "Ahora no" no guarda nada para el invitado.
    await expect(page.getByRole('dialog', { name: 'Avisos de descanso' })).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Ahora no' }).click();
    await expect(page.getByRole('dialog', { name: 'Avisos de descanso' })).toHaveCount(0);
    await expect(main(page)).toBeVisible(WAIT);

    // Unas series y cierre del día.
    await autoplay(page);
    await expect(page.getByRole('heading', { name: '¡Terminaste!' })).toBeVisible();
    const q = (key: string) => page.locator(`[data-question="${key}"]`);
    for (const r of await page.locator('[data-question^="rating:"]').all())
      await r.getByRole('radio', { name: '8', exact: true }).click();
    await q('session_rpe').getByRole('radio', { name: /Duro/ }).click();
    await q('readiness').getByRole('radio', { name: '3', exact: true }).click();
    await q('fatigue').getByRole('radio', { name: '2', exact: true }).click();
    await q('discomfort').getByRole('button', { name: 'Sin molestias' }).click();
    await q('guide_rating').getByRole('button').nth(3).click();
    await expect(main(page)).toHaveText('Ver resumen');
    await main(page).click();

    // Resumen una sola vez: "Crear cuenta para guardarlo" primario y "Salir" secundario.
    await expect(page.getByRole('heading', { name: '¡Buen trabajo!' })).toBeVisible(WAIT);
    await expect(page.getByText('Este resumen se ve una sola vez')).toBeVisible();
    await expect(main(page)).toHaveText('Crear cuenta para guardarlo');
    // En 320 px el botón largo no se sale de la pantalla y mide al menos 48 px.
    await page.setViewportSize({ width: 320, height: 640 });
    const box = await main(page).boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(320);
    expect(box!.height).toBeGreaterThanOrEqual(48);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.getByRole('button', { name: 'Salir', exact: true }).click();
    await expect(page).toHaveURL(/\/invitado$/);

    // Tú: Crear cuenta primario, Ya tengo cuenta secundario, y desde el login se puede seguir sin cuenta.
    await tab(page, 'Tú').click();
    await expect(action(page, 'Crear cuenta')).toBeVisible(WAIT);
    await action(page, 'Ya tengo cuenta').click();
    await expect(page).toHaveURL(/\/login$/, WAIT);
    await action(page, 'Seguir sin cuenta').click();
    await expect(page).toHaveURL(/\/invitado$/, WAIT);

    // No queda nada: ni sesión, ni borradores, ni cola, ni llamadas con cuenta o escrituras.
    const store = await browserStorage(page);
    expect(store.local.filter((k) => /sb-|draft|pending|session-owner/i.test(k))).toEqual([]);
    expect(store.session).toEqual([]);
    expect(store.idb.filter((n) => /catalog/i.test(n))).toEqual([]);
    expect(backend.withAuth).toBe(0);
    expect(backend.calls.filter((c) => !/\/rest\/v1\/rpc\/guest_/.test(c))).toEqual([]);
    expect(backend.calls.some((c) => c.includes('log_workout'))).toBe(false);
  });

  test('el cuestionario exige responder lesiones y embarazo', async ({ page }) => {
    await boot(page);
    await openApp(page);
    await card(page, 'Brazos sintéticos').click();
    await page.getByRole('button', { name: /^Empezar/ }).click();
    await expect(page.getByRole('heading', { name: 'Para saber si te conviene' })).toBeVisible(WAIT);
    await page.getByRole('button', { name: 'Listo' }).click();
    await expect(page).toHaveURL(/\/invitado\/cuestionario/);
    await expect(page.getByText('Elige una opción.')).toHaveCount(2);
    await page
      .getByRole('group', { name: '¿Tienes una lesión activa?' })
      .getByRole('radio', { name: /^Sí/ })
      .check({ force: true });
    await expect(page.getByRole('group', { name: '¿En qué zonas?' })).toBeVisible();
    await page.getByRole('button', { name: 'Listo' }).click();
    await expect(page.getByText('Marca al menos una zona.')).toBeVisible();
    await expect(page).toHaveURL(/\/invitado\/cuestionario/);
  });

  test('las pantallas de cuenta redirigen al invitado con un aviso corto', async ({ page }) => {
    await boot(page);
    await startGuest(page, { knee: false });
    for (const url of [
      '/plan',
      '/rutina',
      '/progreso',
      '/informe',
      '/evolucion',
      '/perfil',
      '/pareja',
      '/mis-datos',
      '/mensajes',
      '/ejercicios-propios',
      '/crear-rutina',
      '/home',
    ]) {
      // Navegación dentro de la app (no recarga): conserva el modo invitado en memoria.
      await page.evaluate((u) => {
        history.pushState({}, '', u);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }, url);
      await expect(page).toHaveURL(/\/invitado$/, WAIT);
      await expect(page.getByText(/Necesitas una cuenta/)).toBeVisible();
    }
  });

  test('recargar la app vuelve a la lista sin respuestas y no queda nada guardado', async ({ page }) => {
    await boot(page);
    await startGuest(page, { knee: false });
    await expect(card(page, 'Piernas sintéticas')).toContainText(/recomendable/i, WAIT);
    await page.reload();
    await expect(page).toHaveURL(/\/invitado$/, WAIT);
    await expect(page.getByText('Responde 4 preguntas para saber si te conviene').first()).toBeVisible(WAIT);
    await expect(page.getByText('Recomendable para ti')).toHaveCount(0);
    const store = await browserStorage(page);
    expect(store.local.filter((k) => /draft|pending|sb-/i.test(k))).toEqual([]);
  });

  test('entrenar sin responder el cuestionario no se puede: pide las preguntas', async ({ page }) => {
    await boot(page);
    await openApp(page);
    await page.evaluate(() => {
      history.pushState({}, '', '/invitado/entrenar/invitado-dia-1');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page).toHaveURL(/\/invitado\/cuestionario/, WAIT);
  });

  test('las rutas de cuenta sin sesión no muestran login: llevan al invitado, y /login sigue disponible', async ({
    page,
  }) => {
    await boot(page);
    for (const path of ['/home', '/rutina', '/perfil', '/ruta-que-no-existe']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/invitado$/, WAIT);
    }
    await page.goto('/login');
    await expect(page.getByText('Bienvenido/a')).toBeVisible(WAIT);
    await page.goto('/registro');
    await expect(action(page, 'Seguir sin cuenta')).toBeVisible(WAIT);
    await action(page, 'Seguir sin cuenta').click();
    await expect(page).toHaveURL(/\/invitado$/, WAIT);
  });

  test('"Tú" del invitado: Crear cuenta primario, Ya tengo cuenta, apariencia, cómo funciona y versión', async ({
    page,
  }) => {
    await boot(page);
    await startGuest(page, { knee: false });
    await tab(page, 'Tú').click();
    for (const t of ['Sin cuenta', 'Mis respuestas', 'Apariencia', 'Cómo funciona', 'Versión de la app']) {
      await expect(page.getByText(t, { exact: false }).first()).toBeVisible(WAIT);
    }
    for (const t of ['Mi perfil', 'Mi pareja', 'Mensajes', 'Cerrar sesión']) {
      await expect(page.getByText(t)).toHaveCount(0);
    }
    await expect(action(page, 'Ya tengo cuenta')).toBeVisible();
    // "Crear cuenta" es el primer botón de la pantalla.
    await expect(page.locator('ion-button').first()).toHaveText('Crear cuenta');
  });

  test('desbordes, símbolos y objetivos táctiles (320 a 414 px)', async ({ page }) => {
    await boot(page);
    const failures: string[] = [];
    const audit = async (screen: string) => {
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const W = window.innerWidth;
        const bad: string[] = [];
        const hidden = (el: Element) =>
          !(el as HTMLElement).checkVisibility?.({ checkOpacity: false, checkVisibilityCSS: true }) ||
          !!el.closest('.ion-page-hidden, [hidden], [inert], .pz-sr-only');
        for (const el of Array.from(document.body.querySelectorAll('*'))) {
          if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
          if (['SCRIPT', 'STYLE', 'ION-RIPPLE-EFFECT'].includes(el.tagName) || hidden(el)) continue;
          const b = el.getBoundingClientRect();
          if (b.width === 0 || b.height === 0) continue;
          if (b.right > W + 1 || b.left < -1) bad.push(`fuera de ancho: ${el.tagName.toLowerCase()}`);
        }
        const re = /[;≈~→≥≤×]|\s=\s/;
        for (const l of (document.body.innerText ?? '').split('\n'))
          if (re.test(l)) bad.push(`símbolo: ${l.trim().slice(0, 80)}`);
        if (document.documentElement.scrollWidth > W) bad.push('desborde horizontal');
        for (const t of Array.from(
          document.querySelectorAll('ion-button, a.row, a.card, button.more, label.card, label.mode'),
        )) {
          if (hidden(t)) continue;
          const bx = t.getBoundingClientRect();
          if (bx.height < 44) bad.push(`objetivo menor de 44 px: ${(t.textContent ?? '').trim().slice(0, 30)}`);
        }
        return { bad: Array.from(new Set(bad)), W };
      });
      for (const b of r.bad) failures.push(`[${r.W}px] ${screen} · ${b}`);
    };
    const widths = [320, 360, 375, 390, 414];
    const everyWidth = async (screen: string) => {
      for (const width of widths) {
        await page.setViewportSize({ width, height: 700 });
        await audit(screen);
      }
    };

    await openApp(page);
    await everyWidth('inicio del invitado');
    await card(page, 'Brazos sintéticos').click();
    await expect(page.getByRole('button', { name: /^Empezar/ })).toBeVisible(WAIT);
    await everyWidth('detalle sin cuestionario');
    await page.getByRole('button', { name: /^Empezar/ }).click();
    await expect(page.getByRole('heading', { name: 'Para saber si te conviene' })).toBeVisible(WAIT);
    await page.waitForTimeout(800);
    await page
      .getByRole('group', { name: '¿Tienes una lesión activa?' })
      .getByRole('radio', { name: /^Sí/ })
      .check({ force: true });
    await everyWidth('cuestionario');
    await page.getByRole('checkbox', { name: 'Rodilla' }).check({ force: true });
    await page
      .getByRole('group', { name: '¿Embarazo o posparto?' })
      .getByRole('radio', { name: 'No', exact: true })
      .check({ force: true });
    await page.getByRole('button', { name: 'Listo' }).click();
    await expect(page.getByText('Recomendable para ti').first()).toBeVisible(WAIT);
    await everyWidth('detalle con veredicto');
    await tab(page, 'Tú').click();
    await expect(page.getByText('Versión de la app')).toBeVisible(WAIT);
    await everyWidth('Tú del invitado');
    await page.goto('/login');
    await expect(action(page, 'Seguir sin cuenta')).toBeVisible(WAIT);
    await everyWidth('login');
    await page.goto('/registro');
    await expect(action(page, 'Seguir sin cuenta')).toBeVisible(WAIT);
    await everyWidth('registro');
    expect(failures).toEqual([]);
  });

  test('accesibilidad (axe) en inicio, detalle, cuestionario, Tú y login', async ({ page }) => {
    await boot(page);
    await openApp(page);
    await axeScan(page, 'inicio del invitado');
    await card(page, 'Piernas sintéticas').click();
    await expect(page.getByRole('button', { name: /^Empezar/ })).toBeVisible(WAIT);
    await axeScan(page, 'detalle sin cuestionario');
    await page.getByRole('button', { name: /^Empezar/ }).click();
    await expect(page.getByRole('heading', { name: 'Para saber si te conviene' })).toBeVisible(WAIT);
    await axeScan(page, 'cuestionario');
    await answerQuiz(page, { knee: true });
    await expect(page.getByText('No recomendable para ti').first()).toBeVisible(WAIT);
    await axeScan(page, 'detalle con veredicto');
    await tab(page, 'Tú').click();
    await expect(page.getByText('Versión de la app')).toBeVisible(WAIT);
    await axeScan(page, 'Tú del invitado');
    await page.goto('/login');
    await expect(action(page, 'Seguir sin cuenta')).toBeVisible(WAIT);
    await axeScan(page, 'login');
  });

  test.describe('tema oscuro', () => {
    test.use({ colorScheme: 'dark' });

    test('accesibilidad (axe) en pantallas del invitado y en la hoja de permiso', async ({ page }) => {
      await boot(page);
      await openApp(page);
      expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true);
      await axeScan(page, 'inicio del invitado (oscuro)');
      await card(page, 'Brazos sintéticos').click();
      await page.getByRole('button', { name: /^Empezar/ }).click();
      await axeScan(page, 'cuestionario (oscuro)');
      await answerQuiz(page, { knee: true });
      await expect(page.getByRole('button', { name: 'Empezar Día A' })).toBeVisible(WAIT);
      await axeScan(page, 'detalle de rutina (oscuro)');
      await page.getByRole('button', { name: 'Empezar Día A' }).click();
      await expect(page.getByRole('heading', { name: 'Antes de empezar' })).toBeVisible(WAIT);
      await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
      await page.getByRole('button', { name: 'Omitir la movilidad' }).click();
      await axeScan(page, 'omitir movilidad (oscuro)');
      await page.getByRole('button', { name: 'Omito la movilidad bajo mi responsabilidad' }).click();
      await page.getByRole('button', { name: /Empezar/ }).click();
      await expect(page.getByRole('dialog', { name: 'Avisos de descanso' })).toBeVisible(WAIT);
      await axeScan(page, 'hoja de permiso de avisos (oscuro)');
      await page.getByRole('button', { name: 'Ahora no' }).click();
      await page.goto('/');
      await expect(page).toHaveURL(/\/invitado$/, WAIT);
      await tab(page, 'Tú').click();
      await expect(page.getByText('Versión de la app')).toBeVisible(WAIT);
      await axeScan(page, 'Tú del invitado (oscuro)');
      await page.goto('/login');
      await expect(action(page, 'Seguir sin cuenta')).toBeVisible(WAIT);
      await axeScan(page, 'login (oscuro)');
    });
  });
});
