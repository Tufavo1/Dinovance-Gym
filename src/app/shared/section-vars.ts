/**
 * Color de sección para los modales. Un `ion-modal` se mueve al final de `ion-app` al abrirse y deja de heredar el
 * color de la pantalla que lo abrió, así que se lee en ese momento desde la pantalla (o su botón) y se vuelve a
 * fijar en el modal. Sin dato, lavanda (la sección Tú).
 */
export interface SectionVars {
  fill: string;
  deep: string;
}

export const TU_SECTION: SectionVars = { fill: 'var(--pz-sec-tu)', deep: 'var(--pz-sec-tu-deep)' };

/** Lee --pz-section y --pz-section-deep tal como los ve un elemento (ya resueltos y con el tema vigente). */
export function sectionOf(el: Element | null | undefined): SectionVars {
  if (!el || typeof getComputedStyle !== 'function') return TU_SECTION;
  const cs = getComputedStyle(el);
  const fill = cs.getPropertyValue('--pz-section').trim();
  const deep = cs.getPropertyValue('--pz-section-deep').trim();
  return fill && deep ? { fill, deep } : TU_SECTION;
}

/** El color de la pantalla visible: para los modales que se crean con ModalController. */
export function activeSection(): SectionVars {
  const pages = document.querySelectorAll('ion-router-outlet > .ion-page:not(.ion-page-hidden)');
  return sectionOf(pages[pages.length - 1] ?? null);
}
