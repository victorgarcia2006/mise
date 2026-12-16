import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import mongoose from 'mongoose';
import { AppModule } from '../src/app.module';
import { dayRange } from '../src/admin';
import { QrRateLimiter } from '../src/common/rate-limit';
import { PaymentsService } from '../src/payments';
import { PEY_CLIENT } from '../src/pey';
import { Bill, Counter, Difference, KitchenTicket, Order, Payment, RestaurantTable, WebhookEvent } from '../src/schemas';
import { setup } from '../src/setup';

const pey = {
  enabled: true,
  n: 0,
  async createQr() {
    this.n++;
    return { id: `QR${this.n}-${randomUUID().slice(0, 6)}`, qrString: `00020101021226CODI${this.n}` };
  },
  async listQrTransactions() {
    return [];
  },
};

let app: INestApplication;
let http: any;
let baseUrl: string;
let waiter: string;
let admin: string;
let svc: PaymentsService;
let m: Record<string, mongoose.Model<any>>;
const w = () => ({ Authorization: `Bearer ${waiter}` });
const a = () => ({ Authorization: `Bearer ${admin}` });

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
    table: app.get(getModelToken(RestaurantTable.name)), ticket: app.get(getModelToken(KitchenTicket.name)),
    event: app.get(getModelToken(WebhookEvent.name)), diff: app.get(getModelToken(Difference.name)), counter: app.get(getModelToken(Counter.name)),
  };
  waiter = (await request(http).post('/api/v1/auth/demo')).body.token;
  admin = (await request(http).post('/api/v1/auth/login').send({ username: 'admin', password: 'clave-de-pruebas-1' })).body.token;
});

beforeEach(async () => {
  await Promise.all(['payment', 'bill', 'order', 'ticket', 'event', 'diff', 'counter'].map((k) => m[k].deleteMany({})));
  await m.table.updateMany({}, { $set: { status: 'free', openOrderId: null, openBillId: null, openedAt: null, guests: null, totalCents: 0 } });
  app.get(QrRateLimiter).reset();
});

afterAll(async () => {
  await app?.close();
});

let nextTable = 0;
async function makeBill(items: [string, number][] = [['Taco al pastor', 2], ['Agua de jamaica', 1]], guests = 2) {
  const menu = (await request(http).get('/api/v1/menu').set(w())).body.categories.flatMap((c: any) => c.items);
  const tables = (await request(http).get('/api/v1/tables').set(w())).body;
  const t = tables[nextTable++ % tables.length];
  const order = (await request(http).post(`/api/v1/tables/${t.id}/open`).set(w()).send({ guests })).body;
  for (const [name, qty] of items) {
    await request(http).post(`/api/v1/orders/${order.id}/lines`).set(w()).send({ menuItemId: menu.find((i: any) => i.name === name).id, quantity: qty }).expect(201);
  }
  await request(http).post(`/api/v1/orders/${order.id}/confirm`).set(w()).expect(201);
  const bill = (await request(http).post(`/api/v1/orders/${order.id}/bill`).set(w()).expect(201)).body;
  return { tableId: t.id as string, bill };
}
async function startPayment(billId: string) {
  const r = await request(http).post(`/api/v1/bills/${billId}/pay/codi`).set(w()).set('Idempotency-Key', randomUUID()).expect(201);
  return r.body.payment;
}
async function pay(p: any, amountCents = p.amountCents) {
  const doc = await m.payment.findById(p.id);
  return svc.processPaid({ source: 'webhook', peyQrId: doc.peyQrId, numRef: doc.numRef, metaPaymentId: p.id, transactionId: `tx_${randomUUID()}`, amountCents, paidAt: new Date() });
}

describe('permisos', () => {
  it('sin sesión 401; con el mesero demo 403; con admin 200', async () => {
    await request(http).get('/api/v1/admin/summary').expect(401);
    const r = await request(http).get('/api/v1/admin/summary').set(w()).expect(403);
    expect(r.body.error.code).toBe('FORBIDDEN');
    await request(http).get('/api/v1/admin/summary').set(a()).expect(200);
  });
});

describe('mesas con personas y total', () => {
  it('una mesa ocupada trae guests y totalCents corriente; al pagar vuelve a libre sin esos datos', async () => {
    const { tableId, bill } = await makeBill([['Taco al pastor', 2], ['Agua de jamaica', 1]], 3);
    let t = (await request(http).get('/api/v1/tables').set(a())).body.find((x: any) => x.id === tableId);
    expect(t).toMatchObject({ status: 'billing', guests: 3, totalCents: 2300 });
    await pay(await startPayment(bill.id));
    t = (await request(http).get('/api/v1/tables').set(a())).body.find((x: any) => x.id === tableId);
    expect(t.status).toBe('free');
    expect(t.guests).toBeUndefined();
    expect(t.totalCents).toBeUndefined();
  });
});

describe('/admin/summary', () => {
  it('suma lo cobrado hoy, cuenta cobros, mesas abiertas y comandas por estado', async () => {
    const one = await makeBill([['Taco al pastor', 2], ['Agua de jamaica', 1]]); // 2300
    const two = await makeBill([['Taco de arrachera', 1], ['Flan casero', 1]]); // 2100
    await makeBill([['Pozole rojo', 1]]); // queda abierta
    await pay(await startPayment(one.bill.id));
    await pay(await startPayment(two.bill.id));
    const s = (await request(http).get('/api/v1/admin/summary').set(a()).expect(200)).body;
    expect(s).toMatchObject({ codiSalesCents: 4400, paymentsCount: 2, openTables: 1, avgTicketCents: 2200 });
    expect(s.kitchenTickets).toEqual({ pending: 3, preparing: 0, ready: 0 });
    expect(s.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('la fecha es el día de la Ciudad de México (UTC−6) y un día sin cobros da ceros', async () => {
    const r = dayRange('2026-12-14');
    expect(r.from.toISOString()).toBe('2026-12-14T06:00:00.000Z');
    expect(r.to.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    const s = (await request(http).get('/api/v1/admin/summary?date=2020-01-01').set(a()).expect(200)).body;
    expect(s).toMatchObject({ date: '2020-01-01', codiSalesCents: 0, paymentsCount: 0, avgTicketCents: 0 });
    const bad = await request(http).get('/api/v1/admin/summary?date=ayer').set(a()).expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('/admin/payments', () => {
  it('lista con mesa y cuenta, filtra por estado y pagina con cursor', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { bill } = await makeBill([['Taco al pastor', 1]]);
      const p = await startPayment(bill.id);
      ids.push(p.id);
      if (i < 2) await pay(p);
    }
    const all = (await request(http).get('/api/v1/admin/payments').set(a()).expect(200)).body;
    expect(all.items).toHaveLength(3);
    expect(all.items[0]).toMatchObject({ id: ids[2], status: 'pending', billNumber: expect.any(Number), tableNumber: expect.any(Number) });
    expect(all.nextCursor).toBeNull();

    const paid = (await request(http).get('/api/v1/admin/payments?status=paid').set(a())).body;
    expect(paid.items.map((x: any) => x.id)).toEqual([ids[1], ids[0]]);

    const p1 = (await request(http).get('/api/v1/admin/payments?limit=2').set(a())).body;
    expect(p1.items).toHaveLength(2);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = (await request(http).get(`/api/v1/admin/payments?limit=2&cursor=${p1.nextCursor}`).set(a())).body;
    expect(p2.items.map((x: any) => x.id)).toEqual([ids[0]]);
    expect(p2.nextCursor).toBeNull();

    const none = (await request(http).get('/api/v1/admin/payments?from=2020-01-01&to=2020-01-02').set(a())).body;
    expect(none.items).toHaveLength(0);
  });
});

describe('/admin/closing', () => {
  it('lo cobrado con CoDi coincide con lo cerrado y no hay diferencias', async () => {
    const { bill } = await makeBill();
    await pay(await startPayment(bill.id));
    const c = (await request(http).get('/api/v1/admin/closing').set(a()).expect(200)).body;
    expect(c).toMatchObject({ codiPaidCents: 2300, closedBillsCents: 2300, differences: [] });
  });

  it('un segundo pago al mismo QR aparece como duplicate_payment, con su monto', async () => {
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    await pay(p);
    await pay(p);
    const c = (await request(http).get('/api/v1/admin/closing').set(a())).body;
    expect(c.codiPaidCents).toBe(2300);
    expect(c.differences).toHaveLength(1);
    expect(c.differences[0]).toMatchObject({ type: 'duplicate_payment', receivedCents: 2300, billId: bill.id, paymentId: p.id });
  });

  it('un pago sin cobro conocido aparece como orphan_webhook', async () => {
    await svc.processPaid({ source: 'webhook', peyQrId: 'NO-EXISTE', transactionId: 'tx_huerfano', amountCents: 1500, paidAt: new Date() });
    const c = (await request(http).get('/api/v1/admin/closing').set(a())).body;
    expect(c.differences).toEqual([expect.objectContaining({ type: 'orphan_webhook', peyTransactionId: 'tx_huerfano', receivedCents: 1500 })]);
  });

  it('una cuenta cerrada sin cobro pagado, y un cobro pagado sin cuenta cerrada, se señalan', async () => {
    const one = await makeBill();
    await m.bill.updateOne({ _id: one.bill.id }, { $set: { status: 'paid', paidAt: new Date() } });
    const two = await makeBill();
    const p = await startPayment(two.bill.id);
    await m.payment.updateOne({ _id: p.id }, { $set: { status: 'paid', paidAt: new Date(), peyTransactionId: 'tx_x' } });
    const c = (await request(http).get('/api/v1/admin/closing').set(a())).body;
    const types = c.differences.map((d: any) => d.type).sort();
    expect(types).toEqual(['closed_bill_without_payment', 'paid_without_closed_bill']);
    expect(c.differences.find((d: any) => d.type === 'closed_bill_without_payment')).toMatchObject({ billId: one.bill.id, expectedCents: 2300 });
    expect(c.differences.find((d: any) => d.type === 'paid_without_closed_bill')).toMatchObject({ paymentId: p.id, receivedCents: 2300 });
  });
});

describe('vistas previas', () => {
  it('traen preview:true y la etiqueta; los platillos con margen bajo traen alerta con precio sugerido', async () => {
    const d = (await request(http).get('/api/v1/admin/preview/dishes').set(a()).expect(200)).body;
    expect(d).toMatchObject({ preview: true, label: 'Vista previa de Mise · datos de ejemplo' });
    const asado = d.items.find((x: any) => x.name === 'Asado de boda');
    expect(asado.alert).toMatchObject({ suggestedPriceCents: expect.any(Number) });
    expect(asado.alert.suggestedPriceCents).toBeGreaterThan(asado.priceCents);
    expect(d.items.find((x: any) => x.name === 'Agua de jamaica').alert).toBeUndefined();
    for (const i of d.items) expect(i.marginCents).toBe(i.priceCents - i.costCents);
    const inv = (await request(http).get('/api/v1/admin/preview/inventory').set(a()).expect(200)).body;
    expect(inv.preview).toBe(true);
    expect(inv.items.find((x: any) => x.name === 'Queso Oaxaca').status).toBe('out');
    expect(inv.items.find((x: any) => x.name === 'Carne de arrachera').status).toBe('low');
  });
});

describe('summary.updated en tiempo real', () => {
  it('varios cambios seguidos mandan un solo resumen (tope de 1 por segundo) con los datos nuevos', async () => {
    const s: Socket = await new Promise((res, rej) => {
      const c = io(`${baseUrl}/ws`, { auth: { token: admin }, transports: ['websocket'], reconnection: false });
      c.on('connect', () => res(c));
      c.on('connect_error', rej);
    });
    await new Promise((r) => setTimeout(r, 1100)); // deja salir el resumen pendiente de pruebas anteriores
    const got: any[] = [];
    s.on('summary.updated', (e) => got.push(e));
    const { bill } = await makeBill();
    await pay(await startPayment(bill.id));
    await new Promise((r) => setTimeout(r, 1700));
    s.close();
    expect(got).toHaveLength(1);
    expect(got[0].data).toMatchObject({ codiSalesCents: 2300, paymentsCount: 1 });
  });
});

describe('reconciliation.flagged en tiempo real', () => {
  it('un pago duplicado avisa al admin con la forma del contrato (type, receivedCents)', async () => {
    const s: Socket = await new Promise((res, rej) => {
      const c = io(`${baseUrl}/ws`, { auth: { token: admin }, transports: ['websocket'], reconnection: false });
      c.on('connect', () => res(c));
      c.on('connect_error', rej);
    });
    const got = new Promise<any>((res) => s.on('reconciliation.flagged', res));
    const { bill } = await makeBill();
    const p = await startPayment(bill.id);
    await pay(p);
    await pay(p);
    const ev = await got;
    s.close();
    expect(ev.data).toMatchObject({ type: 'duplicate_payment', receivedCents: 2300, billId: bill.id, paymentId: p.id, note: expect.any(String) });
    expect(ev.data.kind).toBeUndefined();
  });
});
