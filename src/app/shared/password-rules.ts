import type { AbstractControl, ValidationErrors } from '@angular/forms';

/** Igual que en Supabase Auth (password_requirements = letters_digits). */
export function lettersAndDigits(control: AbstractControl): ValidationErrors | null {
  const v = String(control.value ?? '');
  if (!v) return null;
  return /[A-Za-z]/.test(v) && /\d/.test(v) ? null : { weak: true };
}

/** El grupo debe tener `password` y `password2` iguales. */
export function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const p = group.get('password')?.value;
  const p2 = group.get('password2')?.value;
  return p && p2 && p !== p2 ? { mismatch: true } : null;
}
