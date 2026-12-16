import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, unique: true }) username!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ required: true, enum: ['waiter', 'admin'] }) role!: 'waiter' | 'admin';
  /** scrypt `salt:hash`; null = usuario sin contraseña (solo entra por /auth/demo). */
  @Prop({ type: String, default: null }) passwordHash!: string | null;
}
export const UserSchema = SchemaFactory.createForClass(User);
export type UserDoc = HydratedDocument<User>;

@Schema()
export class MenuCategory {
  @Prop({ required: true, unique: true }) name!: string;
  @Prop({ required: true }) sort!: number;
}
export const MenuCategorySchema = SchemaFactory.createForClass(MenuCategory);
export type MenuCategoryDoc = HydratedDocument<MenuCategory>;

@Schema()
export class MenuItem {
  @Prop({ type: Types.ObjectId, ref: 'MenuCategory', required: true, index: true }) categoryId!: Types.ObjectId;
  @Prop({ required: true, unique: true }) name!: string;
  @Prop() description?: string;
  @Prop({ required: true, min: 0 }) priceCents!: number;
  @Prop({ default: true }) available!: boolean;
  @Prop({ default: 0 }) sort!: number;
}
export const MenuItemSchema = SchemaFactory.createForClass(MenuItem);
export type MenuItemDoc = HydratedDocument<MenuItem>;

@Schema({ collection: 'tables' })
export class RestaurantTable {
  @Prop({ required: true, unique: true }) number!: number;
  @Prop({ required: true }) seats!: number;
  @Prop({ default: 'free', enum: ['free', 'occupied', 'billing', 'paying'] }) status!: 'free' | 'occupied' | 'billing' | 'paying';
  @Prop({ type: Types.ObjectId, default: null }) openOrderId!: Types.ObjectId | null;
  @Prop({ type: Types.ObjectId, default: null }) openBillId!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) openedAt!: Date | null;
  /** Personas en la mesa y total corriente del pedido/cuenta (para el panel). Se limpian al liberar la mesa. */
  @Prop({ type: Number, default: null }) guests!: number | null;
  @Prop({ default: 0 }) totalCents!: number;
}
export const TableSchema = SchemaFactory.createForClass(RestaurantTable);
export type TableDoc = HydratedDocument<RestaurantTable>;

@Schema()
export class OrderLine {
  @Prop({ type: Types.ObjectId, required: true }) menuItemId!: Types.ObjectId;
  @Prop({ required: true }) name!: string;
  @Prop({ required: true, min: 0 }) unitPriceCents!: number;
  @Prop({ required: true, min: 1, max: 99 }) quantity!: number;
  @Prop() comment?: string;
  /** Comensal (1..N) al que pertenece; sin valor = compartido. */
  @Prop({ type: Number, default: null }) diner?: number | null;
  @Prop({ default: 'draft', enum: ['draft', 'sent'] }) state!: 'draft' | 'sent';
  @Prop({ type: Types.ObjectId }) ticketId?: Types.ObjectId;
}
export const OrderLineSchema = SchemaFactory.createForClass(OrderLine);

@Schema({ timestamps: true })
export class Order {
  @Prop({ type: Types.ObjectId, required: true, index: true }) tableId!: Types.ObjectId;
  @Prop({ default: 'open', enum: ['open', 'closed'] }) status!: 'open' | 'closed';
  @Prop({ type: [OrderLineSchema], default: [] }) lines!: Types.DocumentArray<OrderLine & { _id: Types.ObjectId }>;
  @Prop() guests?: number;
  @Prop({ required: true }) openedAt!: Date;
  @Prop() closedAt?: Date;
  /** Cuenta vigente (open/paying). Mientras exista, el pedido no se edita. */
  @Prop({ type: Types.ObjectId, default: null }) billId!: Types.ObjectId | null;
}
export const OrderSchema = SchemaFactory.createForClass(Order);
export type OrderDoc = HydratedDocument<Order>;

@Schema({ _id: false })
export class TicketLine {
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) quantity!: number;
  @Prop() comment?: string;
}
export const TicketLineSchema = SchemaFactory.createForClass(TicketLine);

@Schema({ timestamps: true })
export class KitchenTicket {
  @Prop({ required: true, unique: true }) number!: number;
  @Prop({ type: Types.ObjectId, required: true, index: true }) orderId!: Types.ObjectId;
  @Prop({ required: true }) tableNumber!: number;
  @Prop({ default: 'pending', enum: ['pending', 'preparing', 'ready'], index: true }) status!: 'pending' | 'preparing' | 'ready';
  @Prop({ type: [TicketLineSchema], default: [] }) lines!: TicketLine[];
}
export const KitchenTicketSchema = SchemaFactory.createForClass(KitchenTicket);
export type KitchenTicketDoc = HydratedDocument<KitchenTicket>;

@Schema({ _id: false })
export class BillLine {
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) quantity!: number;
  @Prop({ required: true }) unitPriceCents!: number;
  @Prop({ required: true }) totalCents!: number;
  @Prop() comment?: string;
  @Prop({ type: Number, default: null }) diner?: number | null;
}
export const BillLineSchema = SchemaFactory.createForClass(BillLine);

@Schema({ _id: false })
export class BillPartItem {
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) quantity!: number;
  @Prop({ required: true }) unitPriceCents!: number;
  @Prop({ required: true }) totalCents!: number;
  @Prop() comment?: string;
}
export const BillPartItemSchema = SchemaFactory.createForClass(BillPartItem);

/** Subcuenta: una parte de la cuenta que se cobra por separado (con su propina y su QR). Siempre hay al menos una. */
@Schema()
export class BillPart {
  _id!: Types.ObjectId;
  @Prop({ required: true }) label!: string;
  @Prop({ type: Number, default: null }) diner?: number | null;
  @Prop({ type: [BillPartItemSchema], default: [] }) items!: BillPartItem[];
  @Prop({ required: true, min: 0 }) subtotalCents!: number;
  @Prop({ default: 0, min: 0 }) tipCents!: number;
  @Prop({ required: true, min: 0 }) totalCents!: number;
  @Prop({ default: 'open', enum: ['open', 'paying', 'paid'] }) status!: 'open' | 'paying' | 'paid';
  @Prop({ enum: ['codi', 'cash', 'card'] }) method?: 'codi' | 'cash' | 'card';
  @Prop({ type: Types.ObjectId, default: null }) paymentId?: Types.ObjectId | null;
  @Prop() paidAt?: Date;
}
export const BillPartSchema = SchemaFactory.createForClass(BillPart);

@Schema({ timestamps: true })
export class Bill {
  @Prop({ required: true, unique: true }) number!: number;
  @Prop({ type: Types.ObjectId, required: true, index: true }) orderId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, required: true }) tableId!: Types.ObjectId;
  @Prop({ required: true }) tableNumber!: number;
  @Prop({ type: [BillLineSchema], default: [] }) lines!: BillLine[];
  @Prop({ required: true, min: 0 }) totalCents!: number;
  @Prop({ default: 'open', enum: ['open', 'paying', 'paid', 'void'] }) status!: 'open' | 'paying' | 'paid' | 'void';
  @Prop({ type: Types.ObjectId, default: null }) currentPaymentId!: Types.ObjectId | null;
  @Prop() paidAt?: Date;
  /** Propina total de la cuenta (se reparte entre las subcuentas) y cómo se pidió. */
  @Prop({ default: 0, min: 0 }) tipCents!: number;
  @Prop({ type: Number, default: null }) tipPercent?: number | null;
  /** Respuesta a "¿ticket impreso?": true imprime, false no, sin valor = lo que diga el ajuste general. */
  @Prop({ type: Boolean, default: null }) printTicket?: boolean | null;
  @Prop({ type: [BillPartSchema], default: [] }) parts!: Types.DocumentArray<BillPart>;
}
export const BillSchema = SchemaFactory.createForClass(Bill);
export type BillDoc = HydratedDocument<Bill>;

@Schema({ collection: 'counters' })
export class Counter {
  @Prop({ required: true }) _id!: string;
  @Prop({ default: 0 }) seq!: number;
}
export const CounterSchema = SchemaFactory.createForClass(Counter);

@Schema({ collection: 'settings' })
export class Setting {
  @Prop({ required: true, unique: true, default: 'main' }) key!: string;
  @Prop({ default: true }) printKitchen!: boolean;
  @Prop({ default: true }) printReceipt!: boolean;
  @Prop({ default: 'preview', enum: ['usb_host', 'agent', 'preview'] }) printTransport!: 'usb_host' | 'agent' | 'preview';
}
export const SettingSchema = SchemaFactory.createForClass(Setting);
export type SettingDoc = HydratedDocument<Setting>;

@Schema({ collection: 'printjobs', timestamps: true })
export class PrintJob {
  @Prop({ required: true, enum: ['kitchen_ticket', 'receipt'] }) kind!: 'kitchen_ticket' | 'receipt';
  @Prop({ type: Types.ObjectId }) ticketId?: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) billId?: Types.ObjectId;
  @Prop({ default: 'queued', enum: ['queued', 'sent', 'printed', 'failed'], index: true }) status!: 'queued' | 'sent' | 'printed' | 'failed';
  @Prop() error?: string;
  @Prop({ required: true }) escposBase64!: string;
  @Prop({ type: Object, required: true }) preview!: { lines: { text: string; align: string; bold?: boolean; size?: number }[] };
}
export const PrintJobSchema = SchemaFactory.createForClass(PrintJob);
export type PrintJobDoc = HydratedDocument<PrintJob>;

@Schema({ _id: false })
export class PaymentDuplicate {
  @Prop({ required: true }) peyTransactionId!: string;
  @Prop({ required: true }) amountCents!: number;
  @Prop({ required: true }) paidAt!: Date;
}
export const PaymentDuplicateSchema = SchemaFactory.createForClass(PaymentDuplicate);

@Schema({ timestamps: true })
export class Payment {
  @Prop({ type: Types.ObjectId, required: true, index: true }) billId!: Types.ObjectId;
  @Prop({ default: 'codi_qr', enum: ['codi_qr', 'cash', 'card'] }) method!: 'codi_qr' | 'cash' | 'card';
  /** Subcuenta que cubre este cobro. */
  @Prop({ type: Types.ObjectId, index: true }) partId?: Types.ObjectId;
  @Prop({ required: true, min: 1 }) amountCents!: number;
  @Prop({ default: 'creating', enum: ['creating', 'pending', 'paid', 'expired', 'failed', 'cancelled'], index: true })
  status!: 'creating' | 'pending' | 'paid' | 'expired' | 'failed' | 'cancelled';
  @Prop({ index: true }) peyQrId?: string;
  @Prop({ index: true, sparse: true }) peyTransactionId?: string;
  @Prop({ required: true }) numRef!: string;
  @Prop() qrString?: string;
  @Prop() concept?: string;
  @Prop() expiresAt?: Date;
  @Prop() paidAt?: Date;
  @Prop() paidLate?: boolean;
  @Prop({ required: true, unique: true }) idempotencyKey!: string;
  @Prop() failureReason?: string;
  @Prop() userId?: string;
  @Prop({ type: [PaymentDuplicateSchema], default: [] }) duplicates!: PaymentDuplicate[];
}
export const PaymentSchema = SchemaFactory.createForClass(Payment);
export type PaymentDoc = HydratedDocument<Payment>;

/** Cada webhook recibido, con su `webhook-id` único: la base de la idempotencia. */
@Schema({ timestamps: true })
export class WebhookEvent {
  @Prop({ required: true, unique: true }) webhookId!: string;
  @Prop() type?: string;
  @Prop({ type: Object }) payload?: Record<string, unknown>;
  @Prop() processedAt?: Date;
  @Prop() outcome?: string;
  @Prop({ default: 0 }) attempts!: number;
  @Prop() error?: string;
}
export const WebhookEventSchema = SchemaFactory.createForClass(WebhookEvent);
export type WebhookEventDoc = HydratedDocument<WebhookEvent>;

/** Diferencias para el cierre del día (/admin/closing). */
@Schema({ timestamps: true })
export class Difference {
  @Prop({ required: true, enum: ['duplicate_payment', 'amount_mismatch', 'orphan_webhook'] })
  kind!: 'duplicate_payment' | 'amount_mismatch' | 'orphan_webhook';
  @Prop({ type: Types.ObjectId }) billId?: Types.ObjectId;
  @Prop({ type: Types.ObjectId }) paymentId?: Types.ObjectId;
  @Prop({ index: true }) transactionId?: string;
  @Prop() amountCents?: number;
  @Prop() note?: string;
  @Prop({ default: false }) resolved!: boolean;
}
export const DifferenceSchema = SchemaFactory.createForClass(Difference);
export type DifferenceDoc = HydratedDocument<Difference>;
