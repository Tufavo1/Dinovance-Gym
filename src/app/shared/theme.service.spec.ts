import { TestBed } from '@angular/core/testing';

import { THEME_KEY, ThemeService, isDarkTheme } from './theme.service';

describe('ThemeService', () => {
  const root = document.documentElement;
  const reset = () => {
    root.classList.remove('dg-light', 'dg-dark', 'ion-palette-dark');
    localStorage.removeItem(THEME_KEY);
  };
  beforeEach(reset);
  afterEach(reset);

  it('Oscura pone las clases, se recuerda y se lee al volver a abrir', () => {
    const s = TestBed.inject(ThemeService);
    s.set('dark');
    expect(root.classList.contains('dg-dark')).toBe(true);
    expect(root.classList.contains('ion-palette-dark')).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(isDarkTheme()).toBe(true);
    TestBed.resetTestingModule();
    expect(TestBed.inject(ThemeService).mode()).toBe('dark');
  });

  it('Clara quita lo oscuro', () => {
    const s = TestBed.inject(ThemeService);
    s.set('dark');
    s.set('light');
    expect(root.classList.contains('dg-dark')).toBe(false);
    expect(root.classList.contains('dg-light')).toBe(true);
    expect(root.classList.contains('ion-palette-dark')).toBe(false);
    expect(isDarkTheme()).toBe(false);
  });

  it('Automática no guarda nada y deja que mande el teléfono', () => {
    const s = TestBed.inject(ThemeService);
    s.set('dark');
    s.set('auto');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(root.classList.contains('dg-dark')).toBe(false);
    expect(root.classList.contains('dg-light')).toBe(false);
  });

  it('un valor guardado inválido se ignora', () => {
    localStorage.setItem(THEME_KEY, 'azul');
    expect(TestBed.inject(ThemeService).mode()).toBe('auto');
  });

  it('pinta las dos etiquetas theme-color según la apariencia', () => {
    document.head.insertAdjacentHTML(
      'beforeend',
      '<meta name="theme-color" content="#FFFDF0" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#15121C" media="(prefers-color-scheme: dark)">',
    );
    const metas = () => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('media'));
    try {
      const s = TestBed.inject(ThemeService);
      s.set('dark');
      expect(metas()).toEqual(['not all', 'all']);
      s.set('auto');
      expect(metas()).toEqual(['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)']);
    } finally {
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
    }
  });
});
