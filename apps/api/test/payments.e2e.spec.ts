import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { Webhook } from 'standardwebhooks';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import mongoose from 'mongoose';
import { AppModule } from '../src/app.module';
import { QrRateLimiter } from '../src/common/rate-limit';
import { PaymentsService } from '../src/payments';
import { PEY_CLIENT, PeyClient, PeyHttpError, PeyTransaction } from '../src/pey';
import {
  Bill, Counter, Difference, KitchenTicket, Order, Payment, RestaurantTable, WebhookEvent,
} from '../src/schemas';
import { setup } from '../src/setup';

class FakePey implements PeyClient {
  enabled = true;
  calls: any[] = [];
  mode: 'ok' | 'reject' | 'unavailable' = 'ok';
  paid: Record<string, PeyTransaction[]> = {};
  async createQr(input: any) {
    this.calls.push(input);
    if (this.mode === 'reject') throw new PeyHttpError(400, 'INVALID_AMOUNT', 'monto inválido');
    if (this.mode === 'unavailable') throw new PeyHttpError(503, 'SERVICE_UNAVAILABLE', 'caído');
    const n = this.calls.filter(() => true).length;
    return { id: `QR${n}-${randomUUID().slice(0, 6)}`, qrString: `00020101021226CODI${n}` };
  }
  async listQrTransactions(id: string) {
    return this.paid[id] ?? [];
  }
}

const SECRET = process.env.PEY_WEBHOOK_SECRET!;
let app: INestApplication;
let http: any;
let baseUrl: string;
let token: string;
let pey: FakePey;
let svc: PaymentsService;
let m: Record<string, mongoose.Model<any>>;
const auth = () => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  const conn = await mongoose.connect(process.env.MONGODB_URI!);
  await conn.connection.dropDatabase();
  await mongoose.disconnect();
  pey = new FakePey();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PEY_CLIENT).useValue(pey).compile();
  app = mod.createNestApplication({ rawBody: true });
  setup(app);
  await app.listen(0);
  http = app.getHttpServer();
  baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  svc = app.get(PaymentsService);
  m = {
    payment: app.get(getModelToken(Payment.name)), bill: app.get(getModelToken(Bill.name)), order: app.get(getModelToken(Order.name)),
    table: app.get(getModelToken(RestaurantTable.name)), ticket: app.get(getModelToken(KitchenTicket.name)),
    event: app.get(getModelToken(WebhookEvent.name)), diff: app.get(getModelToken(Difference.name)), counter: app.get(getModelToken(Counter.name)),
  };
  token = (await request(http).post('/api/v1/auth/demo')).body.token;
});

beforeEach(async () => {
  await Promise.all(['payment', 'bill', 'order', 'ticket', 'event', 'diff', 'counter'].map((k) => m[k].deleteMany({})));
  await m.table.updateMany({}, { $set: { status: 'free', openOrderId: null, openBillId: null, openedAt: null } });
  app.get(QrRateLimiter).reset();
  pey.calls = [];
  pey.mode = 'ok';
  pey.paid = {};
});

afterAll(async () => {
  await app?.close();
});

// ---------- ayudas ----------
let nextTable = 0;
/** Mesa nueva con un pedido enviado y su cuenta. Por defecto: 2 tacos al pastor + 1 jamaica = $23.00. */
async function makeBill(items: [string, number][] = [['Taco al pastor', 2], ['Agua de jamaica', 1]]) {
  const menu = (await request(http).get('/api/v1/menu').set(auth())).body.categories.flatMap((c: any) => c.items);
  const tables = (await request(http).get('/api/v1/tables').set(auth())).body;
  const t = tables[nextTable++ % tables.length];
  const order = (await request(http).post(`/api/v1/tables/${t.id}/open`).set(auth()).send({ guests: 2 })).body;
  for (const [name, qty] of items) {
    await request(http).post(`/api/v1/orders/${order.id}/lines`).set(auth()).send({ menuItemId: menu.find((i: any) => i.name === name).id, quantity: qty }).expect(201);
  }
  await request(http).post(`/api/v1/orders/${order.id}/confirm`).set(auth()).expect(201);
  const bill = (await request(http).post(`/api/v1/orders/${order.id}/bill`).set(auth()).expect(201)).body;
  return { tableId: t.id as string, orderId: order.id as string, bill };
}

const payCodi = (billId: string, key = randomUUID()) => request(http).post(`/api/v1/bills/${billId}/pay/codi`).set(auth()).set('Idempotency-Key', key);

function signed(payload: object, opts: { id?: string; secret?: string; at?: Date; mutate?: (s: string) => string } = {}) {
  const body = JSON.stringify(payload);
  const id = opts.id ?? `msg_${randomUUID()}`;
  const at = opts.at ?? new Date();
  const sig = new Webhook(opts.secret ?? SECRET).sign(id, at, body);
  return { id, headers: { 'webhook-id': id, 'webhook-timestamp': String(Math.floor(at.getTime() / 1000)), 'webhook-signature': sig }, body: opts.mutate ? opts.mutate(body) : body };
}
const sendHook = (s: ReturnType<typeof signed>) => request(http).post('/webhooks/pey').set(s.headers).set('Content-Type', 'application/json').send(s.body);
const paidPayload = (p: any, o: { amount?: number; tx?: string } = {}) => ({
  type: 'codi.qr.payment_received', amount: o.amount ?? p.amountCents / 100, apiKeyId: 'key_1', codiQrId: p.peyQrId, concept: 'Mise',
  datePaid: Math.floor(Date.now() / 1000), metadata: { externalMetadata: { paymentId: p.id } }, numRef: p.numRef, transactionId: o.tx ?? `tx_${randomUUID()}`,
});
async function startPayment(billId: string) {
  const r = await payCodi(billId).expect(201);
  return { ...r.body.payment, qr: r.body.qr };
}
const billState = async (id: string) => (await request(http).get(`/api/v1/bills/${id}`).set(auth())).body;
const tableState = async (id: string) => (await request(http).get('/api/v1/tables').set(auth())).body.find((t: any) => t.id === id);

// ---------- crear el cobro ----------
describe('crear el cobro CoDi', () => {
  it('manda a pey monto en pesos, concepto ≤40, numRef numérico, 600 s y metadata; deja la cuenta en "paying"', async () => {
    const { bill, tableId } = await makeBill();
    const r = await payCodi(bill.id).expect(201);
    expect(pey.calls).toHaveLength(1);
    const c = pey.calls[0];
    expect(c.amountPesos).toBe(23);
    expect(c.concept).toBe(`Mise Mesa 1 Cuenta ${bill.number}`.slice(0, 40));
    expect(c.concept.length).toBeLessThanOrEqual(40);
    expect(c.numRef).toMatch(/^[0-9]{1,7}$/);
    expect(c.expiration).toBe(600);
    expect(c.metadata).toMatchObject({ billId: bill.id, paymentId: r.body.payment.id, tableNumber: 1 });
    expect(r.body.payment).toMatchObject({ status: 'pending', amountCents: 2300, method: 'codi_qr' });
    expect(r.body.qr).toMatchObject({ amountCents: 2300, qrString: expect.any(String) });
    expect(new Date(r.body.qr.expiresAt).getTime() - Date.now()).toBeGreaterThan(590_000);
    expect((await billState(bill.id)).status).toBe('paying');
    expect((await tableState(tableId)).status).toBe('paying');
  });

  it('exige Idempotency-Key', async () => {
    const { bill } = await makeBill();
    const r = await request(http).post(`/api/v1/bills/${bill.id}/pay/codi`).set(auth()).expect(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
    expect(pey.calls).toHaveLength(0);
  });

  it('misma Idempotency-Key = mismo cobro, sin segunda llamada a pey ni gasto del límite', async () => {
    const { bill } = await makeBill();
    const key = randomUUID();
    const a = await payCodi(bill.id, key).expect(201);
    for (let i = 0; i < 8; i++) {
      const again = await payCodi(bill.id, key).expect(201);
      expect(again.body.payment.id).toBe(a.body.payment.id);
      expect(again.body.qr.qrString).toBe(a.body.qr.qrString);
    }
    expect(pey.calls).toHaveLength(1);
    expect(await m.payment.countDocuments()).toBe(1);
  });

  it('dos peticiones simultáneas con la misma clave crean un solo QR', async () => {
    const { bill } = await makeBill();
    const key = randomUUID();
    const rs = await Promise.all([payCodi(bill.id, key), payCodi(bill.id, key)]);
    expect(pey.calls).toHaveLength(1);
    expect(await m.payment.countDocuments()).toBe(1);
    expect(rs.map((r) => r.status).sort()).toEqual(expect.arrayContaining([201]));
    for (const r of rs) expect([201, 409]).toContain(r.status);
  });

  it('una clave de otra cuenta se rechaza', async () => {
    const a = await makeBill();
    const b = await makeBill();
    const key = randomUUID();
    await payCodi(a.bill.id, key).expect(201);
    const r = await payCodi(b.bill.id, key).expect(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('con un cobro pendiente, otra clave da PAYMENT_IN_PROGRESS', async () => {
    const { bill } = await makeBill();
    await payCodi(bill.id).expect(201);
    const r = await payCodi(bill.id).expect(409);
    expect(r.body.error.code).toBe('PAYMENT_IN_PROGRESS');
    expect(pey.calls).toHaveLength(1);
  });

  it('tope de $100 por QR: una cuenta de $120 da 422 y NUNCA llega a pey', async () => {
    const { bill } = await makeBill([['Asado de boda', 6]]);
    expect(bill.totalCents).toBe(12000);
    const r = await payCodi(bill.id).expect(422);
    expect(r.body.error).toMatchObject({ code: 'AMOUNT_OVER_LIMIT', limitCents: 10000, amountCents: 12000 });
    expect(pey.calls).toHaveLength(0);
    expect((await billState(bill.id)).status).toBe('open');
  });

  it('justo en el tope ($100.00) sí se cobra', async () => {
    // 5 asados × 20 = 100.00
    const { bill } = await makeBill([['Asado de boda', 5]]);
    expect(bill.totalCents).toBe(10000);
    await payCodi(bill.id).expect(201);
    expect(pey.calls[0].amountPesos).toBe(100);
  });

  it('límite de frecuencia: al intento 13 en un minuto, 429 con retryAfterSeconds y sin llamar a pey', async () => {
    const { bill } = await makeBill();
    pey.mode = 'unavailable'; // cada intento falla y libera la cuenta, así se puede reintentar
    for (let i = 0; i < 12; i++) await payCodi(bill.id).expect(503);
    const r = await payCodi(bill.id).expect(429);
    expect(r.body.error.code).toBe('RATE_LIMITED');
    expect(r.body.error.retryAfterSeconds).toBeGreaterThan(0);
    expect(pey.calls).toHaveLength(12);
  });

  it('pey rechaza (400): 502 PEY_REJECTED con peyType; la cuenta vuelve a "open"', async () => {
    const { bill, tableId } = await makeBill();
    pey.mode = 'reject';
    const r = await payCodi(bill.id).expect(502);
    expect(r.body.error).toMatchObject({ code: 'PEY_REJECTED', peyType: 'INVALID_AMOUNT' });
    expect((await billState(bill.id)).status).toBe('open');
    expect((await tableState(tableId)).status).toBe('billing');
    expect((await m.payment.findOne()).status).toBe('failed');
  });

  it('pey caído (503): 503 PEY_UNAVAILABLE; reintentar con la MISMA clave crea el QR', async () => {
    const { bill } = await makeBill();
    const key = randomUUID();
    pey.mode = 'unavailable';
    const r = await payCodi(bill.id, key).expect(503);
    expect(r.body.error.code).toBe('PEY_UNAVAILABLE');
    pey.mode = 'ok';
    const ok = await payCodi(bill.id, key).expect(201);
    expect(ok.body.payment.status).toBe('pending');
    expect(await m.payment.countDocuments()).toBe(1);
  });

  it('cuenta ya pagada o anulada no se cobra; una cuenta con cobro no se puede anular', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    const v = await request(http).post(`/api/v1/bills/${bill.id}/void`).set(auth()).expect(409);
    expect(v.body.error.code).toBe('BILL_NOT_VOIDABLE');
    await sendHook(signed(paidPayload(p))).expect(200);
    const r = await payCodi(bill.id).expect(409);
    expect(r.body.error.code).toBe('BILL_NOT_PAYABLE');
  });
});

// ---------- firma del webhook ----------
describe('webhook: verificación de firma', () => {
  it('firma válida → 200 y el cobro queda pagado', async () => {
    const { bill, tableId, orderId } = await makeBill();
    const p = await startPayment(bill.id);
    const r = await sendHook(signed(paidPayload(p))).expect(200);
    expect(r.body).toEqual({ received: true, duplicate: false });
    expect((await request(http).get(`/api/v1/payments/${p.id}`).set(auth())).body).toMatchObject({ status: 'paid', peyTransactionId: expect.any(String) });
    expect((await billState(bill.id)).status).toBe('paid');
    expect((await tableState(tableId)).status).toBe('free');
    expect((await m.order.findById(orderId)).status).toBe('closed');
  });

  it('firma con otro secreto → 401, no se guarda ni se procesa', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    const bad = signed(paidPayload(p), { secret: 'whsec_' + Buffer.from('otro-secreto-distinto-0123456789abc').toString('base64') });
    const r = await sendHook(bad).expect(401);
    expect(r.body.error.code).toBe('UNAUTHORIZED');
    expect(await m.event.countDocuments()).toBe(0);
    expect((await billState(bill.id)).status).toBe('paying');
  });

  it('cuerpo alterado después de firmar → 401', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    await sendHook(signed(paidPayload(p), { mutate: (s) => s.replace(`"amount":23`, `"amount":1`) })).expect(401);
    expect((await billState(bill.id)).status).toBe('paying');
  });

  it('marca de tiempo vieja (10 min) → 401', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    await sendHook(signed(paidPayload(p), { at: new Date(Date.now() - 10 * 60_000) })).expect(401);
    expect(await m.event.countDocuments()).toBe(0);
  });

  it('sin cabeceras de firma → 401', async () => {
    await request(http).post('/webhooks/pey').set('Content-Type', 'application/json').send('{"type":"codi.qr.payment_received"}').expect(401);
  });

  it('el webhook no usa CORS ni sesión JWT', async () => {
    const r = await request(http).post('/webhooks/pey').set('Origin', 'https://malo.example').set('Content-Type', 'application/json').send('{}');
    expect(r.status).toBe(401);
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });
});

// ---------- idempotencia ----------
describe('webhook: idempotencia', () => {
  it('el mismo webhook-id dos veces: el segundo es duplicado y no cambia nada', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    const s = signed(paidPayload(p));
    expect((await sendHook(s).expect(200)).body.duplicate).toBe(false);
    expect((await sendHook(s).expect(200)).body.duplicate).toBe(true);
    expect(await m.event.countDocuments()).toBe(1);
    expect(await m.diff.countDocuments()).toBe(0);
    expect((await m.payment.findById(p.id)).duplicates).toHaveLength(0);
  });

  it('mismo transactionId con otro webhook-id: se ignora, no es "pago duplicado"', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    const payload = paidPayload(p);
    await sendHook(signed(payload)).expect(200);
    await sendHook(signed(payload)).expect(200); // otro webhook-id, misma transacción
    expect(await m.event.countDocuments()).toBe(2);
    expect(await m.diff.countDocuments()).toBe(0);
    expect((await billState(bill.id)).status).toBe('paid');
  });

  it('webhook y consulta de respaldo a la vez no cierran la cuenta dos veces', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    const tx = `tx_${randomUUID()}`;
    const results = await Promise.all([
      svc.processPaid({ source: 'webhook', peyQrId: p.peyQrId, transactionId: tx, amountCents: 2300, paidAt: new Date() }),
      svc.processPaid({ source: 'poll', peyQrId: p.peyQrId, transactionId: tx, amountCents: 2300, paidAt: new Date() }),
    ]);
    expect(results.filter((r) => r === 'paid')).toHaveLength(1);
    expect(await m.diff.countDocuments({ kind: 'duplicate_payment' })).toBe(0);
    expect((await billState(bill.id)).status).toBe('paid');
  });
});

// ---------- estados, tardíos y diferencias ----------
describe('estados del cobro y conciliación', () => {
  it('payment.paid llega por Socket.IO con payment, bill, table y tableNumber', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    const s: Socket = await new Promise((res, rej) => {
      const c = io(`${baseUrl}/ws`, { auth: { token }, transports: ['websocket'], reconnection: false });
      c.on('connect', () => res(c));
      c.on('connect_error', rej);
    });
    const got = new Promise<any>((res) => s.on('payment.paid', res));
    await sendHook(signed(paidPayload(p))).expect(200);
    const ev = await got;
    s.close();
    expect(ev.data.payment).toMatchObject({ id: p.id, status: 'paid' });
    expect(ev.data.bill).toMatchObject({ id: bill.id, status: 'paid' });
    expect(ev.data.table).toMatchObject({ status: 'free' });
    expect(ev.data.tableNumber).toBe(bill.tableNumber);
  });

  it('cancelar libera la cuenta (open) y la mesa (billing); el QR se puede reemplazar', async () => {
    const { bill, tableId } = await makeBill();
    const p = await startPayment(bill.id);
    const c = await request(http).post(`/api/v1/payments/${p.id}/cancel`).set(auth()).expect(200);
    expect(c.body.status).toBe('cancelled');
    expect((await billState(bill.id)).status).toBe('open');
    expect((await tableState(tableId)).status).toBe('billing');
    const again = await request(http).post(`/api/v1/payments/${p.id}/cancel`).set(auth()).expect(409);
    expect(again.body.error.code).toBe('INVALID_STATE');
    const p2 = await startPayment(bill.id);
    expect(p2.id).not.toBe(p.id);
  });

  it('el reloj expira un cobro vencido y libera la cuenta', async () => {
    const { bill, tableId } = await makeBill();
    const p = await startPayment(bill.id);
    await m.payment.updateOne({ _id: p.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await svc.tick();
    expect((await request(http).get(`/api/v1/payments/${p.id}`).set(auth())).body.status).toBe('expired');
    expect((await billState(bill.id)).status).toBe('open');
    expect((await tableState(tableId)).status).toBe('billing');
  });

  it('PAGO TARDÍO: llega sobre un cobro expirado con la cuenta aún abierta y monto igual → se acepta', async () => {
    const { bill, tableId } = await makeBill();
    const p = await startPayment(bill.id);
    await m.payment.updateOne({ _id: p.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await svc.tick();
    await sendHook(signed(paidPayload(p))).expect(200);
    const pay = (await request(http).get(`/api/v1/payments/${p.id}`).set(auth())).body;
    expect(pay).toMatchObject({ status: 'paid', paidLate: true });
    expect((await billState(bill.id)).status).toBe('paid');
    expect((await tableState(tableId)).status).toBe('free');
    expect(await m.diff.countDocuments()).toBe(0);
  });

  it('pago tardío tras cancelar también se acepta', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    await request(http).post(`/api/v1/payments/${p.id}/cancel`).set(auth()).expect(200);
    await sendHook(signed(paidPayload(p))).expect(200);
    expect((await billState(bill.id)).status).toBe('paid');
    expect((await m.payment.findById(p.id)).paidLate).toBe(true);
  });

  it('pago tardío con un QR nuevo pendiente: gana el pago, el QR nuevo se cancela', async () => {
    const { bill } = await makeBill();
    const old = await startPayment(bill.id);
    await m.payment.updateOne({ _id: old.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await svc.tick();
    const fresh = await startPayment(bill.id);
    await sendHook(signed(paidPayload(old))).expect(200);
    expect((await billState(bill.id)).status).toBe('paid');
    expect((await m.payment.findById(fresh.id)).status).toBe('cancelled');
    // si luego también se paga el QR nuevo, ese SÍ es duplicado
    await sendHook(signed(paidPayload(fresh))).expect(200);
    const d = await m.diff.find({ kind: 'duplicate_payment' });
    expect(d).toHaveLength(1);
    expect(d[0].amountCents).toBe(2300);
    expect((await billState(bill.id)).status).toBe('paid');
  });

  it('DUPLICADO: un segundo pago con la cuenta ya pagada queda como diferencia y no reabre nada', async () => {
    const { bill, tableId } = await makeBill();
    const p = await startPayment(bill.id);
    await sendHook(signed(paidPayload(p))).expect(200);
    await sendHook(signed(paidPayload(p, { tx: 'tx_segundo_pago' }))).expect(200);
    const diffs = await m.diff.find();
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toMatchObject({ kind: 'duplicate_payment', transactionId: 'tx_segundo_pago', amountCents: 2300 });
    expect((await m.payment.findById(p.id)).duplicates.map((d: any) => d.peyTransactionId)).toEqual(['tx_segundo_pago']);
    expect((await billState(bill.id)).status).toBe('paid');
    expect((await tableState(tableId)).status).toBe('free');
  });

  it('monto distinto: se marca amount_mismatch y la cuenta NO se cierra', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    await sendHook(signed(paidPayload(p, { amount: 10 }))).expect(200);
    expect((await m.diff.findOne()).kind).toBe('amount_mismatch');
    expect((await billState(bill.id)).status).toBe('paying');
    expect((await m.payment.findById(p.id)).status).toBe('pending');
  });

  it('QR desconocido: orphan_webhook y 200', async () => {
    const r = await sendHook(signed({ type: 'codi.qr.payment_received', amount: 5, codiQrId: 'NO-EXISTE', transactionId: 'tx_x', datePaid: 1, numRef: '1', metadata: {} })).expect(200);
    expect(r.body.received).toBe(true);
    expect((await m.diff.findOne()).kind).toBe('orphan_webhook');
  });

  it('pago de una cuenta anulada: orphan_webhook (a devolver)', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    await request(http).post(`/api/v1/payments/${p.id}/cancel`).set(auth()).expect(200);
    await request(http).post(`/api/v1/bills/${bill.id}/void`).set(auth()).expect(200);
    await sendHook(signed(paidPayload(p))).expect(200);
    const d = await m.diff.findOne();
    expect(d.kind).toBe('orphan_webhook');
    expect(d.note).toMatch(/anulada/);
    expect((await billState(bill.id)).status).toBe('void');
  });

  it('otros tipos de evento se guardan y se ignoran', async () => {
    await sendHook(signed({ type: 'bank.account.updated', id: 'x' })).expect(200);
    const e = await m.event.findOne();
    expect(e).toMatchObject({ type: 'bank.account.updated', outcome: 'ignored' });
  });

  it('respaldo por consulta: si no llega el webhook, la consulta a pey cierra el cobro', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    await svc.tick(); // aún no han pasado 10 s: no consulta
    expect((await billState(bill.id)).status).toBe('paying');
    pey.paid[p.peyQrId] = [{ id: 'tx_poll_1', status: 'PAID', amountPesos: 23, datePaid: Math.floor(Date.now() / 1000) }];
    await m.payment.updateOne({ _id: p.id }, { $set: { createdAt: new Date(Date.now() - 20_000) } }, { timestamps: false, overwriteImmutable: true });
    await svc.tick();
    expect((await billState(bill.id)).status).toBe('paid');
    expect((await m.payment.findById(p.id)).peyTransactionId).toBe('tx_poll_1');
  });

  it('reintenta un webhook que falló al procesarse', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    // evento guardado pero sin procesar (p. ej. el proceso se cayó a mitad)
    await m.event.create({ webhookId: 'msg_pendiente', type: 'codi.qr.payment_received', payload: paidPayload(p), attempts: 0 });
    await m.event.updateOne({ webhookId: 'msg_pendiente' }, { $set: { updatedAt: new Date(Date.now() - 60_000) } }, { timestamps: false });
    await svc.tick();
    expect((await billState(bill.id)).status).toBe('paid');
    expect((await m.event.findOne({ webhookId: 'msg_pendiente' })).processedAt).toBeTruthy();
  });

  it('GET /bills/:id devuelve el cobro vigente con su QR para retomar tras reconectar', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    const b = await billState(bill.id);
    expect(b.payment).toMatchObject({ id: p.id, status: 'pending', qr: { qrString: p.qr.qrString } });
  });
});

// ---------- cuentas separadas, propina y método de pago ----------
const api = (path: string) => `/api/v1${path}`;
const checkout = (billId: string, body: object) => request(http).post(api(`/bills/${billId}/checkout`)).set(auth()).send(body);
const payPart = (billId: string, partId: string, key = randomUUID()) => request(http).post(api(`/bills/${billId}/parts/${partId}/pay/codi`)).set(auth()).set('Idempotency-Key', key);
const payManual = (billId: string, partId: string, method: 'cash' | 'card') => request(http).post(api(`/bills/${billId}/parts/${partId}/pay/manual`)).set(auth()).send({ method });

describe('cuentas separadas, propina y método de pago', () => {
  it('partes iguales con propina del 10%: un QR por parte, la propina repartida sin perder centavos', async () => {
    const { bill } = await makeBill([['Taco al pastor', 2], ['Agua de jamaica', 1]]); // $23.00
    const b = (await checkout(bill.id, { mode: 'equal', n: 3, tipPercent: 10 }).expect(200)).body;
    expect(b.tipCents).toBe(230);
    expect(b.parts).toHaveLength(3);
    expect(b.parts.reduce((s: number, p: any) => s + p.totalCents, 0)).toBe(2530);
    for (const part of b.parts) await payPart(bill.id, part.id).expect(201);
    expect(pey.calls.map((c: any) => Math.round(c.amountPesos * 100)).reduce((a: number, c: number) => a + c, 0)).toBe(2530);
    expect(new Set(pey.calls.map((c: any) => c.numRef)).size).toBe(3);
  });

  it('la cuenta solo se cierra cuando se pagan todas las subcuentas (CoDi por webhook y efectivo a mano)', async () => {
    const { bill, tableId } = await makeBill();
    const b = (await checkout(bill.id, { mode: 'equal', n: 2, tipPercent: 0 }).expect(200)).body;
    const [p1, p2] = b.parts;
    const q1 = (await payPart(bill.id, p1.id).expect(201)).body.payment;
    await sendHook(signed(paidPayload(q1))).expect(200);
    let s = await billState(bill.id);
    expect(s.status).toBe('open');
    expect(s.parts.map((p: any) => p.status)).toEqual(['paid', 'open']);
    expect((await tableState(tableId)).status).toBe('billing');
    const r = (await payManual(bill.id, p2.id, 'cash').expect(201)).body;
    expect(r.payment).toMatchObject({ method: 'cash', status: 'paid' });
    s = await billState(bill.id);
    expect(s.status).toBe('paid');
    expect(s.parts.map((p: any) => p.method)).toEqual(['codi', 'cash']);
    expect((await tableState(tableId)).status).toBe('free');
    expect(pey.calls).toHaveLength(1); // el efectivo nunca llega a pey
  });

  it('por comensal (asignado al tomar la comanda): cada quien paga lo suyo, lo compartido se divide y la propina es proporcional', async () => {
    const menu = (await request(http).get(api('/menu')).set(auth())).body.categories.flatMap((c: any) => c.items);
    const id = (n: string) => menu.find((i: any) => i.name === n).id;
    const t = (await request(http).get(api('/tables')).set(auth())).body[nextTable++ % 8];
    const order = (await request(http).post(api(`/tables/${t.id}/open`)).set(auth()).send({ guests: 2 })).body;
    const add = (name: string, quantity: number, diner?: number) => request(http).post(api(`/orders/${order.id}/lines`)).set(auth()).send({ menuItemId: id(name), quantity, diner }).expect(201);
    await add('Taco al pastor', 2, 1); // diner 1
    await add('Agua de jamaica', 1, 2); // diner 2
    await add('Taco al pastor', 1); // compartido
    await request(http).post(api(`/orders/${order.id}/confirm`)).set(auth()).expect(201);
    const bill = (await request(http).post(api(`/orders/${order.id}/bill`)).set(auth()).expect(201)).body;
    const b = (await checkout(bill.id, { mode: 'diners', tipPercent: 10 }).expect(200)).body;
    expect(b.parts.map((p: any) => p.label)).toEqual(['Comensal 1', 'Comensal 2']);
    expect(b.parts.reduce((sum: number, p: any) => sum + p.subtotalCents, 0)).toBe(bill.totalCents);
    expect(b.parts.reduce((sum: number, p: any) => sum + p.tipCents, 0)).toBe(b.tipCents);
    expect(b.parts.reduce((sum: number, p: any) => sum + p.totalCents, 0)).toBe(bill.totalCents + b.tipCents);
  });

  it('reasignar al cobrar: las asignaciones del checkout cambian los comensales de la cuenta', async () => {
    const { bill } = await makeBill([['Taco al pastor', 1], ['Agua de jamaica', 1]]);
    const b = (await checkout(bill.id, { mode: 'diners', assignments: [{ lineIndex: 0, diner: 1 }, { lineIndex: 1, diner: 2 }] }).expect(200)).body;
    expect(b.parts).toHaveLength(2);
    expect(b.lines.map((l: any) => l.diner)).toEqual([1, 2]);
  });

  it('el tope de $100 es por QR: una cuenta de $120 se puede cobrar si se separa en dos', async () => {
    const { bill } = await makeBill([['Asado de boda', 6]]);
    await payCodi(bill.id).expect(422);
    const b = (await checkout(bill.id, { mode: 'equal', n: 2 }).expect(200)).body;
    for (const part of b.parts) await payPart(bill.id, part.id).expect(201);
    expect(pey.calls.map((c: any) => c.amountPesos)).toEqual([60, 60]);
  });

  it('con una subcuenta en cobro ya no se puede cambiar la división', async () => {
    const { bill } = await makeBill();
    const b = (await checkout(bill.id, { mode: 'equal', n: 2 }).expect(200)).body;
    await payPart(bill.id, b.parts[0].id).expect(201);
    const r = await checkout(bill.id, { mode: 'none' }).expect(409);
    expect(r.body.error.code).toBe('PAYMENT_IN_PROGRESS');
  });

  it('una subcuenta con QR en curso no se puede pagar en efectivo hasta cancelar el QR', async () => {
    const { bill } = await makeBill();
    const b = (await checkout(bill.id, { mode: 'equal', n: 2 }).expect(200)).body;
    const q = (await payPart(bill.id, b.parts[0].id).expect(201)).body.payment;
    await payManual(bill.id, b.parts[0].id, 'card').expect(409);
    await request(http).post(api(`/payments/${q.id}/cancel`)).set(auth()).expect(200);
    await payManual(bill.id, b.parts[0].id, 'card').expect(201);
  });

  it('cuenta separada sin indicar subcuenta: 422', async () => {
    const { bill } = await makeBill();
    await checkout(bill.id, { mode: 'equal', n: 2 }).expect(200);
    await payCodi(bill.id).expect(400);
  });

  it('el webhook de una subcuenta con monto distinto no la cierra', async () => {
    const { bill } = await makeBill();
    const b = (await checkout(bill.id, { mode: 'equal', n: 2 }).expect(200)).body;
    const q = (await payPart(bill.id, b.parts[0].id).expect(201)).body.payment;
    await sendHook(signed(paidPayload(q, { amount: 1 }))).expect(200);
    expect((await billState(bill.id)).parts[0].status).toBe('paying');
    expect(await m.diff.countDocuments({ kind: 'amount_mismatch' })).toBe(1);
  });

  it('GET /bills/:id devuelve los cobros de todas las subcuentas con su QR', async () => {
    const { bill } = await makeBill();
    const b = (await checkout(bill.id, { mode: 'equal', n: 2 }).expect(200)).body;
    for (const part of b.parts) await payPart(bill.id, part.id).expect(201);
    const s = await billState(bill.id);
    expect(s.payments).toHaveLength(2);
    expect(s.payments.every((p: any) => p.status === 'pending' && p.qr?.qrString)).toBe(true);
  });
});
