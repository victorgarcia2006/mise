import { sumLines } from './common/money';

/* Convierte documentos de Mongo a los objetos del contrato (docs/api-contract.md §2). */
const id = (v: unknown) => String(v);
const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : undefined);

export function toTable(t: any) {
  return {
    id: id(t._id),
    number: t.number,
    seats: t.seats,
    status: t.status,
    openOrderId: t.openOrderId ? id(t.openOrderId) : undefined,
    openBillId: t.openBillId ? id(t.openBillId) : undefined,
    openedAt: iso(t.openedAt),
    guests: t.status === 'free' ? undefined : (t.guests ?? undefined),
    totalCents: t.status === 'free' ? undefined : (t.totalCents ?? 0),
  };
}

export function toOrder(o: any) {
  const lines = (o.lines ?? []).map((l: any) => ({
    id: id(l._id),
    menuItemId: id(l.menuItemId),
    name: l.name,
    unitPriceCents: l.unitPriceCents,
    quantity: l.quantity,
    comment: l.comment || undefined,
    diner: typeof l.diner === 'number' ? l.diner : undefined,
    state: l.state,
    ticketId: l.ticketId ? id(l.ticketId) : undefined,
  }));
  return {
    id: id(o._id),
    tableId: id(o.tableId),
    status: o.status,
    lines,
    subtotalCents: sumLines(lines),
    guests: o.guests ?? undefined,
    billId: o.billId ? id(o.billId) : undefined,
    openedAt: iso(o.openedAt),
    closedAt: iso(o.closedAt),
  };
}

export function toTicket(k: any) {
  return {
    id: id(k._id),
    number: k.number,
    orderId: id(k.orderId),
    tableNumber: k.tableNumber,
    status: k.status,
    lines: (k.lines ?? []).map((l: any) => ({ name: l.name, quantity: l.quantity, comment: l.comment || undefined })),
    createdAt: iso(k.createdAt),
    updatedAt: iso(k.updatedAt),
  };
}

export function toBill(b: any) {
  return {
    id: id(b._id),
    number: b.number,
    orderId: id(b.orderId),
    tableId: id(b.tableId),
    tableNumber: b.tableNumber,
    lines: (b.lines ?? []).map((l: any) => ({
      name: l.name,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
      totalCents: l.totalCents,
      comment: l.comment || undefined,
      diner: typeof l.diner === 'number' ? l.diner : undefined,
    })),
    /** Consumo (sin propina). Lo que se cobra es `grandTotalCents`, repartido en `parts`. */
    totalCents: b.totalCents,
    tipCents: b.tipCents ?? 0,
    tipPercent: typeof b.tipPercent === 'number' ? b.tipPercent : undefined,
    grandTotalCents: b.totalCents + (b.tipCents ?? 0),
    printTicket: typeof b.printTicket === 'boolean' ? b.printTicket : undefined,
    parts: (b.parts ?? []).map(toPart),
    status: b.status,
    currentPaymentId: b.currentPaymentId ? id(b.currentPaymentId) : undefined,
    paidAt: iso(b.paidAt),
  };
}

export function toPart(p: any) {
  return {
    id: id(p._id),
    label: p.label,
    diner: typeof p.diner === 'number' ? p.diner : undefined,
    items: (p.items ?? []).map((i: any) => ({ name: i.name, quantity: i.quantity, unitPriceCents: i.unitPriceCents, totalCents: i.totalCents, comment: i.comment || undefined })),
    subtotalCents: p.subtotalCents,
    tipCents: p.tipCents ?? 0,
    totalCents: p.totalCents,
    status: p.status,
    method: p.method ?? undefined,
    paymentId: p.paymentId ? id(p.paymentId) : undefined,
    paidAt: iso(p.paidAt),
  };
}

export function toSettings(s: any, payLimitCents: number) {
  return {
    printKitchen: s.printKitchen,
    printReceipt: s.printReceipt,
    printTransport: s.printTransport,
    payLimitCents,
  };
}

export function toPayment(p: any) {
  return {
    id: id(p._id),
    billId: id(p.billId),
    partId: p.partId ? id(p.partId) : undefined,
    method: p.method,
    amountCents: p.amountCents,
    status: p.status,
    peyQrId: p.peyQrId ?? undefined,
    peyTransactionId: p.peyTransactionId ?? undefined,
    numRef: p.numRef,
    expiresAt: iso(p.expiresAt),
    paidAt: iso(p.paidAt),
    paidLate: p.paidLate ?? undefined,
    failureReason: p.failureReason ?? undefined,
    duplicates: (p.duplicates ?? []).map((d: any) => ({ peyTransactionId: d.peyTransactionId, amountCents: d.amountCents, paidAt: iso(d.paidAt) })),
  };
}

/** Lo que la tablet necesita para (re)dibujar el QR de un cobro pendiente. */
export function toQr(p: any) {
  return { qrString: p.qrString, expiresAt: iso(p.expiresAt), amountCents: p.amountCents, concept: p.concept };
}

export function toDifference(d: any) {
  return {
    id: id(d._id),
    type: d.kind,
    billId: d.billId ? id(d.billId) : undefined,
    paymentId: d.paymentId ? id(d.paymentId) : undefined,
    peyTransactionId: d.transactionId ?? undefined,
    receivedCents: d.amountCents ?? undefined,
    note: d.note ?? '',
    resolved: d.resolved,
    createdAt: iso(d.createdAt),
  };
}
