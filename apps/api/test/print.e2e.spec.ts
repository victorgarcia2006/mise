import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import mongoose from 'mongoose';
import { AppModule } from '../src/app.module';
import { QrRateLimiter } from '../src/common/rate-limit';
import { PaymentsService } from '../src/payments';
import { PEY_CLIENT } from '../src/pey';
import { Bill, Counter, KitchenTicket, Order, Payment, PrintJob, RestaurantTable, Setting } from '../src/schemas';
import { setup } from '../src/setup';

const pey = {
  enabled: true,
  n: 0,
  async createQr() {
    this.n++;
    return { id: `QR${this.n}-${randomUUID().slice(0, 6)}`, qrString: `00020101021226CODI${this.n}-${'ABCDEF0123456789'.repeat(12)}` };
  },
  async listQrTransactions() {
    return [];
  },
};

let app: INestApplication;
let http: any;
let baseUrl: string;
let waiter: string;
let svc: PaymentsService;
let m: Record<string, mongoose.Model<any>>;
const w = () => ({ Authorization: `Bearer ${waiter}` });
const sockets: Socket[] = [];

beforeAll(async () => {
  const conn = await mongoose.connect(process.env.MONGODB_URI!);
  await conn.connection.dropDatabase();
  await mongoose.disconnect();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PEY_CLIENT).useValue(pey).compile();
  app = mod.createNestApplication({ rawBody: true });
  setup(app);
  await app.listen(0);
  http = app.getHttpServer();
  baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  svc = app.get(PaymentsService);
  m = {
    payment: app.get(getModelToken(Payment.name)), bill: app.get(getModelToken(Bill.name)), order: app.get(getModelToken(Order.name)),
    table: app.get(getModelToken(RestaurantTable.name)), ticket: app.get(getModelToken(KitchenTicket.name)), counter: app.get(getModelToken(Counter.name)),
    job: app.get(getModelToken(PrintJob.name)), setting: app.get(getModelToken(Setting.name)),
  };
  waiter = (await request(http).post('/api/v1/auth/demo')).body.token;
});

beforeEach(async () => {
  await Promise.all(['payment', 'bill', 'order', 'ticket', 'counter', 'job'].map((k) => m[k].deleteMany({})));
  await m.table.updateMany({}, { $set: { status: 'free', openOrderId: null, openBillId: null, openedAt: null, guests: null, totalCents: 0 } });
  await m.setting.updateOne({ key: 'main' }, { $set: { printKitchen: true, printReceipt: true, printTransport: 'preview' } }, { upsert: true });
  app.get(QrRateLimiter).reset();
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.close();
});

afterAll(async () => {
  await app?.close();
});

let nextTable = 0;
async function openOrder(items: [string, number, string?][] = [['Taco al pastor', 2, 'sin cebolla'], ['Agua de jamaica', 1]]) {
  const menu = (await request(http).get('/api/v1/menu').set(w())).body.categories.flatMap((c: any) => c.items);
  const tables = (await request(http).get('/api/v1/tables').set(w())).body;
  const t = tables[nextTable++ % tables.length];
  const order = (await request(http).post(`/api/v1/tables/${t.id}/open`).set(w()).send({ guests: 2 })).body;
  for (const [name, qty, comment] of items) {
    await request(http).post(`/api/v1/orders/${order.id}/lines`).set(w()).send({ menuItemId: menu.find((i: any) => i.name === name).id, quantity: qty, ...(comment && { comment }) }).expect(201);
  }
  return order;
}
const confirm = (orderId: string) => request(http).post(`/api/v1/orders/${orderId}/confirm`).set(w());
async function makeBill() {
  const order = await openOrder();
  await confirm(order.id).expect(201);
  return (await request(http).post(`/api/v1/orders/${order.id}/bill`).set(w()).expect(201)).body;
}
async function startPayment(billId: string) {
  return (await request(http).post(`/api/v1/bills/${billId}/pay/codi`).set(w()).set('Idempotency-Key', randomUUID()).expect(201)).body.payment;
}
async function pay(p: any) {
  const doc = await m.payment.findById(p.id);
  return svc.processPaid({ source: 'webhook', peyQrId: doc.peyQrId, numRef: doc.numRef, metaPaymentId: p.id, transactionId: `tx_${randomUUID()}`, amountCents: p.amountCents, paidAt: new Date() });
}
const connectAgent = (token: string | undefined) =>
  new Promise<Socket>((resolve, reject) => {
    const s = io(`${baseUrl}/agent`, { auth: token === undefined ? {} : { token }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', (e) => reject(e));
  });
const once = <T>(s: Socket, ev: string) => new Promise<T>((resolve) => s.once(ev, resolve));
const decode = (job: any) => Buffer.from(job.escposBase64, 'base64');

describe('comanda de cocina', () => {
  it('al confirmar crea un PrintJob con bytes ESC/POS y vista previa', async () => {
    const order = await openOrder();
    const r = await confirm(order.id).expect(201);
    expect(r.body.printJobs).toHaveLength(1);
    const job = r.body.printJobs[0];
    expect(job).toMatchObject({ kind: 'kitchen_ticket', status: 'queued', ticketId: r.body.ticket.id });
    const bytes = decode(job);
    expect([...bytes.subarray(0, 5)]).toEqual([0x1b, 0x40, 0x1b, 0x74, 0x13]); // ESC @, PC858
    expect(job.preview.lines.map((l: any) => l.text).join('\n')).toContain('>> sin cebolla');
    const detail = (await request(http).get(`/api/v1/print-jobs/${job.id}`).set(w()).expect(200)).body;
    expect(detail.escposBase64).toBe(job.escposBase64);
  });

  it('con printKitchen apagado no crea trabajo', async () => {
    await request(http).patch('/api/v1/settings').set(w()).send({ printKitchen: false }).expect(200);
    const r = await confirm((await openOrder()).id).expect(201);
    expect(r.body.printJobs).toEqual([]);
    expect(await m.job.countDocuments()).toBe(0);
  });

  it('emite print.job.created por /ws', async () => {
    const ws = io(`${baseUrl}/ws`, { auth: { token: waiter }, transports: ['websocket'] });
    sockets.push(ws);
    await once(ws, 'connect');
    const seen = once<any>(ws, 'print.job.created');
    await confirm((await openOrder()).id).expect(201);
    const ev = await seen;
    expect(ev.data).toMatchObject({ kind: 'kitchen_ticket', status: 'queued' });
  });
});

describe('cuenta y ticket final', () => {
  it('pagar con CoDi crea el ticket final con PAGADO, y no lo duplica si el webhook se repite', async () => {
    const bill = await makeBill();
    await m.job.deleteMany({});
    const p = await startPayment(bill.id);
    await pay(p);
    await pay(p);
    const jobs = (await request(http).get('/api/v1/print-jobs').set(w()).expect(200)).body;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: 'receipt', billId: bill.id });
    const text = jobs[0].preview.lines.map((l: any) => l.text).join('\n');
    expect(text).toContain('PAGADO');
    expect(text).toContain('$23.00');
  });

  it('con printReceipt apagado no imprime el ticket final', async () => {
    await request(http).patch('/api/v1/settings').set(w()).send({ printReceipt: false }).expect(200);
    const bill = await makeBill();
    await m.job.deleteMany({});
    await pay(await startPayment(bill.id));
    expect(await m.job.countDocuments()).toBe(0);
  });

  it('POST /bills/:id/print imprime la cuenta con el QR del cobro vigente, como imagen', async () => {
    const bill = await makeBill();
    const sinQr = (await request(http).post(`/api/v1/bills/${bill.id}/print`).set(w()).expect(201)).body;
    expect(sinQr.preview.lines.map((l: any) => l.text).join('\n')).not.toContain('Paga con CoDi');
    await startPayment(bill.id);
    const job = (await request(http).post(`/api/v1/bills/${bill.id}/print`).set(w()).expect(201)).body;
    expect(job.preview.lines.map((l: any) => l.text).join('\n')).toContain('Paga con CoDi');
    expect(job.preview.lines.some((l: any) => /\[QR de cobro \d+x\d+/.test(l.text))).toBe(true);
    const bytes = decode(job);
    expect(bytes.includes(Buffer.from([0x1d, 0x28, 0x6b]))).toBe(false); // sin comando nativo de QR
    await request(http).post('/api/v1/bills/000000000000000000000000/print').set(w()).expect(404);
  });

  it('un fallo al generar el ticket no tumba el pago', async () => {
    const bill = await makeBill();
    const p = await startPayment(bill.id);
    const print = app.get(require('../src/print').PrintService);
    const orig = print.enqueue;
    print.enqueue = async () => {
      throw new Error('impresora de mentira');
    };
    try {
      expect(await pay(p)).toBe('paid');
    } finally {
      print.enqueue = orig;
    }
    expect((await m.bill.findById(bill.id)).status).toBe('paid');
  });
});

describe('estado de los trabajos', () => {
  it('ack avanza queued → sent → printed y no retrocede; failed guarda el error', async () => {
    const job = (await confirm((await openOrder()).id).expect(201)).body.printJobs[0];
    const ack = (status: string, error?: string) => request(http).post(`/api/v1/print-jobs/${job.id}/ack`).set(w()).send({ status, error });
    expect((await ack('sent').expect(200)).body.status).toBe('sent');
    expect((await ack('printed').expect(200)).body.status).toBe('printed');
    expect((await ack('sent').expect(200)).body.status).toBe('printed');
    await ack('nada').expect(400);
    const j2 = (await confirm((await openOrder([['Pozole rojo', 1]])).id).expect(201)).body.printJobs[0];
    const f = await request(http).post(`/api/v1/print-jobs/${j2.id}/ack`).set(w()).send({ status: 'failed', error: 'Sin papel' }).expect(200);
    expect(f.body).toMatchObject({ status: 'failed', error: 'Sin papel' });
    const list = (await request(http).get('/api/v1/print-jobs?status=failed').set(w()).expect(200)).body;
    expect(list.map((x: any) => x.id)).toEqual([j2.id]);
  });

  it('reprint crea un trabajo nuevo con los mismos bytes', async () => {
    const job = (await confirm((await openOrder()).id).expect(201)).body.printJobs[0];
    await request(http).post(`/api/v1/print-jobs/${job.id}/ack`).set(w()).send({ status: 'printed' }).expect(200);
    const copy = (await request(http).post(`/api/v1/print-jobs/${job.id}/reprint`).set(w()).expect(201)).body;
    expect(copy.id).not.toBe(job.id);
    expect(copy.status).toBe('queued');
    expect(copy.escposBase64).toBe(job.escposBase64);
    await request(http).get('/api/v1/print-jobs/no-existe').set(w()).expect(404);
  });

  it('POST /print-jobs/test genera el ticket de prueba con logo y QR', async () => {
    const job = (await request(http).post('/api/v1/print-jobs/test').set(w()).expect(201)).body;
    expect(job.preview.lines.map((l: any) => l.text).join('\n')).toContain('TICKET DE PRUEBA');
    expect(decode(job).length).toBeGreaterThan(20_000);
  });
});

describe('Print Agent (transporte B, namespace /agent)', () => {
  it('rechaza sin token o con token equivocado', async () => {
    await expect(connectAgent(undefined)).rejects.toThrow(/UNAUTHORIZED/);
    await expect(connectAgent('otro-token')).rejects.toThrow(/UNAUTHORIZED/);
    await expect(connectAgent(waiter)).rejects.toThrow(/UNAUTHORIZED/); // el JWT del mesero no sirve de token de agente
  });

  it('con printTransport=agent recibe print.job y su ack actualiza el trabajo', async () => {
    await request(http).patch('/api/v1/settings').set(w()).send({ printTransport: 'agent' }).expect(200);
    const agent = await connectAgent('token-del-agente-de-pruebas');
    const got = once<{ job: any }>(agent, 'print.job');
    const created = (await confirm((await openOrder()).id).expect(201)).body.printJobs[0];
    const { job } = await got;
    expect(job.id).toBe(created.id);
    expect(job.escposBase64).toBe(created.escposBase64);
    const res = await agent.emitWithAck('print.ack', { jobId: job.id, status: 'printed' });
    expect(res).toEqual({ ok: true });
    expect((await request(http).get(`/api/v1/print-jobs/${job.id}`).set(w())).body.status).toBe('printed');
    expect(await agent.emitWithAck('print.ack', { jobId: 'x', status: 'printed' })).toEqual({ ok: false });
    expect(await agent.emitWithAck('print.ack', { jobId: job.id, status: 'raro' })).toEqual({ ok: false });
  });

  it('un agente que se conecta tarde recibe lo que quedó en cola', async () => {
    await request(http).patch('/api/v1/settings').set(w()).send({ printTransport: 'agent' }).expect(200);
    const queued = (await confirm((await openOrder()).id).expect(201)).body.printJobs[0];
    const agent = io(`${baseUrl}/agent`, { auth: { token: 'token-del-agente-de-pruebas' }, transports: ['websocket'], reconnection: false });
    sockets.push(agent);
    const { job } = await once<{ job: any }>(agent, 'print.job');
    expect(job.id).toBe(queued.id);
  });

  it('con otro transporte no se manda nada al agente', async () => {
    const agent = await connectAgent('token-del-agente-de-pruebas');
    let received = 0;
    agent.on('print.job', () => received++);
    await confirm((await openOrder()).id).expect(201);
    await new Promise((r) => setTimeout(r, 300));
    expect(received).toBe(0);
  });
});
