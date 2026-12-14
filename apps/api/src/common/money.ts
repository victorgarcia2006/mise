/** Dinero: enteros en centavos MXN. Nunca aritmética con decimales flotantes. */
export type Cents = number;

export function lineTotal(unitPriceCents: Cents, quantity: number): Cents {
  return unitPriceCents * quantity;
}

export function sumLines(lines: { unitPriceCents: Cents; quantity: number }[]): Cents {
  return lines.reduce((acc, l) => acc + lineTotal(l.unitPriceCents, l.quantity), 0);
}

/** Centavos → pesos con dos decimales, como lo pide pey (`amount` en MXN). */
export function centsToPesos(cents: Cents): number {
  if (!Number.isInteger(cents) || cents < 0) throw new Error(`Monto inválido: ${cents}`);
  return Number((cents / 100).toFixed(2));
}

/** Pesos (pey) → centavos. Redondea para absorber el error binario de 0.1 + 0.2. */
export function pesosToCents(pesos: number): Cents {
  return Math.round(pesos * 100);
}
