import { Body, Controller, Get, HttpCode, Injectable, Logger, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { OnGatewayConnection, OnGatewayInit, SubscribeMessage, WebSocketGateway, WebSocketServer, MessageBody, ConnectedSocket } from '@nestjs/websockets';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { timingSafeEqual } from 'node:crypto';
import { Model, Types } from 'mongoose';
import type { Namespace, Socket } from 'socket.io';
import { AppError } from './common/errors';
import { config } from './config';
import { toBill, toPart, toTicket } from './mappers';
import { RealtimeGateway } from './realtime';
import { Bill, Payment, PrintJob, PrintJobDoc, Setting } from './schemas';
import { TEST_QR_STRING, billTicket, kitchenTicket, testTicket, type Built } from './print/tickets';

const iso = (d: any) => (d ? new Date(d).toISOString() : undefined);

export function toPrintJob(j: any, withBytes = true) {
  return {
    id: String(j._id),
    kind: j.kind,
    ticketId: j.ticketId ? String(j.ticketId) : undefined,
    billId: j.billId ? String(j.billId) : undefined,
    status: j.status,
    error: j.error || undefined,
    ...(withBytes && { escposBase64: j.escposBase64 }),
    preview: j.preview,
    createdAt: iso(j.createdAt),
  };
}

export class AckDto {
  @IsIn(['sent', 'printed', 'failed']) status!: 'sent' | 'printed' | 'failed';
  @IsOptional() @IsString() @MaxLength(300) error?: string;
}

@Injectable()
export class PrintService {
  private readonly log = new Logger('Print');
  /** Lo registra el gateway del Print Agent. Devuelve cuántos agentes lo recibieron. */
  agentEmit?: (job: ReturnType<typeof toPrintJob>) => number;

  constructor(
    @InjectModel(PrintJob.name) private readonly jobs: Model<PrintJob>,
    @InjectModel(Setting.name) private readonly settings: Model<Setting>,
    @InjectModel(Bill.name) private readonly bills: Model<Bill>,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
    private readonly rt: RealtimeGateway,
  ) {}

  private opts() {
    return { page: config.printCodePage, restaurant: config.printRestaurant };
  }

  private async prefs() {
    return (await this.settings.findOne({ key: 'main' }).lean()) ?? { printKitchen: true, printReceipt: true, printTransport: 'preview' };
  }

  /** Guarda el trabajo, avisa a las tabletas y, si el transporte es el agente, se lo manda. */
  async enqueue(kind: 'kitchen_ticket' | 'receipt', built: Built, refs: { ticketId?: string; billId?: string }) {
    const doc = await this.jobs.create({
      kind,
      ticketId: refs.ticketId ? new Types.ObjectId(refs.ticketId) : undefined,
      billId: refs.billId ? new Types.ObjectId(refs.billId) : undefined,
      status: 'queued',
      escposBase64: built.bytes.toString('base64'),
      preview: { lines: built.preview },
    });
    await this.announce(doc);
    return toPrintJob(doc);
  }

  private async announce(doc: PrintJobDoc) {
    this.rt.emit('print.job.created', toPrintJob(doc));
    const { printTransport } = await this.prefs();
    if (printTransport === 'agent') this.agentEmit?.(toPrintJob(doc));
  }

  /** La impresión nunca debe romper la comanda ni el cobro: si falla algo aquí se registra y se sigue. */
  private async safe<T>(what: string, fn: () => Promise<T>): Promise<T | undefined> {
    try {
      return await fn();
    } catch (e) {
      this.log.error(`No se pudo preparar ${what}: ${(e as Error).message}`);
      return undefined;
    }
  }

  /** Comanda al confirmar el pedido (si `printKitchen`). */
  async forKitchen(ticket: ReturnType<typeof toTicket>) {
    if (!(await this.prefs()).printKitchen) return [];
    const job = await this.safe('la comanda', () => this.enqueue('kitchen_ticket', kitchenTicket({ ...ticket, createdAt: ticket.createdAt ?? new Date() }, this.opts()), { ticketId: ticket.id }));
    return job ? [job] : [];
  }

  /** Ticket final al confirmarse el pago de TODA la cuenta (si `printReceipt` y la respuesta a "¿ticket impreso?" no fue no). Uno solo, con las cuentas separadas dentro. */
  async forReceipt(bill: ReturnType<typeof toBill>, info: { paidAt?: string; refs?: Record<string, string | undefined> }) {
    if (!(await this.prefs()).printReceipt || bill.printTicket === false) return [];
    const job = await this.safe('el ticket final', () =>
      this.enqueue('receipt', billTicket(this.input(bill, info.refs, info.paidAt ?? bill.paidAt), { paid: { paidAt: info.paidAt ?? bill.paidAt ?? new Date().toISOString() } }, this.opts()), { billId: bill.id }),
    );
    return job ? [job] : [];
  }

  private input(bill: ReturnType<typeof toBill>, refs: Record<string, string | undefined> = {}, createdAt?: string | Date) {
    return {
      number: bill.number,
      tableNumber: bill.tableNumber,
      createdAt: createdAt ?? new Date(),
      lines: bill.lines,
      totalCents: bill.totalCents,
      tipCents: bill.tipCents,
      parts: bill.parts.map((p: ReturnType<typeof toPart>) => ({ label: p.label, items: p.items, subtotalCents: p.subtotalCents, tipCents: p.tipCents, totalCents: p.totalCents, status: p.status, method: p.method, ref: refs[p.id] })),
    };
  }

  /** La cuenta a pedido: con los QR de cobro vigentes, o como comprobante si ya está pagada. */
  async printBill(billId: string) {
    if (!Types.ObjectId.isValid(billId)) throw new NotFoundException();
    const bill = await this.bills.findById(billId);
    if (!bill) throw new AppError('NOT_FOUND', 'No existe esa cuenta.');
    const dto = toBill(bill);
    const pays = await this.payments.find({ billId: bill._id }).sort({ createdAt: 1 });
    const refs: Record<string, string | undefined> = {};
    for (const p of pays) if (p.status === 'paid' && p.partId) refs[String(p.partId)] = p.peyTransactionId;
    const live = pays.filter((p) => p.status === 'pending' && p.qrString && (!p.expiresAt || p.expiresAt > new Date()));
    const input = this.input(dto, refs, (bill as any).createdAt ?? new Date());
    let extras: Parameters<typeof billTicket>[1] = {};
    if (bill.status === 'paid') extras = { paid: { paidAt: bill.paidAt ?? new Date() } };
    else if (live.length > 0) {
      const labelOf = (partId?: Types.ObjectId) => dto.parts.find((x: ReturnType<typeof toPart>) => x.id === String(partId))?.label ?? 'Cuenta';
      extras = dto.parts.length > 1
        ? { qrs: live.map((p) => ({ label: labelOf(p.partId), qrString: p.qrString!, expiresAt: p.expiresAt })) }
        : { qr: { qrString: live[0].qrString!, expiresAt: live[0].expiresAt } };
    }
    return this.enqueue('receipt', billTicket(input, extras, this.opts()), { billId });
  }

  /** Ticket de prueba (spike): ancho, estilos, acentos en varias páginas, logo y QR. */
  async printTest() {
    return this.enqueue('receipt', testTicket(`${TEST_QR_STRING}|${'A1B2C3D4E5F6'.repeat(14)}`, this.opts()), {});
  }

  async list(status?: string, limit = 30) {
    const q = status && ['queued', 'sent', 'printed', 'failed'].includes(status) ? { status } : {};
    return (await this.jobs.find(q).sort({ _id: -1 }).limit(Math.min(100, limit))).map((j) => toPrintJob(j));
  }

  async get(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new AppError('NOT_FOUND', 'No existe ese trabajo de impresión.');
    const j = await this.jobs.findById(id);
    if (!j) throw new AppError('NOT_FOUND', 'No existe ese trabajo de impresión.');
    return j;
  }

  /** Un trabajo ya impreso no vuelve a "enviado"; fallido sí puede pasar a impreso si se reintenta. */
  async ack(id: string, status: 'sent' | 'printed' | 'failed', error?: string) {
    const j = await this.get(id);
    const rank = { queued: 0, sent: 1, failed: 1, printed: 2 } as const;
    if (rank[status] < rank[j.status]) return toPrintJob(j);
    j.status = status;
    j.error = status === 'failed' ? (error ?? 'Error de impresión') : undefined;
    await j.save();
    const dto = toPrintJob(j);
    this.rt.emit('print.job.updated', dto);
    return dto;
  }

  async reprint(id: string) {
    const j = await this.get(id);
    const copy = await this.jobs.create({ kind: j.kind, ticketId: j.ticketId, billId: j.billId, status: 'queued', escposBase64: j.escposBase64, preview: j.preview });
    await this.announce(copy);
    return toPrintJob(copy);
  }

  /** Para el agente que se conecta tarde: lo que quedó en cola en los últimos minutos. */
  async pending(maxAgeMs = 15 * 60_000) {
    const since = new Date(Date.now() - maxAgeMs);
    return (await this.jobs.find({ status: { $in: ['queued', 'failed'] }, createdAt: { $gte: since } }).sort({ _id: 1 }).limit(20)).map((j) => toPrintJob(j));
  }
}

@Controller()
export class PrintController {
  constructor(private readonly svc: PrintService) {}

  @Get('print-jobs') list(@Query('status') status?: string) {
    return this.svc.list(status);
  }
  @Post('print-jobs/test') @HttpCode(201) test() {
    return this.svc.printTest();
  }
  @Get('print-jobs/:id') async get(@Param('id') id: string) {
    return toPrintJob(await this.svc.get(id));
  }
  @Post('print-jobs/:id/ack') @HttpCode(200) ack(@Param('id') id: string, @Body() dto: AckDto) {
    return this.svc.ack(id, dto.status, dto.error);
  }
  @Post('print-jobs/:id/reprint') @HttpCode(201) reprint(@Param('id') id: string) {
    return this.svc.reprint(id);
  }
  /** Imprime la cuenta (con QR si hay cobro vigente). */
  @Post('bills/:id/print') @HttpCode(201) printBill(@Param('id') id: string) {
    return this.svc.printBill(id);
  }
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Transporte B (contrato §5): el Print Agent se conecta HACIA el backend con AGENT_TOKEN. */
@WebSocketGateway({ namespace: '/agent', cors: false })
export class AgentGateway implements OnGatewayInit, OnGatewayConnection {
  @WebSocketServer() server!: Namespace;
  private readonly log = new Logger('Agent');

  constructor(private readonly print: PrintService) {}

  afterInit(server: Namespace) {
    server.use((socket, next) => {
      const token = socket.handshake.auth?.token;
      if (!config.agentToken || typeof token !== 'string' || !sameSecret(token, config.agentToken)) return next(new Error('UNAUTHORIZED'));
      next();
    });
    this.print.agentEmit = (job) => {
      server.to('agents').emit('print.job', { job });
      return server.adapter.rooms.get('agents')?.size ?? 0;
    };
  }

  async handleConnection(socket: Socket) {
    void socket.join('agents');
    this.log.log(`Print Agent conectado (${socket.id})`);
    // Recupera lo que se encoló mientras el agente no estaba.
    for (const job of await this.print.pending()) socket.emit('print.job', { job });
  }

  @SubscribeMessage('print.ack')
  async ack(@ConnectedSocket() _s: Socket, @MessageBody() body: { jobId?: string; status?: string; error?: string }) {
    if (!body || typeof body.jobId !== 'string' || !['sent', 'printed', 'failed'].includes(body.status ?? '')) return { ok: false };
    try {
      await this.print.ack(body.jobId, body.status as 'sent' | 'printed' | 'failed', typeof body.error === 'string' ? body.error.slice(0, 300) : undefined);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }
}
