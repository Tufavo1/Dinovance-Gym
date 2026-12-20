import { Pipe, type PipeTransform } from '@angular/core';

/**
 * Cambia los símbolos que mucha gente no entiende por palabras simples: "≈ 90 min" pasa a "unos 90 min", ";" a coma,
 * " = " a "es", "→" a "a", "×" a "por" y "≥" y "≤" a "al menos" y "como máximo". Sirve para textos que vienen del núcleo de la app.
 */
export function plain(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/[≈~]\s*/g, 'unos ')
    .replace(/\s*;\s*/g, ', ')
    .replace(/\s*→\s*/g, ' a ')
    .replace(/\s=\s/g, ' es ')
    .replace(/\s*×\s*/g, ' por ')
    .replace(/≥\s*/g, 'al menos ')
    .replace(/≤\s*/g, 'como máximo ');
}

/** Versión para plantillas: `{{ texto | plain }}`. */
@Pipe({ name: 'plain' })
export class PlainPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    return plain(value);
  }
}
