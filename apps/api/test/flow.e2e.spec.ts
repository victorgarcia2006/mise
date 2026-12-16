import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setup } from '../src/setup';

let app: INestApplication;
let http: ReturnType<INestApplication['getHttpServer']>;
let baseUrl: string;
let token: string;
let menuItems: { id: string; name: string; priceCents: number }[];

const auth = () => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  const conn = await mongoose.connect(process.env.MONGODB_URI!);
  await conn.connection.dropDatabase();
  await mongoose.disconnect();

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication({ rawBody: true });
  setup(app);
  await app.listen(0);
  http = app.getHttpServer();
  baseUrl = await app.getUrl().then((u) => u.replace('[::1]', '127.0.0.1'));

  token = (await request(http).post('/api/v1/auth/demo').expect(200)).body.token;
  const menu = (await request(http).get('/api/v1/menu').set(auth()).expect(200)).body;
  menuItems = menu.categories.flatMap((c: { items: unknown[] }) => c.items);
});

afterAll(async () => {
  await app?.close();
});

describe('acceso y catálogo', () => {
  it('sin sesión responde 401 con el formato de error del contrato', async () => {
    const r = await request(http).get('/api/v1/menu').expect(401);
    expect(r.body.error).toMatchObject({ code: 'UNAUTHORIZED' });
    expect(typeof r.body.error.requestId).toBe('string');
  });

  it('login: contraseña mala → 401; usuario demo sin contraseña no entra por /login', async () => {
    await request(http).post('/api/v1/auth/login').send({ username: 'admin', password: 'mala' }).expect(401);
    await request(http).post('/api/v1/auth/login').send({ username: 'demo', password: '' }).expect(400);
    await request(http).post('/api/v1/auth/login').send({ username: 'demo', password: 'x' }).expect(401);
    await request(http).post('/api/v1/auth/login').send({ username: 'admin', password: 'clave-de-pruebas-1' }).expect(200);
  });

  it('el menú trae 15 platillos y todos caben bajo el tope de $100', async () => {
    expect(menuItems).toHaveLength(15);
    for (const i of menuItems) expect(i.priceCents).toBeLessThanOrEqual(10000);
  });

  it('hay 8 mesas libres y los ajustes exponen el tope de cobro', async () => {
    const tables = (await request(http).get('/api/v1/tables').set(auth()).expect(200)).body;
    expect(tables).toHaveLength(8);
    expect(tables.every((t: { status: string }) => t.status === 'free')).toBe(true);
    const s = (await request(http).get('/api/v1/settings').set(auth()).expect(200)).body;
    expect(s.payLimitCents).toBe(10000);
  });

  it('el seed es idempotente: no duplica nada', async () => {
    const { SeedService } = await import('../src/seed');
    await app.get(SeedService).run();
    const menu = (await request(http).get('/api/v1/menu').set(auth()).expect(200)).body;
    expect(menu.categories.flatMap((c: { items: unknown[] }) => c.items)).toHaveLength(15);
    expect((await request(http).get('/api/v1/tables').set(auth())).body).toHaveLength(8);
  });
});

describe('recorrido: mesa → comanda → cuenta', () => {
  let tableId: string;
  let orderId: string;
  let lineId: string;
  const arrachera = () => menuItems.find((i) => i.name === 'Taco de arrachera')!;
  const jamaica = () => menuItems.find((i) => i.name === 'Agua de jamaica')!;

  it('abre la mesa 1 una sola vez', async () => {
    tableId = (await request(http).get('/api/v1/tables').set(auth())).body[0].id;
    const o = await request(http).post(`/api/v1/tables/${tableId}/open`).set(auth()).send({ guests: 2 }).expect(201);
    orderId = o.body.id;
    expect(o.body).toMatchObject({ status: 'open', lines: [], subtotalCents: 0, guests: 2 });
    const again = await request(http).post(`/api/v1/tables/${tableId}/open`).set(auth()).send({}).expect(409);
    expect(again.body.error.code).toBe('TABLE_ALREADY_OPEN');
    const t = (await request(http).get('/api/v1/tables').set(auth())).body[0];
    expect(t).toMatchObject({ status: 'occupied', openOrderId: orderId });
  });

  it('agrega platillos, junta iguales y calcula el subtotal en centavos', async () => {
    await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: arrachera().id, quantity: 1 }).expect(201);
    const r = await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: arrachera().id, quantity: 1 }).expect(201);
    expect(r.body.lines).toHaveLength(1);
    expect(r.body.lines[0].quantity).toBe(2);
    expect(r.body.subtotalCents).toBe(2400);
    lineId = r.body.lines[0].id;
    // otro comentario = otra línea
    const c = await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: arrachera().id, quantity: 1, comment: 'sin cebolla' }).expect(201);
    expect(c.body.lines).toHaveLength(2);
    expect(c.body.subtotalCents).toBe(3600);
    // La mesa lleva personas y total corriente para el panel del administrador.
    const mesa = (await request(http).get('/api/v1/tables').set(auth())).body.find((x: { id: string }) => x.id === tableId);
    expect(mesa).toMatchObject({ status: 'occupied', guests: 2, totalCents: 3600 });
  });

  it('valida cantidades, campos extra y ids', async () => {
    await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: arrachera().id, quantity: 0 }).expect(400);
    await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: arrachera().id, quantity: 100 }).expect(400);
    const extra = await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: arrachera().id, quantity: 1, priceCents: 1 }).expect(400);
    expect(extra.body.error.code).toBe('VALIDATION_ERROR');
    await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: 'no-es-un-id', quantity: 1 }).expect(400);
    await request(http).get('/api/v1/orders/zzz').set(auth()).expect(404);
    await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: arrachera().id, quantity: 1, comment: 'x'.repeat(141) }).expect(400);
  });

  it('edita y quita líneas en borrador', async () => {
    const p = await request(http).patch(`/api/v1/orders/${orderId}/lines/${lineId}`).set(auth()).send({ quantity: 1, comment: 'bien cocido' }).expect(200);
    expect(p.body.lines.find((l: { id: string }) => l.id === lineId)).toMatchObject({ quantity: 1, comment: 'bien cocido' });
    const d = await request(http).delete(`/api/v1/orders/${orderId}/lines/${lineId}`).set(auth()).expect(200);
    expect(d.body.lines).toHaveLength(1);
    await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: jamaica().id, quantity: 2, comment: 'poco hielo' }).expect(201);
  });

  it('no deja pedir la cuenta con platillos sin enviar', async () => {
    const r = await request(http).post(`/api/v1/orders/${orderId}/bill`).set(auth()).expect(409);
    expect(r.body.error.code).toBe('LINES_NOT_SENT');
  });

  it('confirma: crea la comanda, marca las líneas como enviadas y no permite repetir', async () => {
    const r = await request(http).post(`/api/v1/orders/${orderId}/confirm`).set(auth()).expect(201);
    expect(r.body.ticket).toMatchObject({ number: 1, tableNumber: 1, status: 'pending' });
    expect(r.body.ticket.lines.map((l: { name: string }) => l.name).sort()).toEqual(['Agua de jamaica', 'Taco de arrachera']);
    expect(r.body.printJobs).toHaveLength(1); // la comanda de cocina (printKitchen es true por defecto)
    expect(r.body.printJobs[0]).toMatchObject({ kind: 'kitchen_ticket', status: 'queued' });
    const o = (await request(http).get(`/api/v1/orders/${orderId}`).set(auth())).body;
    expect(o.lines.every((l: { state: string }) => l.state === 'sent')).toBe(true);
    const again = await request(http).post(`/api/v1/orders/${orderId}/confirm`).set(auth()).expect(409);
    expect(again.body.error.code).toBe('ORDER_NOT_OPEN');
    await request(http).patch(`/api/v1/orders/${orderId}/lines/${o.lines[0].id}`).set(auth()).send({ quantity: 3 }).expect(409);
  });

  it('una segunda ronda genera otra comanda con solo lo nuevo', async () => {
    await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: menuItems.find((i) => i.name === 'Flan casero')!.id, quantity: 1 }).expect(201);
    const r = await request(http).post(`/api/v1/orders/${orderId}/confirm`).set(auth()).expect(201);
    expect(r.body.ticket.number).toBe(2);
    expect(r.body.ticket.lines).toHaveLength(1);
  });

  it('cocina: avanza por estados y no retrocede', async () => {
    const list = (await request(http).get('/api/v1/kitchen/tickets?status=pending').set(auth()).expect(200)).body;
    expect(list).toHaveLength(2);
    const id = list[0].id;
    await request(http).patch(`/api/v1/kitchen/tickets/${id}`).set(auth()).send({ status: 'preparing' }).expect(200);
    await request(http).patch(`/api/v1/kitchen/tickets/${id}`).set(auth()).send({ status: 'ready' }).expect(200);
    const back = await request(http).patch(`/api/v1/kitchen/tickets/${id}`).set(auth()).send({ status: 'preparing' }).expect(409);
    expect(back.body.error.code).toBe('INVALID_STATE');
    await request(http).patch(`/api/v1/kitchen/tickets/${id}`).set(auth()).send({ status: 'pending' }).expect(400);
  });

  let billId: string;
  it('pide la cuenta: congela el pedido, calcula el total y pone la mesa en "billing"', async () => {
    const b = await request(http).post(`/api/v1/orders/${orderId}/bill`).set(auth()).expect(201);
    billId = b.body.id;
    // arrachera 1 x 1200 + jamaica 2 x 500 + flan 1 x 900
    expect(b.body).toMatchObject({ number: 1, tableNumber: 1, status: 'open', totalCents: 1200 + 1000 + 900 });
    expect(b.body.lines).toHaveLength(3);
    expect(b.body.lines.reduce((s: number, l: { totalCents: number }) => s + l.totalCents, 0)).toBe(b.body.totalCents);
    // idempotente
    const again = await request(http).post(`/api/v1/orders/${orderId}/bill`).set(auth()).expect(201);
    expect(again.body.id).toBe(billId);
    const t = (await request(http).get('/api/v1/tables').set(auth())).body[0];
    expect(t).toMatchObject({ status: 'billing', openBillId: billId });
    const edit = await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: jamaica().id, quantity: 1 }).expect(409);
    expect(edit.body.error.code).toBe('ORDER_NOT_OPEN');
  });

  it('anular la cuenta devuelve el pedido a edición', async () => {
    const v = await request(http).post(`/api/v1/bills/${billId}/void`).set(auth()).expect(200);
    expect(v.body.status).toBe('void');
    expect((await request(http).get('/api/v1/tables').set(auth())).body[0]).toMatchObject({ status: 'occupied' });
    await request(http).post(`/api/v1/orders/${orderId}/lines`).set(auth()).send({ menuItemId: jamaica().id, quantity: 1 }).expect(201);
    const second = await request(http).post(`/api/v1/bills/${billId}/void`).set(auth()).expect(409);
    expect(second.body.error.code).toBe('BILL_NOT_VOIDABLE');
  });
});

describe('CORS con orígenes fijos', () => {
  it('un origen permitido recibe su cabecera; uno ajeno no recibe ninguna', async () => {
    const ok = await request(http).get('/api/v1/health').set('Origin', 'http://localhost:8080').expect(200);
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:8080');
    const bad = await request(http).get('/api/v1/health').set('Origin', 'https://malo.example').expect(200);
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    const pre = await request(http).options('/api/v1/tables').set('Origin', 'https://malo.example').set('Access-Control-Request-Method', 'GET');
    expect(pre.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('/health no revela secretos', async () => {
    const r = await request(http).get('/api/v1/health').expect(200);
    expect(JSON.stringify(r.body)).not.toMatch(/key|secret|token/i);
    expect(r.body).toEqual({ ok: true, pey: { configured: false, simulated: false } });
  });
});

describe('/demo/reset', () => {
  it('sin credenciales 401; mesero 403; token de reinicio o admin 200', async () => {
    await request(http).post('/api/v1/demo/reset').expect(401);
    const waiter = await request(http).post('/api/v1/demo/reset').set(auth()).expect(403);
    expect(waiter.body.error.code).toBe('FORBIDDEN');
    await request(http).post('/api/v1/demo/reset').set('X-Demo-Reset-Token', 'incorrecto').expect(401);
    await request(http).post('/api/v1/demo/reset').set('X-Demo-Reset-Token', 'token-de-reinicio-de-pruebas').expect(200);
    const admin = (await request(http).post('/api/v1/auth/login').send({ username: 'admin', password: 'clave-de-pruebas-1' })).body.token;
    const r = await request(http).post('/api/v1/demo/reset').set('Authorization', `Bearer ${admin}`).expect(200);
    expect(r.body).toMatchObject({ ok: true, tables: 8 });
    const tables = (await request(http).get('/api/v1/tables').set(auth())).body;
    expect(tables.every((t: { status: string }) => t.status === 'free')).toBe(true);
  });
});

describe('Socket.IO /ws', () => {
  const connect = (t?: string): Promise<Socket> =>
    new Promise((resolve, reject) => {
      const s = io(`${baseUrl}/ws`, { auth: { token: t }, transports: ['websocket'], reconnection: false });
      s.on('connect', () => resolve(s));
      s.on('connect_error', (e) => { s.close(); reject(e); });
    });

  it('rechaza conexiones sin token válido', async () => {
    await expect(connect('basura')).rejects.toThrow('UNAUTHORIZED');
    await expect(connect(undefined)).rejects.toThrow('UNAUTHORIZED');
  });

  it('emite table.updated y order.updated con el sobre { at, data }', async () => {
    const s = await connect(token);
    const got: Record<string, any> = {};
    s.on('table.updated', (m) => (got.table = m));
    s.on('order.updated', (m) => (got.order = m));
    const tables = (await request(http).get('/api/v1/tables').set(auth())).body;
    await request(http).post(`/api/v1/tables/${tables[2].id}/open`).set(auth()).send({}).expect(201);
    await new Promise((r) => setTimeout(r, 400));
    s.close();
    expect(got.table.data).toMatchObject({ number: 3, status: 'occupied' });
    expect(typeof got.table.at).toBe('string');
    expect(got.order.data).toMatchObject({ status: 'open' });
  });
});
