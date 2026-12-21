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

/** Cuestionario temporal: nivel intermedio, gimnasio y, si se pide, lesión de rodilla. */
async function answerQuiz(page: Page, opts: { knee: boolean }) {
  await expect(page.getByRole('heading', { name: 'Tu nivel' })).toBeVisible(WAIT);
  await page.waitForTimeout(800); // deja terminar la transición de página de Ionic
  await page.getByRole('radio', { name: /Intermedio/ }).check({ force: true });
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByRole('heading', { name: 'Tu lugar' })).toBeVisible();
  await page.getByRole('radio', { name: 'Otro gimnasio' }).check({ force: true });
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByRole('heading', { name: 'Tu salud' })).toBeVisible();
  if (opts.knee) await page.getByRole('checkbox', { name: 'Rodilla' }).check({ force: true });
  await page.getByRole('button', { name: 'Ver rutinas' }).click();
  await expect(page).toHaveURL(/\/invitado$/);
}

async function startGuest(page: Page, opts: { knee: boolean }) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Probar sin cuenta' }).click();
  await expect(page).toHaveURL(/\/invitado\/cuestionario/);
  await answerQuiz(page, opts);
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

test.describe('modo invitado (backend simulado)', () => {
  test('flujo completo: probar sin cuenta, evaluar, entrenar, resumen una vez y salir sin dejar nada', async ({
    page,
  }) => {
    const backend = await boot(page);
    await startGuest(page, { knee: true });

    // Comunidad y plantillas con su evaluación para el perfil temporal (rodilla lesionada).
    await expect(page.getByRole('heading', { name: 'Plantillas' })).toBeVisible(WAIT);
    const piernas = page.locator('li.card', { hasText: 'Piernas sintéticas' });
    const brazos = page.locator('li.card', { hasText: 'Brazos sintéticos' });
    await expect(piernas).toContainText('No recomendable para ti', WAIT);
    await expect(brazos).toContainText('Recomendable para ti');
    await expect(page.locator('li.card', { hasText: 'Vuelta al Primer' })).toContainText(/recomendable|ajustes/i);
    // Solo pestañas Rutinas y Tú.
    await expect(page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link')).toHaveText([
      'Rutinas',
      'Tú',
    ]);

    // Detalle con la advertencia de salud a la vista y sin copiar ni publicar.
    await piernas
      .getByRole('button', { name: /Ver Piernas/ })
      .or(piernas.getByRole('link', { name: /Ver Piernas/ }))
      .click();
    await expect(page.getByText('No recomendable para ti').first()).toBeVisible(WAIT);
    await expect(page.getByText('rodilla').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /copiar|publicar|compartir/i })).toHaveCount(0);
    await page.goBack();

    // Entrenar la rutina de brazos.
    await brazos
      .getByRole('button', { name: /Ver Brazos/ })
      .or(brazos.getByRole('link', { name: /Ver Brazos/ }))
      .click();
    await page.getByRole('button', { name: 'Entrenar Día A' }).click();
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

    // Resumen una sola vez, con llamado a crear cuenta.
    await expect(page.getByRole('heading', { name: '¡Buen trabajo!' })).toBeVisible(WAIT);
    await expect(page.getByText('Este resumen se ve una sola vez')).toBeVisible();
    await expect(main(page)).toHaveText('Crear cuenta');
    await page.getByRole('button', { name: 'Salir sin guardar' }).click();
    await expect(page).toHaveURL(/\/invitado$/);

    // No queda nada: ni sesión, ni borradores, ni cola, ni llamadas con cuenta o escrituras.
    const store = await browserStorage(page);
    expect(store.local.filter((k) => /sb-|draft|pending|session-owner/i.test(k))).toEqual([]);
    expect(store.session).toEqual([]);
    expect(store.idb.filter((n) => /catalog/i.test(n))).toEqual([]);
    expect(backend.withAuth).toBe(0);
    expect(backend.calls.filter((c) => !/\/rest\/v1\/rpc\/guest_/.test(c))).toEqual([]);
    expect(backend.calls.some((c) => c.includes('log_workout'))).toBe(false);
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

  test('recargar la app vuelve al inicio de sesión y no queda nada', async ({ page }) => {
    await boot(page);
    await startGuest(page, { knee: false });
    await page.reload();
    await expect(page).toHaveURL(/\/login/, WAIT);
    const store = await browserStorage(page);
    expect(store.local.filter((k) => /draft|pending/i.test(k))).toEqual([]);
  });

  test('"Tú" del invitado: cómo funciona, apariencia, versión y crear cuenta', async ({ page }) => {
    await boot(page);
    await startGuest(page, { knee: false });
    await page.getByRole('link', { name: 'Tú' }).click();
    for (const t of ['Cómo funciona', 'Apariencia', 'Versión de la app', 'Crear cuenta para guardar tu progreso']) {
      await expect(page.getByText(t, { exact: false }).first()).toBeVisible(WAIT);
    }
    for (const t of ['Mi perfil', 'Mi pareja', 'Mensajes', 'Cerrar sesión']) {
      await expect(page.getByText(t)).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'Salir del modo invitado' }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('desbordes y símbolos prohibidos en las pantallas nuevas (320 a 414 px)', async ({ page }) => {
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
        for (const t of Array.from(document.querySelectorAll('ion-button, a.row, label.card, label.mode'))) {
          if (hidden(t)) continue;
          const bx = t.getBoundingClientRect();
          if (bx.height < 44) bad.push(`objetivo menor de 44 px: ${(t.textContent ?? '').trim().slice(0, 30)}`);
        }
        return { bad: Array.from(new Set(bad)), W };
      });
      for (const b of r.bad) failures.push(`[${r.W}px] ${screen} · ${b}`);
    };

    await page.goto('/login');
    await page.getByRole('button', { name: 'Probar sin cuenta' }).click();
    await expect(page.getByRole('heading', { name: 'Tu nivel' })).toBeVisible(WAIT);
    const widths = [320, 360, 375, 390, 414];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 });
      await audit('cuestionario paso 1');
    }
    await page.getByRole('radio', { name: /Intermedio/ }).check({ force: true });
    await page.getByRole('button', { name: 'Siguiente' }).click();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 });
      await audit('cuestionario paso 2');
    }
    await page.getByRole('button', { name: 'Siguiente' }).click();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 });
      await audit('cuestionario paso 3');
    }
    await page.getByRole('button', { name: 'Ver rutinas' }).click();
    await expect(page.locator('li.card', { hasText: 'Brazos sintéticos' })).toContainText('Recomendable', WAIT);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 });
      await audit('inicio del invitado');
    }
    await page
      .locator('li.card', { hasText: 'Brazos sintéticos' })
      .getByRole('button', { name: /Ver Brazos/ })
      .or(page.locator('li.card', { hasText: 'Brazos sintéticos' }).getByRole('link', { name: /Ver Brazos/ }))
      .click();
    await expect(page.getByRole('button', { name: 'Entrenar Día A' })).toBeVisible(WAIT);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 });
      await audit('detalle de rutina');
    }
    await page.getByRole('link', { name: 'Tú' }).click();
    await expect(page.getByText('Versión de la app')).toBeVisible(WAIT);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 });
      await audit('Tú del invitado');
    }
    expect(failures).toEqual([]);
  });

  test('accesibilidad (axe) en cuestionario, inicio, detalle y Tú del invitado', async ({ page }) => {
    await boot(page);
    const scan = async (screen: string) => {
      await page.waitForTimeout(800); // deja terminar la transición de página de Ionic
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
        `violaciones axe en ${screen}`,
      ).toEqual([]);
    };
    await page.goto('/login');
    await page.getByRole('button', { name: 'Probar sin cuenta' }).click();
    await expect(page.getByRole('heading', { name: 'Tu nivel' })).toBeVisible(WAIT);
    await scan('cuestionario');
    await page.waitForTimeout(800);
    await page.getByRole('radio', { name: /Intermedio/ }).check({ force: true });
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByRole('checkbox', { name: 'Rodilla' }).check({ force: true });
    await page.getByRole('button', { name: 'Ver rutinas' }).click();
    await expect(page.locator('li.card', { hasText: 'Piernas sintéticas' })).toContainText('No recomendable', WAIT);
    await scan('inicio del invitado');
    await page
      .locator('li.card', { hasText: 'Piernas sintéticas' })
      .getByRole('button', { name: /Ver Piernas/ })
      .or(page.locator('li.card', { hasText: 'Piernas sintéticas' }).getByRole('link', { name: /Ver Piernas/ }))
      .click();
    await expect(page.getByText('No recomendable para ti').first()).toBeVisible(WAIT);
    await scan('detalle de rutina');
    await page.getByRole('link', { name: 'Tú' }).click();
    await expect(page.getByText('Versión de la app')).toBeVisible(WAIT);
    await scan('Tú del invitado');
  });

  test.describe('tema oscuro', () => {
    test.use({ colorScheme: 'dark' });

    test('accesibilidad (axe) en pantallas del invitado y en la hoja de permiso', async ({ page }) => {
      await boot(page);
      const scan = async (screen: string) => {
        await page.waitForTimeout(800);
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(
          violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
          `violaciones axe (oscuro) en ${screen}`,
        ).toEqual([]);
      };
      await page.goto('/login');
      await page.getByRole('button', { name: 'Probar sin cuenta' }).click();
      await expect(page.getByRole('heading', { name: 'Tu nivel' })).toBeVisible(WAIT);
      expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true);
      await scan('cuestionario');
      await page.getByRole('radio', { name: /Intermedio/ }).check({ force: true });
      await page.getByRole('button', { name: 'Siguiente' }).click();
      await page.getByRole('button', { name: 'Siguiente' }).click();
      await page.getByRole('checkbox', { name: 'Rodilla' }).check({ force: true });
      await page.getByRole('button', { name: 'Ver rutinas' }).click();
      await expect(page.locator('li.card', { hasText: 'Piernas sintéticas' })).toContainText('No recomendable', WAIT);
      await scan('inicio del invitado');
      const brazos = page.locator('li.card', { hasText: 'Brazos sintéticos' });
      await brazos
        .getByRole('button', { name: /Ver Brazos/ })
        .or(brazos.getByRole('link', { name: /Ver Brazos/ }))
        .click();
      await expect(page.getByRole('button', { name: 'Entrenar Día A' })).toBeVisible(WAIT);
      await scan('detalle de rutina');
      await page.getByRole('button', { name: 'Entrenar Día A' }).click();
      await expect(page.getByRole('heading', { name: 'Antes de empezar' })).toBeVisible(WAIT);
      await page.getByRole('button', { name: 'Seguir con la movilidad' }).click();
      await page.getByRole('button', { name: 'Omitir la movilidad' }).click();
      await scan('omitir movilidad');
      await page.getByRole('button', { name: 'Omito la movilidad bajo mi responsabilidad' }).click();
      await page.getByRole('button', { name: /Empezar/ }).click();
      await expect(page.getByRole('dialog', { name: 'Avisos de descanso' })).toBeVisible(WAIT);
      await scan('hoja de permiso de avisos');
      await page.getByRole('button', { name: 'Ahora no' }).click();
      await page.goto('/login');
      await page.getByRole('button', { name: 'Probar sin cuenta' }).click();
      await expect(page.getByRole('heading', { name: 'Tu nivel' })).toBeVisible(WAIT);
      await page.waitForTimeout(800);
      await page.getByRole('radio', { name: /Intermedio/ }).check({ force: true });
      await page.getByRole('button', { name: 'Siguiente' }).click();
      await page.getByRole('button', { name: 'Siguiente' }).click();
      await page.getByRole('button', { name: 'Ver rutinas' }).click();
      await page.getByRole('link', { name: 'Tú' }).click();
      await expect(page.getByText('Versión de la app')).toBeVisible(WAIT);
      await scan('Tú del invitado');
    });
  });
});
