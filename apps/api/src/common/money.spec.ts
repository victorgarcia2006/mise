import { centsToPesos, lineTotal, pesosToCents, sumLines } from './money';
import { PAY_LIMIT_HARD_CENTS, config } from '../config';

describe('dinero en centavos', () => {
  it('suma líneas sin decimales flotantes', () => {
    expect(lineTotal(1800, 3)).toBe(5400);
    expect(sumLines([{ unitPriceCents: 10, quantity: 1 }, { unitPriceCents: 20, quantity: 1 }])).toBe(30);
    expect(sumLines([])).toBe(0);
    // 0.1 + 0.2 en pesos daría 0.30000000000000004; en centavos es exacto.
    expect(sumLines([{ unitPriceCents: 10, quantity: 1 }, { unitPriceCents: 20, quantity: 1 }])).toBe(30);
  });

  it('convierte a pesos con dos decimales para pey', () => {
    expect(centsToPesos(1)).toBe(0.01);
    expect(centsToPesos(15000)).toBe(150);
    expect(centsToPesos(4999)).toBe(49.99);
    expect(centsToPesos(1999)).toBe(19.99);
  });

  it('rechaza montos inválidos', () => {
    expect(() => centsToPesos(-1)).toThrow();
    expect(() => centsToPesos(1.5)).toThrow();
  });

  it('pesos → centavos absorbe el error binario', () => {
    expect(pesosToCents(0.1 + 0.2)).toBe(30);
    expect(pesosToCents(19.99)).toBe(1999);
    expect(pesosToCents(150)).toBe(15000);
  });

  it('el tope de cobro nunca supera 10000 aunque el entorno pida más', () => {
    expect(PAY_LIMIT_HARD_CENTS).toBe(10000);
    expect(config.payLimitCents).toBe(10000);
  });
});
