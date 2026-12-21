import { expect, test } from '@playwright/test';

/**
 * Pruebas de punta a punta contra el Supabase local (npm run db:start).
 * Usa Chrome instalado en el equipo: npx playwright test --project="Mobile Chrome".
 */

test('sin sesión, la app abre directo en las rutinas del invitado, sin pantalla de login', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/invitado$/);
  await expect(page.getByText('Responde 4 preguntas para saber si te conviene')).toBeVisible();
  await expect(page.getByText('Bienvenido/a')).toHaveCount(0);
});

test('el inicio de sesión sigue disponible en /login', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByText('Bienvenido/a')).toBeVisible();
});

test('el registro exige una contraseña con letras y números', async ({ page }) => {
  await page.goto('/registro');
  const password = page.locator('input[formcontrolname=password]');
  await password.click();
  await password.pressSequentially('soloLetras');
  await page.locator('input[formcontrolname=password2]').click();
  await expect(page.getByText('Usa letras y números')).toBeVisible();
});

test('las rutas privadas están protegidas: sin sesión llevan al invitado', async ({ page }) => {
  for (const path of ['/rutina', '/rutinas', '/perfil', '/home', '/informe', '/evolucion', '/pareja', '/mis-datos']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/invitado$/);
  }
});
