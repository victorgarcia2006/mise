import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { hashPassword } from './auth';
import { config } from './config';
import { MenuCategory, MenuItem, RestaurantTable, Setting, User } from './schemas';

/**
 * Menú de demostración. Los precios son BAJOS a propósito: el tope de cobro es de $50.00
 * (PEY_MAX_AMOUNT_CENTS=5000, contrato D5), así que una cuenta típica debe caber en él.
 */
export const SEED_MENU: { category: string; items: { name: string; description: string; priceCents: number }[] }[] = [
  {
    category: 'Tacos',
    items: [
      { name: 'Taco de arrachera', description: 'Arrachera a las brasas, cebolla y cilantro', priceCents: 1800 },
      { name: 'Taco al pastor', description: 'Con piña y salsa roja', priceCents: 1200 },
      { name: 'Taco de chorizo', description: 'Chorizo de la casa y salsa verde', priceCents: 1200 },
    ],
  },
  {
    category: 'Antojitos',
    items: [
      { name: 'Gordita de cuajada', description: 'Maíz azul, cuajada y salsa de chile pasilla', priceCents: 1500 },
      { name: 'Quesadilla de queso', description: 'Tortilla de harina, queso Oaxaca', priceCents: 2000 },
      { name: 'Tostada de tinga', description: 'Tinga de pollo, crema y lechuga', priceCents: 1400 },
    ],
  },
  {
    category: 'Platos fuertes',
    items: [
      { name: 'Enchiladas mineras', description: 'Salsa de chile guajillo, papa, zanahoria y queso fresco', priceCents: 3200 },
      { name: 'Asado de boda', description: 'Cerdo en salsa de chile colorado, con arroz', priceCents: 3800 },
      { name: 'Chilaquiles verdes', description: 'Con pollo, crema y cebolla', priceCents: 3000 },
      { name: 'Pozole rojo', description: 'Maíz cacahuazintle, cerdo y orégano', priceCents: 3200 },
    ],
  },
  {
    category: 'Bebidas',
    items: [
      { name: 'Agua de jamaica', description: 'Vaso grande', priceCents: 1000 },
      { name: 'Agua de horchata', description: 'Vaso grande', priceCents: 1000 },
      { name: 'Café de olla', description: 'Con canela y piloncillo', priceCents: 1200 },
    ],
  },
  {
    category: 'Postres',
    items: [
      { name: 'Flan casero', description: 'Con caramelo', priceCents: 1800 },
      { name: 'Buñuelos', description: 'Con miel de piloncillo', priceCents: 1500 },
    ],
  },
];

@Injectable()
export class SeedService {
  private readonly log = new Logger('Seed');

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(MenuCategory.name) private readonly cats: Model<MenuCategory>,
    @InjectModel(MenuItem.name) private readonly items: Model<MenuItem>,
    @InjectModel(RestaurantTable.name) private readonly tables: Model<RestaurantTable>,
    @InjectModel(Setting.name) private readonly settings: Model<Setting>,
  ) {}

  /** Idempotente: se puede correr en cada arranque. No pisa mesas abiertas ni cambios de precio hechos a mano. */
  async run() {
    await this.users.updateOne(
      { username: 'demo' },
      { $setOnInsert: { username: 'demo', name: 'Mesero demo', role: 'waiter', passwordHash: null } },
      { upsert: true },
    );
    const admin = config.adminUsername.toLowerCase();
    if (!(await this.users.exists({ username: admin }))) {
      await this.users.create({ username: admin, name: 'Administrador', role: 'admin', passwordHash: await hashPassword(config.adminPassword) });
    }

    let sort = 0;
    for (const [ci, group] of SEED_MENU.entries()) {
      const cat = await this.cats.findOneAndUpdate({ name: group.category }, { $setOnInsert: { name: group.category, sort: ci } }, { upsert: true, returnDocument: 'after' });
      for (const it of group.items) {
        await this.items.updateOne(
          { name: it.name },
          { $setOnInsert: { name: it.name, categoryId: cat._id, description: it.description, priceCents: it.priceCents, available: true, sort: sort++ } },
          { upsert: true },
        );
      }
    }

    for (let n = 1; n <= 8; n++) {
      await this.tables.updateOne({ number: n }, { $setOnInsert: { number: n, seats: n <= 4 ? 2 : n <= 7 ? 4 : 6, status: 'free', openOrderId: null, openBillId: null, openedAt: null } }, { upsert: true });
    }
    await this.settings.updateOne({ key: 'main' }, { $setOnInsert: { key: 'main' } }, { upsert: true });
    this.log.log(`Seed listo: usuarios, menú (${SEED_MENU.reduce((n, g) => n + g.items.length, 0)} platillos), 8 mesas y ajustes.`);
  }
}
