import { GLOSSARY, glossaryEntry } from './glossary';

describe('glosario', () => {
  it('cada término tiene explicación simple, palabras simples y detalle', () => {
    for (const g of GLOSSARY) {
      expect(g.simple.length).toBeGreaterThan(10);
      expect(g.plain.length).toBeGreaterThan(3);
      expect(g.detail.length).toBeGreaterThan(10);
    }
  });
  it('los ids son únicos', () => expect(new Set(GLOSSARY.map((g) => g.id)).size).toBe(GLOSSARY.length));
  it('usa las definiciones acordadas', () => {
    expect(glossaryEntry('rir').simple).toMatch(/cuántas repeticiones te quedan en el tanque/i);
    expect(glossaryEntry('rpe').simple).toMatch(/del 1 al 10/);
    expect(glossaryEntry('dropset').simple).toMatch(/bajas el peso y sigues sin descansar/);
    expect(glossaryEntry('rm').simple).toMatch(/1 vez con buena técnica/);
    expect(glossaryEntry('aproximacion').simple).toMatch(/series livianas/i);
  });
  it('en modo básico las palabras simples no llevan siglas', () => {
    for (const id of ['rir', 'rpe', 'rm', 'porcentaje_rm'] as const) {
      expect(glossaryEntry(id).plain).not.toMatch(/\b(RIR|RPE|1RM)\b/);
    }
  });
});
