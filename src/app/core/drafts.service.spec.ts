import { afterEach, describe, expect, it, vi } from 'vitest';

import { userDrafts } from './drafts.service';

describe('ERR-004 borradores: el fallo de escritura se informa', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('set() devuelve false si el almacenamiento está lleno', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(userDrafts('u1').set('session.d1', { index: 1 })).toBe(false);
  });

  it('set() devuelve true cuando guarda y el borrador se lee de vuelta', () => {
    const drafts = userDrafts('u1');
    expect(drafts.set('session.d1', { index: 2 })).toBe(true);
    expect(drafts.get('session.d1')).toEqual({ index: 2 });
  });

  it('sin dueño no guarda nada y no es un fallo (devuelve true)', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    expect(userDrafts(null).set('x', 1)).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
  });
});
