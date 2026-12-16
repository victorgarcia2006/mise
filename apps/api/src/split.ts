import { AppError } from './common/errors';

/** División de la cuenta y reparto de la propina. Todo en centavos enteros; nunca se pierde ni se inventa un centavo. */

export interface SplitLine {
  name: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  comment?: string;
  diner?: number | null;
}
export interface PartDraft {
  label: string;
  diner?: number;
  items: { name: string; quantity: number; unitPriceCents: number; totalCents: number; comment?: string }[];
  subtotalCents: number;
  tipCents: number;
  totalCents: number;
}
export type SplitMode = 'none' | 'equal' | 'diners';

/** Reparte `amount` en proporción a `weights` (método del mayor residuo): la suma es exactamente `amount`. */
export function allocate(amount: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const sum = weights.reduce((a, b) => a + b, 0);
  if (amount === 0) return weights.map(() => 0);
  if (sum <= 0) return allocate(amount, weights.map(() => 1));
  const exact = weights.map((w) => (amount * w) / sum);
  const base = exact.map((x) => Math.floor(x));
  let left = amount - base.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const o of order) {
    if (left <= 0) break;
    base[o.i] += 1;
    left -= 1;
  }
  return base;
}

export function tipFor(subtotalCents: number, tipPercent?: number, tipCents?: number): number {
  if (tipCents !== undefined && tipCents !== null) return Math.max(0, Math.round(tipCents));
  if (tipPercent === undefined || tipPercent === null) return 0;
  return Math.round((subtotalCents * Math.max(0, tipPercent)) / 100);
}

export function buildParts(lines: SplitLine[], mode: SplitMode, tipTotalCents: number, n?: number): PartDraft[] {
  const total = lines.reduce((a, l) => a + l.totalCents, 0);
  let drafts: Omit<PartDraft, 'tipCents' | 'totalCents'>[];

  if (mode === 'none') {
    drafts = [{ label: 'Cuenta completa', items: lines.map(plain), subtotalCents: total }];
  } else if (mode === 'equal') {
    if (!n || n < 2 || n > 12) throw new AppError('VALIDATION_ERROR', 'Indica entre 2 y 12 partes iguales.');
    const subs = allocate(total, Array(n).fill(1));
    drafts = subs.map((sub, i) => ({ label: `Parte ${i + 1} de ${n}`, items: [], subtotalCents: sub }));
  } else {
    const diners = [...new Set(lines.map((l) => l.diner).filter((d): d is number => typeof d === 'number'))].sort((a, b) => a - b);
    if (diners.length === 0) throw new AppError('VALIDATION_ERROR', 'Asigna al menos un platillo a un comensal para separar por comensal.');
    const shared = lines.filter((l) => typeof l.diner !== 'number');
    const sharedShare = new Map<number, number>(diners.map((d) => [d, 0]));
    for (const l of shared) {
      const parts = allocate(l.totalCents, diners.map(() => 1));
      diners.forEach((d, i) => sharedShare.set(d, (sharedShare.get(d) ?? 0) + parts[i]));
    }
    drafts = diners.map((d) => {
      const own = lines.filter((l) => l.diner === d);
      const items: PartDraft['items'] = own.map(plain);
      const sh = sharedShare.get(d) ?? 0;
      if (sh > 0) items.push({ name: `Compartido (1/${diners.length})`, quantity: 1, unitPriceCents: sh, totalCents: sh });
      return { label: `Comensal ${d}`, diner: d, items, subtotalCents: own.reduce((a, l) => a + l.totalCents, 0) + sh };
    });
  }

  const tips = allocate(tipTotalCents, drafts.map((d) => d.subtotalCents));
  return drafts.map((d, i) => ({ ...d, tipCents: tips[i], totalCents: d.subtotalCents + tips[i] }));
}

function plain(l: SplitLine) {
  return { name: l.name, quantity: l.quantity, unitPriceCents: l.unitPriceCents, totalCents: l.totalCents, comment: l.comment };
}
