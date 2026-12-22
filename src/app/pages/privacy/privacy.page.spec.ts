import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { PRIVACY_POLICY_VERSION } from '../../core/privacy-policy-version';
import { routes } from '../../app.routes';
import { CONTACT_EMAIL, PRIVACY_SECTIONS, PRIVACY_SUMMARY, flattenSection } from './privacy-content';
import { PrivacyPage } from './privacy.page';

const doc = readFileSync(join(process.cwd(), 'docs/POLITICA-PRIVACIDAD.md'), 'utf8');
const plain = (s: string) => s.replace(/\*\*/g, '').trim();

/** Parte la política fuente en su resumen y en las secciones del detalle. */
function parseDoc() {
  const [, afterSummary] = doc.split('## Resumen (lo que se ve primero)');
  const [summary, detail] = afterSummary.split('## Detalle (plegado)');
  const bullets = summary
    .split('\n')
    .filter((l) => l.startsWith('- '))
    .map((l) => plain(l.slice(2)));
  const sections = detail
    .split(/^### /m)
    .slice(1)
    .map((chunk) => {
      const [title, ...rest] = chunk.split('\n');
      const lines = rest.map((l) => plain(l.replace(/^- /, ''))).filter(Boolean);
      return { title: title.trim(), text: lines.join(' ') };
    });
  return { bullets, sections };
}

function setup(session: unknown = null) {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: AuthService, useValue: { session: signal(session) } }],
  });
  const fixture = TestBed.createComponent(PrivacyPage);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, page: fixture.componentInstance };
}

describe('contenido de la política (fuente: docs/POLITICA-PRIVACIDAD.md)', () => {
  const src = parseDoc();

  it('el resumen coincide con el documento (5 viñetas)', () => {
    expect(PRIVACY_SUMMARY).toEqual(src.bullets);
    expect(PRIVACY_SUMMARY).toHaveLength(5);
  });

  it('las secciones del detalle coinciden con el documento, en orden', () => {
    expect(PRIVACY_SECTIONS.map((s) => s.title)).toEqual(src.sections.map((s) => s.title));
    for (const [i, s] of PRIVACY_SECTIONS.entries()) {
      expect(flattenSection(s), s.title).toBe(src.sections[i].text);
    }
  });

  it('la versión del documento es la vigente', () => {
    expect(doc).toContain(`Versión: ${PRIVACY_POLICY_VERSION}`);
  });

  it('el correo de contacto es real, está en el documento y no quedan marcadores entre corchetes', () => {
    expect(CONTACT_EMAIL).toMatch(/^[^\s@[\]]+@[^\s@[\]]+\.[a-z]{2,}$/i);
    expect(doc).toContain(CONTACT_EMAIL);
    expect(doc).not.toMatch(/\[[^\]]*(correo|completa)[^\]]*\]/i);
  });
});

describe('PrivacyPage', () => {
  it('muestra el resumen arriba, visible, con 5 viñetas', () => {
    const { el } = setup();
    const summary = el.querySelector('section[aria-labelledby="priv-resumen"]')!;
    expect(summary.querySelectorAll('li')).toHaveLength(5);
    expect(summary.closest('details')).toBeNull();
    expect(el.querySelector('h1')?.textContent).toContain('Política de privacidad');
  });

  it('muestra la versión vigente', () => {
    const { el } = setup();
    expect(el.textContent).toContain(`Versión ${PRIVACY_POLICY_VERSION}`);
  });

  it('cada sección del detalle es un details plegado con su summary', () => {
    const { el } = setup();
    const items = el.querySelectorAll('details');
    expect(items).toHaveLength(PRIVACY_SECTIONS.length);
    for (const d of Array.from(items)) {
      expect(d.hasAttribute('open')).toBe(false);
      expect(d.querySelector(':scope > summary')?.textContent?.trim()).toBeTruthy();
    }
  });

  it('el correo de contacto aparece tal como el documento', () => {
    const { el } = setup();
    expect(el.textContent).toContain(CONTACT_EMAIL);
    expect(el.textContent).not.toMatch(/\[[^\]]*\]/);
    const a = el.querySelector<HTMLAnchorElement>('a.mail')!;
    expect(a.getAttribute('href')).toBe(`mailto:${CONTACT_EMAIL}`);
  });

  it('no muestra los símbolos ; = ≈ ~ → × ≥ ≤', () => {
    const { el } = setup();
    expect(el.textContent).not.toMatch(/[;=≈~→×≥≤]/);
  });

  it('el botón de volver apunta al invitado sin sesión y a Tú con sesión', () => {
    expect(setup(null).page.backHref()).toBe('/invitado/tu');
    TestBed.resetTestingModule();
    expect(setup({ user: { id: 'u' } }).page.backHref()).toBe('/tu');
  });
});

describe('ruta /privacidad', () => {
  it('es pública: sin guardas, accesible con y sin sesión', () => {
    const r = routes.find((x) => x.path === 'privacidad');
    expect(r).toBeDefined();
    expect(r?.canActivate).toBeUndefined();
  });
});
