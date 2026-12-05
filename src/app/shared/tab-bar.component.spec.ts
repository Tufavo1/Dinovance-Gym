import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { TabBarComponent } from './tab-bar.component';

describe('TabBarComponent', () => {
  function render(active: 'home' | 'plan' | 'progreso' | 'tu') {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(TabBarComponent);
    fixture.componentRef.setInput('active', active);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('muestra las cuatro pestañas con nombre accesible', () => {
    const links = Array.from(render('home').querySelectorAll('a'));
    expect(links.map((a) => a.getAttribute('aria-label'))).toEqual(['Hoy', 'Plan', 'Progreso', 'Tú']);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/home', '/plan', '/progreso', '/tu']);
  });

  it('marca solo la pestaña activa con aria-current', () => {
    const links = Array.from(render('progreso').querySelectorAll('a'));
    const current = links.filter((a) => a.getAttribute('aria-current') === 'page');
    expect(current.length).toBe(1);
    expect(current[0].getAttribute('aria-label')).toBe('Progreso');
    expect(current[0].classList.contains('on')).toBe(true);
  });
});
