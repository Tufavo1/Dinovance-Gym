import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { TrainingModeService } from '../core/training-mode.service';
import { TermHelpComponent } from './term-help.component';

describe('TermHelpComponent: pregunta con artículo', () => {
  function text(term: string): string {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TrainingModeService, useValue: { isBasic: signal(false) } }],
    });
    const f = TestBed.createComponent(TermHelpComponent);
    f.componentRef.setInput('term', term);
    f.detectChanges();
    return f.nativeElement.textContent as string;
  }

  it('"¿Qué es un drop set?" y "¿Qué es el RIR?"', () => {
    expect(text('dropset')).toContain('¿Qué es un drop set?');
    TestBed.resetTestingModule();
    expect(text('rir')).toContain('¿Qué es el RIR?');
  });
});
