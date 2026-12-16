import {
  Body, Controller, Get, Headers, HttpCode, Inject, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnModuleDestroy,
  Param, Post, Req, type RawBodyRequest,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, Max, Min, ValidateNested } from 'class-validator';
import type { Request } from 'express';
import { Model, Types } from 'mongoose';
import { Webhook } from 'standardwebhooks';
import { AuthUser, Public } from './common/auth';
import { AppError } from './common/errors';
import { oid } from './common/ids';
import { CurrentUser } from './common/user';
import { QrRateLimiter } from './common/rate-limit';
import { centsToPesos, pesosToCents } from './common/money';
import { config } from './config';
import { toBill, toDifference, toPayment, toQr, toTable } from './mappers';
import { PEY_CLIENT, PeyClient, toAppError } from './pey';
import { PrintService } from './print';
import { buildParts, tipFor, type SplitMode } from './split';
import { RealtimeGateway } from './realtime';
import {
  Bill, BillDoc, Difference, Order, Payment, PaymentDoc, RestaurantTable, WebhookEvent, WebhookEventDoc,
} from './schemas';

const QR_EXPIRATION_SECONDS = 600; // pey exige >= 360
const POLL_START_MS = 10_000; // contrato §4.3: a los 10 s del cobro
const POLL_FAST_MS = 3_000; // primer minuto
const POLL_SLOW_MS = 5_000; // después
const POLL_GRACE_MS = 15_000; // hasta expiresAt + 15 s
const WEBHOOK_RETRY_AFTER_MS = 5_000;
const WEBHOOK_MAX_ATTEMPTS = 5;

export interface PaidEvent {
  source: 'webhook' | 'poll';
  peyQrId?: string;
  numRef?: string;
  metaPaymentId?: string;
  transactionId: string;
  amountCents: number;
  paidAt: Date;
}
export type PaidOutcome = 'paid' | 'paid_late' | 'duplicate_transaction' | 'duplicate_payment' | 'amount_mismatch' | 'orphan' | 'already_paid';

const isDuplicateKey = (e: unknown) => typeof e === 'object' && e !== null && (e as { code?: number }).code === 11000;

@Injectable()
export class PaymentsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Payments');
  private timer?: NodeJS.Timeout;
  private ticking = false;
  private readonly lastPoll = new Map<string, number>();
  private readonly backoffUntil = new Map<string, number>();
  private readonly backoffStep = new Map<string, number>();

  constructor(
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    @InjectModel(Bill.name) private readonly bills: Model<Bill>,
    @InjectModel(RestaurantTable.name) private readonly tables: Model<RestaurantTable>,
    @InjectModel(Order.name) private readonly orders: Model<Order>,
    @InjectModel(WebhookEvent.name) private readonly events: Model<WebhookEvent>,
    @InjectModel(Difference.name) private readonly differences: Model<Difference>,
    @Inject(PEY_CLIENT) private readonly pey: PeyClient,
    private readonly limiter: QrRateLimiter,
    private readonly rt: RealtimeGateway,
    private readonly print: PrintService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return; // las pruebas llaman a tick() a mano
    this.timer = setInterval(() => void this.tick(), 1000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ------------------------------------------------------------------ crear cobro

  async createCodi(billId: string, idempotencyKey: string | undefined, user: AuthUser, partId?: string) {
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
      throw new AppError('VALIDATION_ERROR', 'Falta la cabecera Idempotency-Key (un UUID por intento de cobro).');
    }
    let bill = await this.bills.findById(oid(billId, 'Cuenta'));
    if (!bill) throw new AppError('NOT_FOUND', 'Cuenta no encontrada.');

    // 1) Repetición con la misma clave: devuelve lo mismo, sin tocar límites ni a pey.
    const existing = await this.payments.findOne({ idempotencyKey });
    if (existing) {
      if (String(existing.billId) !== String(bill._id)) {
        throw new AppError('VALIDATION_ERROR', 'Esa Idempotency-Key ya se usó en otra cuenta.');
      }
      if (existing.status === 'failed' && !existing.peyQrId) return this.retryFailed(existing, bill, user);
      return this.response(existing);
    }

    // 2) Subcuenta a cobrar y topes: monto y frecuencia. Nada de esto llega a pey si falla.
    bill = await this.ensureParts(bill);
    const part = this.pickPart(bill, partId);
    this.assertPayable(bill, part);
    this.limiter.consume(user.sub);

    // 3) Reclamar la subcuenta de forma atómica: solo una petición gana.
    const payment = await this.claimAndCreate(bill, part, idempotencyKey, user);
    return this.callPey(payment, bill);
  }

  // ------------------------------------------------------------------ subcuentas, propina y método

  /** Toda cuenta tiene al menos una subcuenta ("Cuenta completa", sin propina) para poder cobrarse. */
  private async ensureParts(bill: BillDoc): Promise<BillDoc> {
    if (bill.parts.length > 0) return bill;
    const [draft] = buildParts(bill.lines, 'none', 0);
    const upd = await this.bills.findOneAndUpdate({ _id: bill._id, 'parts.0': { $exists: false } }, { $set: { parts: [draft] } }, { returnDocument: 'after' });
    return upd ?? (await this.bills.findById(bill._id)) ?? bill;
  }

  private pickPart(bill: BillDoc, partId?: string) {
    if (!partId) {
      if (bill.parts.length === 1) return bill.parts[0];
      throw new AppError('VALIDATION_ERROR', 'Esta cuenta está separada: indica la subcuenta a cobrar.');
    }
    const part = Types.ObjectId.isValid(partId) ? bill.parts.id(partId) : null;
    if (!part) throw new AppError('NOT_FOUND', 'Subcuenta no encontrada.');
    return part;
  }

  private numRefFor(bill: BillDoc, partId: Types.ObjectId) {
    const idx = bill.parts.findIndex((p) => String(p._id) === String(partId));
    return bill.parts.length <= 1 ? String(bill.number) : String(bill.number * 100 + idx + 1);
  }

  private conceptFor(bill: BillDoc, partId: Types.ObjectId) {
    const idx = bill.parts.findIndex((p) => String(p._id) === String(partId));
    const suffix = bill.parts.length > 1 ? ` P${idx + 1}` : '';
    return `Mise Mesa ${bill.tableNumber} Cuenta ${bill.number}${suffix}`.slice(0, 40);
  }

  /**
   * Configura la cuenta antes de cobrar: cómo se divide, la propina y si se imprime el ticket.
   * Se puede repetir hasta que alguna subcuenta tenga un cobro en curso o pagado.
   */
  async checkout(billId: string, dto: CheckoutDto) {
    const bill = await this.bills.findById(oid(billId, 'Cuenta'));
    if (!bill) throw new AppError('NOT_FOUND', 'Cuenta no encontrada.');
    if (bill.status === 'paid') throw new AppError('BILL_NOT_PAYABLE', 'La cuenta ya está pagada.');
    if (bill.status === 'void') throw new AppError('BILL_NOT_PAYABLE', 'La cuenta está anulada.');
    if (bill.parts.some((p) => p.status !== 'open')) {
      throw new AppError('PAYMENT_IN_PROGRESS', 'Ya hay cobros en curso o pagados: la división ya no se puede cambiar.');
    }
    const lines = bill.lines.map((l) => ({
      name: l.name, quantity: l.quantity, unitPriceCents: l.unitPriceCents, totalCents: l.totalCents, comment: l.comment, diner: l.diner ?? null,
    }));
    for (const a of dto.assignments ?? []) {
      if (!lines[a.lineIndex]) throw new AppError('VALIDATION_ERROR', `La línea ${a.lineIndex} no existe en la cuenta.`);
      lines[a.lineIndex].diner = a.diner ?? null;
    }
    const tipTotal = tipFor(bill.totalCents, dto.tipPercent, dto.tipCents);
    if (tipTotal > bill.totalCents) throw new AppError('VALIDATION_ERROR', 'La propina no puede ser mayor que el consumo.');
    const parts = buildParts(lines, dto.mode, tipTotal, dto.n);
    const set: Record<string, unknown> = {
      lines, parts, tipCents: tipTotal, tipPercent: dto.tipCents === undefined && dto.tipPercent !== undefined ? dto.tipPercent : null,
    };
    if (dto.printTicket !== undefined) set.printTicket = dto.printTicket;
    const upd = await this.bills.findOneAndUpdate(
      { _id: bill._id, status: 'open', parts: { $not: { $elemMatch: { status: { $ne: 'open' } } } } },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (!upd) throw new AppError('PAYMENT_IN_PROGRESS', 'La cuenta cambió: ya hay un cobro en curso.');
    const dtoOut = toBill(upd);
    this.rt.emit('bill.updated', dtoOut);
    return dtoOut;
  }

  /** Efectivo o tarjeta: el mesero confirma a mano que ya cobró esa subcuenta. No se llama a pey. */
  async payManual(billId: string, partId: string | undefined, method: 'cash' | 'card', user: AuthUser) {
    let bill = await this.bills.findById(oid(billId, 'Cuenta'));
    if (!bill) throw new AppError('NOT_FOUND', 'Cuenta no encontrada.');
    bill = await this.ensureParts(bill);
    const part = this.pickPart(bill, partId);
    if (bill.status === 'paid' || bill.status === 'void' || part.status === 'paid') throw new AppError('BILL_NOT_PAYABLE', 'Esta cuenta o subcuenta ya no se puede cobrar.');
    if (part.totalCents <= 0) throw new AppError('BILL_NOT_PAYABLE', 'La subcuenta no tiene importe por cobrar.');
    const paymentId = new Types.ObjectId();
    const now = new Date();
    const claimed = await this.bills.findOneAndUpdate(
      { _id: bill._id, status: { $in: ['open', 'paying'] }, parts: { $elemMatch: { _id: part._id, status: 'open' } } },
      { $set: { 'parts.$.status': 'paid', 'parts.$.paidAt': now, 'parts.$.paymentId': paymentId, 'parts.$.method': method, currentPaymentId: paymentId } },
      { returnDocument: 'after' },
    );
    if (!claimed) throw new AppError('PAYMENT_IN_PROGRESS', 'Esa subcuenta ya tiene un cobro en curso (cancela el QR primero) o ya se pagó.');
    let payment: PaymentDoc;
    try {
      payment = await this.payments.create({
        _id: paymentId, billId: bill._id, partId: part._id, method, amountCents: part.totalCents, status: 'paid',
        numRef: this.numRefFor(claimed, part._id), concept: this.conceptFor(claimed, part._id), idempotencyKey: `manual-${paymentId}`, userId: user.sub, paidAt: now,
      });
    } catch (e) {
      await this.bills.updateOne({ _id: bill._id, 'parts._id': part._id }, { $set: { 'parts.$.status': 'open', 'parts.$.paymentId': null }, $unset: { 'parts.$.method': '', 'parts.$.paidAt': '' } });
      throw e;
    }
    this.rt.emit('payment.updated', toPayment(payment));
    await this.afterPartPaid(claimed, payment, now, 'paid', 'manual');
    const fresh = (await this.bills.findById(bill._id)) ?? claimed;
    return { payment: toPayment(payment), bill: toBill(fresh) };
  }

  private assertPayable(bill: BillDoc, part: { status: string; totalCents: number }) {
    if (bill.status === 'paid') throw new AppError('BILL_NOT_PAYABLE', 'La cuenta ya está pagada.');
    if (bill.status === 'void') throw new AppError('BILL_NOT_PAYABLE', 'La cuenta está anulada.');
    if (part.status === 'paid') throw new AppError('BILL_NOT_PAYABLE', 'Esta subcuenta ya está pagada.');
    if (part.totalCents <= 0) throw new AppError('BILL_NOT_PAYABLE', 'La cuenta no tiene importe por cobrar.');
    if (part.totalCents > config.payLimitCents) {
      throw new AppError(
        'AMOUNT_OVER_LIMIT',
        `El cobro máximo por código en esta demostración es ${money(config.payLimitCents)}. Este cobro es de ${money(part.totalCents)}: sepárala en más cuentas.`,
        { limitCents: config.payLimitCents, amountCents: part.totalCents },
      );
    }
  }

  private async claimPart(bill: BillDoc, part: { _id: Types.ObjectId }, paymentId: Types.ObjectId) {
    return this.bills.findOneAndUpdate(
      { _id: bill._id, status: { $in: ['open', 'paying'] }, parts: { $elemMatch: { _id: part._id, status: 'open' } } },
      { $set: { status: 'paying', currentPaymentId: paymentId, 'parts.$.status': 'paying', 'parts.$.paymentId': paymentId, 'parts.$.method': 'codi' } },
      { returnDocument: 'after' },
    );
  }

  private async claimAndCreate(bill: BillDoc, part: { _id: Types.ObjectId }, idempotencyKey: string, user: AuthUser): Promise<PaymentDoc> {
    const paymentId = new Types.ObjectId();
    const claimed = await this.claimPart(bill, part, paymentId);
    if (!claimed) {
      const fresh = await this.bills.findById(bill._id);
      const fp = fresh?.parts.id(part._id);
      if (fp?.status === 'paying') throw new AppError('PAYMENT_IN_PROGRESS', 'Esta cuenta ya tiene un cobro en curso.');
      throw new AppError('BILL_NOT_PAYABLE', fresh?.status === 'paid' || fp?.status === 'paid' ? 'La cuenta ya está pagada.' : 'La cuenta no se puede cobrar.');
    }
    try {
      const cp = claimed.parts.id(part._id)!;
      const payment = await this.payments.create({
        _id: paymentId,
        billId: bill._id,
        partId: cp._id,
        method: 'codi_qr',
        amountCents: cp.totalCents,
        status: 'creating',
        numRef: this.numRefFor(claimed, cp._id),
        concept: this.conceptFor(claimed, cp._id),
        idempotencyKey,
        userId: user.sub,
      });
      await this.tables.updateOne({ _id: claimed.tableId }, { $set: { status: 'paying' } });
      await this.publishBillAndTable(claimed);
      return payment;
    } catch (e) {
      await this.releaseBill(claimed._id, paymentId);
      if (isDuplicateKey(e)) {
        // Dos peticiones con la misma clave a la vez: la otra ya está creando el cobro.
        throw new AppError('PAYMENT_IN_PROGRESS', 'Este cobro ya se está creando. Espera un momento.');
      }
      throw e;
    }
  }

  private async retryFailed(payment: PaymentDoc, bill: BillDoc, user: AuthUser) {
    bill = await this.ensureParts(bill);
    const part = (payment.partId && bill.parts.id(payment.partId)) || bill.parts[0];
    this.assertPayable(bill, part);
    this.limiter.consume(user.sub);
    const claimed = await this.claimPart(bill, part, payment._id);
    if (!claimed) throw new AppError('PAYMENT_IN_PROGRESS', 'Esta cuenta ya tiene un cobro en curso.');
    payment.status = 'creating';
    payment.failureReason = undefined;
    payment.partId = part._id;
    payment.amountCents = claimed.parts.id(part._id)!.totalCents;
    await payment.save();
    await this.tables.updateOne({ _id: claimed.tableId }, { $set: { status: 'paying' } });
    await this.publishBillAndTable(claimed);
    return this.callPey(payment, claimed);
  }

  private async callPey(payment: PaymentDoc, bill: BillDoc) {
    try {
      const qr = await this.pey.createQr({
        amountPesos: centsToPesos(payment.amountCents),
        concept: payment.concept!,
        expiration: QR_EXPIRATION_SECONDS,
        numRef: payment.numRef,
        bankAccountId: config.pey.bankAccountId,
        metadata: { billId: String(bill._id), paymentId: String(payment._id), partId: payment.partId ? String(payment.partId) : '', tableNumber: bill.tableNumber },
      });
      payment.peyQrId = qr.id;
      payment.qrString = qr.qrString;
      payment.status = 'pending';
      payment.expiresAt = new Date(Date.now() + QR_EXPIRATION_SECONDS * 1000);
      await payment.save();
    } catch (e) {
      const err = toAppError(e);
      payment.status = 'failed';
      payment.failureReason = `${err.code}${err.extra.peyType ? `:${String(err.extra.peyType)}` : ''}`;
      await payment.save();
      await this.releaseBill(bill._id, payment._id);
      this.rt.emit('payment.updated', toPayment(payment));
      throw err;
    }
    this.rt.emit('payment.updated', toPayment(payment));
    return this.response(payment);
  }

  /** La subcuenta vuelve a `open` (y la cuenta/mesa a `open`/`billing` si ya no queda otro cobro en curso), solo si ese cobro era el vigente. */
  private async releaseBill(billId: Types.ObjectId, paymentId: Types.ObjectId) {
    const upd = await this.bills.findOneAndUpdate(
      { _id: billId, parts: { $elemMatch: { paymentId, status: 'paying' } } },
      { $set: { 'parts.$.status': 'open', 'parts.$.paymentId': null }, $unset: { 'parts.$.method': '' } },
      { returnDocument: 'after' },
    );
    if (!upd) return;
    if (upd.parts.some((p) => p.status === 'paying')) {
      await this.publishBillAndTable(upd);
      return;
    }
    const bill = (await this.bills.findOneAndUpdate({ _id: billId, status: 'paying' }, { $set: { status: 'open', currentPaymentId: null } }, { returnDocument: 'after' })) ?? upd;
    await this.tables.updateOne({ _id: bill.tableId }, { $set: { status: 'billing' } });
    await this.publishBillAndTable(bill);
  }

  private response(payment: PaymentDoc) {
    return { payment: toPayment(payment), qr: payment.status === 'pending' ? toQr(payment) : undefined };
  }

  private async publishBillAndTable(bill: BillDoc) {
    this.rt.emit('bill.updated', toBill(bill));
    const t = await this.tables.findById(bill.tableId);
    if (t) this.rt.emit('table.updated', toTable(t));
  }

  // ------------------------------------------------------------------ consultar y cancelar

  async get(paymentId: string) {
    const p = await this.payments.findById(oid(paymentId, 'Cobro'));
    if (!p) throw new AppError('NOT_FOUND', 'Cobro no encontrado.');
    return { ...toPayment(p), qr: p.status === 'pending' ? toQr(p) : undefined };
  }

  /** Cancelar solo libera la cuenta aquí: el QR sigue vivo en pey hasta que expire (contrato §4.4). */
  async cancel(paymentId: string) {
    const p = await this.payments.findById(oid(paymentId, 'Cobro'));
    if (!p) throw new AppError('NOT_FOUND', 'Cobro no encontrado.');
    if (p.status !== 'pending') throw new AppError('INVALID_STATE', `Este cobro ya está "${p.status}" y no se puede cancelar.`);
    const done = await this.payments.findOneAndUpdate({ _id: p._id, status: 'pending' }, { $set: { status: 'cancelled' } }, { returnDocument: 'after' });
    if (!done) throw new AppError('INVALID_STATE', 'Este cobro cambió de estado. Revisa la cuenta.');
    await this.releaseBill(done.billId, done._id);
    this.rt.emit('payment.updated', toPayment(done));
    return toPayment(done);
  }

  // ------------------------------------------------------------------ pago recibido (webhook y respaldo)

  /**
   * Un único camino para webhook y consulta. Idempotente por `transactionId`.
   * Nunca reabre una cuenta pagada: un segundo pago queda como diferencia para devolverlo a mano.
   */
  async processPaid(ev: PaidEvent): Promise<PaidOutcome> {
    // ¿Ya procesamos esta transacción?
    const seen = await this.payments.findOne({ $or: [{ peyTransactionId: ev.transactionId }, { 'duplicates.peyTransactionId': ev.transactionId }] });
    if (seen || (await this.differences.exists({ transactionId: ev.transactionId }))) return 'duplicate_transaction';

    const payment = await this.findPayment(ev);
    if (!payment) {
      await this.flag({ kind: 'orphan_webhook', transactionId: ev.transactionId, amountCents: ev.amountCents, note: `Pago sin cobro conocido (QR ${ev.peyQrId ?? 's/d'}, numRef ${ev.numRef ?? 's/d'}).` });
      return 'orphan';
    }
    let bill = await this.bills.findById(payment.billId);
    if (!bill) {
      await this.flag({ kind: 'orphan_webhook', paymentId: payment._id, transactionId: ev.transactionId, amountCents: ev.amountCents, note: 'El cobro existe pero su cuenta no.' });
      return 'orphan';
    }

    if (bill.status === 'void') {
      await this.flag({ kind: 'orphan_webhook', billId: bill._id, paymentId: payment._id, transactionId: ev.transactionId, amountCents: ev.amountCents, note: 'Pago recibido para una cuenta anulada: devolver al cliente.' });
      return 'orphan';
    }
    bill = await this.ensureParts(bill);
    const partId = payment.partId ?? bill.parts[0]._id;
    const part = bill.parts.id(partId);
    if (!part) {
      await this.flag({ kind: 'orphan_webhook', billId: bill._id, paymentId: payment._id, transactionId: ev.transactionId, amountCents: ev.amountCents, note: 'El cobro apunta a una subcuenta que ya no existe.' });
      return 'orphan';
    }
    if (bill.status === 'paid' || part.status === 'paid') return this.recordDuplicate(payment, bill, ev);

    // Subcuenta abierta o en cobro. El monto debe ser el del cobro Y el total vigente de la subcuenta.
    if (ev.amountCents !== payment.amountCents || part.totalCents !== ev.amountCents) {
      await this.flag({
        kind: 'amount_mismatch', billId: bill._id, paymentId: payment._id, transactionId: ev.transactionId, amountCents: ev.amountCents,
        note: `Se pagaron ${money(ev.amountCents)}; el cobro era de ${money(payment.amountCents)} y la subcuenta suma ${money(part.totalCents)}. La cuenta sigue abierta.`,
      });
      return 'amount_mismatch';
    }

    // Cierre atómico de la subcuenta: si el webhook y la consulta llegan juntos, solo uno gana.
    const closed = await this.bills.findOneAndUpdate(
      { _id: bill._id, status: { $in: ['open', 'paying'] }, parts: { $elemMatch: { _id: partId, status: { $in: ['open', 'paying'] } } } },
      { $set: { 'parts.$.status': 'paid', 'parts.$.paidAt': ev.paidAt, 'parts.$.paymentId': payment._id, 'parts.$.method': 'codi', currentPaymentId: payment._id } },
      { returnDocument: 'after' },
    );
    if (!closed) return this.recordDuplicate(payment, (await this.bills.findById(bill._id)) ?? bill, ev);

    const late = payment.status !== 'pending';
    payment.status = 'paid';
    payment.partId = partId;
    payment.peyTransactionId = ev.transactionId;
    payment.paidAt = ev.paidAt;
    payment.paidLate = late || undefined;
    await payment.save();

    // Si había otro cobro pendiente para esta subcuenta (QR nuevo tras expirar el viejo), ya no tiene objeto.
    const others = await this.payments.find({ billId: bill._id, partId, _id: { $ne: payment._id }, status: { $in: ['pending', 'creating'] } });
    for (const o of others) {
      o.status = 'cancelled';
      await o.save();
      this.rt.emit('payment.updated', toPayment(o));
    }
    return this.afterPartPaid(closed, payment, ev.paidAt, late ? 'paid_late' : 'paid', ev.source);
  }

  /** Una subcuenta quedó pagada (CoDi o manual). Si ya están todas, cierra la cuenta, libera la mesa e imprime el ticket único. */
  private async afterPartPaid(closed: BillDoc, payment: PaymentDoc, paidAt: Date, outcome: PaidOutcome, source: string): Promise<PaidOutcome> {
    const paymentDto = toPayment(payment);
    if (!closed.parts.every((p) => p.status === 'paid')) {
      const anyPaying = closed.parts.some((p) => p.status === 'paying');
      const upd = (await this.bills.findOneAndUpdate({ _id: closed._id, status: { $in: ['open', 'paying'] } }, { $set: { status: anyPaying ? 'paying' : 'open' } }, { returnDocument: 'after' })) ?? closed;
      const table = await this.tables.findByIdAndUpdate(closed.tableId, { $set: { status: anyPaying ? 'paying' : 'billing' } }, { returnDocument: 'after' });
      const billDto = toBill(upd);
      this.rt.emit('payment.paid', { payment: paymentDto, bill: billDto, table: table ? toTable(table) : undefined, tableNumber: closed.tableNumber, partId: String(payment.partId), billPaid: false });
      this.rt.emit('bill.updated', billDto);
      if (table) this.rt.emit('table.updated', toTable(table));
      this.log.log(`Cuenta ${closed.number}: subcuenta pagada (${source}) ${money(payment.amountCents)}; faltan otras`);
      return outcome;
    }

    const final = await this.bills.findOneAndUpdate({ _id: closed._id, status: { $in: ['open', 'paying'] } }, { $set: { status: 'paid', paidAt, currentPaymentId: payment._id } }, { returnDocument: 'after' });
    if (!final) return outcome; // otra petición ya cerró la cuenta
    await this.orders.updateOne({ _id: final.orderId }, { $set: { status: 'closed', closedAt: paidAt } });
    const table = await this.tables.findByIdAndUpdate(
      final.tableId,
      { $set: { status: 'free', openOrderId: null, openBillId: null, openedAt: null, guests: null, totalCents: 0 } },
      { returnDocument: 'after' },
    );

    const billDto = toBill(final);
    const tableDto = table ? toTable(table) : undefined;
    this.rt.emit('payment.paid', { payment: paymentDto, bill: billDto, table: tableDto, tableNumber: final.tableNumber, partId: String(payment.partId), billPaid: true });
    this.rt.emit('bill.updated', billDto);
    if (tableDto) this.rt.emit('table.updated', tableDto);

    const paidPayments = await this.payments.find({ billId: final._id, status: 'paid' });
    const refs: Record<string, string | undefined> = {};
    for (const p of paidPayments) refs[String(p.partId ?? final.parts[0]?._id)] = p.peyTransactionId;
    await this.print.forReceipt(billDto, { paidAt: paidAt.toISOString(), refs });
    this.log.log(`Cuenta ${final.number} pagada (${source}) ${money(final.totalCents + final.tipCents)}`);
    return outcome;
  }

  private async findPayment(ev: PaidEvent): Promise<PaymentDoc | null> {
    if (ev.peyQrId) {
      const p = await this.payments.findOne({ peyQrId: ev.peyQrId });
      if (p) return p;
    }
    if (ev.metaPaymentId && Types.ObjectId.isValid(ev.metaPaymentId)) {
      const p = await this.payments.findById(ev.metaPaymentId);
      if (p && (!ev.numRef || p.numRef === ev.numRef)) return p;
    }
    return null;
  }

  private async recordDuplicate(payment: PaymentDoc, bill: BillDoc, ev: PaidEvent): Promise<PaidOutcome> {
    // Carrera webhook + consulta: si la otra petición ya cerró la cuenta con ESTA misma transacción, no es un duplicado.
    if (await this.payments.exists({ billId: bill._id, peyTransactionId: ev.transactionId })) return 'already_paid';
    // `payment` pudo cambiar mientras tanto: se recarga para no pisar lo que escribió la otra petición.
    payment = (await this.payments.findById(payment._id)) ?? payment;
    payment.duplicates.push({ peyTransactionId: ev.transactionId, amountCents: ev.amountCents, paidAt: ev.paidAt });
    await payment.save();
    await this.flag({
      kind: 'duplicate_payment', billId: bill._id, paymentId: payment._id, transactionId: ev.transactionId, amountCents: ev.amountCents,
      note: `La cuenta ${bill.number} ya estaba pagada. Devolver ${money(ev.amountCents)} al cliente (transacción ${ev.transactionId}).`,
    });
    return 'duplicate_payment';
  }

  private async flag(d: Partial<Difference>) {
    const doc = await this.differences.create(d);
    this.rt.emit('reconciliation.flagged', toDifference(doc));
    this.log.warn(`Diferencia ${doc.kind}: ${doc.note}`);
  }

  // ------------------------------------------------------------------ webhook

  /** Verifica con standardwebhooks sobre el cuerpo CRUDO. Lanza 401 si no coincide o la hora está fuera de tolerancia. */
  verifySignature(rawBody: Buffer | undefined, headers: Record<string, string | string[] | undefined>): void {
    if (!config.pey.webhookSecret) throw new AppError('PEY_UNAVAILABLE', 'El webhook no está configurado en este servidor.');
    if (!rawBody) throw new AppError('UNAUTHORIZED', 'Cuerpo vacío.');
    try {
      new Webhook(config.pey.webhookSecret).verify(rawBody.toString('utf8'), {
        'webhook-id': String(headers['webhook-id'] ?? ''),
        'webhook-timestamp': String(headers['webhook-timestamp'] ?? ''),
        'webhook-signature': String(headers['webhook-signature'] ?? ''),
      });
    } catch {
      throw new AppError('UNAUTHORIZED', 'Firma de webhook inválida.');
    }
  }

  /** Guarda el evento (único por webhook-id) y lo procesa. Devuelve false si ya lo habíamos recibido. */
  async receiveWebhook(webhookId: string, payload: Record<string, unknown>): Promise<boolean> {
    let ev: WebhookEventDoc;
    try {
      ev = await this.events.create({ webhookId, type: typeof payload.type === 'string' ? payload.type : undefined, payload });
    } catch (e) {
      if (isDuplicateKey(e)) return false;
      throw e;
    }
    await this.processEvent(ev);
    return true;
  }

  private async processEvent(ev: WebhookEventDoc) {
    ev.attempts += 1;
    try {
      ev.outcome = await this.applyEvent(ev.payload ?? {});
      ev.processedAt = new Date();
      ev.error = undefined;
    } catch (e) {
      ev.error = e instanceof Error ? e.message : String(e);
      this.log.error(`Webhook ${ev.webhookId} falló (intento ${ev.attempts}): ${ev.error}`);
    }
    await ev.save();
  }

  private async applyEvent(p: Record<string, unknown>): Promise<string> {
    if (p.type !== 'codi.qr.payment_received') return 'ignored';
    const meta = (p.metadata ?? {}) as Record<string, unknown>;
    const ext = (meta.externalMetadata ?? {}) as Record<string, unknown>;
    if (typeof p.transactionId !== 'string' || typeof p.amount !== 'number' || !Number.isFinite(p.amount) || p.amount <= 0) return 'invalid';
    const datePaid = typeof p.datePaid === 'number' ? new Date(p.datePaid * 1000) : new Date();
    return this.processPaid({
      source: 'webhook',
      peyQrId: typeof p.codiQrId === 'string' ? p.codiQrId : undefined,
      numRef: typeof p.numRef === 'string' ? p.numRef : undefined,
      metaPaymentId: String(ext.paymentId ?? meta.paymentId ?? ''),
      transactionId: p.transactionId,
      amountCents: pesosToCents(p.amount),
      paidAt: datePaid,
    });
  }

  // ------------------------------------------------------------------ reloj y respaldo

  /** Una pasada del reloj: expira cobros, consulta a pey los que no avisaron y reintenta webhooks fallidos. */
  async tick(now: Date = new Date()): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.expireDue(now);
      await this.pollPending(now);
      await this.retryEvents(now);
    } catch (e) {
      this.log.error(`tick: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.ticking = false;
    }
  }

  private async expireDue(now: Date) {
    const due = await this.payments.find({ status: 'pending', expiresAt: { $lte: now } });
    for (const p of due) {
      const done = await this.payments.findOneAndUpdate({ _id: p._id, status: 'pending' }, { $set: { status: 'expired' } }, { returnDocument: 'after' });
      if (!done) continue;
      await this.releaseBill(done.billId, done._id);
      this.rt.emit('payment.updated', toPayment(done));
    }
  }

  private async pollPending(now: Date) {
    if (!this.pey.enabled) return;
    const t = now.getTime();
    const candidates = await this.payments.find({
      peyQrId: { $exists: true },
      status: { $in: ['pending', 'expired', 'cancelled'] },
      createdAt: { $lte: new Date(t - POLL_START_MS) },
      expiresAt: { $gte: new Date(t - POLL_GRACE_MS) },
    });
    for (const p of candidates) {
      const id = String(p._id);
      const age = t - (p as unknown as { createdAt: Date }).createdAt.getTime();
      const every = age < 60_000 + POLL_START_MS ? POLL_FAST_MS : POLL_SLOW_MS;
      if (t < (this.backoffUntil.get(id) ?? 0) || t - (this.lastPoll.get(id) ?? 0) < every) continue;
      this.lastPoll.set(id, t);
      try {
        const items = await this.pey.listQrTransactions(p.peyQrId!);
        this.backoffStep.delete(id);
        for (const it of items.filter((i) => i.status === 'PAID')) {
          await this.processPaid({
            source: 'poll', peyQrId: p.peyQrId, numRef: p.numRef, transactionId: it.id,
            amountCents: pesosToCents(it.amountPesos), paidAt: it.datePaid ? new Date(it.datePaid * 1000) : now,
          });
        }
      } catch (e) {
        // Ante 429 de pey: retroceso exponencial hasta 30 s. Nunca ráfagas.
        const step = Math.min(30_000, (this.backoffStep.get(id) ?? 2_000) * 2);
        this.backoffStep.set(id, step);
        this.backoffUntil.set(id, t + step);
        this.log.warn(`Respaldo por consulta falló (${e instanceof Error ? e.message : 'error'}); reintento en ${step / 1000} s`);
      }
    }
  }

  private async retryEvents(now: Date) {
    const stuck = await this.events.find({
      processedAt: { $exists: false },
      attempts: { $lt: WEBHOOK_MAX_ATTEMPTS },
      updatedAt: { $lte: new Date(now.getTime() - WEBHOOK_RETRY_AFTER_MS) },
    }).limit(20);
    for (const ev of stuck) await this.processEvent(ev);
  }
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

// ---------------------------------------------------------------------- HTTP

export class AssignDto {
  @IsInt() @Min(0) lineIndex!: number;
  @IsOptional() @IsInt() @Min(1) @Max(50) diner?: number | null;
}
export class CheckoutDto {
  @IsIn(['none', 'equal', 'diners']) mode!: SplitMode;
  @IsOptional() @IsInt() @Min(2) @Max(12) n?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) tipPercent?: number;
  @IsOptional() @IsInt() @Min(0) tipCents?: number;
  @IsOptional() @IsBoolean() printTicket?: boolean;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => AssignDto) assignments?: AssignDto[];
}
export class ManualPayDto {
  @IsIn(['cash', 'card']) method!: 'cash' | 'card';
}

class SimulatePayDto {
  @IsOptional() @IsInt() @Min(1) amountCents?: number;
}

@Controller()
export class PaymentsController {
  constructor(
    private readonly svc: PaymentsService,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
  ) {}

  @Post('bills/:id/pay/codi') async pay(
    @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.createCodi(id, key, user);
  }

  @Post('bills/:id/checkout') @HttpCode(200) checkout(@Param('id') id: string, @Body() dto: CheckoutDto) {
    return this.svc.checkout(id, dto);
  }

  @Post('bills/:id/parts/:partId/pay/codi') payPart(
    @Param('id') id: string,
    @Param('partId') partId: string,
    @Headers('idempotency-key') key: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.createCodi(id, key, user, partId);
  }

  @Post('bills/:id/parts/:partId/pay/manual') @HttpCode(201) payManual(
    @Param('id') id: string,
    @Param('partId') partId: string,
    @Body() dto: ManualPayDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.svc.payManual(id, partId, dto.method, user);
  }

  @Get('payments/:id') get(@Param('id') id: string) {
    return this.svc.get(id);
  }

  @Post('payments/:id/cancel') @HttpCode(200) cancel(@Param('id') id: string) {
    return this.svc.cancel(id);
  }

  /** SOLO DESARROLLO (PEY_SIMULATE=true). En cualquier otro caso no existe. Simula que el cliente pagó el QR. */
  @Post('dev/pay/:paymentId') @HttpCode(200) async simulate(@Param('paymentId') paymentId: string, @Body() dto: SimulatePayDto) {
    if (!config.pey.simulate) throw new NotFoundException();
    const p = await this.payments.findById(oid(paymentId, 'Cobro'));
    if (!p) throw new AppError('NOT_FOUND', 'Cobro no encontrado.');
    const outcome = await this.svc.processPaid({
      source: 'webhook', peyQrId: p.peyQrId, numRef: p.numRef, metaPaymentId: String(p._id),
      transactionId: `SIM-TX-${new Types.ObjectId()}`, amountCents: dto.amountCents ?? p.amountCents, paidAt: new Date(),
    });
    return { outcome };
  }
}

@Controller('webhooks')
export class WebhookController {
  constructor(private readonly svc: PaymentsService) {}

  /** Público (pey no tiene sesión): la autenticación es la firma. Sin CORS: lo llama un servidor. */
  @Public() @Post('pey') @HttpCode(200) async pey(@Req() req: RawBodyRequest<Request>, @Headers() headers: Record<string, string>) {
    this.svc.verifySignature(req.rawBody, headers);
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(req.rawBody!.toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new AppError('VALIDATION_ERROR', 'Cuerpo no es JSON.');
    }
    const fresh = await this.svc.receiveWebhook(headers['webhook-id'], payload);
    return { received: true, duplicate: !fresh };
  }
}
