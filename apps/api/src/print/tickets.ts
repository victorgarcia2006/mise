import { CODE_PAGE_NUMBER, EscPos, PAPER_COLS, centerOnPaper, qrBitmap, type CodePage, type PreviewLine } from './escpos';
import { logoBitmap } from './logo';

export interface Built {
  bytes: Buffer;
  preview: PreviewLine[];
}

export interface TicketOptions {
  page: CodePage;
  restaurant: string;
  /** Líneas de papel que se avanzan al final en lugar de cortar. */
  feedLines?: number;
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const stamp = (iso?: string | Date) =>
  new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(iso ? new Date(iso) : new Date());

const hour = (iso: string | Date) => new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

function header(p: EscPos, o: TicketOptions) {
  p.align('center').image(centerOnPaper(logoBitmap()), '[logo de Mise]');
  p.bold(true).size(2).line(o.restaurant).size(1).bold(false);
}

function finish(p: EscPos, o: TicketOptions): Built {
  p.align('left').feed(o.feedLines ?? 5);
  return { bytes: p.bytes(), preview: p.preview };
}

// ---------------------------------------------------------------------------------------- comanda de cocina

export interface KitchenInput {
  number: number;
  tableNumber: number;
  createdAt: string | Date;
  lines: { quantity: number; name: string; comment?: string }[];
}

/** Sin logo: la cocina necesita rapidez y poco papel. Nombre del platillo en doble alto para leerlo de lejos. */
export function kitchenTicket(t: KitchenInput, o: TicketOptions): Built {
  const p = new EscPos(o.page);
  p.align('center').bold(true).size(2).line(`COMANDA ${t.number}`).line(`MESA ${t.tableNumber}`).size(1).bold(false);
  p.line(stamp(t.createdAt)).align('left').rule('=');
  for (const l of t.lines) {
    p.bold(true).size(2, true);
    for (const [i, row] of p.wrap(`${l.quantity}x ${l.name}`).entries()) p.line(i === 0 ? row : `   ${row}`);
    p.size(1).bold(false);
    if (l.comment) {
      p.bold(true);
      for (const row of p.wrap(`>> ${l.comment}`, p.cols - 3)) p.line(`   ${row}`);
      p.bold(false);
    }
    p.line();
  }
  p.rule('=');
  return finish(p, o);
}

// ---------------------------------------------------------------------------------------- cuenta y ticket final

export interface BillPartInput {
  label: string;
  items: { quantity: number; name: string; unitPriceCents: number; totalCents: number }[];
  subtotalCents: number;
  tipCents: number;
  totalCents: number;
  status: string;
  method?: 'codi' | 'cash' | 'card';
  /** Referencia de la transacción CoDi (solo si se pagó con CoDi). */
  ref?: string;
}

export interface BillInput {
  number: number;
  tableNumber: number;
  createdAt: string | Date;
  lines: { quantity: number; name: string; unitPriceCents: number; totalCents: number; comment?: string }[];
  /** Consumo, sin propina. */
  totalCents: number;
  tipCents?: number;
  /** Si hay más de una, el ticket las lista separadas (un solo ticket para toda la mesa). */
  parts?: BillPartInput[];
}

export interface BillExtras {
  /** Si la cuenta tiene un cobro CoDi vigente: se imprime su QR como imagen. */
  qr?: { qrString: string; expiresAt?: string | Date };
  /** Cuentas separadas con cobro vigente: un QR por subcuenta, rotulado. */
  qrs?: { label: string; qrString: string; expiresAt?: string | Date }[];
  /** Si ya se pagó: se imprime como comprobante. */
  paid?: { paidAt: string | Date; transactionId?: string };
}

const METHOD_NAME = { codi: 'CoDi', cash: 'efectivo', card: 'tarjeta' } as const;

export function billTicket(b: BillInput, x: BillExtras, o: TicketOptions): Built {
  const p = new EscPos(o.page);
  const tip = b.tipCents ?? 0;
  const parts = b.parts ?? [];
  const split = parts.length > 1;
  header(p, o);
  p.line(stamp(b.createdAt)).line(`Cuenta ${b.number}  -  Mesa ${b.tableNumber}`).align('left').rule();
  for (const l of b.lines) {
    p.row(`${l.quantity}x ${l.name}`, money(l.totalCents));
    if (l.quantity > 1) p.line(`   (${money(l.unitPriceCents)} c/u)`);
    if (l.comment) for (const row of p.wrap(`>> ${l.comment}`, p.cols - 3)) p.line(`   ${row}`);
  }
  p.rule();
  if (tip > 0) {
    p.row('Subtotal', money(b.totalCents));
    p.row('Propina', money(tip));
  }
  p.bold(true).size(2).row('TOTAL', money(b.totalCents + tip)).size(1).bold(false).rule();

  if (split) {
    p.align('center').bold(true).line(`CUENTAS SEPARADAS (${parts.length})`).bold(false).align('left');
    for (const part of parts) {
      p.rule('-');
      p.bold(true).row(part.label, money(part.totalCents)).bold(false);
      for (const it of part.items) p.row(`  ${it.quantity > 1 ? `${it.quantity}x ` : ''}${it.name}`, money(it.totalCents));
      if (part.tipCents > 0) p.row('  Propina', money(part.tipCents));
      if (part.status === 'paid' && part.method) {
        p.line(`  Pagado con ${METHOD_NAME[part.method]}`);
        if (part.ref) for (const row of p.wrap(`  Ref. ${part.ref}`, p.cols)) p.line(row);
      }
    }
    p.rule();
  }

  if (x.paid) {
    p.align('center').bold(true).size(2).line('PAGADO').size(1).bold(false);
    if (!split) {
      const only = parts[0];
      p.line(`con ${METHOD_NAME[only?.method ?? 'codi']}, ${stamp(x.paid.paidAt)}`);
      const ref = only?.ref ?? x.paid.transactionId;
      if (ref) for (const row of p.wrap(`Ref. ${ref}`)) p.line(row);
    } else {
      p.line(stamp(x.paid.paidAt));
    }
    p.line().line('Gracias por su visita');
  } else if (x.qrs?.length) {
    for (const q of x.qrs) {
      const bm = qrBitmap(q.qrString);
      p.align('center').bold(true).line(`Paga con CoDi: ${q.label}`).bold(false);
      p.image(bm.bitmap, `[QR de cobro ${q.label} ${bm.modules}x${bm.modules} módulos]`);
      if (q.expiresAt) p.line(`Vigente hasta las ${hour(q.expiresAt)}`);
      p.line();
    }
    p.line('Escanea desde la app de tu banco');
  } else if (x.qr) {
    const q = qrBitmap(x.qr.qrString);
    p.align('center').bold(true).line('Paga con CoDi').bold(false);
    p.line('Escanea desde la app de tu banco').image(q.bitmap, `[QR de cobro ${q.modules}x${q.modules} módulos]`);
    if (x.qr.expiresAt) p.line(`Vigente hasta las ${hour(x.qr.expiresAt)}`);
  } else {
    p.align('center').line('Gracias por su visita');
  }
  p.align('center').line().line('Ticket informativo, no es factura');
  return finish(p, o);
}

// ---------------------------------------------------------------------------------------- ticket de prueba

/**
 * El ticket del spike. Imprime todo lo que hay que comprobar en el papel: ancho de 32 columnas, negritas y tamaños,
 * acentos en las tres variantes (PC858, PC850 y sin acentos), el logo y un QR como imagen.
 * Cada bloque lleva su etiqueta para decir de un vistazo qué funcionó.
 */
export function testTicket(qrString: string, o: TicketOptions): Built {
  const p = new EscPos(o.page);
  header(p, o);
  p.align('center').line('TICKET DE PRUEBA').line(stamp()).align('left').rule('=');
  p.line('1) ANCHO (32 columnas):').line('12345678901234567890123456789012').line('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345');
  p.rule();
  p.line('2) ESTILOS:').bold(true).line('Negritas').bold(false).size(2).line('Doble').size(1).size(1, true).line('Doble alto').size(1);
  p.rule();

  p.line('3) ACENTOS Y EÑE. Deben leerse');
  p.line('igual en la pagina que elijas:');
  const sample = 'áéíóú ñÑ ¿¡ ü ÁÉÍÓÚ';
  for (const [label, page] of [['PC858', 'PC858'], ['PC850', 'PC850']] as const) {
    p.raw(0x1b, 0x74, CODE_PAGE_NUMBER[page]);
    p.line(`${label}: ${sample}`);
  }
  // Epson WPC1252 (n = 16) y Katakana-latín (n = 0, la de fábrica): por si la impresora usa otra tabla.
  for (const n of [16, 0]) {
    p.raw(0x1b, 0x74, n);
    p.line(`ESC t ${n}: ${sample}`);
  }
  p.raw(0x1b, 0x74, o.page === 'ASCII' ? 0 : CODE_PAGE_NUMBER[o.page]);
  p.line(`SIN ACENTOS: ${sample.normalize('NFD').replace(/[̀-ͯ]/g, '').replace('¿', '?').replace('¡', '!')}`);
  p.rule();

  const q = qrBitmap(qrString);
  p.line('4) QR COMO IMAGEN:').align('center').image(q.bitmap, '[QR de prueba]');
  p.line(`${q.modules}x${q.modules} modulos, ${q.scale} px cada uno`).align('left').rule();
  p.line('5) FIN: el papel avanza para').line('arrancarlo (sin corte).');
  return finish(p, { ...o, feedLines: 6 });
}

export const TEST_QR_STRING = 'MISE-PRUEBA|https://mise.example/prueba|monto=1.00|ref=000123|exp=600';
export { PAPER_COLS };
