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
}
export const BillLineSchema = SchemaFactory.createForClass(BillLine);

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
