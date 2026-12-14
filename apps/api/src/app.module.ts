import { MiddlewareConsumer, Module, NestModule, OnApplicationBootstrap } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthController, AuthService } from './auth';
import { MenuController, HealthController, SettingsController, SettingsService, TablesController } from './catalog';
import { JwtAuthGuard } from './common/auth';
import { AllExceptionsFilter, RequestIdMiddleware } from './common/errors';
import { config } from './config';
import { AdminController, AdminService } from './admin';
import { DemoController, DemoService } from './demo';
import { KitchenController } from './kitchen';
import { OrdersController, OrdersService } from './orders';
import { QrRateLimiter } from './common/rate-limit';
import { AgentGateway, PrintController, PrintService } from './print';
import { PaymentsController, PaymentsService, WebhookController } from './payments';
import { PEY_CLIENT, createPeyClient } from './pey';
import { RealtimeGateway } from './realtime';
import {
  Bill, BillSchema, Counter, CounterSchema, Difference, DifferenceSchema, Payment, PaymentSchema, WebhookEvent, WebhookEventSchema, KitchenTicket, KitchenTicketSchema, MenuCategory, MenuCategorySchema,
  MenuItem, MenuItemSchema, Order, OrderSchema, PrintJob, PrintJobSchema, RestaurantTable, Setting, SettingSchema, TableSchema, User, UserSchema,
} from './schemas';
import { SeedService } from './seed';

@Module({
  imports: [
    MongooseModule.forRoot(config.mongoUri),
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: MenuCategory.name, schema: MenuCategorySchema },
      { name: MenuItem.name, schema: MenuItemSchema },
      { name: RestaurantTable.name, schema: TableSchema },
      { name: Order.name, schema: OrderSchema },
      { name: KitchenTicket.name, schema: KitchenTicketSchema },
      { name: Bill.name, schema: BillSchema },
      { name: Counter.name, schema: CounterSchema },
      { name: Setting.name, schema: SettingSchema },
      { name: Payment.name, schema: PaymentSchema },
      { name: WebhookEvent.name, schema: WebhookEventSchema },
      { name: Difference.name, schema: DifferenceSchema },
      { name: PrintJob.name, schema: PrintJobSchema },
    ]),
    JwtModule.register({ global: true, secret: config.jwtSecret, signOptions: { expiresIn: 60 * 60 * 12 } }),
  ],
  controllers: [AuthController, MenuController, TablesController, SettingsController, HealthController, OrdersController, KitchenController, DemoController, PaymentsController, WebhookController, AdminController, PrintController],
  providers: [
    PaymentsService, QrRateLimiter, { provide: PEY_CLIENT, useFactory: createPeyClient },
    AuthService, OrdersService, SettingsService, DemoService, SeedService, RealtimeGateway, AdminService, PrintService, AgentGateway,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule, OnApplicationBootstrap {
  constructor(private readonly seed: SeedService) {}

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }

  async onApplicationBootstrap() {
    if (config.seedOnStart) await this.seed.run();
  }
}
