import { Body, Controller, Get, Injectable, Patch } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { Model } from 'mongoose';
import { Public } from './common/auth';
import { config } from './config';
import { toSettings, toTable } from './mappers';
import { MenuCategory, MenuItem, RestaurantTable, Setting } from './schemas';

@Controller('menu')
export class MenuController {
  constructor(
    @InjectModel(MenuCategory.name) private readonly cats: Model<MenuCategory>,
    @InjectModel(MenuItem.name) private readonly items: Model<MenuItem>,
  ) {}

  @Get() async menu() {
    const [cats, items] = await Promise.all([
      this.cats.find().sort({ sort: 1 }).lean(),
      this.items.find({ available: true }).sort({ sort: 1 }).lean(),
    ]);
    return {
      categories: cats.map((c) => ({
        id: String(c._id),
        name: c.name,
        sort: c.sort,
        items: items
          .filter((i) => String(i.categoryId) === String(c._id))
          .map((i) => ({
            id: String(i._id),
            categoryId: String(i.categoryId),
            name: i.name,
            description: i.description,
            priceCents: i.priceCents,
            available: i.available,
          })),
      })),
    };
  }
}

@Controller('tables')
export class TablesController {
  constructor(@InjectModel(RestaurantTable.name) private readonly tables: Model<RestaurantTable>) {}

  @Get() async list() {
    return (await this.tables.find().sort({ number: 1 }).lean()).map(toTable);
  }
}

export class PatchSettingsDto {
  @IsOptional() @IsBoolean() printKitchen?: boolean;
  @IsOptional() @IsBoolean() printReceipt?: boolean;
  @IsOptional() @IsIn(['usb_host', 'agent', 'preview']) printTransport?: 'usb_host' | 'agent' | 'preview';
}

@Injectable()
export class SettingsService {
  constructor(@InjectModel(Setting.name) private readonly settings: Model<Setting>) {}
  async get() {
    return toSettings(await this.settings.findOneAndUpdate({ key: 'main' }, { $setOnInsert: { key: 'main' } }, { upsert: true, returnDocument: 'after' }), config.payLimitCents);
  }
  async patch(dto: PatchSettingsDto) {
    const set = Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));
    return toSettings(await this.settings.findOneAndUpdate({ key: 'main' }, { $set: set }, { upsert: true, returnDocument: 'after' }), config.payLimitCents);
  }
}

@Controller('settings')
export class SettingsController {
  constructor(private readonly svc: SettingsService) {}
  @Get() get() {
    return this.svc.get();
  }
  @Patch() patch(@Body() dto: PatchSettingsDto) {
    return this.svc.patch(dto);
  }
}

@Controller('health')
export class HealthController {
  /** Nunca expone claves: solo si pey está configurado. */
  @Public() @Get() health() {
    return { ok: true, pey: { configured: Boolean(config.pey.apiKey), simulated: config.pey.simulate } };
  }
}
