import { Controller, Headers, HttpCode, Injectable, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { timingSafeEqual } from 'node:crypto';
import { Model } from 'mongoose';
import { AuthUser, Public, bearer } from './common/auth';
import { AppError } from './common/errors';
import { config } from './config';
import { toTable } from './mappers';
import { RealtimeGateway } from './realtime';
import { Bill, Counter, KitchenTicket, MenuItem, Order, RestaurantTable } from './schemas';
import { SEED_MENU } from './seed';

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

@Injectable()
export class DemoService {
  constructor(
    @InjectModel(Order.name) private readonly orders: Model<Order>,
    @InjectModel(KitchenTicket.name) private readonly tickets: Model<KitchenTicket>,
    @InjectModel(Bill.name) private readonly bills: Model<Bill>,
    @InjectModel(Counter.name) private readonly counters: Model<Counter>,
    @InjectModel(RestaurantTable.name) private readonly tables: Model<RestaurantTable>,
    @InjectModel(MenuItem.name) private readonly menu: Model<MenuItem>,
    private readonly rt: RealtimeGateway,
  ) {}

  /** Reinicia mesas, pedidos, comandas y cuentas. NUNCA toca cobros ni eventos de webhook. */
  async reset() {
    // Una cuenta con cobro iniciado o pagado no se borra: conserva el rastro del dinero.
    const keep = await this.bills.find({ status: { $in: ['paying', 'paid'] } }, { _id: 1, orderId: 1 }).lean();
    const keepOrders = keep.map((b) => b.orderId);
    await this.bills.deleteMany({ status: { $nin: ['paying', 'paid'] } });
    await this.tickets.deleteMany({ orderId: { $nin: keepOrders } });
    await this.orders.deleteMany({ _id: { $nin: keepOrders } });
    await this.tables.updateMany({}, { $set: { status: 'free', openOrderId: null, openBillId: null, openedAt: null, guests: null, totalCents: 0 } });
    if (keep.length === 0) await this.counters.deleteMany({ _id: { $in: ['ticket', 'bill'] } });
    // Los precios de la demo vuelven a los del seed (el tope de $50 depende de ellos).
    for (const g of SEED_MENU) for (const it of g.items) await this.menu.updateOne({ name: it.name }, { $set: { priceCents: it.priceCents } });
    const tables = (await this.tables.find().sort({ number: 1 }).lean()).map(toTable);
    for (const t of tables) this.rt.emit('table.updated', t);
    return { ok: true, tables: tables.length, keptBills: keep.length };
  }
}

@Controller('demo')
export class DemoController {
  constructor(
    private readonly svc: DemoService,
    private readonly jwt: JwtService,
  ) {}

  /** Contrato: DEMO_MODE=true y (JWT admin o cabecera X-Demo-Reset-Token). El mesero demo recibe 403. */
  @Public() @Post('reset') @HttpCode(200) async reset(
    @Headers('authorization') authorization?: string,
    @Headers('x-demo-reset-token') resetToken?: string,
  ) {
    if (!config.demoMode) throw new AppError('FORBIDDEN', 'El modo demo está desactivado.');

    if (resetToken && config.demoResetToken && sameSecret(resetToken, config.demoResetToken)) return this.svc.reset();

    const token = bearer(authorization);
    if (!token) throw new AppError('UNAUTHORIZED', 'Se requiere sesión de administrador o token de reinicio.');
    let user: AuthUser;
    try {
      user = this.jwt.verify<AuthUser>(token);
    } catch {
      throw new AppError('UNAUTHORIZED', 'Tu sesión expiró.');
    }
    if (user.role !== 'admin') throw new AppError('FORBIDDEN', 'Solo un administrador puede reiniciar la demo.');
    return this.svc.reset();
  }
}
