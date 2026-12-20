/*
 * Aplica la Apariencia elegida antes del primer pintado, para que la pantalla no parpadee.
 * Archivo propio (la CSP solo permite scripts del mismo sitio). La clave y las clases son las de ThemeService
 * (src/app/shared/theme.service.ts): si cambia una, cambia la otra.
 */
(function () {
  try {
    var mode = localStorage.getItem('dg-theme');
    var root = document.documentElement;
    if (mode === 'dark' || mode === 'light') {
      root.classList.add('dg-' + mode);
      if (mode === 'dark') root.classList.add('ion-palette-dark');
    } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      root.classList.add('ion-palette-dark');
    }
  } catch (e) {
    /* sin almacenamiento: se queda en Automática */
  }
})();
