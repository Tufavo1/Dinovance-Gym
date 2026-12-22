import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * Privacidad punta a punta, SIN servidor real: el tráfico a Supabase (http://127.0.0.1:54421) se intercepta y responde
 * con datos sintéticos. Cubre /privacidad (con y sin sesión), el registro con su aceptación, la hoja de volver a
 * aceptar, el retiro del permiso de salud, el borrado con contraseña y el cierre de sesión con entrenamientos pendientes.
 */

const API = 'http://127.0.0.1:54421';
const UID = '00000000-0000-4000-8000-0000000000a1';
const WAIT = { timeout: 15_000 };
const SYMBOLS = /[;=≈~→×≥≤]/;
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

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

class Backend {
  rpcs: string[] = [];
  /** Versión de la política que la cuenta tiene aceptada (null = nunca). */
  acceptedVersion: string | null = null;
  healthConsent = true;
  wrongPassword = false;
  offline = false;
  deleted = false;

  private cors(route: Route): Record<string, string> {
    return {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': route.request().headers()['access-control-request-headers'] ?? '*',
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

  private rows(table: string): unknown[] {
    if (table === 'profiles')
      return [
        {
          id: UID,
          full_name: 'Persona Sintética',
          birth_date: '1995-05-05',
          gender: 'masculino',
          weight_kg: 75,
          height_cm: 175,
          country: 'CL',
        },
      ];
    if (table === 'health_profiles')
      return [
        {
          user_id: UID,
          experience: 'intermedio',
          days_per_week: 3,
          session_minutes: 60,
          places: ['otro_gimnasio'],
          goal: 'hipertrofia',
          secondary_goals: [],
          focus_areas: [],
          sports: [],
          training_styles: ['pesas'],
          place_equipment: {},
          last_trained: 'esta_semana',
          past_activities: [],
          pregnancy_status: 'no',
          has_medical_condition: false,
          medical_notes: null,
          consent_health_data: this.healthConsent,
          consent_at: '2026-01-01T00:00:00Z',
          training_mode: 'avanzado',
          effort_scale: 'rir',
        },
      ];
    return [];
  }

  async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: this.cors(route) });
    const path = url.pathname;

    if (path.startsWith('/auth/v1/user')) return this.json(route, USER);
    if (path.startsWith('/auth/v1/token')) {
      const body = (req.postDataJSON() ?? {}) as { password?: string };
      return this.wrongPassword && body.password === 'mala'
        ? this.json(route, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400)
        : this.json(route, session());
    }
    if (path.startsWith('/auth/v1/signup')) return this.json(route, session());
    if (path.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: this.cors(route) });

    if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.slice('/rest/v1/rpc/'.length);
      this.rpcs.push(name);
      switch (name) {
        case 'my_consent_status':
          return this.json(route, {
            policy_version: this.acceptedVersion,
            policy_accepted_at: this.acceptedVersion ? '2026-01-01T00:00:00Z' : null,
            health_consent: this.healthConsent,
            health_consent_at: null,
            health_consent_version: null,
            health_withdrawn_at: null,
          });
        case 'accept_privacy_policy':
          this.acceptedVersion = (req.postDataJSON() as { p_version: string }).p_version;
          return this.json(route, '2026-12-21T10:00:00Z');
        case 'withdraw_health_consent':
          this.healthConsent = false;
          return this.json(route, '2026-12-21T10:00:00Z');
        case 'delete_my_account':
          this.deleted = true;
          return this.json(route, null);
        case 'log_workout':
          return this.offline ? route.abort('internetdisconnected') : this.json(route, 'wl-1');
        case 'catalog_fingerprint':
          return this.json(route, 'e2e-fingerprint');
        default:
          return this.json(route, null);
      }
    }
    if (path.startsWith('/storage/v1/')) return this.json(route, []);
    if (path.startsWith('/rest/v1/')) {
      if (method !== 'GET' && method !== 'HEAD')
        return route.fulfill({ status: 201, headers: this.cors(route), body: '' });
      const data = this.rows(path.slice('/rest/v1/'.length));
      if ((req.headers()['accept'] ?? '').includes('vnd.pgrst.object')) {
        return data.length === 1
          ? this.json(route, data[0])
          : this.json(route, { code: 'PGRST116', message: 'no rows', details: '', hint: null }, 406);
      }
      return this.json(route, data);
    }
    return this.json(route, {});
  }
}

async function boot(page: Page, backend: Backend, opts: { seedSession?: boolean } = {}) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('dg-presence-perm', 'denied');
    } catch {
      /* sin almacenamiento */
    }
  });
  await page.route(`${API}/**`, (route) => backend.handle(route));
  await page.route('https://raw.githubusercontent.com/**', (route) => route.fulfill({ status: 200, body: '' }));
  if (opts.seedSession) {
    await page.addInitScript((s) => {
      if (!localStorage.getItem('sb-127-auth-token')) localStorage.setItem('sb-127-auth-token', JSON.stringify(s));
    }, session());
  }
}

async function axeScan(page: Page, screen: string) {
  await page.waitForTimeout(700);
  const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const report = violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 140) })),
  }));
  if (report.length) console.warn(`AXE[${screen}] ${JSON.stringify(report)}`);
  expect(report, `violaciones axe en ${screen}`).toEqual([]);
}

/** El contenido visible de la pantalla actual de Ionic (las anteriores quedan en el DOM, ocultas). */
const visiblePage = (page: Page) => page.locator('.ion-page:not(.ion-page-hidden)').last();

test.describe('/privacidad', () => {
  for (const [label, seed] of [
    ['sin sesión', false],
    ['con sesión', true],
  ] as const) {
    test(`${label}: resumen visible, detalle plegado y sin símbolos`, async ({ page }) => {
      await boot(page, new Backend(), { seedSession: seed });
      await page.goto('/privacidad');
      await expect(page.getByRole('heading', { name: 'Política de privacidad' })).toBeVisible(WAIT);
      await expect(page.getByRole('heading', { name: 'Resumen' })).toBeVisible();
      await expect(page.getByText('Guardamos lo necesario para armar tu rutina')).toBeVisible();
      await expect(page.getByText(/Versión \d{4}-\d{2}-\d{2}/)).toBeVisible();
      await expect(page).toHaveURL(/\/privacidad$/);
      const details = page.locator('details');
      expect(await details.count()).toBe(9);
      await expect(page.locator('details[open]')).toHaveCount(0);
      // Se abre una sección con el teclado.
      const first = page.locator('summary').first();
      await first.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('details[open]')).toHaveCount(1);
      await expect(page.getByRole('link', { name: 'dinovancejr1098@gmail.com' })).toBeVisible();
      for (const d of await details.all()) await d.evaluate((el) => ((el as HTMLDetailsElement).open = true));
      expect(await visiblePage(page).innerText()).not.toMatch(SYMBOLS);
    });
  }

  for (const width of [320, 360, 414]) {
    test(`a ${width} px nada se sale de la pantalla`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await boot(page, new Backend());
      await page.goto('/privacidad');
      await expect(page.getByRole('heading', { name: 'Política de privacidad' })).toBeVisible(WAIT);
      for (const d of await page.locator('details').all())
        await d.evaluate((el) => ((el as HTMLDetailsElement).open = true));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow).toBe(false);
      const wide = await page.evaluate(() => {
        const limit = window.innerWidth + 1;
        return [...document.querySelectorAll('app-privacy *')]
          .filter((el) => el.getBoundingClientRect().right > limit)
          .map((el) => el.tagName);
      });
      expect(wide).toEqual([]);
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe en tema ${scheme === 'light' ? 'claro' : 'oscuro'}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await boot(page, new Backend());
      await page.goto('/privacidad');
      await expect(page.getByRole('heading', { name: 'Política de privacidad' })).toBeVisible(WAIT);
      await page.locator('summary').first().click();
      await axeScan(page, `privacidad ${scheme}`);
    });
  }
});

test('registro: trae la línea de aceptación con enlace a la política', async ({ page }) => {
  await boot(page, new Backend());
  await page.goto('/registro');
  await expect(page.getByText('Al crear tu cuenta aceptas la')).toBeVisible(WAIT);
  await page.getByRole('link', { name: 'Política de privacidad' }).click();
  await expect(page).toHaveURL(/\/privacidad$/);
  await expect(page.getByRole('heading', { name: 'Política de privacidad' })).toBeVisible(WAIT);
});

test('registro con sesión inmediata: registra la aceptación de la política', async ({ page }) => {
  const backend = new Backend();
  await boot(page, backend);
  await page.goto('/registro');
  await expect(page.locator('input[formcontrolname=fullName]')).toBeVisible(WAIT);
  await page.locator('input[formcontrolname=fullName]').fill('Persona Prueba');
  await page
    .getByRole('radio', { name: /Femenino|Mujer/ })
    .first()
    .check({ force: true });
  await page.locator('input[formcontrolname=birthDate]').fill('1990-01-01');
  await page.locator('input[formcontrolname=weightKg]').fill('60');
  await page.locator('input[formcontrolname=heightCm]').fill('165');
  await page.locator('input[formcontrolname=email]').fill('prueba@example.test');
  await page.locator('input[formcontrolname=password]').fill('abc12345');
  await page.locator('input[formcontrolname=password2]').fill('abc12345');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect.poll(() => backend.rpcs.includes('accept_privacy_policy'), WAIT).toBe(true);
  expect(backend.acceptedVersion).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(page).toHaveURL(/\/onboarding/, WAIT);
});

test.describe('con sesión', () => {
  test('hoja de volver a aceptar: "Ver" abre la política y "Aceptar" la registra', async ({ page }) => {
    const backend = new Backend();
    await boot(page, backend, { seedSession: true });
    await page.goto('/home');
    const sheet = page.locator('ion-modal', { hasText: 'Para seguir usando tu cuenta' });
    await expect(sheet.getByText('Acepta la política de privacidad')).toBeVisible(WAIT);
    await sheet.getByRole('button', { name: 'Ver', exact: true }).click();
    await expect(page).toHaveURL(/\/privacidad$/, WAIT);
    await page.goBack();
    await expect(sheet.getByText('Acepta la política de privacidad')).toBeVisible(WAIT);
    await sheet.getByRole('button', { name: 'Aceptar', exact: true }).click();
    await expect.poll(() => backend.acceptedVersion, WAIT).not.toBeNull();
    await expect(sheet.getByText('Acepta la política de privacidad')).toBeHidden();
  });

  test('con la política al día no aparece la hoja', async ({ page }) => {
    const backend = new Backend();
    backend.acceptedVersion = '2026-12-21';
    await boot(page, backend, { seedSession: true });
    await page.goto('/home');
    await expect(page.getByRole('heading', { name: 'Persona', exact: false }).first()).toBeVisible(WAIT);
    await expect(page.getByText('Acepta la política de privacidad')).toBeHidden();
    await expect(page.getByText('Actualizamos la política de privacidad')).toBeHidden();
  });

  test('retirar el permiso de salud: confirma, se retira y la app vuelve a pedir los datos', async ({ page }) => {
    const backend = new Backend();
    backend.acceptedVersion = '2026-12-21';
    await boot(page, backend, { seedSession: true });
    await page.goto('/mis-datos');
    await page.getByRole('button', { name: 'Retirar permiso de salud' }).click();
    const alert = page.locator('ion-alert');
    await expect(alert).toContainText('lesiones');
    await expect(alert).toContainText('Se conservan tu cuenta, tus rutinas y tus entrenamientos.');
    await alert.getByRole('button', { name: 'Cancelar' }).click();
    expect(backend.rpcs).not.toContain('withdraw_health_consent');
    await page.getByRole('button', { name: 'Retirar permiso de salud' }).click();
    await page.locator('ion-alert').last().getByRole('button', { name: 'Retirar permiso', exact: true }).click();
    await expect(page).toHaveURL(/\/onboarding/, WAIT);
    expect(backend.rpcs).toContain('withdraw_health_consent');
  });

  test('borrar la cuenta: con contraseña incorrecta no borra; con la correcta, sí', async ({ page }) => {
    const backend = new Backend();
    backend.acceptedVersion = '2026-12-21';
    backend.wrongPassword = true;
    await boot(page, backend, { seedSession: true });
    await page.goto('/mis-datos');
    await page.getByRole('button', { name: 'Eliminar mi cuenta' }).click();
    const modal = page.locator('ion-modal');
    const confirm = modal.getByRole('button', { name: 'Eliminar mi cuenta', exact: true });
    await modal.getByLabel(/Para confirmar, escribe/).fill('ELIMINAR');
    await expect(confirm).toBeDisabled();
    await modal.getByLabel('Tu contraseña').fill('mala');
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(modal.getByText('Contraseña incorrecta.')).toBeVisible(WAIT);
    expect(backend.deleted).toBe(false);
    await modal.getByLabel('Tu contraseña').fill('Clave123');
    await modal.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page).toHaveURL(/\/login/, WAIT);
    expect(backend.deleted).toBe(true);
  });

  test('cerrar sesión con entrenamientos sin enviar: sin red no cierra, con red envía y sale', async ({ page }) => {
    const backend = new Backend();
    backend.acceptedVersion = '2026-12-21';
    backend.offline = true;
    await boot(page, backend, { seedSession: true });
    await page.addInitScript(
      ([uid]) => {
        localStorage.setItem(
          `avanza.pending-workouts.${uid}`,
          JSON.stringify([
            {
              v: 1,
              routine_day_id: 'day-1',
              started_at: '2026-12-20T10:00:00Z',
              finished_at: '2026-12-20T11:00:00Z',
              session_rpe: null,
              guide_rating: null,
              notes: null,
              inol: null,
              client_id: 'c-1',
              sets: [],
            },
          ]),
        );
      },
      [UID],
    );
    await page.goto('/tu');
    await page.getByRole('button', { name: /Cerrar sesión/ }).click();
    const alert = page.locator('ion-alert');
    await expect(alert).toContainText('Tienes 1 entrenamiento sin enviar.');
    await alert.getByRole('button', { name: 'Enviar ahora' }).click();
    await expect(page.getByText('No se pudo enviar. Revisa tu internet.')).toBeVisible(WAIT);
    await expect(page).toHaveURL(/\/tu$/);
    backend.offline = false;
    await page.getByRole('button', { name: /Cerrar sesión/ }).click();
    await page.locator('ion-alert').last().getByRole('button', { name: 'Enviar ahora' }).click();
    await expect(page).toHaveURL(/\/login/, WAIT);
  });

  test('cerrar sesión con pendientes: "Descartar y salir" pide confirmar', async ({ page }) => {
    const backend = new Backend();
    backend.acceptedVersion = '2026-12-21';
    backend.offline = true;
    await boot(page, backend, { seedSession: true });
    await page.addInitScript(
      ([uid]) => {
        localStorage.setItem(
          `avanza.pending-workouts.${uid}`,
          JSON.stringify([
            {
              v: 1,
              routine_day_id: 'day-1',
              started_at: '2026-12-20T10:00:00Z',
              finished_at: '2026-12-20T11:00:00Z',
              session_rpe: null,
              guide_rating: null,
              notes: null,
              inol: null,
              client_id: 'c-1',
              sets: [],
            },
          ]),
        );
      },
      [UID],
    );
    await page.goto('/tu');
    await page.getByRole('button', { name: /Cerrar sesión/ }).click();
    await page.locator('ion-alert').last().getByRole('button', { name: 'Descartar y salir' }).click();
    await expect(page.locator('ion-alert')).toContainText('no se podrán recuperar');
    await page.locator('ion-alert').last().getByRole('button', { name: 'Descartar' }).click();
    await expect(page).toHaveURL(/\/login/, WAIT);
  });

  test('"Tú" y el invitado enlazan a la política', async ({ page }) => {
    const backend = new Backend();
    backend.acceptedVersion = '2026-12-21';
    await boot(page, backend, { seedSession: true });
    await page.goto('/tu');
    await expect(page.getByRole('link', { name: /Privacidad/ })).toBeVisible(WAIT);
  });
});
