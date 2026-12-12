import { TestBed } from '@angular/core/testing';

import { DeleteAccountModalComponent, matchesDeleteWord } from './delete-account-modal.component';

describe('DeleteAccountModalComponent', () => {
  function setup(busy = false) {
    const fixture = TestBed.createComponent(DeleteAccountModalComponent);
    fixture.componentRef.setInput('busy', busy);
    fixture.detectChanges();
    const confirmed: unknown[] = [];
    fixture.componentInstance.confirmed.subscribe(() => confirmed.push(1));
    return { c: fixture.componentInstance, confirmed };
  }

  it('solo acepta la palabra ELIMINAR exacta', () => {
    expect(matchesDeleteWord('ELIMINAR')).toBe(true);
    expect(matchesDeleteWord(' ELIMINAR ')).toBe(true);
    expect(matchesDeleteWord('eliminar')).toBe(false);
    expect(matchesDeleteWord('ELIMINA')).toBe(false);
    expect(matchesDeleteWord('')).toBe(false);
  });

  it('no confirma hasta que coincida', () => {
    const { c, confirmed } = setup();
    c.typed.set('elimin');
    c.submit();
    expect(c.ready()).toBe(false);
    expect(confirmed).toHaveLength(0);
    c.typed.set('ELIMINAR');
    c.submit();
    expect(c.ready()).toBe(true);
    expect(confirmed).toHaveLength(1);
  });

  it('no confirma dos veces mientras elimina', () => {
    const { c, confirmed } = setup(true);
    c.typed.set('ELIMINAR');
    c.submit();
    expect(confirmed).toHaveLength(0);
  });

  it('al cerrar borra lo escrito', () => {
    const { c } = setup();
    c.typed.set('ELIMINAR');
    c.dismissed();
    expect(c.typed()).toBe('');
  });
});
