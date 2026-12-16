import { Controller, Get, Injectable, OnModuleInit, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Roles } from './common/auth';
import { AppError } from './common/errors';
import { toDifference, toPayment } from './mappers';
import { RealtimeGateway } from './realtime';
import { Bill, Difference, KitchenTicket, Payment, RestaurantTable } from './schemas';

/** México no tiene horario de verano desde 2022: la hora de la Ciudad de México es UTC−6 todo el año. */
const CDMX_OFFSET = '-06:00';
const DAY_MS = 86_400_000;

const todayCdmx = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

export function dayRange(date?: string): { date: string; from: Date; to: Date } {
  const d = date ?? todayCdmx();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new AppError('VALIDATION_ERROR', 'La fecha debe tener el formato AAAA-MM-DD.');
  const from = new Date(`${d}T00:00:00.000${CDMX_OFFSET}`);
  if (Number.isNaN(from.getTime())) throw new AppError('VALIDATION_ERROR', 'Fecha inválida.');
  return { date: d, from, to: new Date(from.getTime() + DAY_MS) };
}

/** Acepta AAAA-MM-DD (día de CDMX) o una fecha-hora ISO completa. */
function parseBound(v: string | undefined, end: boolean): Date | undefined {
  if (!v) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const r = dayRange(v);
    return end ? r.to : r.from;
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new AppError('VALIDATION_ERROR', `Fecha inválida: ${v}`);
  return d;
}

const PREVIEW_LABEL = 'Vista previa de Mise · datos de ejemplo';

@Injectable()
export class AdminService implements OnModuleInit {
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor(
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @InjectModel(Bill.name) private readonly bills: Model<Bill>,
    @InjectModel(RestaurantTable.name) private readonly tables: Model<RestaurantTable>,
    @InjectModel(KitchenTicket.name) private readonly tickets: Model<KitchenTicket>,
    @InjectModel(Difference.name) private readonly diffs: Model<Difference>,
    private readonly rt: RealtimeGateway,
  ) {}

  onModuleInit() {
    this.rt.onChange(() => this.touch());
  }

  /** `summary.updated` con tope de 1 por segundo: junta los cambios y manda el último estado. */
  private touch() {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(async () => {
      this.timer = null;
      if (!this.dirty) return;
      this.dirty = false;
      try {
        this.rt.emit('summary.updated', await this.summary());
      } catch {
        /* el resumen se vuelve a pedir en la siguiente consulta */
      }
    }, 1000);
    this.timer.unref();
  }

  async summary(date?: string) {
    const { date: d, from, to } = dayRange(date);
    const [paid, openTables, pending, preparing, ready] = await Promise.all([
      this.payments.aggregate<{ _id: null; total: number; n: number }>([
        { $match: { status: 'paid', method: 'codi_qr', paidAt: { $gte: from, $lt: to } } },
        { $group: { _id: null, total: { $sum: '$amountCents' }, n: { $sum: 1 } } },
      ]),
      this.tables.countDocuments({ status: { $ne: 'free' } }),
      this.tickets.countDocuments({ status: 'pending' }),
      this.tickets.countDocuments({ status: 'preparing' }),
      this.tickets.countDocuments({ status: 'ready' }),
    ]);
    const total = paid[0]?.total ?? 0;
    const n = paid[0]?.n ?? 0;
    return {
      date: d,
      codiSalesCents: total,
      paymentsCount: n,
      openTables,
      kitchenTickets: { pending, preparing, ready },
      avgTicketCents: n ? Math.round(total / n) : 0,
    };
  }

  async listPayments(q: { from?: string; to?: string; status?: string; cursor?: string; limit?: string }) {
    const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 100);
    const filter: Record<string, unknown> = {};
    const from = parseBound(q.from, false);
    const to = parseBound(q.to, true);
    if (from || to) filter.createdAt = { ...(from && { $gte: from }), ...(to && { $lt: to }) };
    const statuses = (q.status ?? '').split(',').filter(Boolean);
    if (statuses.length) filter.status = { $in: statuses };
    if (q.cursor) {
      if (!Types.ObjectId.isValid(q.cursor)) throw new AppError('VALIDATION_ERROR', 'Cursor inválido.');
      filter._id = { $lt: new Types.ObjectId(q.cursor) };
    }
    const rows = await this.payments.find(filter).sort({ _id: -1 }).limit(limit + 1).lean();
    const page = rows.slice(0, limit);
    const bills = await this.bills.find({ _id: { $in: page.map((p) => p.billId) } }, { number: 1, tableNumber: 1 }).lean();
    const byId = new Map(bills.map((b) => [String(b._id), b]));
    return {
      items: page.map((p) => ({ ...toPayment(p), tableNumber: byId.get(String(p.billId))?.tableNumber, billNumber: byId.get(String(p.billId))?.number, createdAt: (p as { createdAt?: Date }).createdAt?.toISOString() })),
      nextCursor: rows.length > limit ? String(page[page.length - 1]._id) : null,
    };
  }

  /** Cierre del día: lo cobrado con CoDi contra lo cerrado en cuentas, más todo lo que no cuadra. */
  async closing(date?: string) {
    const { date: d, from, to } = dayRange(date);
    const [paidPayments, paidBills, stored] = await Promise.all([
      this.payments.find({ status: 'paid', paidAt: { $gte: from, $lt: to } }).lean(),
      this.bills.find({ status: 'paid', paidAt: { $gte: from, $lt: to } }).lean(),
      this.diffs.find({ createdAt: { $gte: from, $lt: to }, resolved: false }).sort({ createdAt: 1 }).lean(),
    ]);
    const differences: Record<string, unknown>[] = stored.map(toDifference);

    // Cobros pagados cuya cuenta no quedó pagada, y cuentas pagadas sin ningún cobro pagado.
    const billsOfPayments = await this.bills.find({ _id: { $in: paidPayments.map((p) => p.billId) } }, { status: 1, totalCents: 1 }).lean();
    const billById = new Map(billsOfPayments.map((b) => [String(b._id), b]));
    for (const p of paidPayments) {
      const b = billById.get(String(p.billId));
      if (!b || b.status !== 'paid') {
        differences.push({
          type: 'paid_without_closed_bill', billId: String(p.billId), paymentId: String(p._id), peyTransactionId: p.peyTransactionId,
          expectedCents: b?.totalCents, receivedCents: p.amountCents, note: 'Hay un cobro CoDi pagado, pero su cuenta no está cerrada.',
        });
      }
    }
    const withPayment = new Set((await this.payments.find({ billId: { $in: paidBills.map((b) => b._id) }, status: 'paid' }, { billId: 1 }).lean()).map((p) => String(p.billId)));
    for (const b of paidBills) {
      if (!withPayment.has(String(b._id))) {
        differences.push({
          type: 'closed_bill_without_payment', billId: String(b._id), expectedCents: b.totalCents + (b.tipCents ?? 0),
          note: `La cuenta ${b.number} está cerrada, pero no hay un cobro pagado que la respalde.`,
        });
      }
    }

    return {
      date: d,
      codiPaidCents: paidPayments.filter((p) => p.method === 'codi_qr').reduce((s, p) => s + p.amountCents, 0),
      cashPaidCents: paidPayments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amountCents, 0),
      cardPaidCents: paidPayments.filter((p) => p.method === 'card').reduce((s, p) => s + p.amountCents, 0),
      tipsCents: paidBills.reduce((s, b) => s + (b.tipCents ?? 0), 0),
      closedBillsCents: paidBills.reduce((s, b) => s + b.totalCents + (b.tipCents ?? 0), 0),
      differences,
    };
  }

  // ---- vistas previas: datos de ejemplo, claramente rotulados ----
  previewDishes() {
    const rows: [string, number, number][] = [
      ['Taco de arrachera', 1200, 520], ['Taco al pastor', 900, 310], ['Taco de chorizo', 900, 330], ['Gordita de cuajada', 900, 340],
      ['Quesadilla de queso', 1100, 480], ['Tostada de tinga', 700, 260], ['Enchiladas mineras', 1800, 640], ['Asado de boda', 2000, 1260],
      ['Chilaquiles verdes', 1600, 520], ['Pozole rojo', 1800, 700], ['Agua de jamaica', 500, 70], ['Café de olla', 600, 110],
      ['Flan casero', 900, 300],
    ];
    return {
      preview: true,
      label: PREVIEW_LABEL,
      items: rows.map(([name, priceCents, costCents]) => {
        const marginCents = priceCents - costCents;
        const marginPct = Math.round((marginCents / priceCents) * 100);
        const alert =
          marginPct < 45
            ? { text: `Margen de ${marginPct} %: el costo subió o el precio quedó corto.`, suggestedPriceCents: Math.ceil(costCents / 0.55 / 100) * 100 }
            : undefined;
        return { name, priceCents, costCents, marginCents, marginPct, ...(alert && { alert }) };
      }),
    };
  }

  previewInventory() {
    const rows: [string, string, number, number][] = [
      ['Tortilla de maíz', 'kg', 14, 8], ['Carne de arrachera', 'kg', 3, 5], ['Pastor marinado', 'kg', 9, 5], ['Queso Oaxaca', 'kg', 0, 2],
      ['Cebolla', 'kg', 11, 4], ['Piña', 'pza', 6, 3], ['Jamaica', 'kg', 1, 1], ['Piloncillo', 'kg', 2, 1],
    ];
    return {
      preview: true,
      label: PREVIEW_LABEL,
      items: rows.map(([name, unit, stock, minStock]) => ({ name, unit, stock, minStock, status: stock === 0 ? 'out' : stock < minStock ? 'low' : 'ok' })),
    };
  }
}

@Roles('admin')
@Controller('admin')
export class AdminController {
  constructor(private readonly svc: AdminService) {}

  @Get('summary') summary(@Query('date') date?: string) {
    return this.svc.summary(date);
  }

  @Get('payments') payments(@Query() q: { from?: string; to?: string; status?: string; cursor?: string; limit?: string }) {
    return this.svc.listPayments(q);
  }

  @Get('closing') closing(@Query('date') date?: string) {
    return this.svc.closing(date);
  }

  @Get('preview/dishes') dishes() {
    return this.svc.previewDishes();
  }

  @Get('preview/inventory') inventory() {
    return this.svc.previewInventory();
  }
}
