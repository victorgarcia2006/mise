import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsInt, IsMongoId, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Model, Types } from 'mongoose';
import { oid } from './common/ids';
import { AppError } from './common/errors';
import { sumLines } from './common/money';
import { toBill, toOrder, toPayment, toQr, toTable, toTicket } from './mappers';
import { PrintService } from './print';
import { RealtimeGateway } from './realtime';
import { Bill, BillDoc, Counter, KitchenTicket, MenuItem, Order, OrderDoc, Payment, RestaurantTable, TableDoc } from './schemas';

export class OpenTableDto {
  @IsOptional() @IsInt() @Min(1) @Max(50) guests?: number;
}
export class AddLineDto {
  @IsMongoId() menuItemId!: string;
  @IsInt() @Min(1) @Max(99) quantity!: number;
  @IsOptional() @IsString() @MaxLength(140) comment?: string;
  /** Comensal 1..50; sin valor = compartido. */
  @IsOptional() @IsInt() @Min(1) @Max(50) diner?: number;
}
export class PatchLineDto {
  @IsOptional() @IsInt() @Min(1) @Max(99) quantity?: number;
  @IsOptional() @IsString() @MaxLength(140) comment?: string;
  /** null = compartido. */
  @IsOptional() @IsInt() @Min(1) @Max(50) diner?: number | null;
}

@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(Order.name) private readonly orders: Model<Order>,
    @InjectModel(RestaurantTable.name) private readonly tables: Model<RestaurantTable>,
    @InjectModel(MenuItem.name) private readonly menu: Model<MenuItem>,
    @InjectModel(KitchenTicket.name) private readonly tickets: Model<KitchenTicket>,
    @InjectModel(Bill.name) private readonly bills: Model<Bill>,
    @InjectModel(Counter.name) private readonly counters: Model<Counter>,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    private readonly rt: RealtimeGateway,
    private readonly print: PrintService,
  ) {}

  // ---- utilidades ----
  private async next(name: string): Promise<number> {
    const c = await this.counters.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
    return c.seq;
  }

  private async order(id: string): Promise<OrderDoc> {
    const o = await this.orders.findById(oid(id, 'Pedido'));
    if (!o) throw new AppError('NOT_FOUND', 'Pedido no encontrado.');
    return o;
  }

  private assertEditable(o: OrderDoc) {
    if (o.status !== 'open') throw new AppError('ORDER_NOT_OPEN', 'El pedido ya está cerrado.');
    if (o.billId) throw new AppError('ORDER_NOT_OPEN', 'La cuenta ya fue pedida. Anula la cuenta para cambiar el pedido.');
  }

  private async syncTable(tableId: Types.ObjectId, patch: Partial<RestaurantTable>): Promise<TableDoc> {
    const t = await this.tables.findByIdAndUpdate(tableId, { $set: patch }, { returnDocument: 'after' });
    if (!t) throw new AppError('NOT_FOUND', 'Mesa no encontrada.');
    this.rt.emit('table.updated', toTable(t));
    return t;
  }

  /** Publica el pedido y mantiene en la mesa el total corriente que ve el panel del administrador. */
  private async publishOrder(o: OrderDoc) {
    const dto = toOrder(o);
    this.rt.emit('order.updated', dto);
    const t = await this.tables.findOneAndUpdate(
      { _id: o.tableId, openOrderId: o._id, totalCents: { $ne: dto.subtotalCents } },
      { $set: { totalCents: dto.subtotalCents } },
      { returnDocument: 'after' },
    );
    if (t) this.rt.emit('table.updated', toTable(t));
    return dto;
  }

  // ---- mesas ----
  async openTable(tableId: string, dto: OpenTableDto) {
    const table = await this.tables.findById(oid(tableId, 'Mesa'));
    if (!table) throw new AppError('NOT_FOUND', 'Mesa no encontrada.');
    const order = await this.orders.create({ tableId: table._id, status: 'open', lines: [], guests: dto.guests, openedAt: new Date(), billId: null });
    // Atómico: solo la primera petición gana la mesa.
    const claimed = await this.tables.findOneAndUpdate(
      { _id: table._id, openOrderId: null },
      { $set: { openOrderId: order._id, openBillId: null, status: 'occupied', openedAt: order.openedAt, guests: dto.guests ?? null, totalCents: 0 } },
      { returnDocument: 'after' },
    );
    if (!claimed) {
      await this.orders.deleteOne({ _id: order._id });
      throw new AppError('TABLE_ALREADY_OPEN', `La mesa ${table.number} ya tiene un pedido abierto.`);
    }
    this.rt.emit('table.updated', toTable(claimed));
    return this.publishOrder(order);
  }

  // ---- pedido ----
  async get(id: string) {
    return toOrder(await this.order(id));
  }

  async addLine(id: string, dto: AddLineDto) {
    const o = await this.order(id);
    this.assertEditable(o);
    const item = await this.menu.findById(dto.menuItemId);
    if (!item || !item.available) throw new AppError('NOT_FOUND', 'Ese platillo no está disponible.');
    const comment = dto.comment?.trim() || undefined;
    const same = o.lines.find((l) => l.state === 'draft' && String(l.menuItemId) === String(item._id) && (l.comment || undefined) === comment && (l.diner ?? null) === (dto.diner ?? null));
    if (same) {
      same.quantity = Math.min(99, same.quantity + dto.quantity);
    } else {
      o.lines.push({ menuItemId: item._id, name: item.name, unitPriceCents: item.priceCents, quantity: dto.quantity, comment, diner: dto.diner ?? null, state: 'draft' } as never);
    }
    await o.save();
    return this.publishOrder(o);
  }

  private draftLine(o: OrderDoc, lineId: string) {
    const line = o.lines.id(oid(lineId, 'Línea'));
    if (!line) throw new AppError('NOT_FOUND', 'Línea no encontrada.');
    if (line.state !== 'draft') throw new AppError('LINE_ALREADY_SENT', 'Esa línea ya se envió a cocina.');
    return line;
  }

  async patchLine(id: string, lineId: string, dto: PatchLineDto) {
    const o = await this.order(id);
    this.assertEditable(o);
    const line = this.draftLine(o, lineId);
    if (dto.quantity !== undefined) line.quantity = dto.quantity;
    if (dto.comment !== undefined) line.comment = dto.comment.trim() || undefined;
    if (dto.diner !== undefined) line.diner = dto.diner ?? null;
    await o.save();
    return this.publishOrder(o);
  }

  async removeLine(id: string, lineId: string) {
    const o = await this.order(id);
    this.assertEditable(o);
    const line = this.draftLine(o, lineId);
    line.deleteOne();
    await o.save();
    return this.publishOrder(o);
  }

  async confirm(id: string) {
    const o = await this.order(id);
    this.assertEditable(o);
    const drafts = o.lines.filter((l) => l.state === 'draft');
    if (drafts.length === 0) throw new AppError('ORDER_NOT_OPEN', 'No hay platillos nuevos por enviar a cocina.');
    const table = await this.tables.findById(o.tableId);
    const ticket = await this.tickets.create({
      number: await this.next('ticket'),
      orderId: o._id,
      tableNumber: table?.number ?? 0,
      status: 'pending',
      lines: drafts.map((l) => ({ name: l.name, quantity: l.quantity, comment: l.comment })),
    });
    for (const l of drafts) {
      l.state = 'sent';
      l.ticketId = ticket._id;
    }
    await o.save();
    const dto = toTicket(ticket);
    this.rt.emit('ticket.created', dto);
    await this.publishOrder(o);
    return { ticket: dto, printJobs: await this.print.forKitchen(dto) };
  }

  // ---- cuenta ----
  async createBill(id: string) {
    const o = await this.order(id);
    if (o.status !== 'open') throw new AppError('ORDER_NOT_OPEN', 'El pedido ya está cerrado.');
    if (o.billId) {
      const existing = await this.bills.findById(o.billId);
      if (existing && existing.status !== 'void') return toBill(existing);
    }
    if (o.lines.length === 0) throw new AppError('ORDER_NOT_OPEN', 'El pedido no tiene platillos.');
    if (o.lines.some((l) => l.state === 'draft')) {
      throw new AppError('LINES_NOT_SENT', 'Envía a cocina los platillos pendientes antes de pedir la cuenta.');
    }
    const table = await this.tables.findById(o.tableId);
    const lines = o.lines.map((l) => ({
      name: l.name,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
      totalCents: l.unitPriceCents * l.quantity,
      comment: l.comment,
      diner: l.diner ?? null,
    }));
    const bill = await this.bills.create({
      number: await this.next('bill'),
      orderId: o._id,
      tableId: o.tableId,
      tableNumber: table?.number ?? 0,
      lines,
      totalCents: sumLines(lines),
      status: 'open',
      currentPaymentId: null,
    });
    o.billId = bill._id;
    await o.save();
    await this.syncTable(o.tableId, { status: 'billing', openBillId: bill._id });
    const dto = toBill(bill);
    this.rt.emit('bill.updated', dto);
    await this.publishOrder(o);
    return dto;
  }

  async getBill(id: string) {
    const b = await this.bills.findById(oid(id, 'Cuenta'));
    if (!b) throw new AppError('NOT_FOUND', 'Cuenta no encontrada.');
    // Resumen del cobro vigente (o el último), para que la tablet retome un QR pendiente tras reconectar.
    const p = b.currentPaymentId ? await this.payments.findById(b.currentPaymentId) : await this.payments.findOne({ billId: b._id }).sort({ createdAt: -1 });
    const all = await this.payments.find({ billId: b._id }).sort({ createdAt: 1 });
    const latest = new Map<string, (typeof all)[number]>();
    for (const x of all) latest.set(String(x.partId ?? ''), x);
    const payments = [...latest.values()].map((x) => ({ ...toPayment(x), qr: x.status === 'pending' ? toQr(x) : undefined }));
    return { ...toBill(b), payment: p ? { ...toPayment(p), qr: p.status === 'pending' ? toQr(p) : undefined } : undefined, payments };
  }

  /** Anula una cuenta abierta para poder cambiar el pedido (contrato §3). */
  async voidBill(id: string) {
    const b: BillDoc | null = await this.bills.findById(oid(id, 'Cuenta'));
    if (!b) throw new AppError('NOT_FOUND', 'Cuenta no encontrada.');
    if (b.status !== 'open' || b.parts.some((p) => p.status !== 'open')) throw new AppError('BILL_NOT_VOIDABLE', 'Solo se puede anular una cuenta que aún no inicia cobro.');
    b.status = 'void';
    await b.save();
    const o = await this.orders.findById(b.orderId);
    if (o) {
      o.billId = null;
      await o.save();
      await this.publishOrder(o);
    }
    await this.syncTable(b.tableId, { status: 'occupied', openBillId: null });
    const dto = toBill(b);
    this.rt.emit('bill.updated', dto);
    return dto;
  }
}

@Controller()
export class OrdersController {
  constructor(private readonly svc: OrdersService) {}

  @Post('tables/:id/open') open(@Param('id') id: string, @Body() dto: OpenTableDto) {
    return this.svc.openTable(id, dto);
  }
  @Get('orders/:id') get(@Param('id') id: string) {
    return this.svc.get(id);
  }
  @Post('orders/:id/lines') add(@Param('id') id: string, @Body() dto: AddLineDto) {
    return this.svc.addLine(id, dto);
  }
  @Patch('orders/:id/lines/:lineId') patch(@Param('id') id: string, @Param('lineId') lineId: string, @Body() dto: PatchLineDto) {
    return this.svc.patchLine(id, lineId, dto);
  }
  @Delete('orders/:id/lines/:lineId') remove(@Param('id') id: string, @Param('lineId') lineId: string) {
    return this.svc.removeLine(id, lineId);
  }
  @Post('orders/:id/confirm') confirm(@Param('id') id: string) {
    return this.svc.confirm(id);
  }
  @Post('orders/:id/bill') bill(@Param('id') id: string) {
    return this.svc.createBill(id);
  }
  @Get('bills/:id') getBill(@Param('id') id: string) {
    return this.svc.getBill(id);
  }
  @Post('bills/:id/void') @HttpCode(200) voidBill(@Param('id') id: string) {
    return this.svc.voidBill(id);
  }
}
