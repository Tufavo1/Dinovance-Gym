import { isSignupCapError, SIGNUP_CAP_MESSAGE } from './signup-cap';

describe('isSignupCapError', () => {
  it('reconoce el error de GoTrue cuando el trigger rechaza el alta (HTTP 500)', () => {
    expect(
      isSignupCapError({ status: 500, code: 'unexpected_failure', message: 'Database error saving new user' }),
    ).toBe(true);
    expect(isSignupCapError({ status: 500, message: 'Database error saving new user' })).toBe(true);
  });
  it('reconoce el mensaje propio y el SQLSTATE DG020', () => {
    expect(isSignupCapError({ message: SIGNUP_CAP_MESSAGE })).toBe(true);
    expect(isSignupCapError({ code: 'DG020', message: 'x' })).toBe(true);
  });
  it('no confunde otros errores del registro', () => {
    expect(
      isSignupCapError({ status: 422, code: 'weak_password', message: 'Password should be at least 8 characters' }),
    ).toBe(false);
    expect(isSignupCapError({ status: 500, message: 'otro fallo' })).toBe(false);
    expect(isSignupCapError(null)).toBe(false);
    expect(isSignupCapError('Database error saving new user')).toBe(false);
  });
});
