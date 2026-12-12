import { TestBed } from '@angular/core/testing';

import { PubmedService } from '../../core/evidence/pubmed.service';
import { SciencePage } from './science.page';

describe('SciencePage: aviso de privacidad del buscador', () => {
  it('el campo de búsqueda está ligado por aria-describedby a la ayuda sobre PubMed', () => {
    TestBed.configureTestingModule({ providers: [{ provide: PubmedService, useValue: {} }] });
    const fixture = TestBed.createComponent(SciencePage);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const input = el.querySelector('#sci-q');
    const help = el.querySelector('#sci-q-help');
    expect(input?.getAttribute('aria-describedby')).toBe('sci-q-help');
    expect(help?.textContent?.trim()).toBe('La búsqueda se envía a PubMed. No escribas datos personales ni de salud.');
  });
});
