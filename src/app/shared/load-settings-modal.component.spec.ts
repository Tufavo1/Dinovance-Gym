import { TestBed } from '@angular/core/testing';

import { DEFAULT_LOAD_SETTINGS, type LoadSettings } from '../core/progression/load-units';
import { LoadSettingsModalComponent } from './load-settings-modal.component';

describe('LoadSettingsModalComponent', () => {
  function setup(saving = false) {
    const fixture = TestBed.createComponent(LoadSettingsModalComponent);
    fixture.componentRef.setInput('open', false);
    fixture.componentRef.setInput('settings', DEFAULT_LOAD_SETTINGS);
    fixture.componentRef.setInput('saving', saving);
    fixture.detectChanges();
    const emitted: LoadSettings[] = [];
    fixture.componentInstance.saved.subscribe((s) => emitted.push(s));
    return { fixture, c: fixture.componentInstance, emitted };
  }

  it('A8: con saving=true un envío no emite; con saving=false emite una vez', () => {
    const { fixture, c, emitted } = setup(true);
    c.submit();
    c.submit();
    expect(emitted).toHaveLength(0);
    fixture.componentRef.setInput('saving', false);
    c.submit();
    expect(emitted).toHaveLength(1);
  });

  it('A8: un error de validación marca el campo afectado', () => {
    const { c, emitted } = setup();
    c.scaleMin.set('8');
    c.scaleMax.set('2');
    c.submit();
    expect(emitted).toHaveLength(0);
    expect(c.error()).toContain('máximo');
    expect(c.errorField()).toBe('scaleMax');
    c.scaleMax.set('9');
    c.submit();
    expect(c.errorField()).toBe('');
    expect(emitted).toHaveLength(1);
  });
});
