import { feedbackForStatus, requestErrorText } from './request-feedback';

describe('respuesta HTTP en la interfaz', () => {
  it.each([100, 101, 301, 302, 304])('mantiene %i transparente', (status) => {
    expect(feedbackForStatus(status)).toEqual({ kind: 'silent' });
  });

  it.each([200, 201, 204])('reconoce %i como éxito', (status) => {
    expect(feedbackForStatus(status)).toEqual({ kind: 'success' });
  });

  it.each([400, 401, 403, 404, 429, 500, 501, 502, 503, 504])('traduce %i a un error visible', (status) => {
    expect(feedbackForStatus(status)).toMatchObject({ kind: 'error', message: expect.any(String) });
  });

  it('prioriza el estado HTTP y evita mostrar detalles del servidor', () => {
    expect(requestErrorText({ status: 429, message: 'contiene información interna' })).toBe(
      'Espera un momento antes de intentarlo de nuevo.',
    );
  });

  it('permite explicar las fallas sin conexión', () => {
    expect(requestErrorText({ status: 0 })).toBe('Revisa tu conexión y vuelve a intentarlo.');
  });
});
