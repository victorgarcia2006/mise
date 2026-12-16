import { allocate, buildParts, tipFor } from './split';

const L = (name: string, totalCents: number, diner?: number | null) => ({ name, quantity: 1, unitPriceCents: totalCents, totalCents, diner });

describe('allocate', () => {
  it('siempre suma exactamente el monto', () => {
    for (const [amt, w] of [[100, [1, 1, 1]], [1, [1, 1]], [999, [3, 5, 7]], [0, [1, 2]], [50, [0, 0]]] as const) {
      expect(allocate(amt, [...w]).reduce((a, b) => a + b, 0)).toBe(amt);
    }
  });
  it('100 entre 3 → 34, 33, 33', () => expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]));
});

describe('propina', () => {
  it('porcentaje y monto fijo', () => {
    expect(tipFor(3400, 10)).toBe(340);
    expect(tipFor(3400, undefined, 500)).toBe(500);
    expect(tipFor(3400)).toBe(0);
  });
});

describe('buildParts', () => {
  it('sin dividir: una parte con propina completa', () => {
    const [p] = buildParts([L('Taco', 3000)], 'none', 300);
    expect(p).toMatchObject({ subtotalCents: 3000, tipCents: 300, totalCents: 3300 });
  });
  it('partes iguales: reparte consumo y propina sin perder centavos', () => {
    const parts = buildParts([L('Taco', 1000)], 'equal', 100, 3);
    expect(parts.reduce((a, p) => a + p.subtotalCents, 0)).toBe(1000);
    expect(parts.reduce((a, p) => a + p.tipCents, 0)).toBe(100);
    expect(parts.map((p) => p.subtotalCents)).toEqual([334, 333, 333]);
  });
  it('por comensal: propina proporcional y compartido a partes iguales', () => {
    const parts = buildParts([L('A', 2000, 1), L('B', 1000, 2), L('Nachos', 1000, null)], 'diners', 400);
    expect(parts.map((p) => p.subtotalCents)).toEqual([2500, 1500]);
    expect(parts.map((p) => p.tipCents)).toEqual([250, 150]);
    expect(parts.reduce((a, p) => a + p.totalCents, 0)).toBe(4400);
    expect(parts[0].items.at(-1)?.name).toBe('Compartido (1/2)');
  });
  it('por comensal sin asignaciones: error claro', () => {
    expect(() => buildParts([L('A', 100)], 'diners', 0)).toThrow(/Asigna/);
  });
  it('partes iguales fuera de rango: error', () => {
    expect(() => buildParts([L('A', 100)], 'equal', 0, 1)).toThrow();
    expect(() => buildParts([L('A', 100)], 'equal', 0, 13)).toThrow();
  });
});
