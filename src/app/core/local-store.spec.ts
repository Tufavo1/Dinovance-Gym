import { localStore } from './local-store';

describe('localStore.set: no traga el error de cuota (P13)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStore.remove('k');
  });

  it('devuelve true al guardar y el valor se lee de vuelta', () => {
    expect(localStore.set('k', { a: 1 })).toBe(true);
    expect(localStore.get('k')).toEqual({ a: 1 });
  });

  it('devuelve false si el almacenamiento está lleno o bloqueado', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('cuota', 'QuotaExceededError');
    });
    expect(localStore.set('k', 'x')).toBe(false);
  });
});
